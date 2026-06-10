#!/usr/bin/env node
// Seed fake but realistic data, ISOLATED per dashboard, so you can explore the
// UI before plugging in the real APIs.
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
if (!DATABASE_URL) { console.error("Set DATABASE_URL (Supabase connection string)."); process.exit(1); }

const sql = postgres(DATABASE_URL, { max: 3, prepare: false, ssl: "require", fetch_types: false });

// Two isolated dashboards, each with its own creatives / accounts / geos.
const DASHES = [
  {
    name: "Escala BR", is_default: true,
    accounts: [{ id: "100100", name: "BM Alpha 01", source: "FB-BR-1" }, { id: "100200", name: "BM Beta 02", source: "FB-BR-2" }],
    creatives: [{ id: "IMG33", label: "Antes/Depois - mulher", profile: "scaler" }, { id: "IMG28", label: "Depoimento médico", profile: "dying" }],
    geos: [{ country: "BR", regions: ["SP", "RJ", "MG", "BA"] }, { country: "PT", regions: ["Lisboa", "Porto"] }],
    product: "glico", campaign: "rt_camp_br_1", player: "vsl_br_01",
  },
  {
    name: "Teste US", is_default: false,
    accounts: [{ id: "100300", name: "BM Gamma 03", source: "FB-US-1" }],
    creatives: [{ id: "IMG41", label: "Lista de ingredientes", profile: "loser" }, { id: "IMG07", label: "Promessa rápida", profile: "steady" }],
    geos: [{ country: "US", regions: ["CA", "TX", "FL"] }, { country: "PT", regions: ["Lisboa"] }],
    product: "prosta", campaign: "rt_camp_us_1", player: "vsl_us_01",
  },
];
const PRODUCTS = [{ id: "glico", name: "GlicoControl", breakeven: 1.0 }, { id: "prosta", name: "ProstaMax", breakeven: 1.1 }];

let seed = 1337;
const rnd = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
const pick = (a) => a[Math.floor(rnd() * a.length)];
const hourFloor = (d) => new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), d.getUTCHours()));

function metricsFor(profile, hoursAgo, country) {
  const base = {
    scaler: { ctr: 0.022, cpm: 14, roas: 2.4, freq: 1.2 },
    dying: { ctr: 0.018, cpm: 16, roas: 1.3, freq: 1.8 },
    loser: { ctr: 0.011, cpm: 22, roas: 0.7, freq: 2.4 },
    steady: { ctr: 0.016, cpm: 18, roas: 1.4, freq: 1.6 },
  }[profile];
  const age = hoursAgo / 72;
  let { ctr, cpm, roas, freq } = base;
  if (profile === "dying") { ctr *= 1 - 0.4 * (1 - age); cpm *= 1 + 0.5 * (1 - age); freq *= 1 + 0.6 * (1 - age); roas *= 1 - 0.45 * (1 - age); }
  if (country === "PT") roas *= 0.45;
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
    await sql.unsafe(await readFile(join(__dirname, "..", "migrations", "0001_init.sql"), "utf8"));
  }

  console.log("Seeding global registries…");
  for (const pr of PRODUCTS)
    await sql`insert into products (id, name, breakeven_roas) values (${pr.id}, ${pr.name}, ${pr.breakeven})
      on conflict (id) do update set name = excluded.name`;
  for (const d of DASHES) for (const a of d.accounts)
    await sql`insert into ad_accounts (id, name) values (${a.id}, ${a.name}) on conflict (id) do update set name = excluded.name`;
  for (const d of DASHES) for (const c of d.creatives)
    await sql`insert into creatives (id, canonical_code, label, last_seen) values (${c.id}, ${c.id}, ${c.label}, now())
      on conflict (id) do update set label = excluded.label, last_seen = now()`;

  console.log("Resetting dashboards + facts…");
  await sql`delete from creative_snapshots`;
  await sql`delete from funnel_snapshots`;
  await sql`delete from conversions`;
  await sql`delete from dashboard_fb_tokens`;
  await sql`delete from dashboards`;

  const now = new Date();
  let convSeq = 0;

  for (let di = 0; di < DASHES.length; di++) {
    const d = DASHES[di];
    const [dash] = await sql`
      insert into dashboards (name, is_default, sort_order, fb_account_ids, rt_campaign_ids, vturb_player_ids)
      values (${d.name}, ${d.is_default}, ${di},
              ${JSON.stringify(d.accounts.map((a) => a.id))}::jsonb,
              ${JSON.stringify([d.campaign])}::jsonb,
              ${JSON.stringify([d.player])}::jsonb)
      returning id`;
    const D = dash.id;
    console.log(`Dashboard "${d.name}" -> ${D}`);

    for (let h = 0; h < 72; h++) {
      const bucket = hourFloor(new Date(now.getTime() - h * 3600 * 1000));
      for (const cr of d.creatives) {
        const acct = pick(d.accounts);
        const geo = pick(d.geos);
        const region = pick(geo.regions);
        const m = metricsFor(cr.profile, h, geo.country);

        await sql`
          insert into creative_snapshots
            (dashboard_id, bucket_hour, account_id, creative_id, geo_country, geo_region, source, platform, product,
             spend, impressions, reach, link_clicks, cpm, ctr, frequency, rt_clicks, ic, purchases, revenue, updated_at)
          values
            (${D}, ${bucket}, ${acct.id}, ${cr.id}, ${geo.country}, ${region}, ${acct.source}, 'facebook', ${d.product},
             ${m.spend.toFixed(2)}, ${m.impressions}, ${m.reach}, ${m.clicks}, ${m.cpm.toFixed(2)}, ${m.ctr.toFixed(4)},
             ${m.freq.toFixed(2)}, ${m.clicks}, ${m.ic}, ${m.purchases}, ${m.revenue.toFixed(2)}, now())
          on conflict (dashboard_id, bucket_hour, account_id, creative_id, geo_country, geo_region) do update set
            spend = excluded.spend, revenue = excluded.revenue, purchases = excluded.purchases, ic = excluded.ic`;

        for (let i = 0; i < m.purchases; i++) {
          convSeq++;
          const clickTime = new Date(bucket.getTime() + Math.floor(rnd() * 3600 * 1000));
          const convTime = new Date(clickTime.getTime() + (1 + rnd() * 5) * 3600 * 1000);
          const rev = m.revenue / Math.max(1, m.purchases);
          await sql`
            insert into conversions (id, dashboard_id, clickid, creative_id, account_id, geo_country, geo_region, source, product, campaign_id, event_type, revenue, click_time, conv_time)
            values (${"cv_" + convSeq}, ${D}, ${"ck_" + cr.id + "_" + h + "_" + i}, ${cr.id}, ${acct.id}, ${geo.country}, ${region}, ${acct.source}, ${d.product}, ${d.campaign}, 'purchase', ${rev.toFixed(2)}, ${clickTime}, ${convTime})
            on conflict (id) do nothing`;
        }

        const plays = m.clicks + Math.round(m.clicks * (0.4 + rnd() * 0.4));
        const pitchRate = cr.profile === "dying" ? 0.35 + 0.25 * (h / 72) : 0.55 + rnd() * 0.1;
        const pitch = Math.round(plays * pitchRate);
        const cta = Math.round(pitch * (0.3 + rnd() * 0.2));
        await sql`
          insert into funnel_snapshots (dashboard_id, bucket_hour, creative_id, player_id, plays, pitch_reached, cta_clicks, ic, purchases, updated_at)
          values (${D}, ${bucket}, ${cr.id}, ${d.player}, ${plays}, ${pitch}, ${cta}, ${m.ic}, ${m.purchases}, now())
          on conflict (dashboard_id, bucket_hour, creative_id) do update set plays = excluded.plays, pitch_reached = excluded.pitch_reached`;
      }
    }
  }

  const counts = await sql`select
    (select count(*) from dashboards) as dashes,
    (select count(*) from creative_snapshots) as snaps,
    (select count(*) from conversions) as convs,
    (select count(*) from funnel_snapshots) as funnels`;
  console.log("Done:", counts[0]);
  await sql.end();
}

main().catch((e) => { console.error(e); process.exit(1); });
