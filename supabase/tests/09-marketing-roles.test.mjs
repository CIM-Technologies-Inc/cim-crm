// Checks the Marketing team's roles (migration 20, OD-5): the migration stops while a user
// still holds Marketing Staff; afterwards there are nine active roles in order, Marketing
// Staff is retired but kept, nobody can be given it, Management has view-only admin
// permissions, the new roles have none, and running the migration again changes nothing.
import { test } from "node:test";
import fs from "node:fs";
import path from "node:path";

import { MIGRATIONS_DIR, checker, createTestDb, migrationFiles } from "./helpers.mjs";

const MIGRATION_20 = fs.readFileSync(
  path.join(
    MIGRATIONS_DIR,
    migrationFiles().find((f) => f.startsWith("20261221090020")),
  ),
  "utf8",
);

test("Marketing roles", async (tt) => {
  // Start before migration 20, so a user can hold Marketing Staff when it runs.
  const { db } = await createTestDb({ until: "20261217090019" });
  const ok = checker(tt);

  const q = async (sql) => (await db.query(sql)).rows;
  async function err(sql, sub = null) {
    try {
      if (sub)
        await db.exec(
          `set role authenticated; select set_config('request.jwt.claim.sub','${sub}',false);`,
        );
      await db.exec(sql);
      return null;
    } catch (e) {
      try {
        await db.exec("rollback");
      } catch {}
      return `${e.code} ${e.message}`;
    } finally {
      await db.exec(`reset role; select set_config('request.jwt.claim.sub','',false);`);
    }
  }
  const createUser = (id, email, o) => `begin;
    insert into auth.users (id,email,encrypted_password,raw_app_meta_data)
      values ('${id}','${email}','hash-temp','{"provider":"email","providers":["email"]}');
    update auth.users set raw_app_meta_data = raw_app_meta_data || jsonb_build_object('crm_provisioning', '${JSON.stringify(o)}'::jsonb) where id='${id}';
    update auth.users set email_confirmed_at = now() where id='${id}';
  commit;`;
  const roleId = async (k) => (await q(`select id from public.roles where key='${k}'`))[0].id;
  const grants = async (k) =>
    (
      await q(`select p.key from public.role_permissions rp
        join public.roles r on r.id = rp.role_id join public.permissions p on p.id = rp.permission_id
        where r.key='${k}' order by p.key`)
    ).map((r) => r.key);
  const snapshot = async () =>
    JSON.stringify(
      await q(`select r.key, r.name, r.description, r.is_active, r.sort_order,
        (select count(*)::int from public.role_permissions rp where rp.role_id = r.id) grants
        from public.roles r order by r.key`),
    );

  const A = "f0000000-0000-0000-0000-00000000000a"; // Administrator, own password
  const B = "f0000000-0000-0000-0000-00000000000b"; // Marketing Staff, then Marketing Manager
  const M = "f0000000-0000-0000-0000-00000000000c"; // Management, own password
  await db.exec(
    createUser(A, "admin@example.test", { display_name: "Ana Admin", role_key: "administrator" }),
  );
  await db.exec(`update auth.users set encrypted_password='own-a' where id='${A}'`);
  await db.exec(
    createUser(B, "bea@example.test", {
      actor_id: A,
      display_name: "Bea Santos",
      role_key: "marketing_staff",
    }),
  );

  // ------------------------------------------------------------- safeguard
  let e = await err(MIGRATION_20);
  await ok(
    "Migration 20 stops while a user still holds Marketing Staff",
    /^23514 Move every user off Marketing Staff/.test(e ?? ""),
    e,
  );
  let r = await q(`select count(*)::int n from public.roles`);
  await ok("Nothing changed when it stopped", r[0].n === 6, r);

  e = await err(`select public.assign_user_role('${B}','${await roleId("marketing_manager")}')`, A);
  await ok("The user is moved to Marketing Manager", e === null, e);
  e = await err(MIGRATION_20);
  await ok("Migration 20 runs once nobody holds Marketing Staff", e === null, e);

  // ------------------------------------------------------------- roles
  r = await q(`select key, name, is_active from public.roles order by sort_order, name`);
  await ok(
    "Nine active roles in order, then Marketing Staff retired",
    JSON.stringify(r.map((x) => [x.key, x.is_active])) ===
      JSON.stringify([
        ["administrator", true],
        ["management", true],
        ["marketing_director", true],
        ["marketing_manager", true],
        ["marketing_specialist", true],
        ["marketing_associate", true],
        ["marketing_intern", true],
        ["sales_manager", true],
        ["sales_representative", true],
        ["marketing_staff", false],
      ]),
    r,
  );
  r = await q(`select count(*)::int n from public.roles where description is null`);
  await ok("Every role has a description", r[0].n === 0, r);
  r = await q(`select r.key from public.user_roles ur join public.roles r on r.id = ur.role_id
    where ur.user_id='${B}' order by ur.assigned_at`);
  await ok(
    "The user's history still shows Marketing Staff, then Marketing Manager",
    JSON.stringify(r.map((x) => x.key)) === '["marketing_staff","marketing_manager"]',
    r,
  );

  // ------------------------------------------------------------- retired role
  e = await err(
    createUser("f0000000-0000-0000-0000-00000000000d", "dan@example.test", {
      actor_id: A,
      display_name: "Dan Cruz",
      role_key: "marketing_staff",
    }),
  );
  await ok("A new user cannot be given Marketing Staff", /^22023 /.test(e ?? ""), e);
  e = await err(`select public.assign_user_role('${B}','${await roleId("marketing_staff")}')`, A);
  await ok("An existing user cannot be moved to Marketing Staff", /retired/.test(e ?? ""), e);

  // ------------------------------------------------------------- permissions
  await ok(
    "Management: view only (users, roles, change history, settings)",
    JSON.stringify(await grants("management")) ===
      JSON.stringify(["audit_logs.view", "roles.view", "settings.view", "users.view"]),
    await grants("management"),
  );
  for (const k of [
    "marketing_director",
    "marketing_manager",
    "marketing_specialist",
    "marketing_associate",
    "marketing_intern",
    "sales_manager",
    "sales_representative",
  ]) {
    const g = await grants(k);
    await ok(`${k}: no permissions yet`, g.length === 0, g);
  }
  r = await grants("administrator");
  await ok("Administrator keeps all 10 permissions", r.length === 10, r);

  // A Management user can view but not change anything in the admin area.
  e = await err(
    createUser(M, "mia@example.test", {
      actor_id: A,
      display_name: "Mia Reyes",
      role_key: "management",
    }),
  );
  await ok("A Management user can be created", e === null, e);
  await db.exec(
    `update auth.users set encrypted_password='own-m' where id='${M}';
     update public.profiles set must_change_password=false where id='${M}'`,
  );
  await db.exec(`set role authenticated; select set_config('request.jwt.claim.sub','${M}',false);`);
  r = (await q(`select public.my_permissions() k`)).map((x) => x.k);
  await db.exec(`reset role; select set_config('request.jwt.claim.sub','',false);`);
  await ok(
    "The Management user holds exactly the four view permissions",
    JSON.stringify(r) ===
      JSON.stringify(["audit_logs.view", "roles.view", "settings.view", "users.view"]),
    r,
  );
  e = await err(
    `select public.assign_user_role('${B}','${await roleId("marketing_director")}')`,
    M,
  );
  await ok("Management cannot change roles", /Not allowed/.test(e ?? ""), e);

  // ------------------------------------------------------------- idempotent
  const before = await snapshot();
  e = await err(MIGRATION_20);
  await ok("Running migration 20 again succeeds", e === null, e);
  await ok("Running it again changes nothing", (await snapshot()) === before);
});
