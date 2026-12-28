// Checks values typed in from a form and the duplicate review (migration 30): who may add
// values and to which lists; the same name or a known other name is used instead of added;
// similar values are offered first; review (keep, merge, not the same) by people with
// lists.review; merging moves campaigns and channel results, retires the value and keeps its
// name as an other name; and the change-history entries.
import { test } from "node:test";

import { checker, createTestDb } from "./helpers.mjs";

test("List values from forms, and duplicate review", async (tt) => {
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
  const s = (t) => `'${t.replace(/'/g, "''")}'`;
  const item = async (list, name) =>
    (await q(`select id from public.list_items where list_key='${list}' and name='${name}'`))[0]
      ?.id;
  const add = async (sub, list, name, force = false) =>
    one(await as(sub, `select public.add_list_value('${list}', ${s(name)}, ${force}) r`));
  const review = async (sub, list) =>
    one(await as(sub, `select public.get_list_review('${list}') r`));
  const version = async (id) =>
    (await q(`select updated_at::text v from public.campaigns where id='${id}'`))[0].v;

  const U = (n) => `c5000000-0000-0000-0000-0000000000${n}`;
  const A = U("0a"); // Administrator
  const D = U("0d"); // Marketing Director
  const M = U("0e"); // Marketing Manager
  const S = U("05"); // Marketing Specialist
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
    where p.key = 'lists.review' order by r.key`);
  await ok(
    "Review list values: Administrator, Marketing Director, Marketing Manager",
    r.map((x) => x.key).join(",") === "administrator,marketing_director,marketing_manager",
    r,
  );

  // ------------------------------------------------------------- adding from a form
  r = await add(S, "brands", "  Acme   Corp ");
  const ACME = r?.id;
  await ok(
    "A campaign creator adds a new brand; spaces are tidied",
    r?.result === "added" && r.name === "Acme Corp",
    r,
  );
  r = await q(`select needs_review, created_by from public.list_items where id='${ACME}'`);
  await ok("...marked as needing review", r[0]?.needs_review === true && r[0].created_by === S, r);
  r = await add(I, "brands", "acme corp");
  await ok(
    "The same name in other capitals is used, not added again",
    r?.result === "exists" && r.id === ACME,
    r,
  );
  r = await add(S, "brands", "ACME-Corp");
  await ok(
    "Punctuation only: offered as the same value first",
    r?.result === "similar" && r.matches[0].id === ACME && r.matches[0].reason === "same",
    r,
  );
  r = await add(S, "channels", "Websites");
  await ok(
    "Plural of a value: offered first",
    r?.result === "similar" && r.matches.some((m) => m.name === "Website" && m.reason === "plural"),
    r,
  );
  r = await add(S, "channels", "Websit");
  await ok(
    "A small typo: offered first",
    r?.result === "similar" &&
      r.matches.some((m) => m.name === "Website" && m.reason === "spelling"),
    r,
  );
  r = await add(S, "channels", "Website Ads");
  await ok(
    "One name containing the other: offered first",
    r?.result === "similar" &&
      r.matches.some((m) => m.name === "Website" && m.reason === "contains"),
    r,
  );
  r = await add(S, "channels", "Websit", true);
  const WEBSIT = r?.id;
  await ok("Adding anyway, after seeing the similar ones", r?.result === "added", r);
  r = await add(S, "channels", "Website Ads", true);
  const WEBADS = r?.id;
  await ok("...again for another value", r?.result === "added", r);
  r = await add(I, "regions", "Mindanao Region", true);
  await ok("An Intern can add values too (campaigns.create)", r?.result === "added", r);

  r = await as(S, `select public.add_list_value('currencies', 'Yen')`);
  await ok("Currencies stay fixed", errCode(r, "22023"), r);
  r = await as(S, `select public.add_list_value('expense_categories', 'Snacks')`);
  await ok("Expense categories stay fixed (Finance to confirm)", errCode(r, "22023"), r);
  r = await as(G, `select public.add_list_value('brands', 'Nope')`);
  await ok("Management (no campaign editing) can't add values", errCode(r, "42501"), r);
  r = await as(A, `select public.add_list_value('brands', 'Nope')`);
  await ok("Nor can the Administrator (no campaign access)", errCode(r, "42501"), r);
  r = await as(S, `select public.add_list_value('brands', '   ')`);
  await ok("An empty name is refused", errCode(r, "22023"), r);
  r = await as(S, `select public.add_list_value('nope', 'x')`);
  await ok("An unknown list is not found", errCode(r, "P0002"), r);

  r = await as(
    S,
    `select name, aliases, needs_review from public.list_campaign_options()
                    where list_key = 'brands' and name = 'Acme Corp'`,
  );
  await ok(
    "Everyone can pick a value before it is reviewed; the form knows it waits",
    Array.isArray(r) && r[0]?.needs_review === true,
    r,
  );

  // ------------------------------------------------------------- a campaign that uses them
  const PHP = (
    await q(`select id from public.list_items where list_key='currencies' and code='PHP'`)
  )[0].id;
  const DELL = await item("brands", "Dell");
  const WEBSITE = await item("channels", "Website");
  r = await add(S, "brands", "Dell Tech", true);
  const DELLTECH = r?.id;
  const C = one(await as(S, `select public.create_campaign(${j({ name: "Merge test" })})`));
  r = await as(
    S,
    `select public.update_campaign('${C}', ${j({
      brand_id: DELLTECH,
      objective: "Leads",
      target_audience: "IT managers",
      start_date: "2026-10-01",
      end_date: "2026-12-31",
      channel_ids: [WEBSIT, WEBSITE],
      budget_amount: 1000,
      currency_id: PHP,
      target_leads: 5,
      target_mqls: 4,
      target_sqls: 3,
      target_won_deals: 1,
      target_revenue: 1000,
    })}, '${await version(C)}')`,
  );
  await ok("Setup: a campaign uses the new brand and channel", !isErr(r), r);
  await as(S, `select public.submit_campaign('${C}')`);
  r = await as(D, `select public.decide_campaign('${C}', true, null)`);
  await ok("Setup: approved", !isErr(r), r);
  for (const [ch, month, figures] of [
    [WEBSIT, "2026-10", { reach: 100, clicks: 10 }],
    [WEBSIT, "2026-11", { reach: 50 }],
    [WEBSITE, "2026-10", { reach: 200, impressions: 900 }],
  ]) {
    r = await as(
      S,
      `select public.save_campaign_results('${C}', ${j({ channel_id: ch, month, ...figures })})`,
    );
  }
  await ok("Setup: results on both channels", !isErr(r), r);

  // ------------------------------------------------------------- review
  r = await review(D, "brands");
  await ok(
    "The Director sees the brands waiting for review, who added them and where they're used",
    r?.mergeable === true &&
      r.pending.some((p) => p.name === "Acme Corp" && p.added_by === "Sam Specialist") &&
      r.pending.some(
        (p) => p.name === "Dell Tech" && p.campaign_count === 1 && p.campaigns.length === 1,
      ),
    r,
  );
  r = await review(M, "channels");
  await ok(
    "The Manager sees possible duplicates",
    r?.duplicates.some(
      (d) =>
        [d.a.name, d.b.name].sort().join("|") === "Website|Website Ads" && d.reason === "contains",
    ),
    r?.duplicates,
  );
  r = await as(S, `select public.get_list_review('brands')`);
  await ok("Others can't review", errCode(r, "42501"), r);
  r = await review(A, "brands");
  await ok("The Administrator can review (lists.update)", r?.pending?.length >= 2, r);

  r = await as(M, `select public.mark_list_values_distinct('${WEBSITE}', '${WEBADS}')`);
  await ok("Two values marked as not the same", one(r) === true, r);
  r = await review(M, "channels");
  await ok(
    "...are no longer flagged",
    !r.duplicates.some(
      (d) => [d.a.id, d.b.id].includes(WEBADS) && [d.a.id, d.b.id].includes(WEBSITE),
    ),
    r.duplicates,
  );

  r = await as(D, `select public.keep_list_value('${ACME}')`);
  await ok("Keep: the value stays as it is", one(r) === true, r);
  r = await as(D, `select public.keep_list_value('${ACME}')`);
  await ok("...once", one(r) === false, r);
  r = await as(S, `select public.keep_list_value('${WEBADS}')`);
  await ok("Others can't keep values", errCode(r, "42501"), r);

  // ------------------------------------------------------------- merging
  r = await as(S, `select public.merge_list_value('${WEBSIT}', '${WEBSITE}')`);
  await ok("Others can't merge", errCode(r, "42501"), r);
  r = await as(D, `select public.merge_list_value('${WEBSIT}', '${DELL}')`);
  await ok("Values of different lists can't be merged", errCode(r, "22023"), r);
  r = await as(D, `select public.merge_list_value('${WEBSIT}', '${WEBSIT}')`);
  await ok("A value can't be merged into itself", errCode(r, "22023"), r);
  const USD = (
    await q(`select id from public.list_items where list_key='currencies' and code='USD'`)
  )[0].id;
  r = await as(D, `select public.merge_list_value('${USD}', '${PHP}')`);
  await ok("Currencies can't be merged", errCode(r, "22023"), r);

  r = await as(D, `select public.merge_list_value('${WEBSIT}', '${WEBSITE}') r`);
  await ok(
    "Merge a channel: one campaign and two channel results move",
    one(r)?.campaigns === 1 && one(r)?.results === 2,
    r,
  );
  r = await q(
    `select item_id from public.campaign_list_items where campaign_id='${C}' and list_key='channels'`,
  );
  await ok("The campaign keeps one Website tag", r.length === 1 && r[0].item_id === WEBSITE, r);
  r = await q(`select to_char(month,'YYYY-MM') m, reach, impressions, clicks
                 from public.campaign_channel_results where campaign_id='${C}' order by month`);
  await ok(
    "A month both had is added together; the other month moves",
    r.length === 2 &&
      r[0].m === "2026-10" &&
      r[0].reach === 300 &&
      r[0].impressions === 900 &&
      r[0].clicks === 10 &&
      r[1].m === "2026-11" &&
      r[1].reach === 50,
    r,
  );
  r = await q(
    `select status, merged_into, needs_review from public.list_items where id='${WEBSIT}'`,
  );
  await ok(
    "The merged value is retired and points to the kept one",
    r[0].status === "retired" && r[0].merged_into === WEBSITE && r[0].needs_review === false,
    r,
  );
  r = await add(I, "channels", "websit");
  await ok(
    "Typing the merged name again finds the kept value",
    r?.result === "other_name" && r.id === WEBSITE,
    r,
  );
  r = await add(I, "channels", "WEBSIT!");
  await ok(
    "...also with other capitals or punctuation",
    r?.result === "other_name" && r.id === WEBSITE,
    r,
  );
  r = await as(S, `select aliases from public.list_campaign_options() where id='${WEBSITE}'`);
  await ok(
    "The form gets the other names, so typing finds the value",
    Array.isArray(r) && r[0].aliases.includes("Websit"),
    r,
  );
  r = await as(D, `select public.merge_list_value('${WEBSIT}', '${WEBSITE}')`);
  await ok("A merged value can't be merged again", errCode(r, "22023"), r);

  r = await as(M, `select public.merge_list_value('${DELLTECH}', '${DELL}') r`);
  await ok("Merge a brand", one(r)?.campaigns === 1, r);
  r = await q(`select brand_id from public.campaigns where id='${C}'`);
  await ok("The campaign's brand is now Dell", r[0].brand_id === DELL, r);

  await db.exec(
    `update public.list_items set status='retired', retired_at=now() where id='${WEBADS}'`,
  );
  r = await as(S, `select public.add_list_value('channels', 'website ads')`);
  await ok(
    "A retired value (not merged) is not added again: ask a reviewer",
    errCode(r, "22023") && /was retired/.test(r),
    r,
  );
  r = await as(D, `select public.merge_list_value('${ACME}', '${WEBADS}')`);
  await ok("Can't merge into a retired value", errCode(r, "22023"), r);

  // ------------------------------------------------------------- reading the lists
  r = await as(D, `select key from public.list_lists()`);
  await ok("Reviewers read the lists", Array.isArray(r) && r.length >= 7, r);
  r = await as(D, `select count(*)::int n from public.list_items`);
  await ok("...and their values", r[0]?.n > 0, r);
  r = await as(S, `select count(*)::int n from public.list_items`);
  await ok("Others still can't read the lists table", r[0]?.n === 0, r);
  r = await as(S, `select public.list_lists()`);
  await ok("...nor the lists", errCode(r, "42501"), r);

  // ------------------------------------------------------------- change history
  r = await as(
    A,
    `select action, detail from public.list_audit_logs(p_event => 'lists', p_limit => 100)`,
  );
  const rows = Array.isArray(r) ? r : [];
  await ok(
    "Change History: added from a form, kept, merged, not the same",
    rows.some(
      (x) =>
        x.action === "list_item.created" &&
        x.detail === "Acme Corp, added from a form, needs review",
    ) &&
      rows.some((x) => x.action === "list_item.kept" && x.detail === "Acme Corp") &&
      rows.some(
        (x) =>
          x.action === "list_item.merged" &&
          x.detail === "Websit merged into Website; 1 campaign moved, 2 channel results moved",
      ) &&
      rows.some(
        (x) =>
          x.action === "list_item.merged" &&
          x.detail === "Dell Tech merged into Dell; 1 campaign moved",
      ) &&
      rows.some(
        (x) =>
          x.action === "list_item.marked_distinct" && / and .* are not the same$/.test(x.detail),
      ),
    rows,
  );
});
