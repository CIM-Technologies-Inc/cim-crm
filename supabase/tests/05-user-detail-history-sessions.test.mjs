// Checks get_user_detail, list_user_history, list_audit_logs and the session checks after an
// administrator resets a temporary password (migrations 15-18).
import { test } from "node:test";

import { checker, createTestDb } from "./helpers.mjs";

test("User page, change history search and session state", async (tt) => {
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
    const extra = typeof session === "string" ? { session_id: session } : (session ?? {});
    const claims = JSON.stringify({ sub, ...extra });
    try {
      await db.exec(
        `set role ${roleName}; select set_config('request.jwt.claim.sub','${sub ?? ""}',false); select set_config('request.jwt.claims','${claims}',false);`,
      );
      return (await db.query(sql)).rows;
    } catch (e) {
      return "ERR " + e.message;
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

  // ---- get_user_detail
  const detail = (sub, id) =>
    as("authenticated", sub, `select * from public.get_user_detail('${id}')`);
  r = await detail(A, B);
  const b = Array.isArray(r) && r[0];
  await ok(
    "Administrator loads a user",
    b && b.id === B && b.email === "bea@example.test" && b.display_name === "Bea Santos",
    JSON.stringify(r),
  );
  await ok(
    "Detail has current role, last sign-in, creator",
    b &&
      b.role_name === "Marketing Manager" &&
      b.last_sign_in_at &&
      b.created_by_name === "Ana Admin" &&
      b.status === "active",
    JSON.stringify(b),
  );
  await ok(
    "Only the listed columns are returned",
    b &&
      Object.keys(b).sort().join(",") ===
        "created_at,created_by_name,deactivated_at,deactivated_by_name,display_name,email,id,last_sign_in_at,must_change_password,password_changed_at,position,position_follows_role,role_id,role_name,status,temp_password_set_at",
    b && Object.keys(b).join(","),
  );
  r = await detail(A, D);
  await ok(
    "Deactivated user shows who deactivated them and when",
    Array.isArray(r) &&
      r[0].status === "deactivated" &&
      r[0].deactivated_at &&
      r[0].deactivated_by_name === "Ana Admin",
    JSON.stringify(r),
  );
  r = await detail(A, C);
  await ok(
    "Temporary password user shows the flag and set time",
    Array.isArray(r) &&
      r[0].must_change_password === true &&
      r[0].temp_password_set_at &&
      r[0].last_sign_in_at === null,
    JSON.stringify(r),
  );
  r = await detail(A, "c0000000-0000-0000-0000-0000000000ff");
  await ok("Unknown id returns no row", Array.isArray(r) && r.length === 0, JSON.stringify(r));
  r = await detail(B, A);
  await ok(
    "A user without users.view is refused",
    /Not allowed: users.view is required/.test(String(r)),
    r,
  );
  r = await detail(C, A);
  await ok("A user with a temporary password is refused", /Not allowed/.test(String(r)), r);
  r = await as("anon", null, `select * from public.get_user_detail('${A}')`);
  await ok("Signed-out visitors cannot call it", /permission denied/.test(String(r)), r);

  // ---- list_user_history
  const hist = (sub, id, args = "") =>
    as("authenticated", sub, `select * from public.list_user_history('${id}'${args})`);
  r = await hist(A, B);
  await ok(
    "Administrator reads B's history, newest first",
    Array.isArray(r) &&
      r.map((x) => x.action).join(",") ===
        "user.profile_updated,user.role_changed,user.password_changed,user.created",
    JSON.stringify(r?.map?.((x) => x.action)),
  );
  await ok(
    "Display name change has a readable detail",
    Array.isArray(r) && r[0].detail === "Bea Staff → Bea Santos" && r[0].actor_name === "Ana Admin",
    JSON.stringify(r[0]),
  );
  await ok(
    "Role change detail uses role names",
    Array.isArray(r) &&
      r[1].detail === "Marketing Specialist → Marketing Manager; position moves with the role",
    JSON.stringify(r[1]),
  );
  await ok(
    "Total count is returned",
    Array.isArray(r) && r[0].total_count == 4,
    JSON.stringify(r[0]),
  );
  await ok(
    "No metadata, changes or request id returned",
    Array.isArray(r) &&
      Object.keys(r[0]).sort().join(",") ===
        "action,actor_name,actor_type,detail,id,occurred_at,summary,total_count",
    Array.isArray(r) && Object.keys(r[0]).join(","),
  );
  r = await hist(A, B, ", 'all', 1, 1");
  await ok(
    "Paging works",
    Array.isArray(r) && r.length === 1 && r[0].action === "user.role_changed",
    JSON.stringify(r),
  );
  r = await hist(A, A);
  await ok(
    "Only entries about that user (not ones they made)",
    Array.isArray(r) && r.map((x) => x.action).join(",") === "user.password_changed,user.created",
    JSON.stringify(r?.map?.((x) => x.action)),
  );
  r = await hist(A, B, ", 'all', 0");
  await ok("Page size 0 is refused", /Page size/.test(String(r)), r);
  r = await hist(B, B);
  await ok(
    "A user without audit_logs.view is refused (also their own)",
    /Not allowed: audit_logs.view is required/.test(String(r)),
    r,
  );
  r = await as("anon", null, `select * from public.list_user_history('${A}')`);
  await ok("Signed-out visitors cannot call it", /permission denied/.test(String(r)), r);

  // ---- Migration 16: history filter
  r = await as("authenticated", B, `select public.log_audit_event('auth.signed_in')`);
  await ok("Setup: B signs in (logged)", !isErr(r), r);
  r = await as("authenticated", B, `select public.log_audit_event('auth.signed_out')`);
  await ok("Setup: B signs out (logged)", !isErr(r), r);
  r = await hist(A, B);
  await ok(
    "Default is all entries, 10 per page",
    Array.isArray(r) &&
      r.length === 6 &&
      r[0].total_count == 6 &&
      r[0].action === "auth.signed_out",
    JSON.stringify(r?.map?.((x) => x.action)),
  );
  r = await hist(A, B, ", 'changes'");
  await ok(
    "'changes' shows only account changes",
    Array.isArray(r) &&
      r.map((x) => x.action).join(",") ===
        "user.profile_updated,user.role_changed,user.password_changed,user.created" &&
      r[0].total_count == 4,
    JSON.stringify(r?.map?.((x) => x.action)),
  );
  r = await hist(A, B, ", 'sign_ins'");
  await ok(
    "'sign_ins' shows only sign-in activity",
    Array.isArray(r) &&
      r.map((x) => x.action).join(",") === "auth.signed_out,auth.signed_in" &&
      r[0].total_count == 2,
    JSON.stringify(r?.map?.((x) => x.action)),
  );
  r = await hist(A, B, ", 'changes', 2, 2");
  await ok(
    "Filter and paging together",
    Array.isArray(r) &&
      r.map((x) => x.action).join(",") === "user.password_changed,user.created" &&
      r[0].total_count == 4,
    JSON.stringify(r?.map?.((x) => x.action)),
  );
  r = await hist(A, B, ", null");
  await ok("A null filter means all", Array.isArray(r) && r.length === 6, JSON.stringify(r));
  r = await hist(A, B, ", 'everything'");
  await ok("An unknown filter is refused", /Unknown history filter/.test(String(r)), r);
  r = await hist(A, B, ", 'all', 101");
  await ok("Page size over 100 is refused", /Page size/.test(String(r)), r);
  r = await hist(B, B, ", 'changes'");
  await ok(
    "Filter still needs audit_logs.view",
    /Not allowed: audit_logs.view is required/.test(String(r)),
    r,
  );
  r = await q(`select count(*)::int n from pg_proc where proname = 'list_user_history'`);
  await ok("Only the new list_user_history exists", r[0].n === 1, JSON.stringify(r));

  // ---- Migration 17: list_audit_logs
  const logs = (sub, args = "") =>
    as("authenticated", sub, `select * from public.list_audit_logs(${args})`);
  // Fixed times for date-range tests: entries about C at known instants.
  await db.exec(`insert into public.audit_logs (occurred_at, actor_type, actor_id, action, resource_type, resource_id, summary)
    values ('2026-03-02 23:30+00','user','${C}','auth.signed_in','user','${C}','Signed in'),
           ('2026-03-03 16:30+00','user','${C}','auth.signed_in','user','${C}','Signed in'),
           ('2026-03-04 01:00+00','system',null,'auth.password_reset_requested','user','${C}','Password reset email sent')`);
  r = await logs(A);
  const total = Array.isArray(r) && Number(r[0].total_count);
  const all = (await q(`select count(*)::int n from public.audit_logs`))[0].n;
  await ok(
    "No filters: every entry, newest first, 25 per page",
    Array.isArray(r) &&
      total === all &&
      r.length === Math.min(25, all) &&
      new Date(r[0].occurred_at) >= new Date(r[r.length - 1].occurred_at),
    `${total} vs ${all}`,
  );
  await ok(
    "Columns are exactly the listed ones",
    Array.isArray(r) &&
      Object.keys(r[0]).sort().join(",") ===
        "about_id,about_name,action,actor_id,actor_name,actor_type,detail,id,occurred_at,summary,total_count",
    Array.isArray(r) && Object.keys(r[0]).join(","),
  );
  r = await logs(A, `p_from => '2026-03-03', p_to => '2026-03-03', p_tz => 'UTC'`);
  await ok(
    "Date range in UTC",
    Array.isArray(r) &&
      r.length === 1 &&
      r[0].occurred_at.toISOString() === "2026-03-03T16:30:00.000Z",
    JSON.stringify(r),
  );
  r = await logs(A, `p_from => '2026-03-03', p_to => '2026-03-03', p_tz => 'Asia/Manila'`);
  await ok(
    "Date range in the reader's time zone (Manila +8: 23:30 UTC on the 2nd is the 3rd; 16:30 UTC on the 3rd is the 4th)",
    Array.isArray(r) &&
      r.length === 1 &&
      r[0].occurred_at.toISOString() === "2026-03-02T23:30:00.000Z",
    JSON.stringify(r?.map?.((x) => x.occurred_at)),
  );
  r = await logs(A, `p_from => '2026-03-04', p_tz => 'UTC'`);
  await ok(
    "Only a start date",
    Array.isArray(r) &&
      r.some((x) => x.action === "auth.password_reset_requested") &&
      r.every((x) => new Date(x.occurred_at) >= new Date("2026-03-04T00:00:00Z")),
    JSON.stringify(r?.length),
  );
  r = await logs(A, `p_to => '2026-03-02', p_tz => 'UTC'`);
  await ok(
    "Only an end date (includes that whole day)",
    Array.isArray(r) &&
      r.length === 1 &&
      r[0].occurred_at.toISOString() === "2026-03-02T23:30:00.000Z",
    JSON.stringify(r),
  );
  r = await logs(A, `p_from => '2026-03-05', p_to => '2026-03-01'`);
  await ok("Start after end is refused", /start date is after the end date/.test(String(r)), r);
  r = await logs(A, `p_tz => 'Mars/Base'`);
  await ok("Unknown time zone is refused", /Unknown time zone/.test(String(r)), r);
  r = await logs(A, `p_event => 'changes'`);
  await ok(
    "Event group: changes",
    Array.isArray(r) && r.length > 0 && r.every((x) => x.action.startsWith("user.")),
    JSON.stringify(r?.map?.((x) => x.action)),
  );
  r = await logs(A, `p_event => 'sign_ins'`);
  await ok(
    "Event group: sign-in activity",
    Array.isArray(r) && r.length > 0 && r.every((x) => x.action.startsWith("auth.")),
    JSON.stringify(r?.map?.((x) => x.action)),
  );
  r = await logs(A, `p_event => 'user.role_changed'`);
  await ok(
    "One event, with readable detail",
    Array.isArray(r) &&
      r.length === 1 &&
      r[0].detail === "Marketing Specialist → Marketing Manager; position moves with the role" &&
      r[0].about_name === "Bea Santos" &&
      r[0].about_id === B &&
      r[0].actor_name === "Ana Admin",
    JSON.stringify(r),
  );
  r = await logs(A, `p_event => 'drop table'`);
  await ok("A malformed event is refused", /Unknown event/.test(String(r)), r);
  r = await logs(A, `p_about => 'carl@'`);
  await ok(
    "About: by email",
    Array.isArray(r) && r.length > 0 && r.every((x) => x.about_id === C),
    JSON.stringify(r?.map?.((x) => x.about_name)),
  );
  r = await logs(A, `p_about => 'SANTOS'`);
  await ok(
    "About: by name, any case",
    Array.isArray(r) && r.length > 0 && r.every((x) => x.about_id === B),
    JSON.stringify(r?.map?.((x) => x.about_name)),
  );
  r = await logs(A, `p_actor => 'ana admin', p_about => 'bea'`);
  await ok(
    "Done by plus About together",
    Array.isArray(r) && r.length > 0 && r.every((x) => x.actor_id === A && x.about_id === B),
    JSON.stringify(r?.map?.((x) => [x.actor_name, x.about_name])),
  );
  r = await logs(A, `p_about => '%'`);
  await ok("% is matched literally", Array.isArray(r) && r.length === 0, JSON.stringify(r?.length));
  r = await logs(A, `p_event => 'changes', p_limit => 2, p_offset => 2`);
  const changesTotal = (
    await q(`select count(*)::int n from public.audit_logs where action like 'user.%'`)
  )[0].n;
  await ok(
    "Paging keeps the filtered total",
    Array.isArray(r) && r.length === 2 && Number(r[0].total_count) === changesTotal,
    JSON.stringify(r?.length),
  );
  r = await logs(A, `p_about => '${"x".repeat(101)}'`);
  await ok("Search over 100 characters is refused", /too long/.test(String(r)), r);
  r = await logs(A, `p_limit => 101`);
  await ok("Page size over 100 is refused", /Page size/.test(String(r)), r);
  r = await logs(B);
  await ok(
    "A user without audit_logs.view is refused",
    /Not allowed: audit_logs.view is required/.test(String(r)),
    r,
  );
  r = await logs(C);
  await ok("A user with a temporary password is refused", /Not allowed/.test(String(r)), r);
  r = await as("anon", null, `select * from public.list_audit_logs()`);
  await ok("Signed-out visitors cannot call it", /permission denied/.test(String(r)), r);
  r = await hist(A, B, ", 'changes'");
  await ok(
    "list_user_history still gives the same detail through audit_detail",
    Array.isArray(r) &&
      r.find((x) => x.action === "user.role_changed")?.detail ===
        "Marketing Specialist → Marketing Manager; position moves with the role",
    JSON.stringify(r),
  );
  r = await as("authenticated", A, `select private.audit_detail('user.role_changed', '{}'::jsonb)`);
  await ok(
    "The private helper cannot be called by clients",
    /permission denied/.test(String(r)),
    r,
  );

  // ---- Old sessions after an Administrator reset
  const S_OLD = "50000000-0000-0000-0000-000000000001";
  const S_NEW = "50000000-0000-0000-0000-000000000002";
  const S_A = "50000000-0000-0000-0000-00000000000a";
  await db.exec(
    `insert into auth.sessions (id, user_id, created_at) values ('${S_OLD}', '${B}', clock_timestamp()), ('${S_A}', '${A}', clock_timestamp())`,
  );
  const state = (sub, session) =>
    as("authenticated", sub, `select * from public.my_account_state()`, session);
  r = await state(B, S_OLD);
  await ok(
    "Before any reset the session is not superseded",
    Array.isArray(r) && r[0].session_superseded === false && r[0].status === "active",
    JSON.stringify(r),
  );
  await ok(
    "my_account_state has the session columns and the idle sign-out",
    Array.isArray(r) &&
      Object.keys(r[0]).sort().join(",") ===
        "idle_timeout_hours,must_change_password,session_ended,session_superseded,status,temp_password_expired" &&
      r[0].idle_timeout_hours === 8 &&
      r[0].session_ended === false,
    Array.isArray(r) && Object.keys(r[0]).join(","),
  );
  r = await as("authenticated", A, `select public.begin_temporary_password_reset('${B}')`);
  await ok("Administrator starts a reset for B", !isErr(r), r);
  await db.exec(`update auth.users set encrypted_password='temp-2' where id='${B}'`);
  r = await q(
    `select must_change_password, temp_password_set_at from public.profiles where id='${B}'`,
  );
  await ok(
    "The reset set a new temporary password",
    r[0].must_change_password === true && r[0].temp_password_set_at,
    JSON.stringify(r),
  );
  r = await state(B, S_OLD);
  await ok(
    "B's old session is now superseded",
    Array.isArray(r) && r[0].session_superseded === true,
    JSON.stringify(r),
  );
  await db.exec(
    `insert into auth.sessions (id, user_id, created_at) values ('${S_NEW}', '${B}', clock_timestamp() + interval '1 second')`,
  );
  r = await state(B, S_NEW);
  await ok(
    "A new sign-in after the reset is not superseded",
    Array.isArray(r) && r[0].session_superseded === false && r[0].must_change_password === true,
    JSON.stringify(r),
  );
  r = await state(B, null);
  await ok(
    "No session id in the token: not superseded",
    Array.isArray(r) && r[0].session_superseded === false,
    JSON.stringify(r),
  );
  r = await state(B, S_A);
  await ok(
    "Another user's session id does not count",
    Array.isArray(r) && r[0].session_superseded === false,
    JSON.stringify(r),
  );
  r = await state(A, S_A);
  await ok(
    "Administrator's own session is unaffected",
    Array.isArray(r) && r[0].session_superseded === false,
    JSON.stringify(r),
  );
  r = await state(C, null);
  await ok(
    "First sign-in user with no session row is unaffected",
    Array.isArray(r) && r[0].session_superseded === false,
    JSON.stringify(r),
  );

  const hook = async (user, method, session) => {
    const ev = JSON.stringify({
      user_id: user,
      authentication_method: method,
      claims: { sub: user, session_id: session },
    });
    await db.exec("set role supabase_auth_admin");
    try {
      return (await db.query(`select public.custom_access_token_hook('${ev}'::jsonb) as r`)).rows[0]
        .r;
    } catch (e) {
      return "ERR " + e.message;
    } finally {
      await db.exec("reset role");
    }
  };
  r = await hook(B, "token_refresh", S_OLD);
  await ok(
    "Hook refuses to refresh B's old session",
    r?.error?.message === "session_superseded",
    JSON.stringify(r),
  );
  r = await hook(B, "token_refresh", S_NEW);
  await ok("Hook refreshes B's new session", r && !r.error && r.user_id === B, JSON.stringify(r));
  r = await hook(B, "password", S_NEW);
  await ok("Hook allows a password sign-in", r && !r.error, JSON.stringify(r));
  r = await hook(A, "token_refresh", S_A);
  await ok("Hook refreshes the Administrator's session", r && !r.error, JSON.stringify(r));
  r = await hook(D, "token_refresh", null);
  await ok(
    "Hook still refuses a deactivated user",
    r?.error?.message === "account_deactivated",
    JSON.stringify(r),
  );
  await db.exec(`update auth.users set encrypted_password='own-b-2' where id='${B}'`);
  r = await state(B, S_OLD);
  await ok(
    "After B sets their own password, old sessions are no longer flagged by this check",
    Array.isArray(r) && r[0].session_superseded === false && r[0].must_change_password === false,
    JSON.stringify(r),
  );
  r = await as(
    "authenticated",
    B,
    `select private.session_predates_temp_password('${B}', '${S_OLD}')`,
  );
  await ok(
    "The private helper cannot be called by clients",
    /permission denied/.test(String(r)),
    r,
  );

  // ---- Migration 18: sessions Supabase Auth deleted
  const epoch = (d) => Math.floor(d.getTime() / 1000);
  const tempSet = async (id) =>
    new Date((await q(`select temp_password_set_at t from public.profiles where id='${id}'`))[0].t);
  // B has a temporary password again (admin reset), and Supabase deletes B's sessions.
  r = await as("authenticated", A, `select public.begin_temporary_password_reset('${B}')`);
  await ok("M18 setup: Administrator resets B again", !isErr(r), r);
  await db.exec(`update auth.users set encrypted_password='temp-3' where id='${B}'`);
  const S_GONE = "50000000-0000-0000-0000-0000000000a1";
  let t3 = await tempSet(B);
  const before = epoch(t3) - 60,
    after = epoch(t3) + 60;
  r = await state(B, { session_id: S_GONE, iat: before });
  await ok(
    "Deleted session, token issued before the reset: superseded",
    Array.isArray(r) && r[0].session_superseded === true && r[0].session_ended === false,
    JSON.stringify(r),
  );
  r = await state(B, { session_id: S_GONE, iat: after });
  await ok(
    "Deleted session, token issued after the reset: ended",
    Array.isArray(r) && r[0].session_superseded === false && r[0].session_ended === true,
    JSON.stringify(r),
  );
  r = await state(B, { session_id: S_GONE });
  await ok(
    "Deleted session, no iat: ended (not superseded)",
    Array.isArray(r) && r[0].session_superseded === false && r[0].session_ended === true,
    JSON.stringify(r),
  );
  const S_B3 = "50000000-0000-0000-0000-0000000000b3";
  await db.exec(
    `insert into auth.sessions (id, user_id, created_at) values ('${S_B3}', '${B}', clock_timestamp() + interval '2 seconds')`,
  );
  r = await state(B, { session_id: S_B3, iat: before });
  await ok(
    "Existing session created after the reset wins over an old iat: ok",
    Array.isArray(r) && r[0].session_superseded === false && r[0].session_ended === false,
    JSON.stringify(r),
  );
  r = await state(B, { session_id: S_OLD, iat: after });
  await ok(
    "Existing session created before the reset: superseded even with a new iat",
    Array.isArray(r) && r[0].session_superseded === true,
    JSON.stringify(r),
  );
  r = await state(A, { session_id: S_GONE, iat: before });
  await ok(
    "No temporary password, session deleted: ended",
    Array.isArray(r) && r[0].session_superseded === false && r[0].session_ended === true,
    JSON.stringify(r),
  );
  r = await state(A, { session_id: S_A, iat: before });
  await ok(
    "No temporary password, session exists: ok",
    Array.isArray(r) && r[0].session_superseded === false && r[0].session_ended === false,
    JSON.stringify(r),
  );
  r = await state(A, { iat: before });
  await ok(
    "No session id at all: ok",
    Array.isArray(r) && r[0].session_superseded === false && r[0].session_ended === false,
    JSON.stringify(r),
  );
  r = await state(B, { session_id: S_A, iat: after });
  await ok(
    "Another user's session id counts as not found",
    Array.isArray(r) && r[0].session_ended === true && r[0].session_superseded === false,
    JSON.stringify(r),
  );
  r = await as("authenticated", B, `select private.session_state('${B}', null, null)`);
  await ok(
    "The private helper cannot be called by clients",
    /permission denied/.test(String(r)),
    r,
  );
});
