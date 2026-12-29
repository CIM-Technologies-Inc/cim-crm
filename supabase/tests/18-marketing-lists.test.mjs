// Checks migrations 32 to 34: the Marketing Director changes the marketing lists (Brands, Campaign
// types, Channels, Industries, Link mediums, Reasons, Regions) and no other; the Manager and staff change none; values from
// forms, suggestions and review are gone; and Change History still names a list value or role
// that a data patch deleted, from its deleted entry.
import { test } from "node:test";

import { checker, createTestDb } from "./helpers.mjs";

test("Marketing lists for the Director", async (tt) => {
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
    where p.key = 'lists.update_marketing' order by r.key`);
  await ok(
    "Edit the marketing lists: the Marketing Director only",
    JSON.stringify(r.map((x) => x.key)) === '["marketing_director"]',
    r,
  );
  r = await q(`select
    (select count(*)::int from public.permissions where key = 'lists.review') review,
    (select count(*)::int from information_schema.tables where table_schema = 'public'
       and table_name in ('list_item_aliases', 'list_item_distinct_pairs')) tables,
    (select count(*)::int from information_schema.columns where table_schema = 'public'
       and table_name = 'list_items' and column_name in ('needs_review', 'merged_into')) cols,
    (select count(*)::int from pg_proc where proname in ('add_list_value', 'keep_list_value',
       'merge_list_value', 'mark_list_values_distinct', 'get_list_review', 'text_distance')) fns`);
  await ok(
    "Values from forms and review are gone: permission, tables, columns, functions",
    JSON.stringify(r[0]) === '{"review":0,"tables":0,"cols":0,"fns":0}',
    r,
  );

  // ------------------------------------------------------------- reading the lists
  r = await as(D, `select key from public.list_lists() order by key`);
  await ok(
    "Director: list_lists gives the seven marketing lists",
    Array.isArray(r) &&
      JSON.stringify(r.map((x) => x.key)) ===
        '["brands","campaign_types","channels","industries","link_mediums","reasons","regions"]',
    r,
  );
  r = await as(D, `select distinct list_key from public.list_items order by 1`);
  await ok(
    "Director: reads the items of the marketing lists only (RLS)",
    Array.isArray(r) &&
      JSON.stringify(r.map((x) => x.list_key)) ===
        '["brands","campaign_types","channels","industries","link_mediums","regions"]',
    r,
  );
  r = await as(A, `select count(*)::int n from public.list_lists()`);
  await ok("Administrator: every list", Array.isArray(r) && r[0].n > 5, r);
  for (const [who, sub] of [
    ["Manager", M],
    ["Specialist", S],
  ]) {
    r = await as(sub, `select * from public.list_lists()`);
    await ok(`${who}: no lists (42501)`, errCode(r, "42501"), r);
    r = await as(sub, `select count(*)::int n from public.list_items`);
    await ok(`${who}: reads no list items`, Array.isArray(r) && r[0].n === 0, r);
  }
  r = await as(S, `select * from public.list_campaign_options() limit 1`);
  await ok(
    "The form's choices are back to four columns",
    Array.isArray(r) && JSON.stringify(Object.keys(r[0])) === '["list_key","id","name","code"]',
    r,
  );

  // ------------------------------------------------------------- changing the lists
  r = await as(D, `select public.create_list_item('channels', 'Threads') id`);
  await ok("Director adds a channel", !isErr(r), r);
  const THREADS = one(r);
  r = await q(`select status from public.list_items where id = '${THREADS}'`);
  await ok("…straight onto the list, active", r[0]?.status === "active", r);
  r = await as(D, `select public.update_list_item('${THREADS}', 'Threads App')`);
  await ok("Director renames it", one(r) === true, r);
  r = await as(D, `select public.retire_list_item('${THREADS}')`);
  await ok("Director retires it", one(r) === true, r);
  r = await as(D, `select public.restore_list_item('${THREADS}')`);
  await ok("Director restores it", one(r) === true, r);
  r = await as(D, `select public.create_list_item('reasons', 'No budget') id`);
  await ok("Director adds a reason (migration 33)", !isErr(r), r);
  const NO_BUDGET = one(r);
  r = await as(D, `select public.retire_list_item('${NO_BUDGET}')`);
  await ok("Director retires a reason", one(r) === true, r);
  r = await as(D, `select count(*)::int n from public.list_items where list_key = 'reasons'`);
  await ok("Director reads the Reasons items (RLS)", Array.isArray(r) && r[0].n === 1, r);
  r = await as(M, `select public.create_list_item('reasons', 'Went with a competitor')`);
  await ok("Manager: not Reasons (42501)", errCode(r, "42501"), r);
  r = await as(D, `select public.create_list_item('expense_categories', 'Snacks')`);
  await ok("Director: not Expense categories (42501)", errCode(r, "42501"), r);
  r = await q(`select key, description from public.permissions
    where key in ('lists.update', 'lists.update_marketing') order by key`);
  await ok(
    "The two permissions say which lists they cover",
    r[0]?.description.includes("every list, including Currencies and Expense categories") &&
      r[1]?.description.includes("Industries, Link mediums, Reasons and Regions"),
    r,
  );
  r = await as(D, `select public.create_list_item('currencies', 'Euro', 'EUR')`);
  await ok("Director: not Currencies (42501)", errCode(r, "42501"), r);
  const PHP = (
    await q(`select id from public.list_items where list_key='currencies' and code='PHP'`)
  )[0].id;
  r = await as(D, `select public.retire_list_item('${PHP}')`);
  await ok("Director: can't retire a currency (42501)", errCode(r, "42501"), r);
  r = await as(M, `select public.create_list_item('brands', 'Nope')`);
  await ok("Manager: can't add values (42501)", errCode(r, "42501"), r);
  r = await as(S, `select public.create_list_item('brands', 'Nope')`);
  await ok("Specialist: can't add values (42501)", errCode(r, "42501"), r);
  r = await as(D, `select public.retire_list_item('00000000-0000-0000-0000-000000000000')`);
  await ok("Director: an unknown item is refused (42501)", errCode(r, "42501"), r);
  r = await as(A, `select public.retire_list_item('00000000-0000-0000-0000-000000000000')`);
  await ok("Administrator: an unknown item is not found (P0002)", errCode(r, "P0002"), r);

  // ------------------------------------------------------------- after a data patch deletes
  // The data patch writes the deleted entry, then deletes the row (as on the test project).
  const patch = (type, id, name, action) => `begin;
    select private.write_audit('system', null, '${action}', '${type}', '${id}',
      'Deleted by data patch', jsonb_build_object('name', jsonb_build_object('from', '${name}', 'to', null)),
      null, 'data-patch');
    ${type === "role" ? `delete from public.role_permissions where role_id = '${id}';` : ""}
    delete from public.${type === "role" ? "roles" : "list_items"} where id = '${id}';
  commit;`;
  r = await as(D, `select public.retire_list_item('${THREADS}')`);
  await db.exec(patch("list_item", THREADS, "Threads App", "list_item.deleted"));
  r = await as(
    A,
    `select action, detail, about_name from public.list_audit_logs(p_event => 'lists', p_about => 'threads', p_limit => 20)`,
  );
  await ok(
    "Change History: a value deleted by a data patch is still named, and found by name",
    Array.isArray(r) &&
      r.length === 6 &&
      r.every((x) => x.about_name === "Threads App") &&
      r[0].action === "list_item.deleted" &&
      r[0].detail === "Threads App",
    r,
  );
  const STAFF = (await q(`select id from public.roles where key = 'marketing_staff'`))[0].id;
  await db.exec(patch("role", STAFF, "Marketing Staff", "role.deleted"));
  r = await as(
    A,
    `select action, detail, about_name from public.list_audit_logs(p_event => 'roles', p_about => 'marketing staff', p_limit => 20)`,
  );
  await ok(
    "Change History: a role deleted by a data patch reads 'Marketing Staff'",
    Array.isArray(r) &&
      r.length >= 1 &&
      r[0].action === "role.deleted" &&
      r.every((x) => x.about_name === "Marketing Staff"),
    r,
  );
});
