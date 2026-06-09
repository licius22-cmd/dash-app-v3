import type { Env } from "../types";
import { getSql } from "../db";
import { getRedTrack, getFacebook, getVTurb } from "../settings";
import { ingestFacebook } from "./facebook";
import { ingestRedTrack } from "./redtrack";
import { ingestVTurb } from "./vturb";

async function record(sql: any, source: string, fn: () => Promise<number>) {
  try {
    const n = await fn();
    await sql`insert into ingest_runs (source, ok, detail) values (${source}, true, ${`${n} rows`})`;
    return { source, ok: true, rows: n };
  } catch (e: any) {
    await sql`insert into ingest_runs (source, ok, detail) values (${source}, false, ${String(e?.message ?? e).slice(0, 500)})`;
    return { source, ok: false, error: String(e?.message ?? e) };
  }
}

// Rollup hourly -> daily for completed days (recomputed each run), then prune.
// Hourly kept 14 days; daily kept 60 days.
async function rollupAndRetention(sql: any) {
  await sql`
    insert into daily_snapshots
      (bucket_day, account_id, creative_id, geo_country, source, platform, product,
       spend, impressions, reach, link_clicks, rt_clicks, ic, purchases, revenue)
    select
      date_trunc('day', bucket_hour)::date, account_id, creative_id, geo_country,
      max(source), max(platform), max(product),
      sum(spend), sum(impressions), sum(reach), sum(link_clicks),
      sum(rt_clicks), sum(ic), sum(purchases), sum(revenue)
    from creative_snapshots
    where bucket_hour < date_trunc('day', now())
    group by 1, account_id, creative_id, geo_country
    on conflict (bucket_day, account_id, creative_id, geo_country) do update set
      spend = excluded.spend, impressions = excluded.impressions, reach = excluded.reach,
      link_clicks = excluded.link_clicks, rt_clicks = excluded.rt_clicks,
      ic = excluded.ic, purchases = excluded.purchases, revenue = excluded.revenue
  `;
  await sql`delete from creative_snapshots where bucket_hour < now() - interval '14 days'`;
  await sql`delete from funnel_snapshots  where bucket_hour < now() - interval '14 days'`;
  await sql`delete from daily_snapshots   where bucket_day  < (now() - interval '60 days')::date`;
  await sql`delete from conversions       where conv_time   < now() - interval '60 days'`;
  await sql`delete from ingest_runs       where ran_at      < now() - interval '7 days'`;
}

// Entry point for the Cron Trigger (every POLL_MINUTES). Ingest always; run the
// rollup/retention job once per hour (first 10-min slot of the hour).
export async function runIngestion(env: Env, now = new Date()): Promise<any> {
  const sql = getSql(env);
  const results: any[] = [];
  try {
    const [fb, rt, vt] = await Promise.all([
      getFacebook(sql, env),
      getRedTrack(sql, env),
      getVTurb(sql, env),
    ]);
    // RedTrack first so VTurb can resolve clickid -> creative from fresh conversions.
    if (rt) results.push(await record(sql, "redtrack", () => ingestRedTrack(sql, rt)));
    if (fb) results.push(await record(sql, "facebook", () => ingestFacebook(sql, fb)));
    if (vt) results.push(await record(sql, "vturb", () => ingestVTurb(sql, vt)));

    if (now.getUTCMinutes() < 10) {
      await record(sql, "rollup", async () => {
        await rollupAndRetention(sql);
        return 1;
      });
      results.push({ source: "rollup", ok: true });
    }
    return { ok: true, ran: results };
  } finally {
    await sql.end({ timeout: 5 });
  }
}
