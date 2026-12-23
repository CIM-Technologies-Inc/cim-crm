// Checks the campaign types (migration 26): the twelve types are added and active, the list
// says where they came from, nothing is written to change history, an item already added on
// screen (any capitals) is not duplicated, a retired type stays retired, other items are
// kept, and running the migration again changes nothing.
import { test } from "node:test";
import fs from "node:fs";
import path from "node:path";

import { MIGRATIONS_DIR, checker, createTestDb, migrationFiles } from "./helpers.mjs";

const MIGRATION_26 = fs.readFileSync(
  path.join(
    MIGRATIONS_DIR,
    migrationFiles().find((f) => f.startsWith("20261223090026")),
  ),
  "utf8",
);

const TYPES = [
  "Email Marketing",
  "Forum",
  "Other",
  "Paid Ads",
  "Product Launch",
  "Promotion",
  "Seminar",
  "SEO",
  "Telemarketing",
  "Trade Show",
  "Webinar",
  "Workshop",
];

const types = async (db) =>
  (
    await db.query(
      `select name, status, code, created_by from public.list_items
       where list_key = 'campaign_types' order by lower(name), name`,
    )
  ).rows;

test("Campaign types", async (tt) => {
  const ok = checker(tt);

  // ------------------------------------------------------------- a fresh database
  const { db } = await createTestDb({ until: "20261223090026" });
  let r = await types(db);
  await ok(
    "The twelve types are there",
    JSON.stringify(r.map((t) => t.name)) === JSON.stringify(TYPES),
    r.map((t) => t.name),
  );
  await ok(
    "All active, with no code and no creator",
    r.every((t) => t.status === "active" && t.code === null && t.created_by === null),
    r,
  );
  let q = (await db.query(`select description from public.lists where key = 'campaign_types'`))
    .rows;
  await ok(
    "The list says where its values came from",
    q[0].description?.includes("product owner"),
    q,
  );
  q = (await db.query(`select count(*)::int n from public.audit_logs`)).rows;
  await ok("No change-history entries written", q[0].n === 0, q);
  q = (
    await db.query(
      `select count(*)::int n from public.list_items where list_key <> 'campaign_types'
       and list_key in ('brands','channels','industries','regions','currencies','reasons')`,
    )
  ).rows;
  const others = q[0].n;

  const before = JSON.stringify(await types(db));
  await db.exec(MIGRATION_26);
  await ok("Running it again changes nothing", JSON.stringify(await types(db)) === before);
  q = (
    await db.query(
      `select count(*)::int n from public.list_items where list_key <> 'campaign_types'
       and list_key in ('brands','channels','industries','regions','currencies','reasons')`,
    )
  ).rows;
  await ok("Other lists are not touched", q[0].n === others, q);

  // ------------------------------------------------------------- items already there
  // A database where someone added or retired types on screen before migration 26 ran.
  const { db: db2 } = await createTestDb({ until: "20261223090025" });
  await db2.exec(`
    update public.lists set description = 'Our own words' where key = 'campaign_types';
    insert into public.list_items (list_key, name) values
      ('campaign_types', 'webinar'), ('campaign_types', 'Sample Campaign Type');
    insert into public.list_items (list_key, name, status, retired_at)
      values ('campaign_types', 'SEO', 'retired', now());`);
  await db2.exec(MIGRATION_26);
  r = await types(db2);
  await ok(
    "13 items: ten added, the two on-screen ones kept, the retired one left",
    r.length === 13 && r.filter((t) => t.status === "active").length === 12,
    r.map((t) => `${t.name}:${t.status}`),
  );
  await ok(
    "An item added earlier (other capitals) is not duplicated",
    r.filter((t) => t.name.toLowerCase() === "webinar").length === 1 &&
      r.some((t) => t.name === "webinar"),
    r.map((t) => t.name),
  );
  await ok(
    "A retired type stays retired",
    r.filter((t) => t.name === "SEO").length === 1 &&
      r.find((t) => t.name === "SEO").status === "retired",
    r,
  );
  await ok(
    "Other items are kept",
    r.some((t) => t.name === "Sample Campaign Type"),
  );
  q = (await db2.query(`select description from public.lists where key = 'campaign_types'`)).rows;
  await ok("A description set on screen is kept", q[0].description === "Our own words", q);
});
