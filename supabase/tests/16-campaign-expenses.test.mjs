// Checks spend against budget (migration 28): the Expense categories list; recording,
// marking paid and voiding costs with their checks; who may see and record spend (budget
// access, not the role name); only while a campaign is approved; the totals on the campaign
// page and in the list; actual spend at close from the recorded costs; change-history
// entries without amounts; and that clients cannot read the table directly.
import { test } from "node:test";

import { checker, createTestDb } from "./helpers.mjs";

test("Campaign spend against budget", async (tt) => {
  const { db } = await createTestDb();
  const ok = checker(tt);

  const q = async (sql) => (await db.query(sql)).rows;
  const createUser = (id, email, o) => `begin;
    insert into auth.users (id,email,encrypted_password,raw_app_meta_data)
      values ('${id}','${email}','hash-temp','{"provider":"email","providers":["email"]}');
    update auth.users set raw_app_meta_data = raw_app_meta_data || jsonb_build_object('crm_provisioning', '${JSON.stringify(o)}'::jsonb) where id='${id}';
    update auth.users set email_confirmed_at = now() where id='${id}';
  commit;`;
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
  const isErr = (r) => typeof r === "string" && r.startsWith("ERR");
  const one = (r) => (Array.isArray(r) ? Object.values(r[0])[0] : r);
  const j = (o) => `'${JSON.stringify(o).replace(/'/g, "''")}'::jsonb`;
  const item = async (list, name) =>
    (await q(`select id from public.list_items where list_key='${list}' and name='${name}'`))[0].id;
  const get = async (sub, id) => {
    const r = await as(sub, `select public.get_campaign('${id}') c`);
    return Array.isArray(r) ? r[0].c : r;
  };
  const add = (sub, id, fields) =>
    as(sub, `select public.add_campaign_expense('${id}', ${j(fields)})`);

  const U = (n) => `c3000000-0000-0000-0000-0000000000${n}`;
  const A = U("0a"); // Administrator
  const D = U("0d"); // Marketing Director
  const M = U("0e"); // Marketing Manager
  const S = U("05"); // Marketing Specialist: creates and owns the campaign
  const S2 = U("06"); // Marketing Associate: sees the campaign, not its budget
  const I = U("07"); // Marketing Intern: does not see it
  const G = U("08"); // Management: sees budgets, changes nothing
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

  // ------------------------------------------------------------- the list
  let r = await q(
    `select l.name, l.description, count(i.*)::int n,
            count(*) filter (where i.status = 'active')::int active
       from public.lists l join public.list_items i on i.list_key = l.key
      where l.key = 'expense_categories' group by l.name, l.description`,
  );
  await ok(
    "Expense categories list with the proposal's 8 examples, to be confirmed with Finance",
    r.length === 1 && r[0].n === 8 && r[0].active === 8 && /Finance/.test(r[0].description),
    r,
  );
  r = await q(`select count(*)::int n from public.audit_logs where action like 'list_item.%'`);
  await ok("Loading them wrote no change-history entries", r[0].n === 0, r);

  const ADS = await item("expense_categories", "Advertising and promotions");
  const EVENTS = await item("expense_categories", "Events and exhibitions");
  const OTHER = await item("expense_categories", "Other marketing expenses");
  const PHP = (
    await q(`select id from public.list_items where list_key='currencies' and code='PHP'`)
  )[0].id;

  // ------------------------------------------------------------- a campaign, then approved
  const C = one(await as(S, `select public.create_campaign(${j({ name: "Dell Roadshow" })})`));
  const v0 = (await q(`select updated_at::text v from public.campaigns where id='${C}'`))[0].v;
  r = await as(
    S,
    `select public.update_campaign('${C}', ${j({
      brand_id: await item("brands", "Dell"),
      objective: "Leads for Dell servers",
      target_audience: "IT managers",
      start_date: "2027-03-01",
      end_date: "2027-03-31",
      channel_ids: [await item("channels", "Website")],
      budget_amount: 100000,
      currency_id: PHP,
      target_leads: 50,
      target_mqls: 20,
      target_sqls: 10,
      target_won_deals: 2,
      target_revenue: 2000000,
    })}, '${v0}')`,
  );
  await ok("Setup: campaign completed", !isErr(r), r);
  const COST = {
    category_id: ADS,
    kind: "actual",
    amount: 10000,
    spent_on: "2027-03-02",
    description: "Facebook ads, week 1",
  };
  r = await add(S, C, COST);
  await ok(
    "A draft takes no costs",
    errCode(r, "22023") && /only while a campaign is approved/.test(r),
    r,
  );
  r = await as(S, `select public.submit_campaign('${C}')`);
  r = await as(D, `select public.decide_campaign('${C}', true, null)`);
  await ok("Setup: the Director approves it", !isErr(r), r);
  const versionBefore = (
    await q(`select updated_at::text v from public.campaigns where id='${C}'`)
  )[0].v;

  // ------------------------------------------------------------- recording
  r = await add(S, C, COST);
  const ACTUAL1 = one(r);
  await ok("The owner records an actual cost", !isErr(r), r);
  r = await add(S, C, {
    ...COST,
    category_id: EVENTS,
    kind: "committed",
    amount: 30000,
    description: "Venue deposit",
  });
  const COMMITTED1 = one(r);
  await ok("...and a committed cost", !isErr(r), r);
  r = await add(M, C, { ...COST, amount: 5000.5, description: "Boosted posts" });
  const ACTUAL2 = one(r);
  await ok("The Manager (edit any + all budgets) records a cost", !isErr(r), r);

  r = await add(S, C, { category_id: ADS });
  await ok(
    "Missing fields are listed",
    errCode(r, "22023") &&
      /Complete the cost: committed or actual, amount, date, description/.test(r),
    r,
  );
  r = await add(S, C, { ...COST, amount: 0 });
  await ok("An amount of 0 is refused", errCode(r, "22023") && /more than 0/.test(r), r);
  r = await add(S, C, { ...COST, amount: 1.555 });
  await ok("More than 2 decimals is refused", errCode(r, "22023"), r);
  r = await add(S, C, { ...COST, kind: "planned" });
  await ok("Kind must be committed or actual", errCode(r, "22023"), r);
  r = await add(S, C, { ...COST, description: "x".repeat(201) });
  await ok("A description over 200 characters is refused", errCode(r, "22023"), r);
  await db.exec(
    `update public.list_items set status='retired', retired_at=now() where id='${OTHER}'`,
  );
  r = await add(S, C, { ...COST, category_id: OTHER });
  await ok(
    "A retired category is refused",
    errCode(r, "22023") && /Choose an active item/.test(r),
    r,
  );
  await db.exec(
    `update public.list_items set status='active', retired_at=null where id='${OTHER}'`,
  );
  r = await add(S, C, { ...COST, category_id: PHP });
  await ok("An item from another list is refused", errCode(r, "22023"), r);

  // ------------------------------------------------------------- who
  r = await add(S2, C, COST);
  await ok("Someone who can't see the budget can't record spend", errCode(r, "42501"), r);
  r = await add(G, C, COST);
  await ok("Management (sees budgets, edits nothing) can't record spend", errCode(r, "42501"), r);
  r = await add(I, C, COST);
  await ok("Someone who can't see the campaign gets not found", errCode(r, "P0002"), r);
  r = await as(S, `select * from public.campaign_expenses`);
  await ok("Clients cannot read the table directly", /permission denied/.test(String(r)), r);

  // ------------------------------------------------------------- reading
  let c = await get(S, C);
  await ok(
    "Campaign page: totals, the costs newest first, and the owner may record",
    Number(c.spend.committed) === 30000 &&
      Number(c.spend.actual) === 15000.5 &&
      c.spend.expenses.length === 3 &&
      c.spend.expenses[0].recorded_by &&
      c.can.record_spend === true,
    c.spend,
  );
  c = await get(G, C);
  await ok(
    "Management sees the spend but may not record it",
    c.spend && c.spend.expenses.length === 3 && c.can.record_spend === false,
    c.spend,
  );
  c = await get(S2, C);
  await ok(
    "Without budget access there is no spend at all",
    c.spend === null && c.budget_amount === null && c.can.record_spend === false,
    { spend: c.spend, can: c.can },
  );
  r = await as(S, `select id, spend_used from public.list_campaigns()`);
  await ok(
    "List: committed + actual for the 90% tag",
    Number(r.find((x) => x.id === C)?.spend_used) === 45000.5,
    r,
  );
  r = await as(S2, `select id, spend_used from public.list_campaigns()`);
  await ok(
    "List: no spend without budget access",
    r.find((x) => x.id === C)?.spend_used === null,
    r,
  );

  // ------------------------------------------------------------- marking paid
  r = await as(
    S,
    `select public.mark_campaign_expense_paid('${COMMITTED1}', ${j({ spent_on: "2027-03-10", amount: 29000 })})`,
  );
  await ok("A committed cost is marked as paid, with the amount paid", one(r) === true, r);
  c = await get(S, C);
  await ok(
    "It is now an actual cost: no double counting",
    Number(c.spend.committed) === 0 && Number(c.spend.actual) === 44000.5,
    c.spend,
  );
  r = await as(
    S,
    `select public.mark_campaign_expense_paid('${ACTUAL1}', ${j({ spent_on: "2027-03-10" })})`,
  );
  await ok("An actual cost can't be marked as paid", errCode(r, "22023"), r);
  r = await as(
    S,
    `select public.mark_campaign_expense_paid('${COMMITTED1}', ${j({ spent_on: "2027-03-11" })})`,
  );
  await ok("...nor the same cost twice", errCode(r, "22023"), r);

  // ------------------------------------------------------------- voiding
  r = await as(S, `select public.void_campaign_expense('${ACTUAL2}', '  ')`);
  await ok("Voiding needs a reason", errCode(r, "22023") && /reason/.test(r), r);
  r = await as(S2, `select public.void_campaign_expense('${ACTUAL2}', 'x')`);
  await ok("Someone who can't see the budget can't void", errCode(r, "P0002"), r);
  r = await as(S, `select public.void_campaign_expense('${ACTUAL2}', 'Entered twice')`);
  await ok("The owner voids a cost", one(r) === true, r);
  c = await get(S, C);
  const voided = c.spend.expenses.find((e) => e.id === ACTUAL2);
  await ok(
    "A voided cost stays listed, with who and why, and stops counting",
    Number(c.spend.actual) === 39000 &&
      voided?.voided_at &&
      voided.void_reason === "Entered twice" &&
      voided.voided_by === "Sam Specialist",
    c.spend,
  );
  r = await as(S, `select public.void_campaign_expense('${ACTUAL2}', 'Again')`);
  await ok("A voided cost can't be voided again", errCode(r, "22023"), r);

  r = await q(`select updated_at::text v from public.campaigns where id='${C}'`);
  await ok(
    "Costs don't change the campaign's version (an open Details form stays valid)",
    r[0].v === versionBefore,
    r,
  );

  // ------------------------------------------------------------- change history
  r = await as(
    A,
    `select action, summary, detail from public.list_audit_logs(p_event => 'campaigns', p_limit => 100)`,
  );
  const costRows = Array.isArray(r) ? r.filter((x) => x.action.startsWith("campaign.expense")) : [];
  await ok(
    "Cost events are in Change History with readable details",
    costRows.length === 5 &&
      costRows.some((x) => x.detail === "Actual cost, Advertising and promotions") &&
      costRows.some((x) => x.detail === "Committed cost, Events and exhibitions") &&
      costRows.some((x) => x.detail === "Marked as paid: Events and exhibitions") &&
      costRows.some((x) => x.detail === "Advertising and promotions. Reason: Entered twice") &&
      costRows.every((x) => /CMP-\d{4}-\d{3} Dell Roadshow$/.test(x.summary)),
    costRows,
  );
  r = await q(
    `select changes::text || coalesce(summary, '') t from public.audit_logs where action like 'campaign.expense%'`,
  );
  await ok(
    "No amounts or descriptions in the change history",
    r.length === 5 && r.every((x) => !/10000|30000|29000|5000|Facebook|Venue|Boosted/.test(x.t)),
    r,
  );

  // ------------------------------------------------------------- closing
  r = await as(
    S,
    `select public.close_campaign('${C}', ${j({ actual_spend: 1, actual_leads: 40, results: "40 leads", learnings: "Book venues early" })})`,
  );
  c = await get(S, C);
  await ok(
    "Closing takes the actual spend from the recorded actual costs",
    one(r) === true && c.status === "closed" && Number(c.review.actual_spend) === 39000,
    c.review,
  );
  r = await add(S, C, COST);
  await ok("A closed campaign takes no more costs", errCode(r, "22023"), r);
  r = await as(S, `select public.void_campaign_expense('${ACTUAL1}', 'late')`);
  await ok("...and its costs can't be voided", errCode(r, "22023"), r);
});
