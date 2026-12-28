// Checks the editable Roles & Permissions functions (migration 21, OD-2): who may call
// them, adding, renaming, retiring and restoring roles, setting permissions with the check
// on a second editor's save, putting back earlier permissions from the history, the
// own-role rule, the rule that someone active can always assign and edit roles, readable
// change history entries and the Roles filter, and that a change applies at once.
import { test } from "node:test";
import fs from "node:fs";
import path from "node:path";

import { MIGRATIONS_DIR, checker, createTestDb, migrationFiles } from "./helpers.mjs";

const MIGRATION_21 = fs.readFileSync(
  path.join(
    MIGRATIONS_DIR,
    migrationFiles().find((f) => f.startsWith("20261221090021")),
  ),
  "utf8",
);

test("Roles editor", async (tt) => {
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
  const roleId = async (k) => (await q(`select id from public.roles where key='${k}'`))[0].id;
  const roleByName = async (n) =>
    (await q(`select id, key, is_system, is_active from public.roles where name='${n}'`))[0];
  const version = async (id) =>
    (await q(`select updated_at::text v from public.roles where id='${id}'`))[0].v;
  const grants = async (id) =>
    (
      await q(`select p.key from public.role_permissions rp join public.permissions p on p.id = rp.permission_id
        where rp.role_id='${id}' order by p.key`)
    ).map((r) => r.key);
  const keys = (list) => `array[${list.map((k) => `'${k}'`).join(",")}]::text[]`;
  const setPerms = async (sub, id, list, v) =>
    as(
      sub,
      `select public.set_role_permissions('${id}', ${keys(list)}, '${v ?? (await version(id))}')`,
    );
  const myPermissions = async (sub) => {
    const r = await as(sub, `select public.my_permissions() k`);
    return Array.isArray(r) ? r.map((x) => x.k) : r;
  };
  const lastAudit = async (id) =>
    (
      await q(`select id, action, private.audit_detail(action, changes) detail from public.audit_logs
        where resource_type='role' and resource_id='${id}' order by occurred_at desc, id desc limit 1`)
    )[0];

  // Users, each with their own password so they can act.
  const A = "a1000000-0000-0000-0000-00000000000a"; // Administrator
  const B = "a1000000-0000-0000-0000-00000000000b"; // Marketing Specialist
  const M = "a1000000-0000-0000-0000-00000000000c"; // Management
  const D = "a1000000-0000-0000-0000-00000000000d"; // Deputy Admin (added below)
  const E = "a1000000-0000-0000-0000-00000000000e"; // Role Editor (added below)
  await db.exec(
    createUser(A, "admin@example.test", { display_name: "Ana Admin", role_key: "administrator" }),
  );
  await db.exec(`update auth.users set encrypted_password='own' where id='${A}'`);
  for (const [id, email, name, role] of [
    [B, "bea@example.test", "Bea Santos", "marketing_specialist"],
    [M, "mia@example.test", "Mia Reyes", "management"],
    [D, "dan@example.test", "Dan Cruz", "marketing_intern"],
    [E, "eva@example.test", "Eva Lim", "marketing_intern"],
  ]) {
    await db.exec(createUser(id, email, { actor_id: A, display_name: name, role_key: role }));
  }
  await db.exec(
    `update auth.users set encrypted_password='own' where id in ('${A}','${B}','${M}','${D}','${E}');
     update public.profiles set must_change_password=false, temp_password_set_at=null
       where id in ('${A}','${B}','${M}','${D}','${E}')`,
  );
  const ADMIN = await roleId("administrator");
  const SPECIALIST = await roleId("marketing_specialist");

  // ------------------------------------------------------------- seed
  let r = await q(`select count(*)::int n from public.permissions where label is null`);
  await ok("Every permission has a label", r[0].n === 0, r);
  r = await grants(ADMIN);
  await ok(
    "Administrator has roles.update (11 permissions; lists.review removed by migration 32)",
    r.length === 11 && r.includes("roles.update"),
    r,
  );
  r = await grants(await roleId("management"));
  await ok("Management does not get roles.update", !r.includes("roles.update"), r);

  // ------------------------------------------------------------- who may call
  r = await as(B, `select public.create_role('Nope')`);
  await ok("A user without roles.update cannot add a role", errCode(r, "42501"), r);
  r = await as(M, `select public.create_role('Nope')`);
  await ok("Management (view only) cannot add a role", errCode(r, "42501"), r);
  r = await as(M, `select * from public.list_role_history('${ADMIN}')`);
  await ok("Management can read a role's history", Array.isArray(r), r);
  r = await as(B, `select * from public.list_role_history('${ADMIN}')`);
  await ok("A user without roles.view cannot read a role's history", errCode(r, "42501"), r);
  r = await as(
    A,
    `insert into public.role_permissions (role_id, permission_id) select '${SPECIALIST}', id from public.permissions where key='users.view'`,
  );
  await ok(
    "No direct writes to role_permissions, even for the Administrator",
    errCode(r, "42501"),
    r,
  );

  // ------------------------------------------------------------- add
  r = await as(A, `select public.create_role('  Regional Lead ', 'Leads a region.')`);
  await ok("Add a role", Array.isArray(r), r);
  const REGIONAL = one(r);
  let role = await roleByName("Regional Lead");
  await ok(
    "New role: key from the name, added on screen, active, no permissions",
    role?.key === "regional_lead" &&
      role.is_system === false &&
      role.is_active &&
      (await grants(REGIONAL)).length === 0,
    role,
  );
  await ok("Added role in the history", (await lastAudit(REGIONAL))?.detail === "Regional Lead");
  r = await as(A, `select public.create_role('regional lead')`);
  await ok("Same name (case ignored) refused", errCode(r, "23505"), r);
  r = await as(A, `select public.create_role('   ')`);
  await ok("Empty name refused", errCode(r, "22023"), r);
  r = await as(A, `select public.create_role('x', repeat('d', 301))`);
  await ok("Description over 300 characters refused", errCode(r, "22023"), r);
  r = await as(
    A,
    `select public.create_role('Copy', null, '00000000-0000-0000-0000-000000000000')`,
  );
  await ok("Copying a role that does not exist refused", errCode(r, "P0002"), r);

  r = await as(A, `select public.create_role('Deputy Admin', null, '${ADMIN}')`);
  const DEPUTY = one(r);
  await ok("Copy a role's permissions", (await grants(DEPUTY)).length === 11, await grants(DEPUTY));
  await ok(
    "Copied role in the history",
    (await lastAudit(DEPUTY))?.detail === "Deputy Admin, copied from Administrator",
  );
  r = await as(A, `select public.create_role('Role Editor', null, null)`);
  const EDITOR = one(r);
  r = await as(A, `select public.create_role('Ünïcode Team')`);
  await ok(
    "A name with no usable letters still gets a valid key",
    /^[a-z][a-z0-9_]{1,49}$/.test((await roleByName("Ünïcode Team"))?.key ?? ""),
    await roleByName("Ünïcode Team"),
  );

  // ------------------------------------------------------------- rename
  r = await as(
    A,
    `select public.update_role('${REGIONAL}', 'Regional Manager', 'Leads a region.')`,
  );
  await ok("Rename a role", one(r) === true, r);
  await ok(
    "Rename in the history",
    (await lastAudit(REGIONAL))?.detail === "Regional Lead → Regional Manager",
  );
  r = await as(
    A,
    `select public.update_role('${REGIONAL}', 'Regional Manager', 'Leads a region.')`,
  );
  await ok("No change returns false", one(r) === false, r);
  r = await as(A, `select public.update_role('${REGIONAL}', 'administrator', null)`);
  await ok("Renaming to another role's name refused", errCode(r, "23505"), r);
  r = await as(A, `select public.update_role('00000000-0000-0000-0000-000000000000', 'X', null)`);
  await ok("Renaming a missing role refused", errCode(r, "P0002"), r);

  // ------------------------------------------------------------- permissions
  const v1 = await version(REGIONAL);
  r = await setPerms(A, REGIONAL, ["users.view", "settings.view"], v1);
  await ok("Set a role's permissions", one(r) === true, r);
  await ok(
    "Permissions saved exactly",
    JSON.stringify(await grants(REGIONAL)) === '["settings.view","users.view"]',
    await grants(REGIONAL),
  );
  const firstChange = await lastAudit(REGIONAL);
  await ok(
    "Permission change in the history, with labels",
    firstChange?.action === "role.permissions_changed" &&
      firstChange.detail === "Added: View settings and lists, View users",
    firstChange,
  );
  r = await setPerms(A, REGIONAL, ["users.view"], v1);
  await ok(
    "A save based on an old version is refused (someone else changed it)",
    errCode(r, "40001"),
    r,
  );
  r = await setPerms(A, REGIONAL, ["users.view", "nope.view"]);
  await ok("An unknown permission is refused", errCode(r, "22023"), r);
  r = await setPerms(A, REGIONAL, ["users.view", "settings.view", "users.view"]);
  await ok("The same set again changes nothing", one(r) === false, r);
  r = await setPerms(A, REGIONAL, ["users.view", "audit_logs.view"]);
  await ok(
    "Added and removed in one entry",
    (await lastAudit(REGIONAL))?.detail ===
      "Added: View the change history; Removed: View settings and lists",
    await lastAudit(REGIONAL),
  );

  // A change applies at once to the users on the role.
  r = await as(A, `select public.assign_user_role('${B}', '${REGIONAL}')`);
  await ok(
    "A user on the role gets its permissions at once",
    JSON.stringify(await myPermissions(B)) === '["audit_logs.view","users.view"]',
    await myPermissions(B),
  );
  r = await setPerms(A, REGIONAL, ["users.view"]);
  await ok(
    "And loses a removed permission at once",
    JSON.stringify(await myPermissions(B)) === '["users.view"]',
    await myPermissions(B),
  );

  // ------------------------------------------------------------- own role
  r = await setPerms(A, ADMIN, ["users.view"]);
  await ok(
    "Nobody can change their own role's permissions",
    errCode(r, "42501") && /own role/.test(r),
    r,
  );
  r = await as(A, `select public.retire_role('${ADMIN}')`);
  await ok("Nobody can retire their own role", errCode(r, "42501") && /own role/.test(r), r);

  // Another Administrator, on a different role, can change the Administrator role.
  await as(A, `select public.assign_user_role('${D}', '${DEPUTY}')`);
  const adminBefore = await grants(ADMIN);
  r = await setPerms(
    D,
    ADMIN,
    adminBefore.filter((k) => k !== "lists.update"),
  );
  await ok("A Deputy Admin can change the Administrator role", one(r) === true, r);
  r = await as(D, `select public.restore_role_permissions('${(await lastAudit(ADMIN)).id}')`);
  await ok(
    "...and put it back from the history",
    one(r) === true && JSON.stringify(await grants(ADMIN)) === JSON.stringify(adminBefore),
    await grants(ADMIN),
  );

  // ------------------------------------------------------------- restore from history
  r = await as(A, `select public.restore_role_permissions('${firstChange.id}')`);
  await ok(
    "Restore puts back the permissions from before that change",
    one(r) === true && (await grants(REGIONAL)).length === 0,
    await grants(REGIONAL),
  );
  r = await lastAudit(REGIONAL);
  await ok(
    "Restore in the history",
    r?.action === "role.permissions_restored" && r.detail === "Removed: View users",
    r,
  );
  r = await as(A, `select public.restore_role_permissions('${(await lastAudit(REGIONAL)).id}')`);
  await ok("A restore can itself be undone", one(r) === true, r);
  const renameEntry = (
    await q(
      `select id from public.audit_logs where resource_id='${REGIONAL}' and action='role.updated'`,
    )
  )[0].id;
  r = await as(A, `select public.restore_role_permissions('${renameEntry}')`);
  await ok("Only permission changes can be restored", errCode(r, "P0002"), r);

  r = await as(A, `select * from public.list_role_history('${REGIONAL}', 3, 0)`);
  await ok(
    "Role history: newest first, paged, with restore only on permission entries",
    Array.isArray(r) &&
      r.length === 3 &&
      Number(r[0].total_count) === 7 &&
      r[0].action === "role.permissions_restored" &&
      r[0].can_restore === true &&
      r[0].actor_name === "Ana Admin",
    r,
  );
  r = await as(A, `select * from public.list_role_history('${REGIONAL}', 0, 0)`);
  await ok("Role history page size checked", errCode(r, "22023"), r);

  // ------------------------------------------------------------- retire / restore
  r = await as(A, `select public.retire_role('${REGIONAL}')`);
  await ok(
    "A role with users cannot be retired",
    errCode(r, "23514") && /Move the 1 user/.test(r),
    r,
  );
  await as(A, `select public.assign_user_role('${B}', '${SPECIALIST}')`);
  r = await as(A, `select public.retire_role('${REGIONAL}')`);
  await ok("Retire a role nobody holds", one(r) === true, r);
  r = await as(A, `select public.retire_role('${REGIONAL}')`);
  await ok("Retiring again changes nothing", one(r) === false, r);
  r = await setPerms(A, REGIONAL, ["users.view"]);
  await ok("A retired role's permissions cannot be changed", errCode(r, "22023"), r);
  r = await as(A, `select public.assign_user_role('${B}', '${REGIONAL}')`);
  await ok("A retired role cannot be assigned", typeof r === "string" && /retired/.test(r), r);
  r = await as(A, `select public.restore_role('${REGIONAL}')`);
  await ok(
    "Restore a retired role",
    one(r) === true && (await roleByName("Regional Manager")).is_active,
    r,
  );
  r = await q(
    `select action from public.audit_logs where resource_id='${REGIONAL}' and action in ('role.retired','role.restored') order by occurred_at`,
  );
  await ok("Retire and restore in the history", r.length === 2, r);

  // ------------------------------------------------------------- change history screen
  r = await as(
    A,
    `select action, about_name, total_count from public.list_audit_logs(p_event => 'roles', p_limit => 100)`,
  );
  await ok(
    "Roles filter: only role events, each naming its role",
    Array.isArray(r) &&
      r.length > 0 &&
      r.every((x) => x.action.startsWith("role.") && x.about_name),
    r,
  );
  r = await as(
    A,
    `select about_name from public.list_audit_logs(p_event => 'roles', p_about => 'regional', p_limit => 100)`,
  );
  await ok(
    "About search finds the role by name",
    Array.isArray(r) && r.length > 0 && r.every((x) => x.about_name === "Regional Manager"),
    r,
  );

  // ------------------------------------------------------------- someone must keep admin powers
  await setPerms(A, EDITOR, ["roles.update", "roles.view"]);
  await as(A, `select public.assign_user_role('${E}', '${EDITOR}')`);
  await as(A, `select public.assign_user_role('${D}', '${await roleId("marketing_intern")}')`);
  // Only the Administrator can assign roles now; take them out of the picture.
  await db.exec(
    `update public.profiles set status='deactivated', deactivated_at=now() where id='${A}'`,
  );
  r = await setPerms(
    E,
    ADMIN,
    (await grants(ADMIN)).filter((k) => k !== "roles.assign"),
  );
  await ok(
    "A change that leaves nobody active who can assign roles is refused",
    errCode(r, "23514") && /no active Administrator/.test(r),
    r,
  );
  await ok("...and nothing changed", (await grants(ADMIN)).includes("roles.assign"));
  await db.exec(`update public.profiles set status='active', deactivated_at=null where id='${A}'`);
  // (The matching rule for roles.update cannot be reached through these functions: the
  // editor always holds it on their own role, which they cannot change. It stays as a
  // safeguard in the database.)

  // ------------------------------------------------------------- idempotent
  const snapshot = async () =>
    JSON.stringify(
      await q(`select (select count(*) from public.permissions)::int p,
        (select count(*) from public.role_permissions)::int rp,
        (select count(*) from public.roles)::int r,
        (select string_agg(key || '=' || label, ',' order by key) from public.permissions) l`),
    );
  const before = await snapshot();
  let e = null;
  try {
    await db.exec(MIGRATION_21);
  } catch (x) {
    e = x.message;
  }
  await ok("Running migration 21 again succeeds", e === null, e);
  await ok("Running it again changes nothing", (await snapshot()) === before);
});
