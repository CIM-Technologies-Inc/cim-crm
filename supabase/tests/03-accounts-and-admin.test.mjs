// Checks account creation in Supabase Auth's real order (insert, then updates), the admin
// functions, the access token hook and the role/permission seed.
import { test } from "node:test";
import fs from "node:fs";
import path from "node:path";

import { checker, createTestDb } from "./helpers.mjs";

test("Accounts, admin functions, the access token hook and the seed", async (tt) => {
  const { db, files, dir } = await createTestDb();
  const ok = checker(tt);

  const q = async (sql) => (await db.query(sql)).rows;
  async function err(sql, sub = null, role = null) {
    try {
      if (role)
        await db.exec(
          `set role ${role}; select set_config('request.jwt.claim.sub','${sub ?? ""}',false);`,
        );
      await db.exec(sql);
      return null;
    } catch (e) {
      try {
        await db.exec("rollback");
      } catch {}
      return e.message;
    } finally {
      await db.exec(`reset role; select set_config('request.jwt.claim.sub','',false);`);
    }
  }
  const asUser = (sub, sql) => err(sql, sub, "authenticated");
  const role = async (k) => (await q(`select id from public.roles where key='${k}'`))[0].id;
  const prov = (o) =>
    `jsonb_build_object('provider','email','crm_provisioning', '${JSON.stringify(o)}'::jsonb)`;
  // Mirrors supabase/auth adminUserCreate: tx.Create(user) with only provider data, then
  // UpdateAppMetaData(app_metadata), then Confirm (email_confirmed_at, then user metadata).
  const createUser = (id, email, o) => `begin;
    insert into auth.users (id,email,encrypted_password,raw_app_meta_data)
      values ('${id}','${email}','hash-temp','{"provider":"email","providers":["email"]}');
    update auth.users set raw_app_meta_data = raw_app_meta_data || jsonb_build_object('crm_provisioning', '${JSON.stringify(o)}'::jsonb) where id='${id}';
    update auth.users set email_confirmed_at = now() where id='${id}';
    update auth.users set raw_user_meta_data = raw_user_meta_data || '{"email_verified":true}' where id='${id}';
  commit;`;
  const audit = async (action, resource) =>
    q(
      `select actor_type, actor_id, metadata, changes from public.audit_logs where action='${action}' and resource_id='${resource}' order by occurred_at desc`,
    );

  // Seed
  const counts = await q(
    `select (select count(*) from public.roles)::int r, (select count(*) from public.permissions)::int p, (select count(*) from public.role_permissions)::int rp`,
  );
  await ok(
    "Seed: 10 roles (9 active, migration 20), 21 permissions (7 + 3 from migration 19 + 1 from migration 21 + 8 from migration 23 + lists.update_marketing from migration 32 + campaigns.duplicate from migration 35), 41 grants (11 Administrator, 4 Management, 25 campaign grants, 1 lists.update_marketing for the Director)",
    JSON.stringify(counts[0]) === '{"r":10,"p":21,"rp":41}',
    JSON.stringify(counts),
  );
  await db.exec(
    fs.readFileSync(
      path.join(
        dir,
        files.find((f) => f.includes("seed")),
      ),
      "utf8",
    ),
  );
  const counts2 = await q(
    `select (select count(*) from public.roles)::int r, (select count(*) from public.permissions)::int p, (select count(*) from public.role_permissions)::int rp`,
  );
  await ok(
    "Seed is safe to re-run (no duplicates)",
    JSON.stringify(counts2[0]) === '{"r":10,"p":21,"rp":41}',
    JSON.stringify(counts2),
  );
  const ADMIN_ROLE = await role("administrator"),
    STAFF_ROLE = await role("marketing_specialist"),
    MGR_ROLE = await role("marketing_manager");

  const A = "b0000000-0000-0000-0000-00000000000a"; // first Administrator
  const B = "b0000000-0000-0000-0000-00000000000b"; // staff
  const C = "b0000000-0000-0000-0000-00000000000c"; // second Administrator

  // Creation guards
  let e = await err(
    `insert into auth.users (email,encrypted_password) values ('signup@example.test','x');`,
  );
  await ok(
    "Public sign-up (no provisioning data) is refused",
    /only be created by an Administrator/.test(e ?? ""),
    e,
  );
  e = await err(
    createUser(A, "A@Example.test", { display_name: "First Admin", role_id: STAFF_ROLE }),
  );
  await ok(
    "First account must be an Administrator role",
    /must have a role that can assign/.test(e ?? ""),
    e,
  );
  e = await err(
    createUser(A, "a@example.test", {
      display_name: "X",
      role_id: "00000000-0000-0000-0000-000000000000",
    }),
  );
  await ok("Unknown role refused", /valid, active role/.test(e ?? ""), e);
  await ok(
    "Refused creations leave no Auth user behind",
    (await q(`select count(*)::int n from auth.users`))[0].n === 0,
  );

  // Bootstrap
  e = await err(
    createUser(A, "A@Example.test", {
      display_name: "  First Admin ",
      role_key: "administrator",
      request_id: "boot-1",
    }),
  );
  await ok("Bootstrap Administrator created", e === null, e);
  let p = (
    await q(
      `select email, display_name, must_change_password, temp_password_set_at is not null t, created_by from public.profiles where id='${A}'`,
    )
  )[0];
  await ok(
    "Profile: lowercase email, trimmed name, temporary password",
    p &&
      p.email === "a@example.test" &&
      p.display_name === "First Admin" &&
      p.must_change_password &&
      p.t &&
      p.created_by === null,
    JSON.stringify(p),
  );
  await ok(
    "Role assigned",
    (
      await q(
        `select count(*)::int n from public.user_roles where user_id='${A}' and role_id='${ADMIN_ROLE}' and revoked_at is null`,
      )
    )[0].n === 1,
  );
  let au = await audit("user.created", A);
  await ok(
    "Audit user.created (system, bootstrap)",
    au[0]?.actor_type === "system" && au[0]?.metadata?.bootstrap === true,
    JSON.stringify(au),
  );
  const meta = (await q(`select raw_app_meta_data m from auth.users where id='${A}'`))[0].m;
  await ok(
    "Provisioning data removed from app_metadata (never in tokens)",
    !("crm_provisioning" in meta) && meta.provider === "email",
    JSON.stringify(meta),
  );
  e = await err(createUser(B, "b@example.test", { display_name: "Sneaky", role_id: ADMIN_ROLE }));
  await ok(
    "Second bootstrap refused once a profile exists",
    /only be created by an Administrator/.test(e ?? ""),
    e,
  );
  e = await err(
    createUser(B, "b@example.test", { actor_id: A, display_name: "Staff", role_id: STAFF_ROLE }),
  );
  await ok(
    "Administrator with temporary password cannot create users yet",
    /Not allowed to create/.test(e ?? ""),
    e,
  );

  // First password change
  await db.exec(`update auth.users set encrypted_password='hash-own' where id='${A}'`);
  p = (
    await q(
      `select must_change_password, temp_password_set_at, password_changed_at is not null c from public.profiles where id='${A}'`,
    )
  )[0];
  await ok(
    "Own password change clears the flag and expiry, sets password_changed_at",
    p.must_change_password === false && p.temp_password_set_at === null && p.c,
    JSON.stringify(p),
  );
  au = await audit("user.password_changed", A);
  await ok(
    "Audit user.password_changed with was_temporary=true",
    au[0]?.metadata?.was_temporary === true && au[0]?.actor_id === A,
    JSON.stringify(au),
  );

  // Admin creates staff
  e = await err(
    createUser(B, "b@example.test", {
      actor_id: A,
      display_name: "Staff Person",
      role_id: STAFF_ROLE,
      request_id: "r-2",
    }),
  );
  await ok("Administrator creates a staff user", e === null, e);
  au = await audit("user.created", B);
  await ok(
    "Audit user.created by the Administrator",
    au[0]?.actor_type === "user" && au[0]?.actor_id === A,
    JSON.stringify(au),
  );
  await db.exec(`update auth.users set encrypted_password='hash-b-own' where id='${B}'`);
  e = await err(
    createUser(C, "c@example.test", { actor_id: B, display_name: "X", role_id: ADMIN_ROLE }),
  );
  await ok(
    "Staff cannot create users (even naming the Administrator role)",
    /Not allowed to create/.test(e ?? ""),
    e,
  );

  // Administrator resets B's temporary password
  e = await asUser(A, `select public.begin_temporary_password_reset('${B}','r-3')`);
  await ok("Administrator starts a temporary-password reset", e === null, e);
  await db.exec(`update auth.users set encrypted_password='hash-b-temp2' where id='${B}'`);
  p = (
    await q(
      `select must_change_password, temp_password_set_at is not null t, pending_temp_password_by from public.profiles where id='${B}'`,
    )
  )[0];
  await ok(
    "Reset sets must_change_password, new expiry start, clears marker",
    p.must_change_password && p.t && p.pending_temp_password_by === null,
    JSON.stringify(p),
  );
  au = await audit("user.temporary_password_reset", B);
  await ok(
    "Audit user.temporary_password_reset by the Administrator",
    au[0]?.actor_id === A,
    JSON.stringify(au),
  );
  e = await asUser(A, `select public.begin_temporary_password_reset('${A}')`);
  await ok("Administrator cannot reset own temporary password", /Forgot password/.test(e ?? ""), e);
  e = await asUser(B, `select public.begin_temporary_password_reset('${A}')`);
  await ok("User with a temporary password cannot start resets", /Not allowed/.test(e ?? ""), e);
  // stale marker is ignored
  await db.exec(
    `update public.profiles set pending_temp_password_by='${A}', pending_temp_password_at=now()-interval '10 minutes' where id='${B}'`,
  );
  await db.exec(`update auth.users set encrypted_password='hash-b-own2' where id='${B}'`);
  p = (
    await q(
      `select must_change_password, pending_temp_password_by from public.profiles where id='${B}'`,
    )
  )[0];
  await ok(
    "Marker older than 5 minutes is ignored: counts as the user's own change",
    p.must_change_password === false && p.pending_temp_password_by === null,
    JSON.stringify(p),
  );

  // Email sync and recovery email
  await db.exec(`update auth.users set email='B.New@Example.test' where id='${B}'`);
  await ok(
    "Email change synced in lowercase",
    (await q(`select email from public.profiles where id='${B}'`))[0].email ===
      "b.new@example.test",
  );
  await ok(
    "Audit user.email_changed without values",
    (await audit("user.email_changed", B)).length === 1 &&
      JSON.stringify(await audit("user.email_changed", B)).indexOf("example") === -1,
  );
  await db.exec(`update auth.users set recovery_sent_at=now() where id='${B}'`);
  await ok(
    "Recovery email sent -> auth.password_reset_requested",
    (await audit("auth.password_reset_requested", B)).length === 1,
  );

  // Roles
  e = await asUser(A, `select public.assign_user_role('${B}','${MGR_ROLE}','r-4')`);
  await ok("Administrator changes a role", e === null, e);
  await ok(
    "Role history kept (2 rows, 1 current)",
    JSON.stringify(
      (
        await q(
          `select count(*)::int n, count(*) filter (where revoked_at is null)::int c from public.user_roles where user_id='${B}'`,
        )
      )[0],
    ) === '{"n":2,"c":1}',
  );
  au = await audit("user.role_changed", B);
  await ok(
    "Audit role change from/to keys",
    au[0]?.changes?.role?.from === "marketing_specialist" &&
      au[0]?.changes?.role?.to === "marketing_manager",
    JSON.stringify(au),
  );
  e = await asUser(A, `select public.assign_user_role('${B}','${MGR_ROLE}')`);
  await ok("Same role again refused", /already has this role/.test(e ?? ""), e);
  e = await asUser(A, `select public.assign_user_role('${A}','${STAFF_ROLE}')`);
  await ok("Cannot change own role", /own role/.test(e ?? ""), e);
  e = await asUser(B, `select public.assign_user_role('${A}','${STAFF_ROLE}')`);
  await ok("Non-administrator cannot assign roles", /Not allowed/.test(e ?? ""), e);
  await db.exec(`update public.roles set is_active=false where key='management'`);
  e = await asUser(
    A,
    `select public.assign_user_role('${B}', (select id from public.roles where key='management'))`,
  );
  await ok("Retired role cannot be assigned", /retired/.test(e ?? ""), e);
  await db.exec(`update public.roles set is_active=true where key='management'`);

  // Deactivate / reactivate
  e = await asUser(A, `select public.deactivate_user('${A}')`);
  await ok("Cannot deactivate yourself", /own account/.test(e ?? ""), e);
  e = await asUser(A, `select public.deactivate_user('${B}','r-5')`);
  await ok("Administrator deactivates a user", e === null, e);
  await ok(
    "Deactivated status and audit",
    (await q(`select status from public.profiles where id='${B}'`))[0].status === "deactivated" &&
      (await audit("user.deactivated", B)).length === 1,
  );
  e = await asUser(A, `select public.reactivate_user('${B}','r-6')`);
  await ok(
    "Administrator reactivates",
    e === null &&
      (await q(`select status, deactivated_at from public.profiles where id='${B}'`))[0].status ===
        "active",
    e,
  );
  e = await asUser(A, `select public.update_user_profile('${B}','  New Name ','r-7')`);
  await ok(
    "Display name updated (trimmed) and audited",
    e === null &&
      (await q(`select display_name from public.profiles where id='${B}'`))[0].display_name ===
        "New Name" &&
      (await audit("user.profile_updated", B)).length === 1,
    e,
  );

  // Last administrator through the RPCs: promote B to Administrator, then B deactivates A ok,
  // then A (deactivated) cannot act; B alone cannot be removed by anyone.
  await asUser(A, `select public.assign_user_role('${B}','${ADMIN_ROLE}')`);
  e = await asUser(B, `select public.deactivate_user('${A}')`);
  await ok("Second Administrator can deactivate the first", e === null, e);
  e = await asUser(A, `select public.reactivate_user('${A}')`);
  await ok("Deactivated Administrator can do nothing", /Not allowed/.test(e ?? ""), e);

  // Hook
  const hook = (uid, method) =>
    q(
      `select public.custom_access_token_hook(jsonb_build_object('user_id','${uid}','authentication_method','${method}','claims','{}'::jsonb)) r`,
    );
  let h = await hook(B, "password");
  await ok(
    "Hook: active user with own password -> claims unchanged",
    h[0].r.error === undefined && h[0].r.user_id === B,
    JSON.stringify(h),
  );
  h = await hook(A, "password");
  await ok(
    "Hook: deactivated user refused",
    h[0].r.error?.message === "account_deactivated",
    JSON.stringify(h),
  );
  h = await hook("00000000-0000-0000-0000-0000000000ff", "password");
  await ok(
    "Hook: account without a profile refused",
    h[0].r.error?.message === "account_not_provisioned",
    JSON.stringify(h),
  );
  await db.exec(
    `update public.profiles set must_change_password=true, temp_password_set_at=now()-interval '25 hours' where id='${B}'`,
  );
  h = await hook(B, "password");
  await ok(
    "Hook: expired temporary password refused for password sign-in",
    h[0].r.error?.message === "temporary_password_expired",
    JSON.stringify(h),
  );
  h = await hook(B, "token_refresh");
  await ok(
    "Hook: and for token refresh",
    h[0].r.error?.message === "temporary_password_expired",
    JSON.stringify(h),
  );
  h = await hook(B, "recovery");
  await ok(
    "Hook: recovery (Forgot password) still allowed",
    h[0].r.error === undefined,
    JSON.stringify(h),
  );
  e = await err(`select public.custom_access_token_hook('{}'::jsonb)`, B, "authenticated");
  await ok("Hook not callable by signed-in users", /permission denied/.test(e ?? ""), e);
  e = await err(
    `select public.custom_access_token_hook(jsonb_build_object('user_id','${B}','authentication_method','recovery'))`,
    null,
    "supabase_auth_admin",
  );
  await ok("Hook callable by supabase_auth_admin", e === null, e);

  // Migration 11: role_key. B is an active Administrator here (promoted above); give B back
  // an own password so B can act.
  await db.exec(
    `update public.profiles set must_change_password=false, temp_password_set_at=null where id='${B}'`,
  );
  const D = "b0000000-0000-0000-0000-00000000000d";
  e = await err(
    createUser(D, "d@example.test", {
      actor_id: B,
      display_name: "By Key",
      role_key: "marketing_specialist",
    }),
  );
  await ok("role_key accepted", e === null, e);
  await ok(
    "role_key resolved to the right role",
    (
      await q(
        `select r.key from public.user_roles ur join public.roles r on r.id=ur.role_id where ur.user_id='${D}'`,
      )
    )[0]?.key === "marketing_specialist",
  );
  e = await err(
    createUser(crypto.randomUUID(), "e@example.test", {
      actor_id: B,
      display_name: "X",
      role_key: "marketing_specialist",
      role_id: STAFF_ROLE,
    }),
  );
  await ok("Both role_id and role_key refused", /either role_id or role_key/.test(e ?? ""), e);
  e = await err(
    createUser(crypto.randomUUID(), "f@example.test", {
      actor_id: B,
      display_name: "X",
      role_key: "no_such_role",
    }),
  );
  await ok("Unknown role_key refused", /valid, active role/.test(e ?? ""), e);

  // Migration 12
  await ok(
    "Old insert-time functions removed",
    (
      await q(
        `select to_regprocedure('private.handle_auth_user_before_insert()') a, to_regprocedure('private.handle_auth_user_created()') b`,
      )
    )[0].a === null,
  );
  await ok(
    "Three accounts set up so far (A, B, D)",
    (await q(`select count(*)::int n from public.profiles`))[0].n === 3,
  );
  const before = (await q(`select count(*)::int n from auth.users`))[0].n;
  e = await err(
    `begin; insert into auth.users (email,encrypted_password,raw_user_meta_data) values ('invite@example.test','h','{"display_name":"Invited"}'); commit;`,
  );
  await ok(
    "Account created without provisioning (invite / social sign-in) refused at commit",
    /only be created by an Administrator/.test(e ?? ""),
    e,
  );
  await ok(
    "...and nothing is left behind",
    (await q(`select count(*)::int n from auth.users`))[0].n === before,
  );
  e = await err(
    `update auth.users set raw_app_meta_data = raw_app_meta_data || ${prov({ actor_id: B, display_name: "Again", role_key: "administrator" })} where id='${D}'`,
  );
  await ok(
    "Provisioning data on an account that is already set up is refused",
    /already set up/.test(e ?? ""),
    e,
  );
  await ok(
    "...and the account's role is unchanged",
    (
      await q(
        `select r.key from public.user_roles ur join public.roles r on r.id=ur.role_id where ur.user_id='${D}' and ur.revoked_at is null`,
      )
    )[0]?.key === "marketing_specialist",
  );
  const metaD = (
    await q(
      `select raw_app_meta_data m, email_confirmed_at is not null c, raw_user_meta_data u from auth.users where id='${D}'`,
    )
  )[0];
  await ok(
    "Later steps of the same creation (confirm, user metadata) still applied",
    metaD.c && metaD.u.email_verified === true && !("crm_provisioning" in metaD.m),
    JSON.stringify(metaD),
  );
  const G = crypto.randomUUID();
  e = await err(
    createUser(G, "g@example.test", {
      actor_id: B,
      display_name: "",
      role_key: "marketing_specialist",
    }),
  );
  await ok(
    "Invalid profile data (empty name) refuses the whole creation",
    e !== null && (await q(`select count(*)::int n from auth.users where id='${G}'`))[0].n === 0,
    e,
  );

  // Migration 13: password_reset_allowed (service_role only)
  const allowed = async (email, r) => {
    try {
      await db.exec(`set role ${r}`);
      return (await q(`select public.password_reset_allowed('${email}') a`))[0].a;
    } catch (e) {
      return "ERR " + e.message;
    } finally {
      await db.exec("reset role");
    }
  };
  await ok(
    "Reset allowed for an active account (case and spaces ignored)",
    (await allowed("  D@Example.TEST ", "service_role")) === true,
  );
  await ok(
    "Reset not allowed for an unknown email",
    (await allowed("nobody@example.test", "service_role")) === false,
  );
  await ok(
    "Reset not allowed for a deactivated account",
    (await allowed("a@example.test", "service_role")) === false,
  );
  await ok(
    "Signed-in users cannot ask (no account lookup from browsers)",
    /permission denied/.test(String(await allowed("d@example.test", "authenticated"))),
  );
  await ok(
    "Visitors cannot ask",
    /permission denied/.test(String(await allowed("d@example.test", "anon"))),
  );
});
