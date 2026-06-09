#!/usr/bin/env node
// Seed the dashboard with fake but realistic data so you can explore the UI
// before plugging in the real APIs.
//
//   DATABASE_URL="postgres://...:6543/postgres" node scripts/seed.mjs
//
// Pass --with-schema to (re)apply migrations/0001_init.sql first.
import postgres from "postgres";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const __dirname = dirname(fileURLToPath(import.meta.url));
const DATABASE_URL = process.env.DATABASE_URL || process.argv.find((a) => a.startsWith("postgres://"));
if (!DATABASE_URL) {
  console.error("Set DATABASE_URL (Supabase direct/pooler connection string).");
  process.exit(1);
}

const sql = postgres(DATABASE_URL, { max: 3, prepare: false, ssl: "require", fetch_types: false });

const CREATIVES = [
  { id: "IMG33", label: "Antes/Depois - mulher", profile: "scaler" },   // healthy, ready to scale
  { id: "IMG28", label: "Depoimento médico", profile: "dying" },        // CTR↓ CPM↑ freq↑ -> death signal
  { id: "IMG41", label: "Lista de ingredientes", profile: "loser" },    // unprofitable
  { id: "IMG07", label: "Promessa rápida", profile: "steady" },         // steady mid
];
const ACCOUNTS = [
  { id: "100100", name: "BM Alpha 01", source: "FB-BR-1" },
  { id: "100200", name: "BM Beta 02", source: "FB-BR-2" },
  { id: "100300", name: "BM Gamma 03", source: "FB-US-1" },
];
const PRODUCTS = [
  { id: "glico", name: "GlicoControl", breakeven: 1.0 },
  { id: "prosta", name: "ProstaMax", breakeven: 1.1 },
];
const SOURCES = ["FB-BR-1", "FB-BR-2", "FB-US-1"];
const GEOS = [
  { country: "BR", regions: ["SP", "RJ", "MG", "BA"] },
  { country: "US", regions: ["CA", "TX", "FL"] },
  { country: "PT", regions: ["Lisboa", "Porto"] },
];
// PT is the chronically bad GEO (ROAS < 0.9 for several days -> exclusion list).

// deterministic pseudo-random so reruns are stable
let seed = 1337;
const rnd = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
const pick = (a) => a[Math.floor(rnd() * a.length)];
const hourFloor = (d) => new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), d.getUTCHours()));

function metricsFor(profile, hoursAgo, country) {
  // base economics per profile
  const base = {
    scaler: { ctr: 0.022, cpm: 14, roas: 2.4, freq: 1.2 },
    dying:  { ctr: 0.018, cpm: 16, roas: 1.3, freq: 1.8 },
    loser:  { ctr: 0.011, cpm: 22, roas: 0.7, freq: 2.4 },
    steady: { ctr: 0.016, cpm: 18, roas: 1.4, freq: 1.6 },
  }[profile];
  const age = hoursAgo / 72; // 0 now .. 1 three days ago
  let { ctr, cpm, roas, freq } = base;
  if (profile === "dying") { ctr *= 1 - 0.4 * (1 - age); cpm *= 1 + 0.5 * (1 - age); freq *= 1 + 0.6 * (1 - age); roas *= 1 - 0.45 * (1 - age); }
  if (country === "PT") roas *= 0.45; // bad geo
  if (country === "US") cpm *= 1.4;
  const spend = (6 + rnd() * 10) * (profile === "scaler" ? 1.4 : 1);
  const impressions = Math.round((spend / cpm) * 1000);
  const clicks = Math.round(impressions * ctr);
  const reach = Math.round(impressions / Math.max(1, freq));
  const revenue = spend * roas * (0.85 + rnd() * 0.3);
  const purchases = Math.max(0, Math.round(revenue / (55 + rnd() * 25)));
  const ic = purchases + Math.round(clicks * 0.05);
  return { spend, impressions, reach, clicks, ctr, cpm, freq, revenue, purchases, ic };
}

async function main() {
  if (process.argv.includes("--with-schema")) {
    console.log("Applying schema…");
    const ddl = await readFile(join(__dirname, "..", "migrations", "0001_init.sql"), "utf8");
    await sql.unsafe(ddl);
  }

  console.log("Seeding dimensions…");
  for (const a of ACCOUNTS)
    await sql`insert into ad_accounts (id, name, source) values (${a.id}, ${a.name}, ${a.source})
      on conflict (id) do update set name = excluded.name, source = excluded.source`;
  for (const pr of PRODUCTS)
    await sql`insert into products (id, name, breakeven_roas) values (${pr.id}, ${pr.name}, ${pr.breakeven})
      on conflict (id) do update set name = excluded.name`;
  for (const c of CREATIVES)
    await sql`insert into creatives (id, canonical_code, label, last_seen) values (${c.id}, ${c.id}, ${c.label}, now())
      on conflict (id) do update set label = excluded.label, last_seen = now()`;

  // Default dashboards
  await sql`delete from dashboards`;
  await sql`insert into dashboards (name, is_default, sort_order) values ('Geral', true, 0)`;
  await sql`insert into dashboards (name, source, sort_order) values ('Brasil', 'FB-BR-1', 1)`;
  await sql`insert into dashboards (name, product_id, sort_order) values ('GlicoControl', 'glico', 2)`;

  console.log("Clearing old facts…");
  await sql`delete from creative_snapshots`;
  await sql`delete from funnel_snapshots`;
  await sql`delete from conversions`;

  console.log("Generating 3 days of hourly snapshots…");
  const now = new Date();
  let convSeq = 0;
  for (let h = 0; h < 72; h++) {
    const bucket = hourFloor(new Date(now.getTime() - h * 3600 * 1000));
    for (const cr of CREATIVES) {
      const acct = pick(ACCOUNTS);
      const geo = pick(GEOS);
      const region = pick(geo.regions);
      const product = pick(PRODUCTS).id;
      const m = metricsFor(cr.profile, h, geo.country);

      await sql`
        insert into creative_snapshots
          (bucket_hour, account_id, creative_id, geo_country, geo_region, source, platform, product,
           spend, impressions, reach, link_clicks, cpm, ctr, frequency, rt_clicks, ic, purchases, revenue, updated_at)
        values
          (${bucket}, ${acct.id}, ${cr.id}, ${geo.country}, ${region}, ${acct.source}, 'facebook', ${product},
           ${m.spend.toFixed(2)}, ${m.impressions}, ${m.reach}, ${m.clicks}, ${m.cpm.toFixed(2)}, ${m.ctr.toFixed(4)},
           ${m.freq.toFixed(2)}, ${m.clicks}, ${m.ic}, ${m.purchases}, ${m.revenue.toFixed(2)}, now())
        on conflict (bucket_hour, account_id, creative_id, geo_country, geo_region) do update set
          spend = excluded.spend, revenue = excluded.revenue, purchases = excluded.purchases, ic = excluded.ic
      `;

      // individual conversions (click_time = bucket, purchases mature when older than maturity window)
      for (let i = 0; i < m.purchases; i++) {
        convSeq++;
        const clickTime = new Date(bucket.getTime() + Math.floor(rnd() * 3600 * 1000));
        const convTime = new Date(clickTime.getTime() + (1 + rnd() * 5) * 3600 * 1000);
        const rev = m.revenue / Math.max(1, m.purchases);
        const clickid = `ck_${cr.id}_${h}_${i}`;
        await sql`
          insert into conversions (id, clickid, creative_id, account_id, geo_country, geo_region, source, product, event_type, revenue, click_time, conv_time)
          values (${"cv_" + convSeq}, ${clickid}, ${cr.id}, ${acct.id}, ${geo.country}, ${region}, ${acct.source}, ${product}, 'purchase', ${rev.toFixed(2)}, ${clickTime}, ${convTime})
          on conflict (id) do nothing`;
      }

      // funnel snapshot
      const plays = m.clicks + Math.round(m.clicks * (0.4 + rnd() * 0.4));
      const pitchRate = cr.profile === "dying" ? 0.35 + 0.25 * (h / 72) : 0.55 + rnd() * 0.1;
      const pitch = Math.round(plays * pitchRate);
      const cta = Math.round(pitch * (0.3 + rnd() * 0.2));
      await sql`
        insert into funnel_snapshots (bucket_hour, creative_id, plays, pitch_reached, cta_clicks, ic, purchases, updated_at)
        values (${bucket}, ${cr.id}, ${plays}, ${pitch}, ${cta}, ${m.ic}, ${m.purchases}, now())
        on conflict (bucket_hour, creative_id) do update set plays = excluded.plays, pitch_reached = excluded.pitch_reached`;
    }
  }

  const counts = await sql`select
    (select count(*) from creative_snapshots) as snaps,
    (select count(*) from conversions) as convs,
    (select count(*) from funnel_snapshots) as funnels`;
  console.log("Done:", counts[0]);
  await sql.end();
}

main().catch((e) => { console.error(e); process.exit(1); });
