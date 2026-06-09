import type { Sql } from "../db";
import type { FacebookSettings } from "../types";
import { canonicalCreative, canonicalAccount, safeCountry, bucketHour } from "../normalize";

// Facebook Marketing API = COST side: spend, impressions, reach, frequency,
// cpm, ctr, link_clicks — per account × ad(creative) × country.
//
// Hourly granularity comes from the `hourly_stats_aggregated_by_advertiser_time_zone`
// breakdown. Region is best-effort: FB rejects country+region+hourly together,
// so FB rows carry geo_region=''. Re-polling overwrites the same hour buckets,
// so the upsert is idempotent (REPLACE semantics, not additive).

interface FbRow {
  ad_name?: string;
  spend?: string;
  impressions?: string;
  reach?: string;
  frequency?: string;
  cpm?: string;
  ctr?: string;
  inline_link_clicks?: string;
  country?: string;
  date_start?: string;
  hourly_stats_aggregated_by_advertiser_time_zone?: string;
}

function parseHourBucket(dateStart: string | undefined, hourly: string | undefined): Date {
  // hourly looks like "13:00:00 - 13:59:59"
  const base = dateStart ? new Date(`${dateStart}T00:00:00Z`) : new Date();
  const hr = hourly ? Number(hourly.slice(0, 2)) : new Date().getUTCHours();
  base.setUTCHours(Number.isFinite(hr) ? hr : 0, 0, 0, 0);
  return bucketHour(base);
}

export async function ingestFacebook(sql: Sql, cfg: FacebookSettings): Promise<number> {
  const v = cfg.apiVersion || "v21.0";
  let written = 0;

  for (const rawAcct of cfg.accountIds) {
    const acctId = canonicalAccount(rawAcct);
    if (!acctId) continue;
    const fields = [
      "ad_name",
      "spend",
      "impressions",
      "reach",
      "frequency",
      "cpm",
      "ctr",
      "inline_link_clicks",
    ].join(",");
    const url = new URL(`https://graph.facebook.com/${v}/act_${acctId}/insights`);
    url.searchParams.set("level", "ad");
    url.searchParams.set("fields", fields);
    url.searchParams.set("breakdowns", "country,hourly_stats_aggregated_by_advertiser_time_zone");
    url.searchParams.set("date_preset", "today");
    url.searchParams.set("limit", "500");
    url.searchParams.set("access_token", cfg.token);

    let next: string | null = url.toString();
    while (next) {
      const res = await fetch(next);
      if (!res.ok) throw new Error(`FB ${acctId} ${res.status}: ${await res.text()}`);
      const json = (await res.json()) as { data: FbRow[]; paging?: { next?: string } };
      for (const row of json.data || []) {
        const creative = canonicalCreative(row.ad_name);
        if (!creative) continue; // only track IMG\d+ creatives
        const bucket = parseHourBucket(row.date_start, row.hourly_stats_aggregated_by_advertiser_time_zone);
        const country = safeCountry(row.country);

        await sql`insert into creatives (id, canonical_code, label, last_seen)
          values (${creative}, ${creative}, ${row.ad_name ?? null}, now())
          on conflict (id) do update set last_seen = now()`;

        await sql`
          insert into creative_snapshots
            (bucket_hour, account_id, creative_id, geo_country, geo_region, source, platform, product,
             spend, impressions, reach, link_clicks, cpm, ctr, frequency, updated_at)
          values
            (${bucket}, ${acctId}, ${creative}, ${country}, '', '', 'facebook', '',
             ${Number(row.spend) || 0}, ${Number(row.impressions) || 0}, ${Number(row.reach) || 0},
             ${Number(row.inline_link_clicks) || 0}, ${Number(row.cpm) || 0}, ${Number(row.ctr) || 0},
             ${Number(row.frequency) || 0}, now())
          on conflict (bucket_hour, account_id, creative_id, geo_country, geo_region) do update set
             spend = excluded.spend, impressions = excluded.impressions, reach = excluded.reach,
             link_clicks = excluded.link_clicks, cpm = excluded.cpm, ctr = excluded.ctr,
             frequency = excluded.frequency, updated_at = now()
        `;
        written++;
      }
      next = json.paging?.next ?? null;
    }
  }
  return written;
}
