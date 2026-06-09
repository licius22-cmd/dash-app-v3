import { Hono } from "hono";
import type { Env, Vars } from "../types";
import type { Sql } from "../db";
import { getSql } from "../db";
import { params } from "../config";
import { cohortRoas, deathSignal, scaleScore, volumeGate } from "../engine/decision";

const app = new Hono<{ Bindings: Env; Variables: Vars }>();

// Core per-creative intelligence bundle, reused by several screens.
export async function creativeMetrics(sql: Sql, env: Env, creativeId: string, hours = 24) {
  const p = params(env);
  const since = new Date(Date.now() - hours * 3600 * 1000);
  const winMs = p.maturityHours * 3600 * 1000;
  const curFrom = new Date(Date.now() - winMs);
  const baseFrom = new Date(Date.now() - 2 * winMs);
  const matureBefore = new Date(Date.now() - p.maturityHours * 3600 * 1000);

  // Totals over the window.
  const tot = await sql<any[]>`
    select coalesce(sum(spend),0) as spend, coalesce(sum(revenue),0) as revenue,
           coalesce(sum(purchases),0)::int as sales, coalesce(sum(ic),0)::int as ic,
           coalesce(sum(impressions),0)::int as impressions, coalesce(sum(reach),0)::int as reach
    from creative_snapshots where creative_id = ${creativeId} and bucket_hour >= ${since}
  `;
  const T = tot[0];

  // Cohort ROAS: revenue attributed to click hour, mature vs immature.
  const cohort = await sql<any[]>`
    select
      coalesce(sum(revenue) filter (where event_type='purchase' and click_time < ${matureBefore}),0) as mature_rev,
      count(*) filter (where event_type='purchase' and click_time < ${matureBefore})::int as mature_conv,
      coalesce(sum(revenue) filter (where event_type='purchase' and click_time >= ${matureBefore}),0) as immature_rev
    from conversions where creative_id = ${creativeId} and click_time >= ${since}
  `;
  const ch = cohort[0];
  const roas = cohortRoas(Number(T.spend), Number(ch.mature_rev), Number(ch.mature_conv), Number(ch.immature_rev), p);

  // Leading indicators: current window vs previous same-length window.
  const window = async (from: Date, to: Date) => {
    const r = await sql<any[]>`
      select
        case when sum(impressions) > 0 then sum(ctr*impressions)/sum(impressions) else 0 end as ctr,
        case when sum(impressions) > 0 then sum(cpm*impressions)/sum(impressions) else 0 end as cpm,
        coalesce(avg(nullif(frequency,0)),0) as freq
      from creative_snapshots where creative_id = ${creativeId} and bucket_hour >= ${from} and bucket_hour < ${to}
    `;
    const fr = await sql<any[]>`
      select case when sum(plays) > 0 then sum(pitch_reached)::float/sum(plays) else 0 end as pitch_rate
      from funnel_snapshots where creative_id = ${creativeId} and bucket_hour >= ${from} and bucket_hour < ${to}
    `;
    return { ctr: Number(r[0].ctr), cpm: Number(r[0].cpm), freq: Number(r[0].freq), pitch: Number(fr[0].pitch_rate) };
  };
  const cur = await window(curFrom, new Date());
  const base = await window(baseFrom, curFrom);

  const death = deathSignal({
    ctrCur: cur.ctr, ctrBase: base.ctr || cur.ctr,
    cpmCur: cur.cpm, cpmBase: base.cpm || cur.cpm,
    freqCur: cur.freq, freqBase: base.freq || cur.freq,
    pitchCur: cur.pitch, pitchBase: base.pitch || cur.pitch,
  });

  const cpmDelta = base.cpm > 0 ? (cur.cpm - base.cpm) / base.cpm : 0;
  const ctrDelta = base.ctr > 0 ? (cur.ctr - base.ctr) / base.ctr : 0;
  const scale = scaleScore({
    matureRoas: roas.roas,
    breakevenRoas: p.breakevenRoas,
    cpmDeltaPct: cpmDelta,
    ctrDeltaPct: ctrDelta,
    frequency: cur.freq,
    spend: Number(T.spend),
    scaleMaxSpend: p.scaleMaxSpend,
  });

  const gate = volumeGate(Number(T.sales) + Number(T.ic), Number(T.spend), p);

  // Best account by profit + ROAS trend series (hourly).
  const byAccount = await sql<any[]>`
    select cs.account_id, coalesce(a.name, cs.account_id) as name,
           sum(cs.revenue) as revenue, sum(cs.spend) as spend,
           sum(cs.revenue) - sum(cs.spend) as profit
    from creative_snapshots cs left join ad_accounts a on a.id = cs.account_id
    where cs.creative_id = ${creativeId} and cs.bucket_hour >= ${since}
    group by cs.account_id, a.name order by profit desc
  `;
  const trend = await sql<any[]>`
    select bucket_hour, sum(spend) as spend, sum(revenue) as revenue,
           case when sum(spend) > 0 then sum(revenue)/sum(spend) else 0 end as roas
    from creative_snapshots where creative_id = ${creativeId} and bucket_hour >= ${since}
    group by bucket_hour order by bucket_hour
  `;

  const roiTotal = Number(T.spend) > 0 ? (Number(T.revenue) - Number(T.spend)) / Number(T.spend) : 0;

  return {
    creative_id: creativeId,
    totals: {
      spend: Number(T.spend), revenue: Number(T.revenue), sales: Number(T.sales),
      ic: Number(T.ic), impressions: Number(T.impressions), reach: Number(T.reach),
      roi_total: roiTotal,
    },
    cohort_roas: roas,
    indicators: { current: cur, baseline: base },
    death_signal: death,
    scale_score: scale,
    volume_gate: gate,
    best_account: byAccount[0] || null,
    accounts: byAccount,
    roas_trend: trend,
  };
}

// GET /api/creatives — list with quick scores.
app.get("/creatives", async (c) => {
  const hours = Math.max(1, Math.min(336, Number(c.req.query("hours")) || 24));
  const since = new Date(Date.now() - hours * 3600 * 1000);
  const sql = getSql(c.env);
  try {
    const rows = await sql<any[]>`
      select cs.creative_id, c.label,
             sum(cs.spend) as spend, sum(cs.revenue) as revenue,
             sum(cs.purchases)::int as sales,
             case when sum(cs.spend) > 0 then sum(cs.revenue)/sum(cs.spend) else 0 end as roas
      from creative_snapshots cs left join creatives c on c.id = cs.creative_id
      where cs.bucket_hour >= ${since}
      group by cs.creative_id, c.label order by revenue desc
    `;
    return c.json({ creatives: rows });
  } finally {
    await sql.end({ timeout: 5 });
  }
});

// GET /api/creatives/:id — full intelligence bundle (Buscar criativo screen).
app.get("/creatives/:id", async (c) => {
  const hours = Math.max(1, Math.min(336, Number(c.req.query("hours")) || 24));
  const sql = getSql(c.env);
  try {
    const data = await creativeMetrics(sql, c.env, c.req.param("id"), hours);
    return c.json(data);
  } finally {
    await sql.end({ timeout: 5 });
  }
});

export default app;
