import type { Env } from "../types";
import { getSql } from "../db";
import { listDashboards, getFbTokens, getRedTrackKey, getVTurbKey, getRedTrackFields } from "../settings";
import { params } from "../config";
import { ingestFacebook } from "./facebook";
import { ingestRedTrack } from "./redtrack";
import { ingestVTurb } from "./vturb";

async function record(sql: any, dashboardId: string | null, source: string, fn: () => Promise<number>) {
  try {
    const n = await fn();
    await sql`insert into ingest_runs (dashboard_id, source, ok, detail) values (${dashboardId}, ${source}, true, ${`${n} rows`})`;
    return { dashboardId, source, ok: true, rows: n };
  } catch (e: any) {
    await sql`insert into ingest_runs (dashboard_id, source, ok, detail) values (${dashboardId}, ${source}, false, ${String(e?.message ?? e).slice(0, 500)})`;
    return { dashboardId, source, ok: false, error: String(e?.message ?? e) };
  }
}

// Rollup hourly -> daily per dashboard, then prune. Hourly 14d, daily 60d.
async function rollupAndRetention(sql: any) {
  await sql`
    insert into daily_snapshots
      (dashboard_id, bucket_day, account_id, creative_id, geo_country, source, platform, product,
       spend, impressions, reach, link_clicks, rt_clicks, ic, purchases, revenue)
    select
      dashboard_id, date_trunc('day', bucket_hour)::date, account_id, creative_id, geo_country,
      max(source), max(platform), max(product),
      sum(spend), sum(impressions), sum(reach), sum(link_clicks),
      sum(rt_clicks), sum(ic), sum(purchases), sum(revenue)
    from creative_snapshots
    where bucket_hour < date_trunc('day', now())
    group by dashboard_id, 2, account_id, creative_id, geo_country
    on conflict (dashboard_id, bucket_day, account_id, creative_id, geo_country) do update set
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

// Cron entry point. Loops every dashboard, ingesting its scoped sources.
export async function runIngestion(env: Env, now = new Date()): Promise<any> {
  const sql = getSql(env);
  const debug = env.DEBUG_INGEST === "1";
  const p = params(env);
  const apiVersion = env.FB_API_VERSION || "v21.0";
  const breakdowns = env.FB_BREAKDOWNS || `country,hourly_stats_aggregated_by_advertiser_time_zone`;
  const results: any[] = [];
  try {
    const [dashboards, rtKey, vtKey, rtFields] = await Promise.all([
      listDashboards(sql),
      getRedTrackKey(sql, env),
      getVTurbKey(sql, env),
      getRedTrackFields(sql, env),
    ]);

    for (const d of dashboards) {
      // RedTrack first so VTurb can resolve clickid -> creative for this dash.
      if (rtKey && d.rt_campaign_ids.length) {
        results.push(await record(sql, d.id, "redtrack", () => ingestRedTrack(sql, d.id, rtKey, d.rt_campaign_ids, rtFields, debug)));
      }
      const tokens = await getFbTokens(sql, env, d.id);
      if (tokens.length && d.fb_account_ids.length) {
        results.push(await record(sql, d.id, "facebook", () => ingestFacebook(sql, d.id, tokens, d.fb_account_ids, apiVersion, breakdowns, debug)));
      }
      if (vtKey && d.vturb_player_ids.length) {
        results.push(await record(sql, d.id, "vturb", () => ingestVTurb(sql, d.id, vtKey, d.vturb_player_ids, p.pitchSecondDefault, debug)));
      }
    }

    if (now.getUTCMinutes() < 10) {
      results.push(await record(sql, null, "rollup", async () => { await rollupAndRetention(sql); return 1; }));
    }
    return { ok: true, dashboards: dashboards.length, ran: results };
  } finally {
    await sql.end({ timeout: 5 });
  }
}
