// Checks the list values from the Marketing requirements (migration 22): the number of items
// in each list, the new Regions list, that the lists the document doesn't cover are left
// alone, that an item already added on screen (any capitals) is not duplicated, that a
// retired item stays retired, and that running the migration again changes nothing.
import { test } from "node:test";
import fs from "node:fs";
import path from "node:path";

import { MIGRATIONS_DIR, checker, createTestDb, migrationFiles } from "./helpers.mjs";

const MIGRATION_22 = fs.readFileSync(
  path.join(
    MIGRATIONS_DIR,
    migrationFiles().find((f) => f.startsWith("20261222090022")),
  ),
  "utf8",
);

const counts = async (db) =>
  Object.fromEntries(
    (
      await db.query(`select l.key, count(i.id)::int n,
        count(i.id) filter (where i.status = 'active')::int active
        from public.lists l left join public.list_items i on i.list_key = l.key
        group by l.key order by l.key`)
    ).rows.map((r) => [r.key, `${r.n}/${r.active}`]),
  );

test("List values from the Marketing requirements", async (tt) => {
  const ok = checker(tt);

  // ------------------------------------------------------------- a fresh database
  // Up to migration 22 (migration 23 adds currencies).
  const { db } = await createTestDb({ until: "20261222090022" });
  let c = await counts(db);
  await ok(
    "Brands 19, Channels 20, Industries 5, Regions 6; Reasons, Campaign types, Currencies empty",
    JSON.stringify(c) ===
      JSON.stringify({
        brands: "19/19",
        campaign_types: "0/0",
        channels: "20/20",
        currencies: "0/0",
        industries: "5/5",
        reasons: "0/0",
        regions: "6/6",
      }),
    c,
  );
  let r = (await db.query(`select key, name, sort_order from public.lists order by sort_order`))
    .rows;
  await ok(
    "Regions is the seventh list",
    r.length === 7 && r[6].key === "regions" && r[6].name === "Regions",
    r,
  );
  r = (
    await db.query(
      `select count(*)::int n from public.lists where key in ('brands','channels','industries','regions') and description like '%Marketing requirements%'`,
    )
  ).rows;
  await ok("The four loaded lists say where their values came from", r[0].n === 4, r);
  r = (
    await db.query(
      `select count(*)::int n from public.list_items where code is not null or created_by is not null`,
    )
  ).rows;
  await ok("No codes and no creator on the loaded items", r[0].n === 0, r);
  r = (
    await db.query(
      `select string_agg(name, '|' order by name) s from public.list_items where name in ('Siemens','SketchUp','TikTok','WhatsApp','Meta (Facebook and Instagram)')`,
    )
  ).rows;
  await ok(
    "Spelling corrected",
    r[0].s === "Meta (Facebook and Instagram)|Siemens|SketchUp|TikTok|WhatsApp",
    r,
  );
  r = (await db.query(`select count(*)::int n from public.audit_logs`)).rows;
  await ok("No change-history entries written", r[0].n === 0, r);

  const before = JSON.stringify(c);
  await db.exec(MIGRATION_22);
  await ok("Running it again changes nothing", JSON.stringify(await counts(db)) === before);

  // ------------------------------------------------------------- items already there
  // A database where someone added or retired items before migration 22 ran.
  const { db: db2 } = await createTestDb({ until: "20261221090021" });
  await db2.exec(`
    insert into public.list_items (list_key, name) values ('brands', 'siemens'), ('brands', 'Autodesk');
    insert into public.list_items (list_key, name, status, retired_at)
      values ('industries', 'Government', 'retired', now());`);
  await db2.exec(MIGRATION_22);
  c = await counts(db2);
  await ok(
    "An item added earlier (other capitals) is not duplicated; other items are kept",
    c.brands === "20/20" && c.industries === "5/4",
    c,
  );
  r = (
    await db2.query(
      `select name, status from public.list_items where list_key='industries' and lower(name)='government'`,
    )
  ).rows;
  await ok("A retired item stays retired", r.length === 1 && r[0].status === "retired", r);
  r = (
    await db2.query(
      `select count(*)::int n from public.list_items where list_key='brands' and lower(name)='siemens'`,
    )
  ).rows;
  await ok("Exactly one Siemens", r[0].n === 1, r);
});
