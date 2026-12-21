// Checks the rules behind the user page's change actions: not your own role or account, the
// last active Administrator, the user's status, and that every change is recorded.
import { test } from "node:test";

import { checker, createTestDb } from "./helpers.mjs";

test("Changing users: role, deactivate, reactivate, display name", async (tt) => {
  const { db } = await createTestDb();
  const ok = checker(tt);

  const q = async (sql) => (await db.query(sql)).rows;
  const createUser = (id, email, o) => `begin;
    insert into auth.users (id,email,encrypted_password,raw_app_meta_data)
      values ('${id}','${email}','hash-temp','{"provider":"email","providers":["email"]}');
    update auth.users set raw_app_meta_data = raw_app_meta_data || jsonb_build_object('crm_provisioning', '${JSON.stringify(o)}'::jsonb) where id='${id}';
    update auth.users set email_confirmed_at = now() where id='${id}';
  commit;`;
  // Run a query as a signed-in user (or a role without a user); returns rows or "ERR message".
  async function as(roleName, sub, sql, session = null) {
    const claims = JSON.stringify(session ? { sub, session_id: session } : { sub });
    try {
      await db.exec(
        `set role ${roleName}; select set_config('request.jwt.claim.sub','${sub ?? ""}',false); select set_config('request.jwt.claims','${claims}',false);`,
      );
      return (await db.query(sql)).rows;
    } catch (e) {
      return "ERR " + (e.code ?? "") + " " + e.message;
    } finally {
      await db.exec(
        `reset role; select set_config('request.jwt.claim.sub','',false); select set_config('request.jwt.claims','',false);`,
      );
    }
  }
  const roleId = async (k) => (await q(`select id from public.roles where key='${k}'`))[0].id;
  const isErr = (r) => String(r).startsWith("ERR");

  const A = "c0000000-0000-0000-0000-00000000000a"; // Administrator
  const B = "c0000000-0000-0000-0000-00000000000b"; // Marketing Specialist, own password
  const C = "c0000000-0000-0000-0000-00000000000c"; // Marketing Specialist, temporary password
  const D = "c0000000-0000-0000-0000-00000000000d"; // Marketing Manager, deactivated
  await db.exec(
    createUser(A, "admin@example.test", { display_name: "Ana Admin", role_key: "administrator" }),
  );
  await db.exec(
    `update auth.users set encrypted_password='own-a', last_sign_in_at='2026-12-15 09:00+00' where id='${A}'`,
  );
  await db.exec(
    createUser(B, "bea@example.test", {
      actor_id: A,
      display_name: "Bea Staff",
      role_key: "marketing_specialist",
    }),
  );
  await db.exec(
    `update auth.users set encrypted_password='own-b', last_sign_in_at='2026-12-16 08:00+00' where id='${B}'`,
  );
  await db.exec(
    createUser(C, "carl@example.test", {
      actor_id: A,
      display_name: "Carl Staff",
      role_key: "marketing_specialist",
    }),
  );
  await db.exec(
    createUser(D, "dina@example.test", {
      actor_id: A,
      display_name: "Dina Manager",
      role_key: "marketing_manager",
    }),
  );
  await db.exec(`update auth.users set encrypted_password='own-d' where id='${D}'`);
  let r = await as("authenticated", A, `select public.deactivate_user('${D}')`);
  await ok("Setup: deactivate D", !isErr(r), r);
  r = await as(
    "authenticated",
    A,
    `select public.assign_user_role('${B}', '${await roleId("marketing_manager")}')`,
  );
  await ok("Setup: B's role changed to Marketing Manager", !isErr(r), r);
  r = await as("authenticated", A, `select public.update_user_profile('${B}', 'Bea Santos')`);
  await ok("Setup: B's display name changed", !isErr(r), r);

  const STAFF = await roleId("marketing_specialist"),
    MGR = await roleId("marketing_manager");
  const call = (sub, sql) => as("authenticated", sub, `select ${sql}`);
  // Self
  r = await call(A, `public.assign_user_role('${A}','${STAFF}')`);
  await ok("Own role change refused (42501)", /ERR 42501 .*own role/.test(String(r)), r);
  r = await call(A, `public.deactivate_user('${A}')`);
  await ok("Deactivating yourself refused (42501)", /ERR 42501 .*own account/.test(String(r)), r);
  // Role change cases
  r = await call(A, `public.assign_user_role('${B}','${MGR}')`);
  await ok("Same role refused (22023)", /ERR 22023 .*already has this role/.test(String(r)), r);
  r = await call(A, `public.assign_user_role('${D}','${STAFF}')`);
  await ok("Deactivated user's role change refused (P0002)", /ERR P0002 /.test(String(r)), r);
  await db.exec(`update public.roles set is_active=false where id='${STAFF}'`);
  r = await call(A, `public.assign_user_role('${B}','${STAFF}')`);
  await ok("Retired role refused (22023)", /ERR 22023 .*retired/.test(String(r)), r);
  await db.exec(`update public.roles set is_active=true where id='${STAFF}'`);
  r = await call(A, `public.assign_user_role('${B}','${STAFF}')`);
  await ok("Valid role change works", !isErr(r), r);
  r = await call(B, `public.assign_user_role('${C}','${MGR}')`);
  await ok(
    "Without roles.assign refused (42501 Not allowed)",
    /ERR 42501 Not allowed: roles.assign/.test(String(r)),
    r,
  );
  // Deactivate / reactivate
  r = await call(A, `public.deactivate_user('${D}')`);
  await ok(
    "Deactivating an already deactivated user refused (P0002)",
    /ERR P0002 /.test(String(r)),
    r,
  );
  r = await call(A, `public.reactivate_user('${B}')`);
  await ok("Reactivating an active user refused (P0002)", /ERR P0002 /.test(String(r)), r);
  r = await call(A, `public.reactivate_user('${D}')`);
  await ok(
    "Reactivate works",
    !isErr(r) &&
      (await q(`select status from public.profiles where id='${D}'`))[0].status === "active",
    r,
  );
  r = await call(A, `public.deactivate_user('${D}')`);
  await ok(
    "Deactivate works",
    !isErr(r) &&
      (await q(`select status from public.profiles where id='${D}'`))[0].status === "deactivated",
    r,
  );
  // Last Administrator: a role that may deactivate users but not assign roles
  await db.exec(`insert into public.roles (key, name, is_active, sort_order) values ('test_deactivator','Test deactivator', true, 99);
    insert into public.role_permissions (role_id, permission_id)
      select r.id, p.id from public.roles r, public.permissions p where r.key='test_deactivator' and p.key in ('users.view','users.deactivate');`);
  const DEAC = await roleId("test_deactivator");
  r = await call(A, `public.assign_user_role('${B}','${DEAC}')`);
  await ok("Setup: B gets the test deactivator role", !isErr(r), r);
  r = await call(B, `public.deactivate_user('${A}')`);
  await ok(
    "Deactivating the last Administrator refused (23514)",
    /ERR 23514 .*no active Administrator/.test(String(r)),
    r,
  );
  await ok(
    "...and nothing changed",
    (await q(`select status from public.profiles where id='${A}'`))[0].status === "active",
  );
  // Display name
  r = await call(A, `public.update_user_profile('${B}', '   ')`);
  await ok(
    "Blank display name refused by the table check (23514)",
    /ERR 23514 /.test(String(r)),
    r,
  );
  r = await call(A, `public.update_user_profile('${B}', 'Bea  Reyes ')`);
  await ok(
    "Display name trimmed and saved",
    !isErr(r) &&
      (await q(`select display_name from public.profiles where id='${B}'`))[0].display_name ===
        "Bea  Reyes",
    r,
  );
  r = await call(A, `public.update_user_profile('${D}', 'Dina M')`);
  await ok("Deactivated user's display name can still be changed", !isErr(r), r);
  r = await call(C, `public.update_user_profile('${B}', 'X')`);
  await ok("Without users.update refused", /ERR 42501 Not allowed/.test(String(r)), r);
  r = await q(
    `select action from public.audit_logs where resource_id='${B}' order by occurred_at desc, id desc limit 3`,
  );
  await ok(
    "Each change is in the change history",
    r.map((x) => x.action).join(",") === "user.profile_updated,user.role_changed,user.role_changed",
    JSON.stringify(r),
  );
});
