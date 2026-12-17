// Checks the authorization functions and the Row Level Security policies as different users
// (Administrator, staff, temporary password, deactivated, signed out), against migrations 1-7.
import { test } from "node:test";

import { checker, createTestDb } from "./helpers.mjs";

test("Migrations 6-7: authorization functions and row level security", async (tt) => {
  const { db } = await createTestDb({ until: "20261214130007" });
  const ok = checker(tt);

  // Fixtures (as owner)
  const ADMIN = "aaaaaaaa-0000-0000-0000-000000000001";
  const STAFF = "aaaaaaaa-0000-0000-0000-000000000002";
  const TEMP = "aaaaaaaa-0000-0000-0000-000000000003";
  const DEACT = "aaaaaaaa-0000-0000-0000-000000000004";
  await db.exec(`
    insert into auth.users values ('${ADMIN}','admin@example.test'),('${STAFF}','staff@example.test'),('${TEMP}','temp@example.test'),('${DEACT}','deact@example.test');
    insert into public.profiles (id,email,display_name,must_change_password) values ('${ADMIN}','admin@example.test','Admin',false),('${STAFF}','staff@example.test','Staff',false);
    insert into public.profiles (id,email,display_name,temp_password_set_at) values ('${TEMP}','temp@example.test','Temp',now());
    insert into public.profiles (id,email,display_name,must_change_password,status,deactivated_at) values ('${DEACT}','deact@example.test','Deact',false,'deactivated',now());
    insert into public.roles (key,name) values ('administrator','Administrator'),('marketing_staff','Marketing Staff');
    insert into public.permissions (key,module,action,description) values
      ('users.view','users','view','x'),('users.create','users','create','x'),('users.update','users','update','x'),
      ('users.deactivate','users','deactivate','x'),('roles.view','roles','view','x'),('roles.assign','roles','assign','x'),
      ('audit_logs.view','audit_logs','view','x');
    insert into public.role_permissions (role_id,permission_id) select r.id,p.id from public.roles r, public.permissions p where r.key='administrator';
    insert into public.user_roles (user_id,role_id) select u, (select id from public.roles where key=k) from (values
      ('${ADMIN}'::uuid,'administrator'),('${STAFF}'::uuid,'marketing_staff'),('${TEMP}'::uuid,'administrator'),('${DEACT}'::uuid,'administrator')) v(u,k);
    select private.write_audit('system',null,'user.created','user','${STAFF}','Staff created');
  `);

  async function as(sub, sql, role = "authenticated") {
    await db.exec(
      `set role ${role}; select set_config('request.jwt.claim.sub','${sub ?? ""}',false);`,
    );
    try {
      return { rows: (await db.query(sql)).rows };
    } catch (e) {
      return { error: e.message };
    } finally {
      await db.exec(`reset role; select set_config('request.jwt.claim.sub','',false);`);
    }
  }
  const counts = `select (select count(*) from public.profiles)::int pr, (select count(*) from public.roles)::int ro,
    (select count(*) from public.permissions)::int pe, (select count(*) from public.role_permissions)::int rp,
    (select count(*) from public.user_roles)::int ur, (select count(*) from public.audit_logs)::int au`;
  const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);

  // What each user can read
  let r = await as(ADMIN, counts);
  await ok(
    "Administrator reads everything",
    eq(r.rows?.[0], { pr: 4, ro: 2, pe: 7, rp: 7, ur: 4, au: 1 }),
    JSON.stringify(r),
  );
  r = await as(STAFF, counts);
  await ok(
    "Staff reads only own profile, own role, own assignment",
    eq(r.rows?.[0], { pr: 1, ro: 1, pe: 0, rp: 0, ur: 1, au: 0 }),
    JSON.stringify(r),
  );
  r = await as(TEMP, counts);
  await ok(
    "Temporary-password user reads only own profile (even holding the Administrator role)",
    eq(r.rows?.[0], { pr: 1, ro: 0, pe: 0, rp: 0, ur: 0, au: 0 }),
    JSON.stringify(r),
  );
  r = await as(DEACT, counts);
  await ok(
    "Deactivated user reads only own profile",
    eq(r.rows?.[0], { pr: 1, ro: 0, pe: 0, rp: 0, ur: 0, au: 0 }),
    JSON.stringify(r),
  );
  r = await as(null, "select count(*) from public.profiles", "anon");
  await ok("Anonymous: refused", !!r.error && /permission denied/.test(r.error), JSON.stringify(r));
  r = await as(null, "select count(*)::int c from public.profiles");
  await ok("Signed in role but no user id: sees nothing", r.rows?.[0]?.c === 0, JSON.stringify(r));
  r = await as(STAFF, `select display_name from public.profiles where id='${ADMIN}'`);
  await ok("Staff cannot read another user's profile", r.rows?.length === 0, JSON.stringify(r));

  // Functions
  r = await as(
    ADMIN,
    "select public.has_permission('roles.assign') a, public.has_permission('nope.nope') b, public.current_user_can_act() c",
  );
  await ok(
    "Administrator: has_permission true / unknown key false / can act",
    eq(r.rows?.[0], { a: true, b: false, c: true }),
    JSON.stringify(r),
  );
  r = await as(ADMIN, "select count(*)::int n from public.my_permissions()");
  await ok("Administrator: my_permissions lists 7 keys", r.rows?.[0]?.n === 7, JSON.stringify(r));
  r = await as(
    STAFF,
    "select public.has_permission('users.view') a, (select count(*)::int from public.my_permissions()) n",
  );
  await ok("Staff: no permissions", eq(r.rows?.[0], { a: false, n: 0 }), JSON.stringify(r));
  r = await as(
    TEMP,
    "select public.has_permission('users.view') a, public.current_user_can_act() c, (select count(*)::int from public.my_permissions()) n",
  );
  await ok(
    "Temporary-password Administrator: no permissions until password changed",
    eq(r.rows?.[0], { a: false, c: false, n: 0 }),
    JSON.stringify(r),
  );
  r = await as(TEMP, "select * from public.my_account_state()");
  await ok(
    "my_account_state: temp user, not expired",
    eq(r.rows?.[0], { status: "active", must_change_password: true, temp_password_expired: false }),
    JSON.stringify(r),
  );
  await db.exec(
    `update public.profiles set temp_password_set_at = now() - interval '25 hours' where id='${TEMP}'`,
  );
  r = await as(TEMP, "select temp_password_expired from public.my_account_state()");
  await ok(
    "my_account_state: expired after 25 hours",
    r.rows?.[0]?.temp_password_expired === true,
    JSON.stringify(r),
  );
  await db.exec(
    `update public.profiles set temp_password_set_at = now() - interval '23 hours' where id='${TEMP}'`,
  );
  r = await as(TEMP, "select temp_password_expired from public.my_account_state()");
  await ok(
    "my_account_state: not expired at 23 hours",
    r.rows?.[0]?.temp_password_expired === false,
    JSON.stringify(r),
  );
  r = await as(DEACT, "select * from public.my_account_state()");
  await ok(
    "my_account_state: deactivated user sees own status",
    r.rows?.[0]?.status === "deactivated",
    JSON.stringify(r),
  );
  r = await as(null, "select public.has_permission('users.view')", "anon");
  await ok(
    "Anonymous cannot call has_permission",
    !!r.error && /permission denied/.test(r.error),
    JSON.stringify(r),
  );
  r = await as(ADMIN, "select private.user_has_permission(auth.uid(),'users.view')");
  await ok(
    "Private functions not callable by clients",
    !!r.error && /permission denied/.test(r.error),
    JSON.stringify(r),
  );
  r = await as(null, "select count(*) from public.profiles", "service_role");
  await ok(
    "service_role has no table access",
    !!r.error && /permission denied/.test(r.error),
    JSON.stringify(r),
  );

  // Retired role grants nothing
  await db.exec(`update public.roles set is_active=false where key='administrator'`);
  r = await as(ADMIN, "select public.has_permission('users.view') a");
  await ok("Retired role grants nothing", r.rows?.[0]?.a === false, JSON.stringify(r));
  await db.exec(`update public.roles set is_active=true where key='administrator'`);

  // Last-administrator rule
  const tryTx = async (sql) => {
    try {
      await db.exec(`begin; ${sql}; select private.assert_admin_remains(); rollback;`);
      return "ok";
    } catch (e) {
      await db.exec("rollback");
      return e.message;
    }
  };
  await ok(
    "Admin rule passes while an active Administrator exists",
    (await tryTx("select 1")) === "ok",
  );
  await ok(
    "Deactivating ADMIN still passes (TEMP is an active Administrator)",
    (await tryTx(
      `update public.profiles set status='deactivated', deactivated_at=now() where id='${ADMIN}'`,
    )) === "ok",
  );
  const res = await tryTx(
    `update public.profiles set status='deactivated', deactivated_at=now() where id in ('${ADMIN}','${TEMP}')`,
  );
  await ok(
    "Removing the last active Administrator is refused",
    /no active Administrator/.test(res),
    res,
  );
  const res2 = await tryTx(
    `update public.user_roles set revoked_at=now(), revoked_by='${ADMIN}' where role_id=(select id from public.roles where key='administrator') and revoked_at is null`,
  );
  await ok(
    "Revoking every Administrator role is refused",
    /no active Administrator/.test(res2),
    res2,
  );
});
