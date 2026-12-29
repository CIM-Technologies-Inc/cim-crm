// Checks Campaigns (migration 23): the permissions and their starting grants, the threshold
// setting and currencies; creating and editing campaigns with field checks; who sees which
// campaigns and budgets; submit, approve, reject, close and cancel with their rules; the
// approval threshold and approval on submission; the status timeline and the change history
// (never with budget amounts); and that clients cannot read the tables directly.
import { test } from "node:test";

import { checker, createTestDb } from "./helpers.mjs";

test("Campaigns", async (tt) => {
  const { db } = await createTestDb();
  const ok = checker(tt);

  const q = async (sql) => (await db.query(sql)).rows;
  const createUser = (id, email, o) => `begin;
    insert into auth.users (id,email,encrypted_password,raw_app_meta_data)
      values ('${id}','${email}','hash-temp','{"provider":"email","providers":["email"]}');
    update auth.users set raw_app_meta_data = raw_app_meta_data || jsonb_build_object('crm_provisioning', '${JSON.stringify(o)}'::jsonb) where id='${id}';
    update auth.users set email_confirmed_at = now() where id='${id}';
  commit;`;
  // Run SQL signed in as `sub`; returns rows or "ERR <code> message".
  async function as(sub, sql) {
    try {
      await db.exec(
        `set role authenticated; select set_config('request.jwt.claim.sub','${sub}',false);`,
      );
      return (await db.query(sql)).rows;
    } catch (e) {
      return `ERR ${e.code} ${e.message}`;
    } finally {
      await db.exec(`reset role; select set_config('request.jwt.claim.sub','',false);`);
    }
  }
  const errCode = (r, code) => typeof r === "string" && r.startsWith(`ERR ${code} `);
  const one = (r) => (Array.isArray(r) ? Object.values(r[0])[0] : r);
  const j = (o) => `'${JSON.stringify(o).replace(/'/g, "''")}'::jsonb`;
  const item = async (list, name) =>
    (await q(`select id from public.list_items where list_key='${list}' and name='${name}'`))[0].id;
  const get = async (sub, id) => {
    const r = await as(sub, `select public.get_campaign('${id}') c`);
    return Array.isArray(r) ? r[0].c : r;
  };
  const version = async (id) =>
    (await q(`select updated_at::text v from public.campaigns where id='${id}'`))[0].v;
  const update = async (sub, id, fields, v) =>
    as(sub, `select public.update_campaign('${id}', ${j(fields)}, '${v ?? (await version(id))}')`);
  const list = async (sub, extra = "") => {
    const r = await as(sub, `select * from public.list_campaigns(${extra || "p_limit => 100"})`);
    return r;
  };

  // Users, one per role, each with their own password.
  const U = (n) => `c2000000-0000-0000-0000-0000000000${n}`;
  const A = U("0a"); // Administrator
  const D = U("0d"); // Marketing Director
  const M = U("0e"); // Marketing Manager
  const S = U("05"); // Marketing Specialist
  const S2 = U("06"); // Marketing Associate
  const I = U("07"); // Marketing Intern
  const G = U("08"); // Management
  const R = U("09"); // Sales Representative
  await db.exec(
    createUser(A, "admin@example.test", { display_name: "Ana Admin", role_key: "administrator" }),
  );
  await db.exec(`update auth.users set encrypted_password='own' where id='${A}'`);
  for (const [id, name, role] of [
    [D, "Dina Director", "marketing_director"],
    [M, "Marco Manager", "marketing_manager"],
    [S, "Sam Specialist", "marketing_specialist"],
    [S2, "Ava Associate", "marketing_associate"],
    [I, "Ivy Intern", "marketing_intern"],
    [G, "Gil Management", "management"],
    [R, "Rey Sales", "sales_representative"],
  ]) {
    await db.exec(
      createUser(id, `${name.split(" ")[0].toLowerCase()}@example.test`, {
        actor_id: A,
        display_name: name,
        role_key: role,
      }),
    );
    await db.exec(`update auth.users set encrypted_password='own' where id='${id}'`);
  }

  const SIEMENS = await item("brands", "Siemens");
  const DELL = await item("brands", "Dell");
  const WEBSITE = await item("channels", "Website");
  const GOOGLE = await item("channels", "Google Ads");
  const IT = await item("industries", "IT");
  const NCR = await item("regions", "NCR");
  const PHP = (
    await q(`select id from public.list_items where list_key='currencies' and code='PHP'`)
  )[0].id;
  const YEAR = (await q(`select to_char(now() at time zone 'Asia/Manila','YYYY') y`))[0].y;
  const COMPLETE = {
    brand_id: SIEMENS,
    objective: "Generate leads for Siemens NX",
    target_audience: "Manufacturing engineers in NCR",
    start_date: "2027-01-10",
    end_date: "2027-02-28",
    channel_ids: [WEBSITE, GOOGLE],
    industry_ids: [IT],
    region_ids: [NCR],
    budget_amount: 50000,
    currency_id: PHP,
    target_leads: 120,
    target_mqls: 40,
    target_sqls: 15,
    target_won_deals: 3,
    target_revenue: 1500000,
  };

  // ------------------------------------------------------------- seed
  let r = await q(
    `select key from public.permissions where module='campaigns' and label is not null order by key`,
  );
  await ok(
    "Nine campaign permissions (campaigns.duplicate since migration 35), each with a label",
    r.length === 9,
    r,
  );
  r = await q(`select r.key, string_agg(p.action, ',' order by p.action) a
    from public.role_permissions rp join public.roles r on r.id = rp.role_id
    join public.permissions p on p.id = rp.permission_id
    where p.module = 'campaigns' group by r.key order by r.key`);
  await ok(
    "Starting grants per role (no Administrator, no Sales)",
    JSON.stringify(r) ===
      JSON.stringify([
        { key: "management", a: "view,view_budgets" },
        { key: "marketing_associate", a: "create,manage_own_budget,view" },
        {
          key: "marketing_director",
          a: "approve,close,create,duplicate,manage_own_budget,update,view,view_budgets",
        },
        { key: "marketing_intern", a: "create,view_own" },
        {
          key: "marketing_manager",
          a: "close,create,duplicate,manage_own_budget,update,view,view_budgets",
        },
        { key: "marketing_specialist", a: "create,manage_own_budget,view" },
      ]),
    r,
  );
  r =
    await q(`select s.value, s.min_value::int mn, (select count(*)::int from public.setting_versions v where v.setting_id = s.id) n
    from public.settings s where key='campaigns.approval_threshold'`);
  await ok(
    "Approval threshold setting: 0, with its starting version",
    r[0]?.value === 0 && r[0].mn === 0 && r[0].n === 1,
    r,
  );
  r = await q(
    `select string_agg(code, ',' order by code) c from public.list_items where list_key='currencies'`,
  );
  await ok("Currencies PHP and USD added", r[0].c === "PHP,USD", r);
  for (const t of ["campaigns", "campaign_list_items", "campaign_status_changes"]) {
    r = await as(D, `select count(*) from public.${t}`);
    await ok(`No direct reads of ${t}, even for the Director`, errCode(r, "42501"), r);
  }

  // ------------------------------------------------------------- create
  r = await as(R, `select public.create_campaign(${j({ name: "x" })})`);
  await ok("Sales cannot create campaigns", errCode(r, "42501"), r);
  r = await as(G, `select public.create_campaign(${j({ name: "x" })})`);
  await ok("Management cannot create campaigns", errCode(r, "42501"), r);
  r = await as(S, `select public.create_campaign(${j({ name: "  " })})`);
  await ok("A name is required", errCode(r, "22023"), r);
  r = await as(S, `select public.create_campaign(${j({ name: "x", team: "A" })})`);
  await ok("Unknown fields (such as a team) are refused", errCode(r, "22023"), r);
  r = await as(S, `select public.create_campaign(${j({ name: "x", owner_id: I })})`);
  await ok("Choosing another owner needs campaigns.update", errCode(r, "42501"), r);

  r = await as(S, `select public.create_campaign(${j({ name: " Siemens NX Webinar " })})`);
  const C1 = one(r);
  let c = await get(S, C1);
  await ok(
    "Create a draft: code CMP-<year>-001, trimmed name, owned by its creator",
    c?.code === `CMP-${YEAR}-001` &&
      c.name === "Siemens NX Webinar" &&
      c.status === "draft" &&
      c.owner.id === S,
    c,
  );
  r = await as(S, `select public.create_campaign(${j({ name: "Second campaign" })})`);
  const C2 = one(r);
  await ok("Codes count up", (await get(S, C2))?.code === `CMP-${YEAR}-002`);
  r = await as(D, `select public.create_campaign(${j({ name: "For Rey", owner_id: R })})`);
  await ok("The owner must be able to create campaigns", errCode(r, "22023"), r);
  r = await as(D, `select public.create_campaign(${j({ name: "Assigned to Sam", owner_id: S })})`);
  await ok("The Director can create a campaign owned by someone else", Array.isArray(r), r);

  // ------------------------------------------------------------- fields
  r = await update(S, C1, COMPLETE);
  await ok("Fill in a draft", one(r) === true, r);
  c = await get(S, C1);
  await ok(
    "Saved with list names, budget visible to its creator",
    c.brand.name === "Siemens" &&
      c.channels.map((x) => x.name).join("|") === "Google Ads|Website" &&
      c.industries[0].name === "IT" &&
      c.regions[0].name === "NCR" &&
      c.budget_visible === true &&
      Number(c.budget_amount) === 50000 &&
      c.currency.code === "PHP" &&
      c.target_won_deals === 3,
    c,
  );
  r = await update(S, C1, { objective: "Generate leads for Siemens NX" });
  await ok("No change returns false", one(r) === false, r);
  r = await update(S, C1, { end_date: "2027-01-01" });
  await ok("An end date before the start date is refused", errCode(r, "22023"), r);
  r = await update(S, C1, { brand_id: WEBSITE });
  await ok("An item from the wrong list is refused", errCode(r, "22023"), r);
  r = await update(S, C1, { budget_amount: 10.555 });
  await ok("More than 2 decimals is refused", errCode(r, "22023"), r);
  r = await update(S, C1, { target_leads: -1 });
  await ok("A negative target is refused", errCode(r, "22023"), r);
  r = await update(S, C1, { start_date: "2027-02-30" });
  await ok("An impossible date is refused", errCode(r, "22023"), r);
  await db.exec(
    `update public.list_items set status='retired', retired_at=now() where id='${DELL}'`,
  );
  r = await update(S, C1, { brand_id: DELL });
  await ok("A retired brand cannot be chosen", errCode(r, "22023"), r);
  const v1 = await version(C1);
  await update(S, C1, { objective: "Leads for Siemens NX and Simcenter" });
  r = await update(S, C1, { objective: "Overwrite" }, v1);
  await ok("A save based on an old version is refused", errCode(r, "40001"), r);

  // ------------------------------------------------------------- who sees what
  c = await get(S2, C1);
  await ok(
    "An Associate sees another's campaign, but not its budget",
    c?.code === `CMP-${YEAR}-001` &&
      c.budget_visible === false &&
      c.budget_amount === null &&
      c.currency === null,
    c,
  );
  r = await list(S2);
  await ok(
    "...and the list leaves the budget out too",
    Array.isArray(r) && r.find((x) => x.id === C1)?.budget_amount === null,
    r,
  );
  r = await update(S2, C1, { objective: "Mine now" });
  await ok("An Associate cannot edit another's draft", errCode(r, "42501"), r);
  c = await get(G, C1);
  await ok("Management sees the campaign and its budget", Number(c?.budget_amount) === 50000, c);
  r = await update(G, C1, { objective: "x" });
  await ok("Management cannot edit", errCode(r, "42501"), r);
  r = await list(R);
  await ok("Sales cannot list campaigns", errCode(r, "42501"), r);
  r = await list(A);
  await ok("The Administrator has no campaign access by default", errCode(r, "42501"), r);

  r = await list(I);
  await ok("An Intern does not see others' campaigns", Array.isArray(r) && r.length === 0, r);
  r = await get(I, C1);
  await ok("...not even by id", errCode(r, "P0002"), r);
  r = await as(I, `select public.create_campaign(${j({ name: "Intern campaign" })})`);
  const CI = one(r);
  r = await update(I, CI, { ...COMPLETE, budget_amount: 999, currency_id: PHP });
  c = await get(I, CI);
  await ok(
    "An Intern sees their own campaign; budget fields are ignored",
    one(r) === true && c.budget_visible === false && c.budget_amount === null,
    c,
  );
  r = await q(`select budget_amount, currency_id from public.campaigns where id='${CI}'`);
  await ok(
    "...and nothing was stored",
    r[0].budget_amount === null && r[0].currency_id === null,
    r,
  );

  r = await update(M, C2, { budget_amount: 1000, currency_id: PHP });
  await ok("The Manager can edit anyone's draft and set its budget", one(r) === true, r);

  // ------------------------------------------------------------- submit, reject, approve
  r = await as(S, `select public.submit_campaign('${C2}')`);
  await ok(
    "Submitting an incomplete draft lists what is missing",
    errCode(r, "22023") &&
      /brand, objective, target audience, channels, dates, expected results/.test(r),
    r,
  );
  r = await as(S, `select public.submit_campaign('${C1}')`);
  await ok("Submit a complete draft: waiting for approval", one(r) === "pending_approval", r);
  r = await update(S, C1, { objective: "Change while pending" });
  await ok("The creator cannot edit while it waits", errCode(r, "42501"), r);
  r = await update(M, C1, { objective: "Manager's wording" });
  await ok("The Manager can edit while it waits", one(r) === true, r);
  r = await list(D, `p_waiting_for_me => true`);
  await ok(
    "The Director's 'waiting for my approval' list has it",
    Array.isArray(r) && r.length === 1 && r[0].id === C1,
    r,
  );
  r = await list(M, `p_waiting_for_me => true`);
  await ok(
    "The Manager has nothing waiting (cannot approve)",
    Array.isArray(r) && r.length === 0,
    r,
  );
  r = await as(M, `select public.decide_campaign('${C1}', true)`);
  await ok("The Manager cannot approve", errCode(r, "42501"), r);
  r = await as(D, `select public.decide_campaign('${C1}', false, '  ')`);
  await ok("A rejection needs a reason", errCode(r, "22023"), r);
  r = await as(D, `select public.decide_campaign('${C1}', false, 'Add the Simcenter angle')`);
  c = await get(S, C1);
  await ok(
    "Reject: back to draft, with the reason",
    one(r) === true && c.status === "draft" && c.decision_note === "Add the Simcenter angle",
    c,
  );
  r = await as(S, `select public.submit_campaign('${C1}')`);
  r = await as(D, `select public.decide_campaign('${C1}', true, 'Good to go')`);
  c = await get(S, C1);
  await ok("Approve", one(r) === true && c.status === "approved", c);
  await ok(
    "Status timeline: draft, submitted, rejected, submitted, approved",
    c.history.map((h) => h.to).join(",") ===
      "draft,pending_approval,draft,pending_approval,approved" &&
      c.history[2].note === "Add the Simcenter angle" &&
      c.history[4].by === "Dina Director",
    c.history,
  );
  r = await as(D, `select public.decide_campaign('${C1}', true)`);
  await ok("An approved campaign cannot be decided again", errCode(r, "22023"), r);
  r = await update(M, C1, { budget_amount: 60000 });
  await ok("The budget cannot change after approval", errCode(r, "22023"), r);
  r = await update(M, C1, { target_audience: "Engineers in NCR and South Luzon" });
  await ok("Other fields can still be edited by the Manager", one(r) === true, r);

  // An Intern's campaign has no budget: the Director sets it before approving.
  r = await as(I, `select public.submit_campaign('${CI}')`);
  await ok("An Intern can submit without a budget", one(r) === "pending_approval", r);
  r = await as(D, `select public.decide_campaign('${CI}', true)`);
  await ok("It cannot be approved without a budget", errCode(r, "22023") && /budget/.test(r), r);
  r = await update(D, CI, { budget_amount: 8000, currency_id: PHP });
  r = await as(D, `select public.decide_campaign('${CI}', true)`);
  await ok("The Director sets the budget, then approves", one(r) === true, r);

  // The Director's own campaigns are approved on submission.
  r = await as(
    D,
    `select public.create_campaign(${j({ name: "Director campaign", ...COMPLETE })})`,
  );
  const CD = one(r);
  r = await as(D, `select public.submit_campaign('${CD}')`);
  c = await get(D, CD);
  await ok(
    "The Director's own campaign is approved on submission",
    one(r) === "approved" && /submitted by someone who can approve/.test(c.decision_note),
    c,
  );

  // The threshold: a budget below it is approved on submission.
  await db.exec(
    `update public.settings set value='100000' where key='campaigns.approval_threshold'`,
  );
  r = await as(S, `select public.create_campaign(${j({ name: "Small campaign", ...COMPLETE })})`);
  const CS = one(r);
  r = await as(S, `select public.submit_campaign('${CS}')`);
  c = await get(S, CS);
  await ok(
    "Below the threshold: approved on submission",
    one(r) === "approved" && /below the approval threshold of 100000/.test(c.decision_note),
    c,
  );
  await db.exec(`update public.settings set value='0' where key='campaigns.approval_threshold'`);

  // ------------------------------------------------------------- close and cancel
  r = await as(S, `select public.close_campaign('${C2}', ${j({})})`);
  await ok("Only an approved campaign can be closed", errCode(r, "22023"), r);
  r = await as(
    S2,
    `select public.close_campaign('${C1}', ${j({ actual_leads: 1, results: "r", learnings: "l" })})`,
  );
  await ok(
    "Someone who is not its creator (and cannot close any) cannot close it",
    errCode(r, "42501"),
    r,
  );
  r = await as(S, `select public.close_campaign('${C1}', ${j({ results: "Good" })})`);
  await ok(
    "Closing needs the post-campaign review",
    errCode(r, "22023") && /review: actual leads, learnings$/.test(r),
    r,
  );
  // Since migration 28 the actual spend is the total of the recorded actual costs; a typed
  // actual_spend is ignored.
  const ADS = (
    await q(
      `select id from public.list_items where list_key='expense_categories' and name='Advertising and promotions'`,
    )
  )[0].id;
  r = await as(
    S,
    `select public.add_campaign_expense('${C1}', ${j({ category_id: ADS, kind: "actual", amount: 48250.5, spent_on: "2027-02-20", description: "Google Ads" })})`,
  );
  await ok("Setup: an actual cost is recorded before closing", !String(r).startsWith("ERR"), r);
  r = await as(
    S,
    `select public.close_campaign('${C1}', ${j({ actual_spend: 1, actual_leads: 131, results: "131 leads", learnings: "Webinars on Tuesdays work" })})`,
  );
  c = await get(S, C1);
  await ok(
    "Close with the review",
    one(r) === true &&
      c.status === "closed" &&
      c.review.actual_leads === 131 &&
      Number(c.review.actual_spend) === 48250.5,
    c,
  );
  r = await update(M, C1, { objective: "x" });
  await ok("A closed campaign cannot be edited", errCode(r, "42501"), r);
  r = await as(
    I,
    `select public.close_campaign('${CI}', ${j({ actual_leads: 4, results: "r", learnings: "l" })})`,
  );
  await ok("An Intern closes their own campaign without the spend", one(r) === true, r);
  c = await get(S2, C1);
  await ok(
    "The review's spend is hidden from those who can't see budgets",
    c.review.actual_spend === null,
    c.review,
  );

  r = await as(M, `select public.cancel_campaign('${C1}', 'x')`);
  await ok("A closed campaign cannot be cancelled", errCode(r, "22023"), r);
  r = await as(M, `select public.cancel_campaign('${C2}', '')`);
  await ok("Cancelling needs a reason", errCode(r, "22023"), r);
  r = await as(S2, `select public.cancel_campaign('${C2}', 'Not mine')`);
  await ok(
    "Someone who is not its creator (and cannot close any) cannot cancel it",
    errCode(r, "42501"),
    r,
  );
  r = await as(M, `select public.cancel_campaign('${C2}', 'Merged into the webinar')`);
  await ok(
    "The Manager cancels a draft",
    one(r) === true && (await get(S, C2)).status === "cancelled",
    r,
  );

  // ------------------------------------------------------------- owners and change history
  r = await as(D, `select display_name from public.list_campaign_owners()`);
  await ok(
    "Owner picker: only people whose role can create campaigns",
    Array.isArray(r) &&
      r.map((x) => x.display_name).join("|") ===
        "Ava Associate|Dina Director|Ivy Intern|Marco Manager|Sam Specialist",
    r,
  );
  r = await as(S, `select * from public.list_campaign_owners()`);
  await ok("The owner picker needs campaigns.update", errCode(r, "42501"), r);

  r = await q(
    `select string_agg(distinct action, ',' order by action) a from public.audit_logs where action like 'campaign.%'`,
  );
  await ok(
    "Every campaign event is in the change history",
    r[0].a ===
      "campaign.approved,campaign.cancelled,campaign.closed,campaign.created,campaign.expense_added,campaign.rejected,campaign.submitted,campaign.updated",
    r,
  );
  r = await q(`select count(*)::int n from public.audit_logs where action like 'campaign.%'
    and (changes::text ~ '50000|48250|60000|8000' or summary ~ '50000|48250')`);
  await ok("No budget amounts in the change history", r[0].n === 0, r);
  r = await as(
    A,
    `select action, detail, about_name from public.list_audit_logs(p_event => 'campaigns', p_about => 'CMP-${YEAR}-001', p_limit => 100)`,
  );
  await ok(
    "Campaigns filter and code search, with readable details",
    Array.isArray(r) &&
      r.length > 0 &&
      r.every(
        (x) =>
          x.action.startsWith("campaign.") && x.about_name === `CMP-${YEAR}-001 Siemens NX Webinar`,
      ) &&
      r.some((x) => x.detail === "Reason: Add the Simcenter angle") &&
      r.some((x) => /^Changed: .*brand.*budget/.test(x.detail ?? "")),
    r,
  );

  // ------------------------------------------------------------- form choices (migration 24)
  r = await as(
    I,
    `select list_key, count(*)::int n from public.list_campaign_options() group by list_key order by list_key`,
  );
  await ok(
    "An Intern gets the active items of the campaign lists only",
    Array.isArray(r) &&
      r.map((x) => x.list_key).join(",") ===
        "brands,campaign_types,channels,currencies,expense_categories,industries,link_mediums,regions" &&
      r.find((x) => x.list_key === "channels").n === 20 &&
      r.find((x) => x.list_key === "campaign_types").n === 12,
    r,
  );
  r = await as(
    I,
    `select count(*)::int n from public.list_campaign_options() where id = '${DELL}'`,
  );
  await ok("Retired items are left out", Array.isArray(r) && r[0].n === 0, r);
  r = await as(R, `select * from public.list_campaign_options()`);
  await ok("Sales cannot read the campaign choices", errCode(r, "42501"), r);
  r = await as(A, `select * from public.list_campaign_options()`);
  await ok("Nor can the Administrator without campaign access", errCode(r, "42501"), r);
});
