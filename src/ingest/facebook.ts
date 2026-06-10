import type { Sql } from "../db";
import type { FbTokenRow } from "../types";
import { canonicalCreative, canonicalAccount, safeCountry, safeRegion, bucketHour } from "../normalize";

// Facebook Marketing API = COST side, scoped to ONE dashboard. For each of the
// dashboard's System User tokens we pull insights for the accounts selected in
// fb_account_ids (country[/region] + hourly breakdown), ad level, creative via
// IMG\d+ on ad_name. Re-polling overwrites the same hour buckets (idempotent).

const HOURLY = "hourly_stats_aggregated_by_advertiser_time_zone";

interface FbRow {
  ad_name?: string; spend?: string; impressions?: string; reach?: string;
  frequency?: string; cpm?: string; ctr?: string; inline_link_clicks?: string;
  country?: string; region?: string; date_start?: string;
  [HOURLY]?: string;
}

const dlog = (debug: boolean, ...a: unknown[]) => { if (debug) console.log("[FB]", ...a); };

function parseHourBucket(dateStart?: string, hourly?: string): Date {
  const base = dateStart ? new Date(`${dateStart}T00:00:00Z`) : new Date();
  const hr = hourly ? Number(hourly.slice(0, 2)) : new Date().getUTCHours();
  base.setUTCHours(Number.isFinite(hr) ? hr : 0, 0, 0, 0);
  return bucketHour(base);
}

// List ad accounts a System User token can access (for the Settings toggle UI).
export interface FbAccount { id: string; name: string; status: string; tokenLabel: string; }
export async function listAdAccounts(token: string, tokenLabel: string, apiVersion: string): Promise<FbAccount[]> {
  const url = new URL(`https://graph.facebook.com/${apiVersion}/me/adaccounts`);
  url.searchParams.set("fields", "account_id,name,account_status");
  url.searchParams.set("limit", "500");
  url.searchParams.set("access_token", token);
  const out: FbAccount[] = [];
  let next: string | null = url.toString();
  while (next) {
    const res = await fetch(next);
    if (!res.ok) throw new Error(`FB /me/adaccounts ${res.status}: ${(await res.text()).slice(0, 300)}`);
    const j = (await res.json()) as { data: any[]; paging?: { next?: string } };
    for (const a of j.data || []) {
      const id = canonicalAccount(a.account_id || a.id) || "";
      const statusMap: Record<number, string> = { 1: "ativa", 2: "desativada", 3: "sem pagamento", 7: "em revisão", 9: "em carência", 101: "fechada" };
      out.push({ id, name: a.name || id, status: statusMap[a.account_status] || `status ${a.account_status ?? "?"}`, tokenLabel });
    }
    next = j.paging?.next ?? null;
  }
  return out;
}

export async function ingestFacebook(
  sql: Sql, dashboardId: string, tokens: FbTokenRow[], accountIds: string[],
  apiVersion: string, breakdowns: string, debug: boolean,
): Promise<number> {
  let written = 0;
  const fields = ["ad_name", "spend", "impressions", "reach", "frequency", "cpm", "ctr", "inline_link_clicks"].join(",");
  const wantRegion = breakdowns.includes("region");

  for (const tk of tokens) {
    for (const rawAcct of accountIds) {
      const acctId = canonicalAccount(rawAcct);
      if (!acctId) continue;
      const url = new URL(`https://graph.facebook.com/${apiVersion}/act_${acctId}/insights`);
      url.searchParams.set("level", "ad");
      url.searchParams.set("fields", fields);
      url.searchParams.set("breakdowns", breakdowns);
      url.searchParams.set("date_preset", "today");
      url.searchParams.set("limit", "500");
      url.searchParams.set("access_token", tk.token);

      let next: string | null = url.toString();
      let page = 0;
      while (next) {
        const res = await fetch(next);
        if (!res.ok) {
          // Token may not administer this account in its BM — skip, don't abort.
          dlog(debug, `acct ${acctId} via "${tk.label}" -> ${res.status}: ${(await res.text()).slice(0, 200)}`);
          break;
        }
        const json = (await res.json()) as { data: FbRow[]; paging?: { next?: string } };
        if (debug && page === 0) dlog(debug, `acct ${acctId} sample`, JSON.stringify(json.data?.[0] ?? {}));
        for (const row of json.data || []) {
          const creative = canonicalCreative(row.ad_name);
          if (!creative) continue;
          const bucket = parseHourBucket(row.date_start, row[HOURLY]);
          const country = safeCountry(row.country);
          const region = wantRegion ? safeRegion(row.region) : "";

          await sql`insert into creatives (id, canonical_code, label, last_seen)
            values (${creative}, ${creative}, ${row.ad_name ?? null}, now())
            on conflict (id) do update set last_seen = now()`;

          await sql`
            insert into creative_snapshots
              (dashboard_id, bucket_hour, account_id, creative_id, geo_country, geo_region, source, platform, product,
               spend, impressions, reach, link_clicks, cpm, ctr, frequency, updated_at)
            values
              (${dashboardId}, ${bucket}, ${acctId}, ${creative}, ${country}, ${region}, '', 'facebook', '',
               ${Number(row.spend) || 0}, ${Number(row.impressions) || 0}, ${Number(row.reach) || 0},
               ${Number(row.inline_link_clicks) || 0}, ${Number(row.cpm) || 0}, ${Number(row.ctr) || 0},
               ${Number(row.frequency) || 0}, now())
            on conflict (dashboard_id, bucket_hour, account_id, creative_id, geo_country, geo_region) do update set
               spend = excluded.spend, impressions = excluded.impressions, reach = excluded.reach,
               link_clicks = excluded.link_clicks, cpm = excluded.cpm, ctr = excluded.ctr,
               frequency = excluded.frequency, updated_at = now()
          `;
          written++;
        }
        next = json.paging?.next ?? null;
        page++;
      }
    }
  }
  return written;
}
