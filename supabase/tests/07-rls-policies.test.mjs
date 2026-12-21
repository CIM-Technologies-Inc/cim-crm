// Checks Row Level Security with every migration applied: which rows each kind of user can
// read from each table, and that no client (not even an Administrator, nor the secret key's
// service_role) can write the tables directly. Writes go only through the database functions.
import { test } from "node:test";

import { checker, createTestDb } from "./helpers.mjs";

const TABLES = ["profiles", "roles", "permissions", "role_permissions", "user_roles", "audit_logs"];

test("Row level security: reads per user and no direct writes", async (tt) => {
  const { db } = await createTestDb();
  const ok = checker(tt);

  const q = async (sql) => (await db.query(sql)).rows;
  const createUser = (id, email, o) => `begin;
    insert into auth.users (id,email,encrypted_password,raw_app_meta_data)
      values ('${id}','${email}','hash-temp','{"provider":"email","providers":["email"]}');
    update auth.users set raw_app_meta_data = raw_app_meta_data || jsonb_build_object('crm_provisioning', '${JSON.stringify(o)}'::jsonb) where id='${id}';
    update auth.users set email_confirmed_at = now() where id='${id}';
  commit;`;
  // Run SQL as a database role, signed in as `sub` (or nobody); returns rows or "ERR message".
  async function as(roleName, sub, sql) {
    const claims = JSON.stringify(sub ? { sub } : {});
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
  const denied = (r) => typeof r === "string" && /permission denied/.test(r);
  const count = async (roleName, sub, table) => {
    const r = await as(roleName, sub, `select count(*)::int as n from public.${table}`);
    return typeof r === "string" ? r : r[0].n;
  };

  const A = "d0000000-0000-0000-0000-00000000000a"; // Administrator, own password
  const B = "d0000000-0000-0000-0000-00000000000b"; // Marketing Specialist, own password
  const C = "d0000000-0000-0000-0000-00000000000c"; // Marketing Specialist, still on a temporary password
  const D = "d0000000-0000-0000-0000-00000000000d"; // Marketing Manager, deactivated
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
  await db.exec(
    createUser(D, "dina@example.test", {
      actor_id: A,
      display_name: "Dina Manager",
      role_key: "marketing_manager",
    }),
  );
  await db.exec(`update auth.users set encrypted_password='own-d' where id='${D}'`);
  const setup = await as("authenticated", A, `select public.deactivate_user('${D}')`);
  await ok("Setup: D deactivated", typeof setup !== "string", setup);

  // What the table owner sees, to compare with each user's view.
  const total = {};
  for (const t of TABLES) total[t] = (await q(`select count(*)::int as n from public.${t}`))[0].n;
  await ok(
    "Setup: every table has rows",
    TABLES.every((t) => total[t] > 0),
    total,
  );

  // --- Administrator: users.view, roles.view and audit_logs.view, so reads everything ---
  for (const t of TABLES) {
    const n = await count("authenticated", A, t);
    await ok(`Administrator reads all of ${t}`, n === total[t], `saw ${n} of ${total[t]}`);
  }

  // --- Staff with their own password and no permissions: only their own rows ---
  const ownExpect = {
    profiles: 1,
    roles: 1,
    permissions: 0,
    role_permissions: 0,
    user_roles: 1,
    audit_logs: 0,
  };
  for (const t of TABLES) {
    const n = await count("authenticated", B, t);
    await ok(
      `Staff without permissions reads ${ownExpect[t]} row(s) of ${t}`,
      n === ownExpect[t],
      `saw ${n}`,
    );
  }
  let r = await as("authenticated", B, `select id from public.profiles`);
  await ok("Staff's one profile row is their own", r.length === 1 && r[0].id === B, r);
  r = await as("authenticated", B, `select r.key from public.roles r`);
  await ok(
    "Staff's one role row is their current role",
    r.length === 1 && r[0].key === "marketing_specialist",
    r,
  );

  // --- Temporary password: may read only their own profile (the Set your password page) ---
  for (const t of TABLES) {
    const want = t === "profiles" ? 1 : 0;
    const n = await count("authenticated", C, t);
    await ok(`Temporary password user reads ${want} row(s) of ${t}`, n === want, `saw ${n}`);
  }

  // --- Deactivated: only their own profile (so the app can show why they are signed out) ---
  for (const t of TABLES) {
    const want = t === "profiles" ? 1 : 0;
    const n = await count("authenticated", D, t);
    await ok(`Deactivated user reads ${want} row(s) of ${t}`, n === want, `saw ${n}`);
  }

  // --- Not signed in (anon) and the secret key's role (service_role): no table access ---
  for (const t of TABLES) {
    await ok(`Signed-out visitor cannot read ${t}`, denied(await count("anon", null, t)));
    await ok(`service_role cannot read ${t}`, denied(await count("service_role", null, t)));
  }
  // Signed in, but with no user id in the token: the policies match nothing.
  for (const t of TABLES) {
    const n = await count("authenticated", null, t);
    await ok(`Session without a user id reads nothing from ${t}`, n === 0, `saw ${n}`);
  }

  // --- Direct writes are refused for every client role, the Administrator included ---
  const writes = {
    profiles: [
      `insert into public.profiles (id,email,display_name) values (gen_random_uuid(),'x@example.test','X')`,
      `update public.profiles set display_name='Changed' where id='${B}'`,
      `delete from public.profiles where id='${B}'`,
    ],
    roles: [
      `insert into public.roles (key,name) values ('new_role','New role')`,
      `update public.roles set name='Changed' where key='marketing_specialist'`,
      `delete from public.roles where key='management'`,
    ],
    permissions: [
      `insert into public.permissions (key,module,action,description) values ('x.view','x','view','x')`,
      `update public.permissions set description='Changed' where key='users.view'`,
      `delete from public.permissions where key='users.view'`,
    ],
    role_permissions: [
      `insert into public.role_permissions (role_id,permission_id) select r.id, p.id from public.roles r, public.permissions p where r.key='marketing_specialist' and p.key='users.view'`,
      `delete from public.role_permissions`,
    ],
    user_roles: [
      `insert into public.user_roles (user_id,role_id) select '${C}', id from public.roles where key='administrator'`,
      `update public.user_roles set revoked_at=now(), revoked_by='${A}' where user_id='${B}'`,
      `delete from public.user_roles where user_id='${B}'`,
    ],
    audit_logs: [
      `insert into public.audit_logs (actor_type,action,resource_type,summary) values ('system','user.created','user','fake')`,
      `update public.audit_logs set summary='changed'`,
      `delete from public.audit_logs`,
    ],
  };
  const writers = [
    ["Administrator", "authenticated", A],
    ["Staff", "authenticated", B],
    ["Signed-out visitor", "anon", null],
    ["service_role", "service_role", null],
  ];
  for (const [label, roleName, sub] of writers) {
    for (const t of TABLES) {
      for (const sql of writes[t]) {
        const verb = sql.trim().split(" ")[0].toUpperCase();
        r = await as(roleName, sub, sql);
        await ok(`${label} cannot ${verb} ${t} directly`, denied(r), r);
      }
    }
  }

  // Nothing above changed the data.
  const after = {};
  for (const t of TABLES) after[t] = (await q(`select count(*)::int as n from public.${t}`))[0].n;
  await ok(
    "Row counts unchanged after the refused writes",
    TABLES.every((t) => after[t] === total[t]),
    after,
  );
  r = await q(`select display_name from public.profiles where id='${B}'`);
  await ok("Staff profile unchanged", r[0].display_name === "Bea Staff", r);
});
