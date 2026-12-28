// Checks the user's position (migration 27): it follows the role until typed by hand, a typed
// position is kept when the role changes, typing the role's name or nothing goes back to
// following the role, only users.update can change it, every change is recorded, and the
// Users list, user page and suggestions show it.
import { test } from "node:test";

import { checker, createTestDb } from "./helpers.mjs";

test("User position: follows the role unless typed by hand", async (tt) => {
  const { db } = await createTestDb();
  const ok = checker(tt);

  const q = async (sql) => (await db.query(sql)).rows;
  const createUser = (id, email, o) => `begin;
    insert into auth.users (id,email,encrypted_password,raw_app_meta_data)
      values ('${id}','${email}','hash-temp','{"provider":"email","providers":["email"]}');
    update auth.users set raw_app_meta_data = raw_app_meta_data || jsonb_build_object('crm_provisioning', '${JSON.stringify(o)}'::jsonb) where id='${id}';
    update auth.users set email_confirmed_at = now() where id='${id}';
  commit;`;
  async function as(roleName, sub, sql) {
    const claims = JSON.stringify({ sub });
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
  const isErr = (r) => String(r).startsWith("ERR");
  const roleId = async (k) => (await q(`select id from public.roles where key='${k}'`))[0].id;
  const call = (sub, sql) => as("authenticated", sub, `select ${sql}`);
  const detail = async (id) =>
    (await as("authenticated", A, `select * from public.get_user_detail('${id}')`))[0];
  const stored = async (id) =>
    (await q(`select position from public.profiles where id='${id}'`))[0].position;
  const auditCount = async (id) =>
    Number((await q(`select count(*) n from public.audit_logs where resource_id='${id}'`))[0].n);
  const lastAudit = async (id, action) =>
    (
      await q(
        `select changes, metadata from public.audit_logs where resource_id='${id}' and action='${action}'
         order by occurred_at desc, id desc limit 1`,
      )
    )[0];

  const A = "d0000000-0000-0000-0000-00000000000a"; // Administrator
  const B = "d0000000-0000-0000-0000-00000000000b"; // Marketing Specialist, no position typed
  const C = "d0000000-0000-0000-0000-00000000000c"; // Marketing Specialist, typed position
  const D = "d0000000-0000-0000-0000-00000000000d"; // role name typed in other capitals
  const E = "d0000000-0000-0000-0000-00000000000e"; // position too long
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
  await db.exec(
    createUser(C, "carl@example.test", {
      actor_id: A,
      display_name: "Carl Staff",
      role_key: "marketing_specialist",
      position: "  Graphic Designer ",
    }),
  );
  await db.exec(
    createUser(D, "dan@example.test", {
      actor_id: A,
      display_name: "Dan Staff",
      role_key: "marketing_specialist",
      position: "marketing SPECIALIST",
    }),
  );
  await db.exec(
    `update auth.users set encrypted_password='own-' || id where id in ('${B}','${C}','${D}')`,
  );

  // ---- New accounts
  let r = await detail(B);
  await ok(
    "No position given: the role's name is shown and it follows the role",
    r.position === "Marketing Specialist" &&
      r.position_follows_role === true &&
      (await stored(B)) === null,
    JSON.stringify(r),
  );
  r = await detail(C);
  await ok(
    "A typed position is kept, trimmed",
    r.position === "Graphic Designer" && r.position_follows_role === false,
    JSON.stringify(r),
  );
  r = await lastAudit(C, "user.created");
  await ok(
    "User created entry records the position",
    r.changes.position.to === "Graphic Designer",
    JSON.stringify(r),
  );
  r = await lastAudit(B, "user.created");
  await ok(
    "User created entry records the role's name when no position was typed",
    r.changes.position.to === "Marketing Specialist",
    JSON.stringify(r),
  );
  await ok(
    "Typing the role's name (any capitals) means following the role",
    (await stored(D)) === null,
    await stored(D),
  );
  let threw = "";
  try {
    await db.exec(
      createUser(E, "eve@example.test", {
        actor_id: A,
        display_name: "Eve Staff",
        role_key: "marketing_specialist",
        position: "x".repeat(101),
      }),
    );
  } catch (e) {
    threw = e.message;
    await db.exec("rollback");
  }
  await ok(
    "A position over 100 characters refuses the new account",
    /100 characters/.test(threw) &&
      (await q(`select 1 from public.profiles where id='${E}'`)).length === 0,
    threw,
  );

  // ---- Typing a position
  let before = await auditCount(B);
  r = await call(A, `public.update_user_position('${B}', ' Content Writer ')`);
  await ok("Administrator sets B's position", !isErr(r), r);
  r = await detail(B);
  await ok(
    "The typed position is shown and no longer follows the role",
    r.position === "Content Writer" && r.position_follows_role === false,
    JSON.stringify(r),
  );
  r = await as("authenticated", A, `select * from public.list_user_history('${B}', 'changes', 1)`);
  await ok(
    "Position changed entry with a readable detail",
    Array.isArray(r) &&
      r[0].action === "user.position_changed" &&
      r[0].summary === "Position changed" &&
      r[0].detail === "Marketing Specialist → Content Writer",
    JSON.stringify(r),
  );
  await ok("One entry was written", (await auditCount(B)) === before + 1, await auditCount(B));
  before = await auditCount(B);
  r = await call(A, `public.update_user_position('${B}', 'Content Writer')`);
  await ok(
    "Saving the same position again records nothing",
    !isErr(r) && (await auditCount(B)) === before,
    r,
  );
  r = await call(A, `public.update_user_position('${B}', '   ')`);
  r = await detail(B);
  await ok(
    "Leaving it empty goes back to the role's name",
    r.position === "Marketing Specialist" && r.position_follows_role === true,
    JSON.stringify(r),
  );
  r = await lastAudit(B, "user.position_changed");
  await ok(
    "That change is recorded as following the role",
    r.changes.position.from === "Content Writer" &&
      r.changes.position.to === "Marketing Specialist" &&
      r.metadata.follows_role === true,
    JSON.stringify(r),
  );
  before = await auditCount(B);
  r = await call(A, `public.update_user_position('${B}', 'Marketing Specialist')`);
  await ok(
    "Typing the role's name while following it records nothing",
    !isErr(r) && (await auditCount(B)) === before && (await stored(B)) === null,
    r,
  );

  // ---- Refusals
  r = await call(B, `public.update_user_position('${C}', 'X')`);
  await ok(
    "Without users.update refused",
    /ERR 42501 Not allowed: users.update/.test(String(r)),
    r,
  );
  r = await call(A, `public.update_user_position('d0000000-0000-0000-0000-0000000000ff', 'X')`);
  await ok("Unknown user refused (P0002)", /ERR P0002 /.test(String(r)), r);
  r = await call(A, `public.update_user_position('${C}', '${"y".repeat(101)}')`);
  await ok("Over 100 characters refused (23514)", /ERR 23514 /.test(String(r)), r);
  r = await as("anon", null, `select public.update_user_position('${C}', 'X')`);
  await ok("Signed-out visitors cannot call it", /permission denied/.test(String(r)), r);

  // ---- Role changes
  const MGR = await roleId("marketing_manager");
  const STAFF = await roleId("marketing_specialist");
  before = await auditCount(B);
  r = await call(A, `public.assign_user_role('${B}', '${MGR}')`);
  await ok("Setup: B becomes Marketing Manager", !isErr(r), r);
  r = await detail(B);
  await ok(
    "A position that follows the role moves with it",
    r.position === "Marketing Manager" && r.position_follows_role === true,
    JSON.stringify(r),
  );
  r = await as("authenticated", A, `select * from public.list_user_history('${B}', 'changes', 1)`);
  await ok(
    "One role change entry, which says the position moved too",
    (await auditCount(B)) === before + 1 &&
      r[0].action === "user.role_changed" &&
      r[0].detail === "Marketing Specialist → Marketing Manager; position moves with the role",
    JSON.stringify(r),
  );
  r = await call(A, `public.assign_user_role('${C}', '${MGR}')`);
  r = await detail(C);
  await ok(
    "A typed position is kept when the role changes",
    r.position === "Graphic Designer" && r.position_follows_role === false,
    JSON.stringify(r),
  );
  r = await lastAudit(C, "user.role_changed");
  await ok("That role change entry has no position", !("position" in r.changes), JSON.stringify(r));
  r = await as(
    "authenticated",
    A,
    `select detail from public.list_user_history('${C}', 'changes', 1)`,
  );
  await ok(
    "...and its detail is just the roles",
    r[0].detail === "Marketing Specialist → Marketing Manager",
    JSON.stringify(r),
  );
  r = await call(A, `public.update_user_position('${C}', 'MARKETING specialist')`);
  await ok(
    "Setup: C's typed position is another role's name",
    (await stored(C)) === "MARKETING specialist",
    await stored(C),
  );
  r = await call(A, `public.assign_user_role('${C}', '${STAFF}')`);
  await ok(
    "When the new role has the typed name, the position follows the role from then on",
    !isErr(r) &&
      (await stored(C)) === null &&
      (await detail(C)).position === "Marketing Specialist",
    r,
  );

  // ---- Users list and suggestions
  await call(A, `public.update_user_position('${D}', 'SEO Specialist')`);
  r = await as("authenticated", A, `select id, position from public.list_users()`);
  await ok(
    "Users list shows the typed position or the role's name",
    Array.isArray(r) &&
      r.find((x) => x.id === D)?.position === "SEO Specialist" &&
      r.find((x) => x.id === B)?.position === "Marketing Manager",
    JSON.stringify(r),
  );
  r = await as("authenticated", A, `select id from public.list_users('seo spec')`);
  await ok(
    "Search finds users by position",
    Array.isArray(r) && r.length === 1 && r[0].id === D,
    JSON.stringify(r),
  );
  await db.exec(`update public.roles set is_active=false where key='marketing_intern'`);
  r = await as("authenticated", A, `select position from public.list_position_suggestions()`);
  const names = Array.isArray(r) ? r.map((x) => x.position) : [];
  await ok(
    "Suggestions: typed positions and active role names, once each, A to Z",
    names.includes("SEO Specialist") &&
      names.includes("Marketing Manager") &&
      names.filter((n) => n === "Marketing Manager").length === 1 &&
      names.join("|") ===
        [...names].sort((x, y) => x.toLowerCase().localeCompare(y.toLowerCase())).join("|"),
    JSON.stringify(names),
  );
  const intern = (await q(`select name from public.roles where key='marketing_intern'`))[0]?.name;
  await ok(
    "Suggestions leave out retired roles",
    intern !== undefined && !names.includes(intern),
    JSON.stringify({ intern, names }),
  );
  r = await as("authenticated", B, `select * from public.list_position_suggestions()`);
  await ok(
    "Suggestions need users.create or users.update",
    /ERR 42501 Not allowed/.test(String(r)),
    r,
  );
});
