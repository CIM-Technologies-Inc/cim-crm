// Checks the Change History speed safeguards (migration 25): list_audit_logs stops counting
// at 1,000 matches (total_count 1,001 means "more than 1,000"), pages only through the first
// 1,000, keeps a stable newest-first order across pages (ties broken by id), still filters
// as before, and the date index matches that order. The 30-day default range is set by the
// app (src/lib/audit/list.ts), not by the database, so it is not checked here.
import { test } from "node:test";

import { checker, createTestDb } from "./helpers.mjs";

test("Change History speed safeguards", async (tt) => {
  const { db } = await createTestDb();
  const ok = checker(tt);

  const q = async (sql) => (await db.query(sql)).rows;
  const createUser = (id, email, o) => `begin;
    insert into auth.users (id,email,encrypted_password,raw_app_meta_data)
      values ('${id}','${email}','hash-temp','{"provider":"email","providers":["email"]}');
    update auth.users set raw_app_meta_data = raw_app_meta_data || jsonb_build_object('crm_provisioning', '${JSON.stringify(o)}'::jsonb) where id='${id}';
    update auth.users set email_confirmed_at = now() where id='${id}';
  commit;`;
  async function as(role, sub, sql) {
    try {
      await db.exec(
        `set role ${role}; select set_config('request.jwt.claim.sub','${sub ?? ""}',false);`,
      );
      return (await db.query(sql)).rows;
    } catch (e) {
      return `ERR ${e.code} ${e.message}`;
    } finally {
      await db.exec(`reset role; select set_config('request.jwt.claim.sub','',false);`);
    }
  }
  const errCode = (r, code) => typeof r === "string" && r.startsWith(`ERR ${code} `);
  const logs = (sub, args = "") =>
    as("authenticated", sub, `select * from public.list_audit_logs(${args})`);

  const A = "a1300000-0000-0000-0000-00000000000a"; // Administrator
  const S = "a1300000-0000-0000-0000-00000000000b"; // Marketing Specialist
  await db.exec(
    createUser(A, "admin@example.test", { display_name: "Ana Admin", role_key: "administrator" }),
  );
  await db.exec(`update auth.users set encrypted_password='own' where id='${A}'`);
  await db.exec(
    createUser(S, "sam@example.test", {
      actor_id: A,
      display_name: "Sam Specialist",
      role_key: "marketing_specialist",
    }),
  );
  await db.exec(
    `update auth.users set encrypted_password='own' where id in ('${A}','${S}');
     update public.profiles set must_change_password=false, temp_password_set_at=null
       where id in ('${A}','${S}')`,
  );

  // 1,100 sign-in entries about Sam in March 2026, one a minute, plus 30 in pairs that share
  // the same instant (to check that ties keep one order across pages) on 2026-04-01.
  await db.exec(`
    insert into public.audit_logs (occurred_at, actor_type, actor_id, action, resource_type, resource_id, summary)
    select timestamptz '2026-03-01 00:00+00' + make_interval(mins => g), 'user', '${S}',
           'auth.signed_in', 'user', '${S}', 'Signed in'
    from generate_series(1, 1100) g;
    insert into public.audit_logs (occurred_at, actor_type, actor_id, action, resource_type, resource_id, summary)
    select timestamptz '2026-04-01 08:00+00' + make_interval(mins => g / 2), 'user', '${S}',
           'auth.signed_out', 'user', '${S}', 'Signed out'
    from generate_series(0, 29) g;
  `);
  const all = (await q(`select count(*)::int n from public.audit_logs`))[0].n;

  // ------------------------------------------------------------- the cap
  let r = await logs(A);
  await ok(
    "More than 1,000 matches: total_count is 1,001 and the first page has 25",
    Array.isArray(r) && r.length === 25 && Number(r[0].total_count) === 1001 && all > 1001,
    Array.isArray(r) ? `${r.length} rows, total ${r[0]?.total_count}, all ${all}` : r,
  );
  await ok(
    "Columns are unchanged",
    Array.isArray(r) &&
      Object.keys(r[0]).sort().join(",") ===
        "about_id,about_name,action,actor_id,actor_name,actor_type,detail,id,occurred_at,summary,total_count",
    Array.isArray(r) && Object.keys(r[0]).join(","),
  );
  r = await logs(A, `p_from => '2026-04-01', p_to => '2026-04-01', p_tz => 'UTC'`);
  await ok(
    "Under the cap: the real total",
    Array.isArray(r) && r.length === 25 && Number(r[0].total_count) === 30,
    Array.isArray(r) ? `${r.length} rows, total ${r[0]?.total_count}` : r,
  );
  r = await logs(A, `p_event => 'auth.signed_out', p_about => 'sam', p_limit => 100`);
  await ok(
    "Filters still apply (event and the user it is about)",
    Array.isArray(r) &&
      r.length === 30 &&
      Number(r[0].total_count) === 30 &&
      r.every((x) => x.action === "auth.signed_out" && x.about_name === "Sam Specialist"),
    Array.isArray(r) ? `${r.length}` : r,
  );
  r = await logs(A, `p_actor => 'nobody-matches-this'`);
  await ok("No matches: no rows", Array.isArray(r) && r.length === 0, r);

  // ------------------------------------------------------------- paging up to the cap
  const expected = await q(`select id from public.audit_logs order by occurred_at desc, id desc`);
  r = await logs(A, `p_limit => 25, p_offset => 975`);
  await ok(
    "Page 40 (entries 976-1,000) is the 976th to 1,000th newest",
    Array.isArray(r) &&
      r.length === 25 &&
      r.map((x) => x.id).join() ===
        expected
          .slice(975, 1000)
          .map((x) => x.id)
          .join(),
    Array.isArray(r) ? r.length : r,
  );
  r = await logs(A, `p_limit => 25, p_offset => 990`);
  await ok(
    "A page that crosses the cap stops at the 1,000th entry",
    Array.isArray(r) && r.length === 10,
    Array.isArray(r) ? r.length : r,
  );
  r = await logs(A, `p_limit => 25, p_offset => 1000`);
  await ok("Past the cap: no rows", Array.isArray(r) && r.length === 0, r);

  // ------------------------------------------------------------- ties keep one order
  const tied = `p_event => 'auth.signed_out', p_limit => 4`;
  const pages = [];
  for (let offset = 0; offset < 30; offset += 4) {
    const page = await logs(A, `${tied}, p_offset => ${offset}`);
    pages.push(...(Array.isArray(page) ? page : []));
  }
  const ids = pages.map((x) => x.id);
  await ok(
    "Entries at the same instant: every entry once across pages, newest first then by id",
    ids.length === 30 &&
      new Set(ids).size === 30 &&
      pages.every(
        (x, i) =>
          i === 0 ||
          pages[i - 1].occurred_at > x.occurred_at ||
          (pages[i - 1].occurred_at.getTime() === x.occurred_at.getTime() &&
            pages[i - 1].id > x.id),
      ),
    `${ids.length} rows, ${new Set(ids).size} distinct`,
  );

  // ------------------------------------------------------------- unchanged checks
  r = await logs(S);
  await ok(
    "Still needs audit_logs.view",
    errCode(r, "42501") && /audit_logs\.view/.test(String(r)),
    r,
  );
  r = await as("anon", null, `select * from public.list_audit_logs()`);
  await ok("Signed-out visitors cannot call it", errCode(r, "42501"), r);
  r = await logs(A, `p_limit => 101`);
  await ok("Page size still limited to 100", errCode(r, "22023"), r);

  // ------------------------------------------------------------- index
  r = await q(
    `select indexname, indexdef from pg_indexes where schemaname = 'public' and tablename = 'audit_logs'`,
  );
  const names = r.map((x) => x.indexname);
  const def = r.find((x) => x.indexname === "audit_logs_occurred_at_id_idx")?.indexdef ?? "";
  await ok(
    "Date index replaced by one in the page's order (occurred_at desc, id desc)",
    !names.includes("audit_logs_occurred_at_idx") && /occurred_at DESC, id DESC/.test(def),
    names.join(", "),
  );
});
