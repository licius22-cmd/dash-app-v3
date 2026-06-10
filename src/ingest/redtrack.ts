import type { Sql } from "../db";
import type { RedTrackFields } from "../types";
import { canonicalCreative, canonicalAccount, safeCountry, safeRegion, bucketHour } from "../normalize";

// RedTrack = REVENUE/ATTRIBUTION, scoped to ONE dashboard via its campaign ids.
//   /report      -> aggregated per creative (clicks, ic, purchases, revenue, country)
//   /conversions -> individual events (click_time/conv_time + campaign_id) for cohort
// Field names are configurable (RedTrackFields) — confirmed via DEBUG_INGEST.

const dlog = (debug: boolean, ...a: unknown[]) => { if (debug) console.log("[RT]", ...a); };
const ymd = (d: Date) => d.toISOString().slice(0, 10);

function classify(raw: string | undefined, f: RedTrackFields): "ic" | "purchase" | null {
  const t = (raw || "").toLowerCase();
  if (t.includes(f.icMatch)) return "ic";
  if (t.includes(f.purchaseMatch) || t.includes("sale")) return "purchase";
  return null;
}

export async function ingestRedTrack(
  sql: Sql, dashboardId: string, apiKey: string, campaignIds: string[], f: RedTrackFields, debug: boolean,
): Promise<number> {
  const from = ymd(new Date(Date.now() - 2 * 24 * 3600 * 1000));
  const to = ymd(new Date());
  const campaignParam = campaignIds.join(",");

  // ---- Individual conversions (cohort) ----
  const cu = new URL("https://api.redtrack.io/conversions");
  cu.searchParams.set("api_key", apiKey);
  cu.searchParams.set("date_from", from);
  cu.searchParams.set("date_to", to);
  cu.searchParams.set("per", "1000");
  if (campaignParam) cu.searchParams.set("campaigns", campaignParam);

  const res = await fetch(cu.toString());
  if (!res.ok) throw new Error(`RedTrack /conversions ${res.status}: ${(await res.text()).slice(0, 300)}`);
  const body = (await res.json()) as any;
  const items: any[] = Array.isArray(body) ? body : body.items || body.data || [];
  if (debug) dlog(debug, `conversions sample`, JSON.stringify(items[0] ?? {}));

  const agg = new Map<string, any>();
  let written = 0;

  for (const c of items) {
    const evt = classify(c[f.typeField] ?? c.type ?? c.event, f);
    if (!evt) continue;
    const creative = canonicalCreative(String(c[f.subCreative] ?? c.creative ?? ""));
    if (!creative) continue;
    const campaignId = c[f.campaignField] != null ? String(c[f.campaignField]) : null;
    const acct = canonicalAccount(String(c.account ?? c.sub_account ?? "")) || "";
    const country = safeCountry(c[f.countryField]);
    const region = safeRegion(c[f.regionField]);
    const source = String(c.source ?? "");
    const product = String(c.product ?? "");
    const clickid = c[f.clickidField] || c.clickid || c.click_id || null;
    const revenue = Number(c[f.revenueField] ?? c.payout ?? 0) || 0;
    const clickTime = c.click_time ? new Date(c.click_time) : null;
    const convTime = c.conv_time ? new Date(c.conv_time) : c.date ? new Date(c.date) : new Date();
    const convId = c.id || `${dashboardId}-${clickid}-${evt}-${convTime.getTime()}`;

    await sql`
      insert into conversions
        (id, dashboard_id, clickid, creative_id, account_id, geo_country, geo_region, source, product, campaign_id, event_type, revenue, click_time, conv_time)
      values
        (${convId}, ${dashboardId}, ${clickid}, ${creative}, ${acct || null}, ${country}, ${region}, ${source}, ${product},
         ${campaignId}, ${evt}, ${revenue}, ${clickTime}, ${convTime})
      on conflict (id) do update set revenue = excluded.revenue, conv_time = excluded.conv_time, campaign_id = excluded.campaign_id
    `;

    const bucket = bucketHour(convTime);
    const key = `${bucket.getTime()}|${acct}|${creative}|${country}|${region}`;
    const cur = agg.get(key) || { bucket, acct, creative, country, region, source, product, ic: 0, purchases: 0, revenue: 0 };
    if (evt === "ic") cur.ic++;
    else { cur.purchases++; cur.revenue += revenue; }
    agg.set(key, cur);
  }

  // ---- /report: clicks per creative ----
  const clicksByCreative = new Map<string, number>();
  try {
    const rep = new URL("https://api.redtrack.io/report");
    rep.searchParams.set("api_key", apiKey);
    rep.searchParams.set("group", f.subCreative);
    rep.searchParams.set("date_from", to);
    rep.searchParams.set("date_to", to);
    if (campaignParam) rep.searchParams.set("campaigns", campaignParam);
    const rr = await fetch(rep.toString());
    if (rr.ok) {
      const rj = (await rr.json()) as any;
      const rows: any[] = Array.isArray(rj) ? rj : rj.items || rj.data || [];
      if (debug) dlog(debug, `report sample`, JSON.stringify(rows[0] ?? {}));
      for (const r of rows) {
        const creative = canonicalCreative(String(r[f.subCreative] ?? r.creative ?? ""));
        if (!creative) continue;
        clicksByCreative.set(creative, (clicksByCreative.get(creative) || 0) + (Number(r.clicks) || 0));
      }
    }
  } catch { /* report best-effort */ }

  for (const v of agg.values()) {
    await sql`insert into creatives (id, canonical_code, last_seen) values (${v.creative}, ${v.creative}, now())
      on conflict (id) do update set last_seen = now()`;
    await sql`
      insert into creative_snapshots
        (dashboard_id, bucket_hour, account_id, creative_id, geo_country, geo_region, source, platform, product,
         rt_clicks, ic, purchases, revenue, updated_at)
      values
        (${dashboardId}, ${v.bucket}, ${v.acct}, ${v.creative}, ${v.country}, ${v.region}, ${v.source}, 'facebook', ${v.product},
         ${clicksByCreative.get(v.creative) || 0}, ${v.ic}, ${v.purchases}, ${v.revenue}, now())
      on conflict (dashboard_id, bucket_hour, account_id, creative_id, geo_country, geo_region) do update set
         rt_clicks = greatest(creative_snapshots.rt_clicks, excluded.rt_clicks),
         ic = excluded.ic, purchases = excluded.purchases, revenue = excluded.revenue,
         source = case when excluded.source <> '' then excluded.source else creative_snapshots.source end,
         product = case when excluded.product <> '' then excluded.product else creative_snapshots.product end,
         updated_at = now()
    `;
    written++;
  }
  return written;
}
