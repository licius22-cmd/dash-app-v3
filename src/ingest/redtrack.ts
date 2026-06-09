import type { Sql } from "../db";
import type { RedTrackSettings } from "../types";
import { canonicalCreative, canonicalAccount, safeCountry, safeRegion, bucketHour } from "../normalize";

// RedTrack = REVENUE / ATTRIBUTION: clicks, ic (InitiateCheckout), purchases,
// revenue per creative/account/source/product/country. Subs are configurable.
//
// We use two endpoints:
//   /api/v1/conversions  -> individual events (click_time + conv_time) for cohort
//   /api/v1/report       -> aggregated clicks per creative/country
// The conversions feed both the `conversions` table and the revenue/ic/purchase
// columns of creative_snapshots (bucketed by conv_time hour, REPLACE semantics
// are not safe for additive aggregation, so we recompute per-hour from events).

interface RtConversion {
  id?: string;
  clickid?: string;
  click_id?: string;
  type?: string;          // "InitiateCheckout" | "Purchase" | "Sale" ...
  event?: string;
  revenue?: number | string;
  payout?: number | string;
  country?: string;
  region?: string;
  click_time?: string;
  conv_time?: string;
  date?: string;
  [k: string]: unknown;
}

const ymd = (d: Date) => d.toISOString().slice(0, 10);

function classify(type: string | undefined): "ic" | "purchase" | null {
  const t = (type || "").toLowerCase();
  if (t.includes("initiate") || t === "ic" || t.includes("checkout")) return "ic";
  if (t.includes("purchase") || t.includes("sale") || t.includes("conversion")) return "purchase";
  return null;
}

export async function ingestRedTrack(sql: Sql, cfg: RedTrackSettings): Promise<number> {
  const subCreative = cfg.subCreative || "sub1";
  const subAccount = cfg.subAccount;
  const subSource = cfg.subSource;
  const subProduct = cfg.subProduct;
  const from = ymd(new Date(Date.now() - 2 * 24 * 3600 * 1000)); // small overlap window
  const to = ymd(new Date());

  const url = new URL("https://api.redtrack.io/conversions");
  url.searchParams.set("api_key", cfg.apiKey);
  url.searchParams.set("date_from", from);
  url.searchParams.set("date_to", to);
  url.searchParams.set("per", "1000");

  const res = await fetch(url.toString());
  if (!res.ok) throw new Error(`RedTrack /conversions ${res.status}: ${await res.text()}`);
  const body = (await res.json()) as RtConversion[] | { items?: RtConversion[]; data?: RtConversion[] };
  const items: RtConversion[] = Array.isArray(body) ? body : body.items || body.data || [];

  // Recompute per (hour, account, creative, country, region) revenue/ic/purchase
  // from individual events so re-ingestion stays correct.
  const agg = new Map<string, { bucket: Date; acct: string; creative: string; country: string; region: string; source: string; product: string; ic: number; purchases: number; revenue: number }>();
  let written = 0;

  for (const c of items) {
    const evt = classify(c.type || c.event);
    if (!evt) continue;
    const creative = canonicalCreative(String(c[subCreative] ?? "")) || canonicalCreative(String(c.creative ?? ""));
    if (!creative) continue;
    const acct = canonicalAccount(subAccount ? String(c[subAccount] ?? "") : String(c.account ?? "")) || "";
    const country = safeCountry(c.country as string);
    const region = safeRegion(c.region as string);
    const source = subSource ? String(c[subSource] ?? "") : String(c.source ?? "");
    const product = subProduct ? String(c[subProduct] ?? "") : String(c.product ?? "");
    const clickid = c.clickid || c.click_id || null;
    const revenue = Number(c.revenue ?? c.payout ?? 0) || 0;
    const clickTime = c.click_time ? new Date(c.click_time) : null;
    const convTime = c.conv_time ? new Date(c.conv_time) : c.date ? new Date(c.date) : new Date();
    const convId = c.id || `${clickid}-${evt}-${convTime.getTime()}`;

    // Individual conversion (idempotent on id) for cohort analysis.
    await sql`
      insert into conversions
        (id, clickid, creative_id, account_id, geo_country, geo_region, source, product, event_type, revenue, click_time, conv_time)
      values
        (${convId}, ${clickid}, ${creative}, ${acct || null}, ${country}, ${region}, ${source}, ${product},
         ${evt}, ${revenue}, ${clickTime}, ${convTime})
      on conflict (id) do update set revenue = excluded.revenue, conv_time = excluded.conv_time
    `;

    const bucket = bucketHour(convTime);
    const key = `${bucket.getTime()}|${acct}|${creative}|${country}|${region}`;
    const cur = agg.get(key) || { bucket, acct, creative, country, region, source, product, ic: 0, purchases: 0, revenue: 0 };
    if (evt === "ic") cur.ic++;
    else { cur.purchases++; cur.revenue += revenue; }
    agg.set(key, cur);
  }

  // /report for clicks per creative/country (aggregated).
  const rep = new URL("https://api.redtrack.io/report");
  rep.searchParams.set("api_key", cfg.apiKey);
  rep.searchParams.set("group", subCreative);
  rep.searchParams.set("date_from", to);
  rep.searchParams.set("date_to", to);
  const clicksByCreative = new Map<string, number>();
  try {
    const rr = await fetch(rep.toString());
    if (rr.ok) {
      const rj = (await rr.json()) as { items?: any[]; data?: any[] } | any[];
      const rows: any[] = Array.isArray(rj) ? rj : rj.items || rj.data || [];
      for (const r of rows) {
        const creative = canonicalCreative(String(r[subCreative] ?? r.creative ?? ""));
        if (!creative) continue;
        clicksByCreative.set(creative, (clicksByCreative.get(creative) || 0) + (Number(r.clicks) || 0));
      }
    }
  } catch { /* report is best-effort */ }

  // Write revenue/ic/purchase into creative_snapshots (merge with FB cost rows).
  for (const v of agg.values()) {
    await sql`insert into creatives (id, canonical_code, last_seen) values (${v.creative}, ${v.creative}, now())
      on conflict (id) do update set last_seen = now()`;
    await sql`
      insert into creative_snapshots
        (bucket_hour, account_id, creative_id, geo_country, geo_region, source, platform, product,
         rt_clicks, ic, purchases, revenue, updated_at)
      values
        (${v.bucket}, ${v.acct}, ${v.creative}, ${v.country}, ${v.region}, ${v.source}, 'facebook', ${v.product},
         ${clicksByCreative.get(v.creative) || 0}, ${v.ic}, ${v.purchases}, ${v.revenue}, now())
      on conflict (bucket_hour, account_id, creative_id, geo_country, geo_region) do update set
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
