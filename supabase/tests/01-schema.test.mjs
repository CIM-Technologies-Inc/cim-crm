// Checks the base tables (profiles, roles, permissions, user roles, change history) and their
// constraints, against migrations 1-5 only (later migrations seed roles and create profiles
// themselves).
import { test } from "node:test";

import { checker, createTestDb } from "./helpers.mjs";

test("Migrations 1-5: tables, constraints and the append-only change history", async (tt) => {
  const { db } = await createTestDb({ until: "20261214130005" });
  const ok = checker(tt);

  async function expectOk(name, sql) {
    try {
      await db.exec(sql);
      await ok(name, true);
    } catch (e) {
      await ok(name, false, e.message);
    }
  }
  async function expectError(name, sql, pattern) {
    let message = null;
    try {
      await db.exec(sql);
    } catch (e) {
      message = e.message;
    }
    await ok(
      name,
      message !== null && (!pattern || pattern.test(message)),
      message === null ? "no error raised" : `wrong error: ${message}`,
    );
    await db.exec("reset role; select set_config('request.jwt.claim.sub', '', false);");
  }

  const U1 = "11111111-1111-1111-1111-111111111111";
  const U2 = "22222222-2222-2222-2222-222222222222";
  await db.exec(
    `insert into auth.users values ('${U1}','a@example.test'), ('${U2}','b@example.test');`,
  );

  // profiles
  await expectOk(
    "profile with temporary password",
    `insert into public.profiles (id,email,display_name,temp_password_set_at) values ('${U1}','a@example.test','Admin Test', now());`,
  );
  await expectError(
    "must_change_password without temp_password_set_at",
    `insert into public.profiles (id,email,display_name) values ('${U2}','b@example.test','B');`,
    /temp_password_consistent/,
  );
  await expectError(
    "uppercase email rejected",
    `insert into public.profiles (id,email,display_name,temp_password_set_at) values ('${U2}','B@example.test','B',now());`,
    /email_lowercase/,
  );
  await expectError(
    "blank display name rejected",
    `insert into public.profiles (id,email,display_name,temp_password_set_at) values ('${U2}','b@example.test','   ',now());`,
    /display_name_length/,
  );
  await expectError(
    "deactivated without deactivated_at",
    `update public.profiles set status='deactivated' where id='${U1}';`,
    /deactivation_consistent/,
  );
  await expectError(
    "unknown status",
    `update public.profiles set status='invited' where id='${U1}';`,
    /status_check/,
  );
  await expectError(
    "profile without auth user (FK)",
    `insert into public.profiles (id,email,display_name,temp_password_set_at) values (gen_random_uuid(),'c@example.test','C',now());`,
    /foreign key/,
  );
  await expectError(
    "auth user cannot be deleted while profile exists",
    `delete from auth.users where id='${U1}';`,
    /foreign key/,
  );
  await expectOk(
    "second profile, own password",
    `insert into public.profiles (id,email,display_name,must_change_password) values ('${U2}','b@example.test','Staff Test', false);`,
  );
  await expectOk(
    "updated_at trigger",
    `update public.profiles set display_name='Admin Renamed' where id='${U1}';`,
  );

  // roles / permissions
  await expectOk(
    "role and permission",
    `insert into public.roles (key,name) values ('administrator','Administrator'); insert into public.permissions (key,module,action,description) values ('users.view','users','view','See users');`,
  );
  await expectError(
    "role key format",
    `insert into public.roles (key,name) values ('Admin Role','X');`,
    /roles_key_format/,
  );
  await expectError(
    "permission key must equal module.action",
    `insert into public.permissions (key,module,action,description) values ('users.edit','users','update','x');`,
    /key_matches/,
  );
  await expectError(
    "duplicate role key",
    `insert into public.roles (key,name) values ('administrator','Again');`,
    /roles_key_key/,
  );
  await expectOk(
    "role_permission",
    `insert into public.role_permissions (role_id,permission_id) select r.id,p.id from public.roles r, public.permissions p;`,
  );
  await expectError(
    "role cannot be deleted while granted",
    `delete from public.roles where key='administrator';`,
    /foreign key/,
  );

  // user_roles
  await expectOk(
    "assign current role",
    `insert into public.user_roles (user_id,role_id) select '${U1}', id from public.roles where key='administrator';`,
  );
  await expectError(
    "second current role rejected",
    `insert into public.user_roles (user_id,role_id) select '${U1}', id from public.roles where key='administrator';`,
    /one_current_role/,
  );
  await expectError(
    "revoked_at without revoked_by",
    `update public.user_roles set revoked_at=now() where user_id='${U1}';`,
    /revoked_pair/,
  );
  await expectOk(
    "revoke then assign again (history kept)",
    `begin; update public.user_roles set revoked_at=now(), revoked_by='${U1}' where user_id='${U1}' and revoked_at is null; insert into public.user_roles (user_id,role_id) select '${U1}', id from public.roles where key='administrator'; commit;`,
  );

  // audit_logs
  await expectOk(
    "internal writer inserts",
    `select private.write_audit('system', null, 'user.created', 'user', '${U1}', 'User created');`,
  );
  await expectError(
    "bad action format",
    `select private.write_audit('system', null, 'UserCreated', 'user', null, 'x');`,
    /action_format/,
  );
  await expectError(
    "user actor without actor_id",
    `select private.write_audit('user', null, 'user.created', 'user', null, 'x');`,
    /actor_consistent/,
  );
  await expectError(
    "UPDATE blocked (even owner)",
    `update public.audit_logs set summary='changed';`,
    /append-only/,
  );
  await expectError("DELETE blocked (even owner)", `delete from public.audit_logs;`, /append-only/);
  await expectError("TRUNCATE blocked (even owner)", `truncate public.audit_logs;`, /append-only/);

  // client roles
  const asUser = (sub) =>
    `set role authenticated; select set_config('request.jwt.claim.sub','${sub}',false);`;
  await expectError(
    "authenticated cannot INSERT audit_logs directly",
    `${asUser(U1)} insert into public.audit_logs (actor_type,action,resource_type,summary) values ('system','x.y','user','fake');`,
    /permission denied/,
  );
  await expectError(
    "authenticated cannot UPDATE profiles",
    `${asUser(U1)} update public.profiles set must_change_password=false where id='${U1}';`,
    /permission denied/,
  );
  await expectError(
    "authenticated cannot write user_roles",
    `${asUser(U1)} insert into public.user_roles (user_id,role_id) select '${U2}', id from public.roles limit 1;`,
    /permission denied/,
  );
  await expectError(
    "authenticated cannot call private.write_audit",
    `${asUser(U1)} select private.write_audit('system', null, 'user.created', 'user', null, 'x');`,
    /permission denied/,
  );
  await expectError(
    "anon cannot call log_audit_event",
    `set role anon; select public.log_audit_event('auth.signed_in');`,
    /permission denied/,
  );
  await expectError(
    "log_audit_event rejects non-allow-listed action",
    `${asUser(U1)} select public.log_audit_event('user.role_changed');`,
    /cannot be logged/,
  );
  await expectError(
    "log_audit_event without a session",
    `set role authenticated; select public.log_audit_event('auth.signed_in');`,
    /Not signed in/,
  );
  await expectOk(
    "log_audit_event records sign-in as the user",
    `${asUser(U1)} select public.log_audit_event('auth.signed_in','req-1'); reset role;`,
  );
  const row = await db.query(
    `select actor_type, actor_id, action, resource_id, request_id from public.audit_logs where action='auth.signed_in'`,
  );
  const r0 = row.rows[0];
  const okRow =
    r0 &&
    r0.actor_type === "user" &&
    r0.actor_id === U1 &&
    r0.resource_id === U1 &&
    r0.request_id === "req-1";
  await ok("sign-in row has the right actor and resource", okRow, r0);

  // RLS: no policies yet, so a client reads nothing
  await db.exec(`${asUser(U1)}`);
  const vis = await db.query(
    `select (select count(*) from public.profiles) p, (select count(*) from public.audit_logs) a, (select count(*) from public.roles) r`,
  );
  await db.exec("reset role;");
  const v = vis.rows[0];
  await ok(
    "RLS deny-by-default: client sees 0 rows before policies (migration 7)",
    Number(v.p) + Number(v.a) + Number(v.r) === 0,
    v,
  );
});
