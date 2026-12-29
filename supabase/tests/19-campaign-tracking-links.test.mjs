// Checks tracking links (migration 34): the Link mediums list (a marketing list); creating a
// link with tags made by the database (source from the channel's code or name, medium from
// the list, campaign from the code, content from the label, the keyword percent-encoded); the
// destination kept with its own parameters and #part, old utm_ tags replaced; the checks
// (label, channel, medium, https:// address, one link per source, medium and content); who may
// create, retire and restore (editors, and creators on their own campaigns; not Management,
// the Administrator or a colleague); when (draft to approved, not closed); get_campaign's links
// and can.manage_links; change-history entries; and that clients cannot read the table.
import { test } from "node:test";

import { checker, createTestDb } from "./helpers.mjs";

test("Campaign tracking links", async (tt) => {
  const { db } = await createTestDb();
  const ok = checker(tt);

  const q = async (sql) => (await db.query(sql)).rows;
  const createUser = (id, email, o) => `begin;
    insert into auth.users (id,email,encrypted_password,raw_app_meta_data)
      values ('${id}','${email}','hash-temp','{"provider":"email","providers":["email"]}');
    update auth.users set raw_app_meta_data = raw_app_meta_data || jsonb_build_object('crm_provisioning', '${JSON.stringify(o)}'::jsonb) where id='${id}';
    update auth.users set email_confirmed_at = now() where id='${id}';
  commit;`;
  async function as(sub, sql) {
    try {
      await db.exec(
        `set role authenticated; select set_config('request.jwt.claim.sub','${sub}',false);`,
      );
      return (await db.query(sql)).rows;
    } catch (e) {
      return `ERR ${e.code} ${e.message}`;
    } finally {
      await db.exec(`reset role; select set_config('request.jwt.claim.sub','',false);`);
    }
  }
  const errCode = (r, code) => typeof r === "string" && r.startsWith(`ERR ${code} `);
  const isErr = (r) => typeof r === "string" && r.startsWith("ERR");
  const one = (r) => (Array.isArray(r) ? Object.values(r[0])[0] : r);
  const j = (o) => `'${JSON.stringify(o).replace(/'/g, "''")}'::jsonb`;
  const item = async (list, name) =>
    (await q(`select id from public.list_items where list_key='${list}' and name='${name}'`))[0].id;
  const get = async (sub, id) => {
    const r = await as(sub, `select public.get_campaign('${id}') c`);
    return Array.isArray(r) ? r[0].c : r;
  };
  const create = (sub, id, fields) =>
    as(sub, `select public.create_campaign_link('${id}', ${j(fields)}) id`);
  const retire = (sub, id, retired = true) =>
    as(sub, `select public.set_campaign_link_retired('${id}', ${retired})`);
  const version = async (id) =>
    (await q(`select updated_at::text v from public.campaigns where id='${id}'`))[0].v;

  const U = (n) => `c6000000-0000-0000-0000-0000000000${n}`;
  const A = U("0a"); // Administrator
  const D = U("0d"); // Marketing Director
  const M = U("0e"); // Marketing Manager
  const S = U("05"); // Marketing Specialist: creates and owns the campaign
  const S2 = U("06"); // Marketing Associate: sees the campaign, can't change its links
  const I = U("07"); // Marketing Intern: does not see it
  const G = U("08"); // Management: sees everything, changes nothing
  await db.exec(
    createUser(A, "admin@example.test", { display_name: "Ana Admin", role_key: "administrator" }),
  );
  await db.exec(`update auth.users set encrypted_password='own' where id='${A}'`);
  for (const [id, name, role] of [
    [D, "Dina Director", "marketing_director"],
    [M, "Marco Manager", "marketing_manager"],
    [S, "Sam Specialist", "marketing_specialist"],
    [S2, "Ava Associate", "marketing_associate"],
    [I, "Ivy Intern", "marketing_intern"],
    [G, "Gil Management", "management"],
  ]) {
    await db.exec(
      createUser(id, `${name.split(" ")[0].toLowerCase()}@example.test`, {
        actor_id: A,
        display_name: name,
        role_key: role,
      }),
    );
    await db.exec(`update auth.users set encrypted_password='own' where id='${id}'`);
  }

  // ------------------------------------------------------------- the Link mediums list
  let r = await q(
    `select string_agg(code, ',' order by code) c from public.list_items where list_key = 'link_mediums'`,
  );
  await ok(
    "Link mediums starts with seven values and their codes",
    r[0].c === "cpc,display,email,paid_social,qr,referral,social",
    r,
  );
  r = await as(D, `select public.create_list_item('link_mediums', 'SMS', 'sms') id`);
  await ok("The Marketing Director keeps Link mediums", !isErr(r), r);
  r = await as(M, `select public.create_list_item('link_mediums', 'Print', 'print')`);
  await ok("The Manager can't change it (42501)", errCode(r, "42501"), r);
  r = await as(
    S,
    `select list_key, name from public.list_campaign_options()
    where list_key = 'link_mediums' and name = 'Paid social'`,
  );
  await ok("The campaign choices include Link mediums", Array.isArray(r) && r.length === 1, r);

  const FB = await item("channels", "Facebook Paid Ads");
  const WEB = await item("channels", "Website");
  const TIKTOK = await item("channels", "TikTok");
  const PAID = await item("link_mediums", "Paid social");
  const CPC = await item("link_mediums", "Paid search");
  const EMAIL = await item("link_mediums", "Email");
  // The Director gives Facebook Paid Ads a short code: it becomes the source tag.
  await as(D, `select public.update_list_item('${FB}', 'Facebook Paid Ads', 'facebook')`);

  // ------------------------------------------------------------- a draft campaign
  const C = one(await as(S, `select public.create_campaign(${j({ name: "Dell Webinar" })})`));
  r = await as(
    S,
    `select public.update_campaign('${C}', ${j({
      brand_id: await item("brands", "Dell"),
      objective: "Leads",
      target_audience: "IT managers",
      start_date: "2026-10-01",
      end_date: "2099-12-31",
      channel_ids: [FB, WEB],
    })}, '${await version(C)}')`,
  );
  await ok("Setup: a draft campaign with two channels", !isErr(r), r);
  const CODE = (await q(`select lower(code) c from public.campaigns where id='${C}'`))[0].c;
  const before = await version(C);

  // ------------------------------------------------------------- creating
  r = await create(S, C, {
    label: "January carousel ad",
    channel_id: FB,
    medium_id: PAID,
    destination: "https://www.example.com/dell-webinar?ref=nav&utm_source=old#register",
  });
  await ok("The owner creates a link on a draft", !isErr(r), r);
  const L1 = one(r);
  r = await q(`select * from public.campaign_links where id = '${L1}'`);
  await ok(
    "Tags: source from the channel's code, medium from its code, campaign code, content from the label",
    r[0].utm_source === "facebook" &&
      r[0].utm_medium === "paid_social" &&
      r[0].utm_campaign === CODE &&
      r[0].utm_content === "january-carousel-ad" &&
      r[0].utm_term === null,
    r,
  );
  await ok(
    "The address keeps its own parameters and #part, replaces old utm_ tags",
    r[0].url ===
      `https://www.example.com/dell-webinar?ref=nav&utm_source=facebook&utm_medium=paid_social&utm_campaign=${CODE}&utm_content=january-carousel-ad#register`,
    r[0].url,
  );
  r = await create(S, C, {
    label: "Search ad",
    channel_id: WEB,
    medium_id: CPC,
    destination: "https://example.com",
    term: "autocad price & offers",
  });
  await ok("A channel without a code uses its name", !isErr(r), r);
  const L2 = one(r);
  r = await q(`select utm_source, url from public.campaign_links where id = '${L2}'`);
  await ok(
    "...in lower case, and the keyword is percent-encoded",
    r[0].utm_source === "website" &&
      r[0].url ===
        `https://example.com?utm_source=website&utm_medium=cpc&utm_campaign=${CODE}&utm_content=search-ad&utm_term=autocad%20price%20%26%20offers`,
    r,
  );
  await ok("Links don't change the campaign's version", (await version(C)) === before);

  // ------------------------------------------------------------- checks
  const base = { label: "Ad", channel_id: FB, medium_id: PAID, destination: "https://a.example" };
  r = await create(S, C, { ...base, label: "  " });
  await ok("A label is required", errCode(r, "22023") && /Enter a label/.test(r), r);
  r = await create(S, C, { ...base, label: "!!!" });
  await ok(
    "A label needs letters or numbers",
    errCode(r, "22023") && /letters or numbers/.test(r),
    r,
  );
  r = await create(S, C, { ...base, channel_id: TIKTOK });
  await ok(
    "The channel must be one of the campaign's",
    errCode(r, "22023") && /campaign's channels/.test(r),
    r,
  );
  r = await create(S, C, { ...base, medium_id: FB });
  await ok("The medium must come from Link mediums", errCode(r, "22023") && /medium/.test(r), r);
  for (const bad of [
    "http://a.example",
    "a.example",
    "https://",
    "https://a.example/x y",
    "javascript:alert(1)",
  ]) {
    r = await create(S, C, { ...base, destination: bad });
    await ok(`Destination refused: ${bad}`, errCode(r, "22023") && /https:\/\//.test(r), r);
  }
  r = await create(S, C, { ...base, destination: `https://a.example/${"x".repeat(2000)}` });
  await ok("Destination up to 2,000 characters", errCode(r, "22023") && /2000/.test(r), r);
  r = await create(S, C, { ...base, label: "January Carousel ad!" });
  await ok(
    "The same channel, medium and label (as a tag) is refused",
    errCode(r, "23505") && /already has a link/.test(r),
    r,
  );
  r = await create(S, C, { ...base, label: "January carousel ad", medium_id: EMAIL });
  await ok("...but another medium is a new link", !isErr(r), r);
  const L3 = one(r);

  // ------------------------------------------------------------- who
  r = await create(S2, C, { ...base, label: "Associate ad" });
  await ok("A colleague can't create links on it (42501)", errCode(r, "42501"), r);
  r = await create(I, C, { ...base, label: "Intern ad" });
  await ok("The Intern doesn't see it (P0002)", errCode(r, "P0002"), r);
  r = await create(G, C, { ...base, label: "Mgmt ad" });
  await ok("Management can't create links (42501)", errCode(r, "42501"), r);
  r = await create(A, C, { ...base, label: "Admin ad" });
  await ok("The Administrator can't either", isErr(r), r);
  r = await create(M, C, { ...base, label: "Manager ad" });
  await ok("The Manager (edits any campaign) can", !isErr(r), r);

  // ------------------------------------------------------------- retiring and restoring
  r = await retire(S2, L3);
  await ok("A colleague can't retire a link (42501)", errCode(r, "42501"), r);
  r = await retire(S, L3);
  await ok("The owner retires a link", one(r) === true, r);
  r = await retire(S, L3);
  await ok("Retiring it again changes nothing", one(r) === false, r);
  r = await create(S, C, { ...base, label: "January carousel ad", medium_id: EMAIL });
  await ok(
    "A retired link's tags are still taken: restore instead",
    errCode(r, "23505") && /Restore it instead/.test(r),
    r,
  );
  r = await retire(D, L3, false);
  await ok("The Director restores it", one(r) === true, r);

  // ------------------------------------------------------------- the campaign page
  let c = await get(S2, C);
  await ok(
    "A colleague sees the links, without manage_links",
    c.links?.length === 4 && c.can.manage_links === false,
    c.links,
  );
  c = await get(S, C);
  const l1 = c.links.find((l) => l.id === L1);
  await ok(
    "The owner sees manage_links and each link's channel, medium, address and creator",
    c.can.manage_links === true &&
      l1.channel === "Facebook Paid Ads" &&
      l1.medium === "Paid social" &&
      l1.url.includes("utm_content=january-carousel-ad") &&
      l1.created_by === "Sam Specialist" &&
      l1.status === "active",
    l1,
  );
  c = await get(G, C);
  await ok("Management sees the links", c.links?.length === 4 && !c.can.manage_links, c.can);

  // ------------------------------------------------------------- when
  await as(S, `select public.submit_campaign('${C}')`);
  r = await create(S, C, { ...base, label: "While waiting" });
  await ok("Links can be created while waiting for approval", !isErr(r), r);
  await as(D, `select public.decide_campaign('${C}', true, null)`);
  r = await create(S, C, { ...base, label: "Approved" });
  await ok("...and once approved", !isErr(r), r);
  r = await as(S, `select public.cancel_campaign('${C}', 'Moved to next year')`);
  await ok("Setup: the campaign is cancelled", !isErr(r), r);
  r = await create(S, C, { ...base, label: "Too late" });
  await ok(
    "A cancelled campaign takes no new links",
    errCode(r, "22023") && /closed or cancelled/.test(r),
    r,
  );
  r = await retire(S, L1);
  await ok("...and its links don't change", errCode(r, "22023"), r);
  c = await get(S, C);
  await ok("manage_links is off once cancelled", c.can.manage_links === false, c.can);

  // ------------------------------------------------------------- history and access
  r = await as(
    A,
    `select action, detail from public.list_audit_logs(p_event => 'campaigns', p_limit => 100)
      where action like 'campaign.link%'`,
  );
  await ok(
    "Change History: created, retired and restored, under Campaigns, with channel and label",
    Array.isArray(r) &&
      r.filter((x) => x.action === "campaign.link_created").length === 6 &&
      r.some((x) => x.action === "campaign.link_retired") &&
      r.some((x) => x.action === "campaign.link_restored") &&
      r.some((x) => x.detail === "Facebook Paid Ads, January carousel ad (Paid social)"),
    r,
  );
  r = await as(S, `select * from public.campaign_links`);
  await ok("Clients cannot read the table directly", /permission denied/.test(String(r)), r);
});
