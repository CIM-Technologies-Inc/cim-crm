// Checks channel results (migration 29): saving one channel's figures for one month,
// updating and removing them; the channel, month and figure checks; who may enter results
// (campaign editors, and creators on their own campaigns, interns included; not the
// Administrator or Management); only while a campaign is approved; the totals and rates
// worked out by the database (money-based ones only with budget access, lead-based ones only
// when closed); change-history entries; and that clients cannot read the table directly.
import { test } from "node:test";

import { checker, createTestDb } from "./helpers.mjs";

test("Campaign channel results", async (tt) => {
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
  const save = (sub, id, fields) =>
    as(sub, `select public.save_campaign_results('${id}', ${j(fields)})`);
  const version = async (id) =>
    (await q(`select updated_at::text v from public.campaigns where id='${id}'`))[0].v;

  const U = (n) => `c4000000-0000-0000-0000-0000000000${n}`;
  const A = U("0a"); // Administrator
  const D = U("0d"); // Marketing Director
  const M = U("0e"); // Marketing Manager
  const S = U("05"); // Marketing Specialist: creates and owns the campaign
  const S2 = U("06"); // Marketing Associate: sees the campaign, can't enter its results
  const I = U("07"); // Marketing Intern: does not see it; has a campaign of their own
  const G = U("08"); // Management: sees everything, changes nothing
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

  const WEB = await item("channels", "Website");
  const WEBINAR = await item("channels", "Webinar");
  const TIKTOK = await item("channels", "TikTok");
  const PHP = (
    await q(`select id from public.list_items where list_key='currencies' and code='PHP'`)
  )[0].id;
  const ADS = await item("expense_categories", "Advertising and promotions");
  const COMPLETE = {
    brand_id: await item("brands", "Dell"),
    objective: "Leads for Dell servers",
    target_audience: "IT managers",
    start_date: "2026-10-01",
    end_date: "2099-12-31",
    channel_ids: [WEB, WEBINAR],
    target_leads: 50,
    target_mqls: 20,
    target_sqls: 10,
    target_won_deals: 2,
    target_revenue: 2000000,
  };

  // ------------------------------------------------------------- a campaign, then approved
  const C = one(await as(S, `select public.create_campaign(${j({ name: "Dell Webinar" })})`));
  let r = await as(
    S,
    `select public.update_campaign('${C}', ${j({ ...COMPLETE, budget_amount: 100000, currency_id: PHP })}, '${await version(C)}')`,
  );
  await ok("Setup: campaign completed", !isErr(r), r);
  const OCT = { channel_id: WEB, month: "2026-10", reach: 1000, impressions: 4000, clicks: 80 };
  r = await save(S, C, OCT);
  await ok(
    "A draft takes no results",
    errCode(r, "22023") && /only while a campaign is approved/.test(r),
    r,
  );
  await as(S, `select public.submit_campaign('${C}')`);
  r = await as(D, `select public.decide_campaign('${C}', true, null)`);
  await ok("Setup: the Director approves it", !isErr(r), r);
  const versionBefore = await version(C);

  // ------------------------------------------------------------- saving
  r = await save(S, C, OCT);
  const ROW1 = one(r);
  await ok("The owner saves a channel's figures for a month", !isErr(r) && ROW1, r);
  r = await save(S, C, { ...OCT, engagements: 50 });
  await ok("Saving the same channel and month again updates that row", one(r) === ROW1, r);
  r = await q(`select count(*)::int n, max(engagements) e from public.campaign_channel_results`);
  await ok("...so there is still one row", r[0].n === 1 && r[0].e === 50, r);
  r = await save(M, C, { channel_id: WEBINAR, month: "2026-11", registrations: 120, reach: 500 });
  await ok("The Manager (edits any campaign) saves results", !isErr(r), r);
  r = await save(S, C, { channel_id: WEB, month: "2026-11", impressions: 6000, clicks: 120 });
  await ok("A figure the platform doesn't give can be left out", !isErr(r), r);

  // ------------------------------------------------------------- checks
  r = await save(S, C, { month: "2026-10", reach: 1 });
  await ok("A channel is required", errCode(r, "22023") && /Choose a channel/.test(r), r);
  r = await save(S, C, { channel_id: WEB, reach: 1 });
  await ok("A month is required", errCode(r, "22023") && /Choose a month/.test(r), r);
  r = await save(S, C, { channel_id: WEB, month: "2026-13", reach: 1 });
  await ok("An invalid month is refused", errCode(r, "22023") && /Invalid month/.test(r), r);
  r = await save(S, C, { channel_id: TIKTOK, month: "2026-10", reach: 1 });
  await ok(
    "The channel must be one of the campaign's channels",
    errCode(r, "22023") && /campaign's channels/.test(r),
    r,
  );
  r = await save(S, C, { channel_id: WEB, month: "2026-09", reach: 1 });
  await ok(
    "A month before the campaign starts is refused",
    errCode(r, "22023") && /within the campaign's dates/.test(r),
    r,
  );
  r = await save(S, C, { channel_id: WEB, month: "2099-12", reach: 1 });
  await ok(
    "A month that hasn't started is refused",
    errCode(r, "22023") && /hasn't started/.test(r),
    r,
  );
  r = await save(S, C, { channel_id: WEB, month: "2026-10", reach: -1 });
  await ok("A negative figure is refused", errCode(r, "22023"), r);
  r = await save(S, C, { channel_id: WEB, month: "2026-10", reach: 1.5 });
  await ok("A figure must be a whole number", errCode(r, "22023"), r);
  r = await save(S, C, { channel_id: WEB, month: "2026-10", reach: 5000, impressions: 4000 });
  await ok(
    "Reach can't be more than impressions",
    errCode(r, "22023") && /Reach \(unique people\)/.test(r),
    r,
  );
  r = await save(S, C, { channel_id: WEBINAR, month: "2026-10" });
  await ok("Saving nothing where there is nothing does nothing", one(r) === null, r);

  // ------------------------------------------------------------- who
  r = await save(S2, C, OCT);
  await ok("An Associate who didn't create it can't enter results", errCode(r, "42501"), r);
  r = await save(G, C, OCT);
  await ok("Management can't enter results", errCode(r, "42501"), r);
  r = await save(A, C, OCT);
  await ok("The Administrator has no campaign access: not even found", errCode(r, "P0002"), r);
  r = await save(I, C, OCT);
  await ok("Someone who can't see the campaign gets not found", errCode(r, "P0002"), r);
  r = await as(S, `select * from public.campaign_channel_results`);
  await ok("Clients cannot read the table directly", /permission denied/.test(String(r)), r);

  // ------------------------------------------------------------- reading and rates
  r = await as(
    S,
    `select public.add_campaign_expense('${C}', ${j({ category_id: ADS, kind: "actual", amount: 10000, spent_on: "2026-10-05", description: "Ads" })})`,
  );
  await ok("Setup: an actual cost of 10,000", !isErr(r), r);
  let c = await get(S, C);
  let t = c.results?.totals;
  await ok(
    "Totals: the figures added up",
    c.results.entries === 3 &&
      c.results.months === 2 &&
      t.reach === 1500 &&
      t.impressions === 10000 &&
      t.clicks === 200 &&
      t.engagements === 50 &&
      t.registrations === 120,
    c.results,
  );
  await ok(
    "Engagement rate = engagements ÷ reach, only where both are given (50 ÷ 1,000)",
    Number(t.engagement_rate) === 5,
    t,
  );
  await ok(
    "Click-through rate = clicks ÷ impressions (200 ÷ 10,000)",
    Number(t.click_through_rate) === 2,
    t,
  );
  await ok(
    "Cost per click = actual spend ÷ clicks (10,000 ÷ 200)",
    Number(t.cost_per_click) === 50,
    t,
  );
  await ok(
    "Lead-based rates wait for the close",
    t.cost_per_lead === null && t.registration_to_lead_rate === null,
    t,
  );
  await ok(
    "Rows newest month first, with their own rates and who saved them",
    c.results.rows.length === 3 &&
      c.results.rows[0].month === "2026-11" &&
      c.results.rows[2].month === "2026-10" &&
      Number(c.results.rows[2].engagement_rate) === 5 &&
      Number(c.results.rows[2].click_through_rate) === 2 &&
      c.results.rows[2].updated_by === "Sam Specialist" &&
      c.can.record_results === true,
    c.results.rows,
  );
  await ok(
    "Totals by channel",
    c.results.by_channel.length === 2 &&
      c.results.by_channel.find((x) => x.channel === "Website")?.clicks === 200 &&
      c.results.by_channel.find((x) => x.channel === "Webinar")?.registrations === 120,
    c.results.by_channel,
  );
  c = await get(S2, C);
  await ok(
    "Anyone who sees the campaign sees its results, but no cost per click without budget access",
    c.results.totals.reach === 1500 &&
      c.results.totals.cost_per_click === null &&
      c.can.record_results === false,
    { results: c.results.totals, can: c.can },
  );
  c = await get(G, C);
  await ok(
    "Management sees results with cost per click, and may not enter them",
    Number(c.results.totals.cost_per_click) === 50 && c.can.record_results === false,
    c.results.totals,
  );

  // ------------------------------------------------------------- removing
  r = await save(S, C, { channel_id: WEB, month: "2026-11" });
  await ok("Saving a channel and month with every figure empty removes it", one(r) === null, r);
  c = await get(S, C);
  await ok(
    "...and the totals follow",
    c.results.entries === 2 && c.results.totals.clicks === 80,
    c.results,
  );
  await ok(
    "Results don't change the campaign's version (an open Details form stays valid)",
    (await version(C)) === versionBefore,
  );

  // ------------------------------------------------------------- change history
  r = await as(
    A,
    `select action, summary, detail from public.list_audit_logs(p_event => 'campaigns', p_limit => 100)`,
  );
  const rows = Array.isArray(r) ? r.filter((x) => x.action.startsWith("campaign.results")) : [];
  await ok(
    "Results events are in Change History with readable details",
    rows.length === 5 &&
      rows.some(
        (x) =>
          x.action === "campaign.results_saved" &&
          x.detail ===
            "Website, Oct 2026: reach none → 1,000; impressions none → 4,000; clicks none → 80",
      ) &&
      rows.some((x) => x.detail === "Website, Oct 2026: engagements none → 50") &&
      rows.some(
        (x) =>
          x.action === "campaign.results_removed" &&
          x.detail === "Website, Nov 2026: impressions 6,000 → none; clicks 120 → none",
      ) &&
      rows.every((x) => /CMP-\d{4}-\d{3} Dell Webinar$/.test(x.summary)),
    rows,
  );
  r = await save(S, C, { ...OCT, engagements: 50 });
  r = await q(
    `select count(*)::int n from public.audit_logs where action like 'campaign.results%'`,
  );
  await ok("Saving the same figures again writes no entry", r[0].n === 5, r);

  // ------------------------------------------------------------- an Intern's own campaign
  const CI = one(await as(I, `select public.create_campaign(${j({ name: "Intern webinar" })})`));
  r = await as(I, `select public.update_campaign('${CI}', ${j(COMPLETE)}, '${await version(CI)}')`);
  await as(I, `select public.submit_campaign('${CI}')`);
  await as(
    D,
    `select public.update_campaign('${CI}', ${j({ budget_amount: 8000, currency_id: PHP })}, '${await version(CI)}')`,
  );
  r = await as(D, `select public.decide_campaign('${CI}', true, null)`);
  await ok("Setup: the Intern's campaign is approved", !isErr(r), r);
  r = await save(I, CI, { channel_id: WEBINAR, month: "2026-10", registrations: 40 });
  await ok("An Intern enters results on their own campaign", !isErr(r), r);
  c = await get(I, CI);
  await ok(
    "...and sees them, without cost per click",
    c.results.totals.registrations === 40 &&
      c.results.totals.cost_per_click === null &&
      c.can.record_results === true,
    c.results.totals,
  );

  // ------------------------------------------------------------- closing
  r = await as(
    S,
    `select public.close_campaign('${C}', ${j({ actual_leads: 30, results: "30 leads", learnings: "Webinars work" })})`,
  );
  await ok("Setup: closed with 30 actual leads", one(r) === true, r);
  c = await get(S, C);
  t = c.results.totals;
  await ok(
    "Closed: cost per lead = actual spend ÷ actual leads (10,000 ÷ 30)",
    Number(t.cost_per_lead) === 333.33,
    t,
  );
  await ok(
    "Closed: registration-to-lead rate = actual leads ÷ registrations (30 ÷ 120)",
    Number(t.registration_to_lead_rate) === 25,
    t,
  );
  c = await get(S2, C);
  await ok(
    "No cost per lead without budget access",
    c.results.totals.cost_per_lead === null &&
      Number(c.results.totals.registration_to_lead_rate) === 25,
    c.results.totals,
  );
  r = await save(S, C, OCT);
  await ok("A closed campaign takes no more results", errCode(r, "22023"), r);
  c = await get(S, C);
  await ok("...and doesn't offer them", c.can.record_results === false, c.can);
});
