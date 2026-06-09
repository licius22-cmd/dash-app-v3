import type { Sql } from "../db";
import type { VTurbSettings } from "../types";
import { bucketHour } from "../normalize";

// VTurb = FUNNEL: plays, pitch_reached (passed the configurable pitch second),
// cta_clicks. VTurb only knows clickid; we resolve clickid -> creative via the
// `conversions` table (populated by RedTrack). Aggregated into funnel_snapshots.

interface VtEvent {
  clickid?: string;
  click_id?: string;
  watched_seconds?: number | string;
  max_second?: number | string;
  played?: boolean;
  cta_click?: boolean;
  event?: string;             // "play" | "cta" ...
  time?: string;
  [k: string]: unknown;
}

const ymd = (d: Date) => d.toISOString().slice(0, 10);

export async function ingestVTurb(sql: Sql, cfg: VTurbSettings): Promise<number> {
  const pitchSecond = cfg.pitchSecond || 40;
  const today = ymd(new Date());

  // Build a clickid -> creative map from recent conversions.
  const map = new Map<string, string>();
  const rows = await sql<{ clickid: string; creative_id: string }[]>`
    select clickid, creative_id from conversions
    where clickid is not null and creative_id is not null
      and conv_time > now() - interval '3 days'
  `;
  for (const r of rows) map.set(r.clickid, r.creative_id);

  // Per (hour, creative) funnel aggregation.
  const agg = new Map<string, { bucket: Date; creative: string; plays: number; pitch: number; cta: number }>();
  let written = 0;

  for (const player of cfg.playerIds) {
    const url = new URL(`https://api.vturb.com/v1/players/${player}/analytics`);
    url.searchParams.set("date", today);
    const res = await fetch(url.toString(), { headers: { Authorization: `Bearer ${cfg.apiKey}` } });
    if (!res.ok) throw new Error(`VTurb ${player} ${res.status}: ${await res.text()}`);
    const json = (await res.json()) as { events?: VtEvent[]; data?: VtEvent[] } | VtEvent[];
    const events: VtEvent[] = Array.isArray(json) ? json : json.events || json.data || [];

    for (const e of events) {
      const clickid = e.clickid || e.click_id;
      if (!clickid) continue;
      const creative = map.get(clickid);
      if (!creative) continue; // can't attribute without a known creative
      const bucket = bucketHour(e.time ? new Date(e.time) : new Date());
      const key = `${bucket.getTime()}|${creative}`;
      const cur = agg.get(key) || { bucket, creative, plays: 0, pitch: 0, cta: 0 };
      const sec = Number(e.max_second ?? e.watched_seconds ?? 0) || 0;
      if (e.event === "play" || e.played) cur.plays++;
      if (sec >= pitchSecond) cur.pitch++;
      if (e.event === "cta" || e.cta_click) cur.cta++;
      agg.set(key, cur);
    }
  }

  for (const v of agg.values()) {
    // ic / purchases for this (hour, creative) come from conversions table.
    const cnt = await sql<{ ic: number; purchases: number }[]>`
      select
        count(*) filter (where event_type = 'ic')::int as ic,
        count(*) filter (where event_type = 'purchase')::int as purchases
      from conversions
      where creative_id = ${v.creative}
        and date_trunc('hour', conv_time) = ${v.bucket}
    `;
    await sql`
      insert into funnel_snapshots (bucket_hour, creative_id, plays, pitch_reached, cta_clicks, ic, purchases, updated_at)
      values (${v.bucket}, ${v.creative}, ${v.plays}, ${v.pitch}, ${v.cta}, ${cnt[0]?.ic ?? 0}, ${cnt[0]?.purchases ?? 0}, now())
      on conflict (bucket_hour, creative_id) do update set
        plays = excluded.plays, pitch_reached = excluded.pitch_reached, cta_clicks = excluded.cta_clicks,
        ic = excluded.ic, purchases = excluded.purchases, updated_at = now()
    `;
    written++;
  }
  return written;
}
