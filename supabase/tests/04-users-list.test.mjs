// Checks list_users (migration 14): access, search, filters, sorting and paging.
import { test } from "node:test";

import { checker, createTestDb } from "./helpers.mjs";

test("list_users: the Users list", async (tt) => {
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
  async function as(roleName, sub, sql) {
    try {
      await db.exec(
        `set role ${roleName}; select set_config('request.jwt.claim.sub','${sub ?? ""}',false);`,
      );
      return (await db.query(sql)).rows;
    } catch (e) {
      return "ERR " + e.message;
    } finally {
      await db.exec(`reset role; select set_config('request.jwt.claim.sub','',false);`);
    }
  }
  const list = (sub, args = "") =>
    as("authenticated", sub, `select * from public.list_users(${args})`);
  const roleId = async (k) => (await q(`select id from public.roles where key='${k}'`))[0].id;

  const A = "c0000000-0000-0000-0000-00000000000a"; // Administrator
  const B = "c0000000-0000-0000-0000-00000000000b"; // Marketing Specialist, own password
  const C = "c0000000-0000-0000-0000-00000000000c"; // Marketing Specialist, temporary password
  const D = "c0000000-0000-0000-0000-00000000000d"; // Marketing Manager, deactivated
  const E = "c0000000-0000-0000-0000-00000000000e"; // name with % and _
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
      display_name: "carl staff",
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
  await ok("Setup: deactivate D", !String(r).startsWith("ERR"), r);
  await db.exec(
    createUser(E, "evan_100@example.test", {
      actor_id: A,
      display_name: "Evan 100% Sure",
      role_key: "marketing_specialist",
    }),
  );
  const STAFF = await roleId("marketing_specialist");

  // Access
  r = await list(A);
  await ok(
    "Administrator gets every user",
    Array.isArray(r) && r.length === 5 && r[0].total_count == 5,
    JSON.stringify(r),
  );
  await ok(
    "Default sort is by name, case-insensitive",
    Array.isArray(r) &&
      r.map((x) => x.display_name).join("|") ===
        "Ana Admin|Bea Staff|carl staff|Dina Manager|Evan 100% Sure",
    Array.isArray(r) && r.map((x) => x.display_name).join("|"),
  );
  const a = Array.isArray(r) && r.find((x) => x.id === A);
  await ok(
    "Row has role name, status, flag, last sign-in, created date",
    a &&
      a.role_name === "Administrator" &&
      a.status === "active" &&
      a.must_change_password === false &&
      a.last_sign_in_at &&
      a.created_at,
    JSON.stringify(a),
  );
  const c = Array.isArray(r) && r.find((x) => x.id === C);
  await ok(
    "Temporary password shows must_change_password = true and no last sign-in",
    c && c.must_change_password === true && c.last_sign_in_at === null,
    JSON.stringify(c),
  );
  await ok(
    "Only the listed columns are returned (nothing else from auth.users)",
    a &&
      Object.keys(a).sort().join(",") ===
        "created_at,display_name,email,id,last_sign_in_at,must_change_password,position,role_id,role_name,status,total_count",
    a && Object.keys(a).join(","),
  );
  r = await list(B);
  await ok(
    "A user without users.view is refused",
    /Not allowed: users.view is required/.test(String(r)),
    r,
  );
  r = await list(C);
  await ok("A user with a temporary password is refused", /Not allowed/.test(String(r)), r);
  r = await list(null);
  await ok("A signed-in role with no user is refused", /Not allowed/.test(String(r)), r);
  r = await as("anon", null, `select * from public.list_users()`);
  await ok("Visitors cannot call it", /permission denied/.test(String(r)), r);
  r = await as("authenticated", A, `select last_sign_in_at from auth.users`);
  await ok(
    "Signed-in users still cannot read auth.users directly",
    /permission denied/.test(String(r)),
    r,
  );
  await db.exec(`update auth.users set encrypted_password='temp-again' where id='${A}'`);
  await db.exec(
    `update public.profiles set must_change_password=true, temp_password_set_at=now() where id='${A}'`,
  );
  r = await list(A);
  await ok(
    "An Administrator back on a temporary password is refused",
    /Not allowed/.test(String(r)),
    r,
  );
  await db.exec(
    `update public.profiles set must_change_password=false, temp_password_set_at=null where id='${A}'`,
  );

  // Search
  r = await list(A, `p_search => 'STAFF'`);
  await ok(
    "Search matches name, any case",
    Array.isArray(r) && r.length === 2 && r[0].total_count == 2,
    JSON.stringify(r),
  );
  r = await list(A, `p_search => 'dina@'`);
  await ok(
    "Search matches email",
    Array.isArray(r) && r.length === 1 && r[0].id === D,
    JSON.stringify(r),
  );
  r = await list(A, `p_search => '100%'`);
  await ok(
    "% is matched literally",
    Array.isArray(r) && r.length === 1 && r[0].id === E,
    JSON.stringify(r),
  );
  r = await list(A, `p_search => '%'`);
  await ok(
    "A lone % does not match everything",
    Array.isArray(r) && r.length === 1,
    JSON.stringify(r),
  );
  r = await list(A, `p_search => 'n_1'`);
  await ok(
    "_ is matched literally",
    Array.isArray(r) && r.length === 1 && r[0].id === E,
    JSON.stringify(r),
  );
  r = await list(A, `p_search => '   '`);
  await ok("Blank search returns everyone", Array.isArray(r) && r.length === 5, JSON.stringify(r));
  r = await list(A, `p_search => '${"x".repeat(101)}'`);
  await ok("Search over 100 characters is refused", /too long/.test(String(r)), r);

  // Filters
  r = await list(A, `p_role_id => '${STAFF}'`);
  await ok(
    "Filter by role",
    Array.isArray(r) && r.length === 3 && r.every((x) => x.role_name === "Marketing Specialist"),
    JSON.stringify(r),
  );
  r = await list(A, `p_status => 'deactivated'`);
  await ok(
    "Filter by status",
    Array.isArray(r) && r.length === 1 && r[0].id === D,
    JSON.stringify(r),
  );
  r = await list(A, `p_status => 'active', p_role_id => '${STAFF}', p_search => 'bea'`);
  await ok(
    "Filters and search combine",
    Array.isArray(r) && r.length === 1 && r[0].id === B,
    JSON.stringify(r),
  );
  r = await list(A, `p_status => 'banned'`);
  await ok("Unknown status refused", /Unknown status/.test(String(r)), r);

  // Sort
  r = await list(A, `p_sort => 'last_sign_in', p_desc => true`);
  await ok(
    "Sort by last sign-in, newest first, never-signed-in last",
    Array.isArray(r) && r[0].id === B && r[1].id === A && r[4].last_sign_in_at === null,
    Array.isArray(r) && r.map((x) => x.email).join(","),
  );
  r = await list(A, `p_sort => 'last_sign_in'`);
  await ok(
    "Sort by last sign-in, oldest first, never-signed-in still last",
    Array.isArray(r) && r[0].id === A && r[1].id === B,
    Array.isArray(r) && r.map((x) => x.email).join(","),
  );
  r = await list(A, `p_sort => 'name', p_desc => true`);
  await ok(
    "Sort by name, Z to A",
    Array.isArray(r) && r[0].id === E && r[4].id === A,
    Array.isArray(r) && r.map((x) => x.email).join(","),
  );
  r = await list(A, `p_sort => 'email'`);
  await ok(
    "Sort by email",
    Array.isArray(r) &&
      r[0].email === "admin@example.test" &&
      r[4].email === "evan_100@example.test",
    Array.isArray(r) && r.map((x) => x.email).join(","),
  );
  r = await list(A, `p_sort => 'created', p_desc => true`);
  await ok("Sort by created date runs", Array.isArray(r) && r.length === 5, JSON.stringify(r));
  r = await list(A, `p_sort => 'password'`);
  await ok("Unknown sort refused", /Unknown sort/.test(String(r)), r);

  // Paging
  r = await list(A, `p_limit => 2, p_offset => 2`);
  await ok(
    "Page 2 of size 2 returns rows 3-4, total still 5",
    Array.isArray(r) &&
      r.length === 2 &&
      r[0].display_name === "carl staff" &&
      r[0].total_count == 5,
    JSON.stringify(r),
  );
  r = await list(A, `p_limit => 2, p_offset => 10`);
  await ok("Page past the end is empty", Array.isArray(r) && r.length === 0, JSON.stringify(r));
  r = await list(A, `p_limit => 101`);
  await ok("Page size over 100 refused", /Page size/.test(String(r)), r);
  r = await list(A, `p_limit => 0`);
  await ok("Page size 0 refused", /Page size/.test(String(r)), r);
  r = await list(A, `p_offset => -1`);
  await ok("Negative offset refused", /Offset/.test(String(r)), r);

  // No side effects
  const audits = (await q(`select count(*)::int n from public.audit_logs`))[0].n;
  await list(A);
  await ok(
    "Listing writes nothing to the change history",
    (await q(`select count(*)::int n from public.audit_logs`))[0].n === audits,
  );
});
