// Checks duplicating campaigns and templates (migration 35): the campaigns.duplicate permission
// (Director and Manager); what a copy takes and leaves (dates, costs, results, links, timeline;
// budget only with budget access; retired list values left off and named); templates saved
// from a campaign without budget, renamed, retired and restored, with unique names; everyone
// who creates campaigns (Interns included) starting from an active template; get_campaign's
// can.duplicate; and the change-history entries.
import { test } from "node:test";

import { checker, createTestDb } from "./helpers.mjs";

test("Duplicate campaigns and templates", async (tt) => {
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
  const s = (v) => (v === null ? "null" : `'${String(v).replace(/'/g, "''")}'`);
  const item = async (list, name) =>
    (await q(`select id from public.list_items where list_key='${list}' and name='${name}'`))[0].id;
  const get = async (sub, id) => {
    const r = await as(sub, `select public.get_campaign('${id}') c`);
    return Array.isArray(r) ? r[0].c : r;
  };
  const version = async (id) =>
    (await q(`select updated_at::text v from public.campaigns where id='${id}'`))[0].v;
  const duplicate = (sub, id, name) =>
    as(sub, `select public.duplicate_campaign('${id}', ${s(name)}) r`);
  const saveTemplate = (sub, id, name, description = null) =>
    as(sub, `select public.save_campaign_as_template('${id}', ${s(name)}, ${s(description)}) r`);

  const U = (n) => `c7000000-0000-0000-0000-0000000000${n}`;
  const A = U("0a"); // Administrator
  const D = U("0d"); // Marketing Director
  const M = U("0e"); // Marketing Manager
  const S = U("05"); // Marketing Specialist: creates the campaign
  const S2 = U("06"); // Marketing Associate
  const I = U("07"); // Marketing Intern
  const G = U("08"); // Management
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

  // ------------------------------------------------------------- the permission
  let r = await q(`select r.key from public.role_permissions rp
    join public.roles r on r.id = rp.role_id join public.permissions p on p.id = rp.permission_id
    where p.key = 'campaigns.duplicate' order by r.key`);
  await ok(
    "campaigns.duplicate: the Marketing Director and Marketing Manager",
    JSON.stringify(r.map((x) => x.key)) === '["marketing_director","marketing_manager"]',
    r,
  );

  // ------------------------------------------------------------- a source campaign
  const WEB = await item("channels", "Website");
  const WEBINAR = await item("channels", "Webinar");
  const PHP = (
    await q(`select id from public.list_items where list_key='currencies' and code='PHP'`)
  )[0].id;
  const DELL = await item("brands", "Dell");
  const AEC = (await q(`select id from public.list_items where list_key='industries' limit 1`))[0]
    .id;
  const C = one(await as(S, `select public.create_campaign(${j({ name: "Dell Webinar" })})`));
  r = await as(
    S,
    `select public.update_campaign('${C}', ${j({
      brand_id: DELL,
      objective: "Leads for Dell servers",
      target_audience: "IT managers",
      start_date: "2026-10-01",
      end_date: "2099-12-31",
      channel_ids: [WEB, WEBINAR],
      industry_ids: [AEC],
      target_leads: 50,
      target_revenue: 2000000,
      budget_amount: 100000,
      currency_id: PHP,
    })}, '${await version(C)}')`,
  );
  await ok("Setup: a complete campaign", !isErr(r), r);
  await as(S, `select public.submit_campaign('${C}')`);
  await as(D, `select public.decide_campaign('${C}', true, null)`);
  await as(
    S,
    `select public.create_campaign_link('${C}', ${j({
      label: "Ad",
      channel_id: WEB,
      medium_id: await item("link_mediums", "Email"),
      destination: "https://example.com",
    })})`,
  );
  const SRC_CODE = (await q(`select code from public.campaigns where id='${C}'`))[0].code;

  // ------------------------------------------------------------- duplicating
  r = await duplicate(S, C, "Copy of Dell Webinar");
  await ok("A Specialist can't duplicate (42501)", errCode(r, "42501"), r);
  r = await duplicate(I, C, "Copy");
  await ok("Nor can an Intern (42501)", errCode(r, "42501"), r);
  r = await duplicate(G, C, "Copy");
  await ok("Nor Management (42501)", errCode(r, "42501"), r);
  r = await duplicate(M, C, "  ");
  await ok("A name is required", errCode(r, "22023") && /campaign name/.test(r), r);

  // Retire the Webinar channel: the copy leaves it off and says so.
  await as(A, `select public.retire_list_item('${WEBINAR}')`);
  r = await duplicate(M, C, "Dell Webinar 2027");
  await ok("The Manager duplicates an approved campaign", !isErr(r), r);
  const dup = one(r);
  await ok("...and is told the retired channel was left off", dup.dropped?.[0] === "Webinar", dup);
  let c = await get(M, dup.id);
  await ok(
    "The copy: a new draft, owned by the Manager, with brand, text, targets, budget and active channels",
    c.status === "draft" &&
      c.code !== SRC_CODE &&
      c.owner.id === M &&
      c.brand?.id === DELL &&
      c.objective === "Leads for Dell servers" &&
      c.target_leads === 50 &&
      Number(c.budget_amount) === 100000 &&
      c.currency?.code === "PHP" &&
      c.channels.length === 1 &&
      c.channels[0].id === WEB &&
      c.industries.length === 1,
    c,
  );
  await ok(
    "Not copied: dates, links, costs, results, and the timeline starts fresh",
    c.start_date === null &&
      c.end_date === null &&
      c.links.length === 0 &&
      c.spend.expenses.length === 0 &&
      c.results.entries === 0 &&
      c.history.length === 1,
    c,
  );
  await as(A, `select public.restore_list_item('${WEBINAR}')`);
  r = await duplicate(D, dup.id, "Copy of a draft");
  await ok("The Director duplicates a draft too", !isErr(r), r);
  c = await get(S, C);
  await ok("can.duplicate is off for a Specialist", c.can.duplicate === false, c.can);
  c = await get(M, C);
  await ok("...and on for the Manager", c.can.duplicate === true, c.can);

  // ------------------------------------------------------------- templates
  r = await saveTemplate(S, C, "Webinar");
  await ok("A Specialist can't save a template (42501)", errCode(r, "42501"), r);
  r = await saveTemplate(D, C, "Product webinar", "For any brand's webinar");
  await ok("The Director saves a campaign as a template", !isErr(r), r);
  const T1 = one(r).id;
  r = await q(`select t.*, (select count(*)::int from public.campaign_template_list_items l
    where l.template_id = t.id) items from public.campaign_templates t where id = '${T1}'`);
  await ok(
    "The template keeps brand, text, targets and tags, the source code, and no budget",
    r[0].brand_id === DELL &&
      r[0].target_leads === 50 &&
      r[0].items === 3 &&
      r[0].source_code === SRC_CODE &&
      !("budget_amount" in r[0]),
    r,
  );
  r = await saveTemplate(M, C, "product WEBINAR");
  await ok(
    "Template names are unique, case ignored (23505)",
    errCode(r, "23505") && /already exists/.test(r),
    r,
  );
  r = await as(I, `select name from public.list_campaign_templates()`);
  await ok(
    "An Intern sees the active templates",
    Array.isArray(r) && r.length === 1 && r[0].name === "Product webinar",
    r,
  );
  r = await as(A, `select * from public.list_campaign_templates()`);
  await ok("The Administrator (no campaigns.create) can't (42501)", errCode(r, "42501"), r);

  r = await as(
    I,
    `select public.create_campaign_from_template('${T1}', ${j({ name: "Intern webinar" })}) r`,
  );
  await ok("An Intern starts a campaign from the template", !isErr(r), r);
  c = await get(I, one(r).id);
  await ok(
    "...owned by the Intern, with the template's fields and no budget",
    c.owner.id === I &&
      c.brand?.id === DELL &&
      c.channels.length === 2 &&
      c.target_revenue === 2000000 &&
      c.budget_visible === false,
    c,
  );
  r = await as(
    M,
    `select public.create_campaign_from_template('${T1}', ${j({ name: "For Sam", owner_id: S })}) r`,
  );
  await ok("The Manager can choose the owner", !isErr(r), r);
  c = await get(S, one(r).id);
  await ok("...the Specialist owns it", c.owner.id === S, c.owner);
  r = await as(
    S,
    `select public.create_campaign_from_template('${T1}', ${j({ name: "Mine", owner_id: M })}) r`,
  );
  await ok("A Specialist can't choose another owner", isErr(r), r);

  r = await as(
    D,
    `select public.update_campaign_template('${T1}', 'Product webinar (standard)', 'Use for webinars')`,
  );
  await ok("The Director renames it", one(r) === true, r);
  r = await as(
    D,
    `select public.update_campaign_template('${T1}', 'Product webinar (standard)', 'Use for webinars')`,
  );
  await ok("Saving the same again changes nothing", one(r) === false, r);
  r = await as(S, `select public.update_campaign_template('${T1}', 'Mine', null)`);
  await ok("A Specialist can't rename it (42501)", errCode(r, "42501"), r);
  r = await as(M, `select public.set_campaign_template_retired('${T1}', true)`);
  await ok("The Manager retires it", one(r) === true, r);
  r = await as(I, `select count(*)::int n from public.list_campaign_templates()`);
  await ok("Retired templates are hidden from New campaign", r[0].n === 0, r);
  r = await as(M, `select status from public.list_campaign_templates(true)`);
  await ok("...but listed for template keepers", r[0]?.status === "retired", r);
  r = await as(
    S,
    `select public.create_campaign_from_template('${T1}', ${j({ name: "Too late" })})`,
  );
  await ok("A retired template can't be used (P0002)", errCode(r, "P0002"), r);
  r = await saveTemplate(D, C, "product webinar (STANDARD)");
  await ok(
    "A retired template's name is still taken: restore it",
    errCode(r, "23505") && /Restore it/.test(r),
    r,
  );
  r = await as(D, `select public.set_campaign_template_retired('${T1}', false)`);
  await ok("The Director restores it", one(r) === true, r);

  // ------------------------------------------------------------- history and access
  r = await as(
    A,
    `select action, detail, about_name from public.list_audit_logs(p_event => 'campaigns', p_limit => 100)`,
  );
  await ok(
    "Change History: duplicated and from-template campaigns say so",
    Array.isArray(r) &&
      r.some(
        (x) => x.action === "campaign.created" && x.detail.endsWith(`duplicated from ${SRC_CODE}`),
      ) &&
      r.some(
        (x) =>
          x.action === "campaign.created" && x.detail.endsWith("from the template Product webinar"),
      ),
    r,
  );
  await ok(
    "Template entries are under Campaigns, named after the template",
    r.some(
      (x) =>
        x.action === "campaign.template_created" &&
        x.detail === `Product webinar, saved from ${SRC_CODE}` &&
        x.about_name === "Product webinar (standard)",
    ) &&
      r.some((x) => x.action === "campaign.template_updated") &&
      r.some((x) => x.action === "campaign.template_retired") &&
      r.some((x) => x.action === "campaign.template_restored"),
    r.filter((x) => x.action.startsWith("campaign.template")),
  );
  r = await as(A, `select count(*)::int n from public.list_audit_logs(p_about => 'standard')`);
  await ok("A template is found by name", r[0]?.n === 4, r);
  r = await as(M, `select * from public.campaign_templates`);
  await ok("Clients cannot read the table directly", /permission denied/.test(String(r)), r);
});
