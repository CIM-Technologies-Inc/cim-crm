// Checks Settings & Lists (migration 19): the seeded settings, lists and permissions, who can
// read and change them, the checks on values and names, the version history and restore,
// retire and restore of list items, the change history entries, and that the temporary
// password expiry and idle sign-out now come from the settings.
import { test } from "node:test";
import { isDeepStrictEqual as same } from "node:util";

import { checker, createTestDb } from "./helpers.mjs";

const NEW_TABLES = ["settings", "setting_versions", "lists", "list_items"];

test("Settings & Lists", async (tt) => {
  // Before migration 22 loads the list values, so the lists start empty as migration 19 left them.
  const { db } = await createTestDb({ until: "20261221090021" });
  const ok = checker(tt);

  const q = async (sql) => (await db.query(sql)).rows;
  const createUser = (id, email, o) => `begin;
    insert into auth.users (id,email,encrypted_password,raw_app_meta_data)
      values ('${id}','${email}','hash-temp','{"provider":"email","providers":["email"]}');
    update auth.users set raw_app_meta_data = raw_app_meta_data || jsonb_build_object('crm_provisioning', '${JSON.stringify(o)}'::jsonb) where id='${id}';
    update auth.users set email_confirmed_at = now() where id='${id}';
  commit;`;
  // Run SQL as a database role, signed in as `sub` (or nobody); returns rows or "ERR <code> message".
  async function as(roleName, sub, sql) {
    const claims = JSON.stringify(sub ? { sub } : {});
    try {
      await db.exec(
        `set role ${roleName}; select set_config('request.jwt.claim.sub','${sub ?? ""}',false); select set_config('request.jwt.claims','${claims}',false);`,
      );
      return (await db.query(sql)).rows;
    } catch (e) {
      return `ERR ${e.code} ${e.message}`;
    } finally {
      await db.exec(
        `reset role; select set_config('request.jwt.claim.sub','',false); select set_config('request.jwt.claims','',false);`,
      );
    }
  }
  const isErr = (r) => typeof r === "string";
  const errCode = (r, code) => typeof r === "string" && r.startsWith(`ERR ${code} `);
  const denied = (r) => typeof r === "string" && /permission denied/.test(r);
  const one = (r) => (Array.isArray(r) ? Object.values(r[0])[0] : r);
  const str = (v) => (typeof v === "string" ? v : JSON.stringify(v));
  const sqlText = (s) => (s === null ? "null" : `'${s.replace(/'/g, "''")}'`);

  const A = "e0000000-0000-0000-0000-00000000000a"; // Administrator, own password
  const B = "e0000000-0000-0000-0000-00000000000b"; // Marketing Specialist, own password
  const C = "e0000000-0000-0000-0000-00000000000c"; // Marketing Specialist, temporary password
  await db.exec(
    createUser(A, "admin@example.test", { display_name: "Ana Admin", role_key: "administrator" }),
  );
  await db.exec(`update auth.users set encrypted_password='own-a' where id='${A}'`);
  await db.exec(
    createUser(B, "bea@example.test", {
      actor_id: A,
      display_name: "Bea Staff",
      role_key: "marketing_specialist",
    }),
  );
  await db.exec(`update auth.users set encrypted_password='own-b' where id='${B}'`);
  await db.exec(
    createUser(C, "carl@example.test", {
      actor_id: A,
      display_name: "Carl Staff",
      role_key: "marketing_specialist",
    }),
  );

  const settingId = async (key) =>
    (await q(`select id from public.settings where key='${key}'`))[0].id;
  const IDLE = await settingId("session.idle_timeout_hours");
  const TEMP = await settingId("auth.temporary_password_lifetime_hours");
  const auditCount = async () => (await q(`select count(*)::int n from public.audit_logs`))[0].n;

  // ---------------------------------------------------------------- seed
  let rows = await q(
    `select key, value, unit, min_value::int mn, max_value::int mx from public.settings order by sort_order`,
  );
  await ok(
    "Seed: Idle sign-out 8 hours (1-24) and Temporary password expiry 24 hours (1-72)",
    str(rows) ===
      str([
        { key: "session.idle_timeout_hours", value: 8, unit: "hours", mn: 1, mx: 24 },
        { key: "auth.temporary_password_lifetime_hours", value: 24, unit: "hours", mn: 1, mx: 72 },
      ]),
    rows,
  );
  rows = await q(
    `select count(*)::int n from public.setting_versions where change_kind='initial' and changed_by is null`,
  );
  await ok("Seed: each setting has its initial version", rows[0].n === 2, rows);
  rows = await q(`select string_agg(key, ',' order by sort_order) k from public.lists`);
  await ok(
    "Seed: the six lists",
    rows[0].k === "brands,channels,industries,reasons,campaign_types,currencies",
    rows,
  );
  rows = await q(`select count(*)::int n from public.list_items`);
  await ok("Seed: lists start empty", rows[0].n === 0, rows);
  rows = await as(
    "authenticated",
    A,
    `select string_agg(k, ',' order by k) k from public.my_permissions() k`,
  );
  await ok(
    "Administrator holds settings.view, settings.update and lists.update",
    Array.isArray(rows) &&
      ["settings.view", "settings.update", "lists.update"].every((k) => rows[0].k.includes(k)),
    rows,
  );
  rows = await as("authenticated", B, `select count(*)::int n from public.my_permissions()`);
  await ok(
    "Marketing Specialist holds none of them (OD-5)",
    Array.isArray(rows) && rows[0].n === 0,
    rows,
  );

  // ---------------------------------------------------------------- reading and RLS
  for (const t of NEW_TABLES) {
    const total = (await q(`select count(*)::int n from public.${t}`))[0].n;
    let r = await as("authenticated", A, `select count(*)::int n from public.${t}`);
    await ok(`Administrator reads all of ${t}`, Array.isArray(r) && r[0].n === total, r);
    r = await as("authenticated", B, `select count(*)::int n from public.${t}`);
    await ok(
      `Staff without settings.view reads nothing from ${t}`,
      Array.isArray(r) && r[0].n === 0,
      r,
    );
    r = await as("authenticated", C, `select count(*)::int n from public.${t}`);
    await ok(
      `Temporary password user reads nothing from ${t}`,
      Array.isArray(r) && r[0].n === 0,
      r,
    );
    await ok(
      `Signed-out visitor cannot read ${t}`,
      denied(await as("anon", null, `select 1 from public.${t}`)),
    );
    await ok(
      `service_role cannot read ${t}`,
      denied(await as("service_role", null, `select 1 from public.${t}`)),
    );
  }
  const directWrites = [
    `update public.settings set value='12'`,
    `insert into public.setting_versions (setting_id,value,change_kind) values ('${IDLE}','12','changed')`,
    `insert into public.lists (key,name) values ('new_list','New list')`,
    `insert into public.list_items (list_key,name) values ('brands','Direct')`,
    `delete from public.lists`,
  ];
  for (const [label, roleName, sub] of [
    ["Administrator", "authenticated", A],
    ["Signed-out visitor", "anon", null],
    ["service_role", "service_role", null],
  ]) {
    for (const sql of directWrites) {
      const r = await as(roleName, sub, sql);
      await ok(`${label} cannot write directly: ${sql.slice(0, 40)}`, denied(r), r);
    }
  }

  let r = await as(
    "authenticated",
    A,
    `select key, name, updated_by_name from public.list_settings()`,
  );
  await ok(
    "list_settings returns both settings in order",
    Array.isArray(r) &&
      r.length === 2 &&
      r[0].name === "Idle sign-out" &&
      r[0].updated_by_name === null,
    r,
  );
  r = await as("authenticated", B, `select * from public.list_settings()`);
  await ok("list_settings refused without settings.view (42501)", errCode(r, "42501"), r);
  r = await as("anon", null, `select * from public.list_settings()`);
  await ok("list_settings not callable when signed out", denied(r), r);
  r = await as("authenticated", A, `select * from public.list_lists()`);
  await ok(
    "list_lists returns the six lists with zero counts",
    Array.isArray(r) &&
      r.length === 6 &&
      r.every((l) => Number(l.active_count) === 0 && Number(l.retired_count) === 0),
    r,
  );
  r = await as("authenticated", B, `select * from public.list_lists()`);
  await ok("list_lists refused without settings.view (42501)", errCode(r, "42501"), r);

  // ---------------------------------------------------------------- changing a setting
  const update = (sub, id, value) =>
    as("authenticated", sub, `select public.update_setting('${id}', ${value}, 'req-s')`);
  r = await update(B, IDLE, `'10'::jsonb`);
  await ok("update_setting refused without settings.update (42501)", errCode(r, "42501"), r);
  r = await as("anon", null, `select public.update_setting('${IDLE}', '10'::jsonb)`);
  await ok("update_setting not callable when signed out", denied(r), r);
  for (const [label, value] of [
    ["0 (below the minimum)", `'0'::jsonb`],
    ["25 (above the maximum)", `'25'::jsonb`],
    ["2.5 (not a whole number)", `'2.5'::jsonb`],
    ["text", `'"ten"'::jsonb`],
    ["no value", `null`],
  ]) {
    r = await update(A, IDLE, value);
    await ok(`Idle sign-out refuses ${label} (22023)`, errCode(r, "22023"), r);
  }
  r = await update(A, "e0000000-0000-0000-0000-0000000000ff", `'10'::jsonb`);
  await ok("Unknown setting refused (P0002)", errCode(r, "P0002"), r);

  let before = await auditCount();
  r = await update(A, IDLE, `'10'::jsonb`);
  await ok("Administrator sets Idle sign-out to 10", one(r) === true, r);
  rows = await q(`select value, updated_by from public.settings where id='${IDLE}'`);
  await ok(
    "The setting now holds 10, changed by the Administrator",
    rows[0].value === 10 && rows[0].updated_by === A,
    rows,
  );
  rows = await q(
    `select value, previous_value, change_kind, changed_by from public.setting_versions where setting_id='${IDLE}' order by changed_at desc limit 1`,
  );
  await ok(
    "A version records 8 → 10 and who changed it",
    rows[0].value === 10 &&
      rows[0].previous_value === 8 &&
      rows[0].change_kind === "changed" &&
      rows[0].changed_by === A,
    rows,
  );
  rows = await q(
    `select action, resource_type, resource_id, summary, changes, request_id from public.audit_logs order by occurred_at desc limit 1`,
  );
  await ok(
    "Change history: setting.changed with 8 → 10",
    (await auditCount()) === before + 1 &&
      rows[0].action === "setting.changed" &&
      rows[0].resource_type === "setting" &&
      rows[0].resource_id === IDLE &&
      rows[0].summary === "Setting changed: Idle sign-out (hours)" &&
      same(rows[0].changes, { value: { from: 8, to: 10 } }) &&
      rows[0].request_id === "req-s",
    rows,
  );
  before = await auditCount();
  r = await update(A, IDLE, `'10'::jsonb`);
  await ok("Saving the same value changes nothing and returns false", one(r) === false, r);
  rows = await q(`select count(*)::int n from public.setting_versions where setting_id='${IDLE}'`);
  await ok(
    "... no new version and no change history entry",
    rows[0].n === 2 && (await auditCount()) === before,
    rows,
  );
  r = await update(A, IDLE, `'12.0'::jsonb`);
  await ok("12.0 is accepted as the whole number 12", one(r) === true, r);
  rows = await q(`select value from public.settings where id='${IDLE}'`);
  await ok("... and stored as 12", rows[0].value === 12, rows);

  r = await as("authenticated", B, `select idle_timeout_hours from public.my_account_state()`);
  await ok(
    "my_account_state returns the new Idle sign-out (12) to every user",
    Array.isArray(r) && r[0].idle_timeout_hours === 12,
    r,
  );

  // ---------------------------------------------------------------- history and restore
  r = await as("authenticated", A, `select * from public.list_setting_history('${IDLE}')`);
  await ok(
    "History lists 3 versions, newest first, only the newest marked current",
    Array.isArray(r) &&
      r.length === 3 &&
      r.map((v) => v.value).join(",") === "12,10,8" &&
      r.map((v) => v.is_current).join(",") === "true,false,false" &&
      r[0].changed_by_name === "Ana Admin" &&
      r[2].change_kind === "initial" &&
      Number(r[0].total_count) === 3,
    r,
  );
  r = await as("authenticated", A, `select * from public.list_setting_history('${IDLE}', 1, 1)`);
  await ok(
    "History pages (limit 1, offset 1 gives the middle version)",
    Array.isArray(r) && r.length === 1 && r[0].value === 10,
    r,
  );
  r = await as("authenticated", A, `select * from public.list_setting_history('${IDLE}', 0)`);
  await ok("History refuses a page size of 0 (22023)", errCode(r, "22023"), r);
  r = await as(
    "authenticated",
    A,
    `select * from public.list_setting_history('e0000000-0000-0000-0000-0000000000ff')`,
  );
  await ok("History of an unknown setting refused (P0002)", errCode(r, "P0002"), r);
  r = await as("authenticated", B, `select * from public.list_setting_history('${IDLE}')`);
  await ok("History refused without settings.view (42501)", errCode(r, "42501"), r);

  const initialIdle = (
    await q(
      `select id from public.setting_versions where setting_id='${IDLE}' and change_kind='initial'`,
    )
  )[0].id;
  r = await as("authenticated", B, `select public.restore_setting_version('${initialIdle}')`);
  await ok("Restore refused without settings.update (42501)", errCode(r, "42501"), r);
  r = await as(
    "authenticated",
    A,
    `select public.restore_setting_version('e0000000-0000-0000-0000-0000000000ff')`,
  );
  await ok("Restore of an unknown version refused (P0002)", errCode(r, "P0002"), r);
  r = await as(
    "authenticated",
    A,
    `select public.restore_setting_version('${initialIdle}', 'req-r')`,
  );
  await ok("Administrator restores the initial 8 hours", one(r) === true, r);
  rows = await q(
    `select value, previous_value, change_kind, restored_from from public.setting_versions where setting_id='${IDLE}' order by changed_at desc limit 1`,
  );
  await ok(
    "The restore is a new version pointing at the one restored",
    rows[0].value === 8 &&
      rows[0].previous_value === 12 &&
      rows[0].change_kind === "restored" &&
      rows[0].restored_from === initialIdle,
    rows,
  );
  rows = await q(
    `select action, summary, changes from public.audit_logs order by occurred_at desc limit 1`,
  );
  await ok(
    "Change history: setting.restored with 12 → 8",
    rows[0].action === "setting.restored" &&
      rows[0].summary === "Setting restored: Idle sign-out (hours)" &&
      same(rows[0].changes, { value: { from: 12, to: 8 } }),
    rows,
  );
  r = await as("authenticated", A, `select public.restore_setting_version('${initialIdle}')`);
  await ok("Restoring the value already current returns false", one(r) === false, r);

  // ---------------------------------------------------------------- settings drive the system
  await db.exec(
    `update public.profiles set temp_password_set_at = now() - interval '2 hours' where id='${C}'`,
  );
  r = await as("authenticated", C, `select temp_password_expired from public.my_account_state()`);
  await ok(
    "A 2-hour-old temporary password is valid with the 24-hour default",
    Array.isArray(r) && r[0].temp_password_expired === false,
    r,
  );
  r = await update(A, TEMP, `'1'::jsonb`);
  await ok("Administrator sets Temporary password expiry to 1 hour", one(r) === true, r);
  r = await as("authenticated", C, `select temp_password_expired from public.my_account_state()`);
  await ok(
    "... the same password has now expired (applies to passwords already given out)",
    Array.isArray(r) && r[0].temp_password_expired === true,
    r,
  );
  r = await update(A, TEMP, `'73'::jsonb`);
  await ok("Temporary password expiry refuses 73 hours (22023)", errCode(r, "22023"), r);
  const initialTemp = (
    await q(
      `select id from public.setting_versions where setting_id='${TEMP}' and change_kind='initial'`,
    )
  )[0].id;
  await as("authenticated", A, `select public.restore_setting_version('${initialTemp}')`);
  r = await as("authenticated", C, `select temp_password_expired from public.my_account_state()`);
  await ok(
    "... and is valid again after restoring 24 hours",
    Array.isArray(r) && r[0].temp_password_expired === false,
    r,
  );

  await db.exec(`update public.settings set value='"broken"' where id='${IDLE}'`);
  r = await as("authenticated", B, `select idle_timeout_hours from public.my_account_state()`);
  await ok(
    "An unreadable Idle sign-out value falls back to 8 hours",
    Array.isArray(r) && r[0].idle_timeout_hours === 8,
    r,
  );
  await db.exec(`update public.settings set value='8' where id='${IDLE}'`);

  // ---------------------------------------------------------------- list items
  const create = (sub, list, name, code = null) =>
    as(
      "authenticated",
      sub,
      `select public.create_list_item(${sqlText(list)}, ${sqlText(name)}, ${sqlText(code)}, 'req-l')`,
    );
  r = await create(B, "brands", "Acme");
  await ok("create_list_item refused without lists.update (42501)", errCode(r, "42501"), r);
  r = await as("anon", null, `select public.create_list_item('brands', 'Acme')`);
  await ok("create_list_item not callable when signed out", denied(r), r);
  r = await create(A, "no_such_list", "Acme");
  await ok("Unknown list refused (P0002)", errCode(r, "P0002"), r);
  r = await create(A, "brands", "   ");
  await ok("Blank name refused (22023)", errCode(r, "22023"), r);
  r = await create(A, "brands", "x".repeat(101));
  await ok("101-character name refused (22023)", errCode(r, "22023"), r);
  r = await create(A, "brands", "Long code", "x".repeat(21));
  await ok("21-character code refused (22023)", errCode(r, "22023"), r);

  before = await auditCount();
  r = await create(A, "brands", "  Acme  ", "  ");
  const ACME = one(r);
  await ok("Administrator adds Acme to Brands", !isErr(r), r);
  rows = await q(
    `select list_key, name, code, status, created_by from public.list_items where id='${ACME}'`,
  );
  await ok(
    "Name trimmed, blank code stored as none, item active",
    str(rows[0]) ===
      str({ list_key: "brands", name: "Acme", code: null, status: "active", created_by: A }),
    rows,
  );
  rows = await q(
    `select action, resource_type, resource_id, summary, changes from public.audit_logs order by occurred_at desc limit 1`,
  );
  await ok(
    "Change history: list_item.created",
    (await auditCount()) === before + 1 &&
      rows[0].action === "list_item.created" &&
      rows[0].resource_id === ACME &&
      rows[0].summary === "List item added to Brands" &&
      same(rows[0].changes, { name: { from: null, to: "Acme" } }),
    rows,
  );
  r = await create(A, "brands", "ACME");
  await ok("Same name in the same list refused, ignoring case (23505)", errCode(r, "23505"), r);
  r = await create(A, "channels", "Acme");
  await ok("The same name is allowed in another list", !isErr(r), r);
  r = await create(A, "currencies", "Test currency", "TST");
  const TST = one(r);
  await ok("An item with a code is added", !isErr(r), r);
  r = await create(A, "currencies", "Other currency", "tst");
  await ok("Same code in the same list refused, ignoring case (23505)", errCode(r, "23505"), r);

  const updateItem = (sub, id, name, code = null) =>
    as(
      "authenticated",
      sub,
      `select public.update_list_item('${id}', ${sqlText(name)}, ${sqlText(code)})`,
    );
  r = await updateItem(B, ACME, "Acme Corp");
  await ok("update_list_item refused without lists.update (42501)", errCode(r, "42501"), r);
  r = await updateItem(A, "e0000000-0000-0000-0000-0000000000ff", "X");
  await ok("Updating an unknown item refused (P0002)", errCode(r, "P0002"), r);
  r = await updateItem(A, ACME, "Acme");
  await ok("Saving the same name returns false", one(r) === false, r);
  r = await updateItem(A, ACME, "ACME");
  await ok("An item can change the case of its own name", one(r) === true, r);
  r = await updateItem(A, ACME, "Acme Corp");
  await ok("Administrator renames ACME to Acme Corp", one(r) === true, r);
  rows = await q(
    `select summary, changes from public.audit_logs order by occurred_at desc limit 1`,
  );
  await ok(
    "Change history: list_item.updated with ACME → Acme Corp",
    rows[0].summary === "List item changed in Brands" &&
      same(rows[0].changes, { name: { from: "ACME", to: "Acme Corp" } }),
    rows,
  );
  await create(A, "brands", "Globex");
  r = await updateItem(A, ACME, "globex");
  await ok("Renaming to another item's name refused (23505)", errCode(r, "23505"), r);
  r = await updateItem(A, TST, "Test currency", null);
  await ok("Removing a code is a change", one(r) === true, r);
  rows = await q(`select code from public.list_items where id='${TST}'`);
  await ok("... the code is now empty", rows[0].code === null, rows);

  // Retire and restore.
  r = await as("authenticated", B, `select public.retire_list_item('${ACME}')`);
  await ok("retire_list_item refused without lists.update (42501)", errCode(r, "42501"), r);
  r = await as("authenticated", A, `select public.retire_list_item('${ACME}')`);
  await ok("Administrator retires Acme Corp", one(r) === true, r);
  rows = await q(
    `select status, retired_by, retired_at is not null as has_at from public.list_items where id='${ACME}'`,
  );
  await ok(
    "Item retired, with who and when",
    str(rows[0]) === str({ status: "retired", retired_by: A, has_at: true }),
    rows,
  );
  r = await as("authenticated", A, `select public.retire_list_item('${ACME}')`);
  await ok("Retiring it again returns false", one(r) === false, r);
  r = await create(A, "brands", "acme corp");
  await ok("A retired item's name cannot be reused in its list (23505)", errCode(r, "23505"), r);
  r = await as(
    "authenticated",
    A,
    `select key, active_count::int a, retired_count::int r from public.list_lists() where key='brands'`,
  );
  await ok(
    "list_lists counts Brands as 1 active, 1 retired",
    Array.isArray(r) && r[0].a === 1 && r[0].r === 1,
    r,
  );
  r = await as("authenticated", A, `select public.restore_list_item('${ACME}')`);
  await ok("Administrator restores Acme Corp", one(r) === true, r);
  rows = await q(`select status, retired_by, retired_at from public.list_items where id='${ACME}'`);
  await ok(
    "Item active again, retired fields cleared",
    str(rows[0]) === str({ status: "active", retired_by: null, retired_at: null }),
    rows,
  );
  r = await as("authenticated", A, `select public.restore_list_item('${ACME}')`);
  await ok("Restoring an active item returns false", one(r) === false, r);
  r = await as(
    "authenticated",
    A,
    `select public.restore_list_item('e0000000-0000-0000-0000-0000000000ff')`,
  );
  await ok("Restoring an unknown item refused (P0002)", errCode(r, "P0002"), r);
  r = await q(
    `select count(*)::int n from public.audit_logs where action in ('list_item.retired','list_item.restored') and resource_id='${ACME}'`,
  );
  await ok("Change history has the retire and the restore", r[0].n === 2, r);

  // Later modules link with (list_key, id): an item from another list is refused.
  await db.exec(`create table public.example_campaigns (
    id serial primary key,
    brand_list text not null default 'brands' check (brand_list = 'brands'),
    brand_id uuid not null,
    foreign key (brand_list, brand_id) references public.list_items (list_key, id))`);
  const channelAcme = (await q(`select id from public.list_items where list_key='channels'`))[0].id;
  let fkErr = null;
  try {
    await db.exec(`insert into public.example_campaigns (brand_id) values ('${channelAcme}')`);
  } catch (e) {
    fkErr = e.message;
  }
  await ok(
    "A later table can refuse an item from the wrong list",
    fkErr !== null && /foreign key/.test(fkErr),
    fkErr,
  );
  await db.exec(
    `insert into public.example_campaigns (brand_id) values ('${ACME}'); drop table public.example_campaigns;`,
  );

  // ---------------------------------------------------------------- change history screen
  const logs = (args) =>
    as(
      "authenticated",
      A,
      `select action, detail, about_id, about_name from public.list_audit_logs(${args})`,
    );
  r = await logs(`p_event => 'settings'`);
  await ok(
    "Event filter 'settings' returns only setting entries",
    Array.isArray(r) && r.length > 0 && r.every((e) => e.action.startsWith("setting.")),
    r,
  );
  await ok(
    "Setting entries read '8 → 10', name the setting and link to no user",
    Array.isArray(r) &&
      r.some(
        (e) => e.detail === "8 → 10" && e.about_name === "Idle sign-out" && e.about_id === null,
      ),
    r,
  );
  r = await logs(`p_event => 'lists'`);
  const details = Array.isArray(r) ? r.map((e) => e.detail) : [];
  await ok(
    "Event filter 'lists' returns only list item entries",
    Array.isArray(r) && r.length > 0 && r.every((e) => e.action.startsWith("list_item.")),
    r,
  );
  await ok(
    "List entries read clearly (added, renamed, code removed, retired)",
    ["Acme", "Test currency (TST)", "ACME → Acme Corp", "code TST → none", "Acme Corp"].every((d) =>
      details.includes(d),
    ),
    details,
  );
  r = await logs(`p_about => 'idle'`);
  await ok(
    "'About' search finds entries about a setting by its name",
    Array.isArray(r) && r.length > 0 && r.every((e) => e.about_name === "Idle sign-out"),
    r,
  );
  r = await logs(`p_about => 'acme corp'`);
  await ok(
    "'About' search finds entries about a list item by its name",
    Array.isArray(r) && r.length > 0 && r.every((e) => e.about_name === "Acme Corp"),
    r,
  );
  r = await logs(`p_event => 'changes'`);
  await ok(
    "'changes' still means user changes only",
    Array.isArray(r) && r.every((e) => e.action.startsWith("user.")),
    r,
  );
  r = await logs(`p_event => 'list_item.retired'`);
  await ok(
    "A single list event can be chosen",
    Array.isArray(r) && r.length === 1 && r[0].action === "list_item.retired",
    r,
  );
  r = await logs(`p_event => 'everything'`);
  await ok("An unknown event group is refused (22023)", errCode(r, "22023"), r);
});
