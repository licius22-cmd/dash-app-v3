import type { Sql } from "../db";
import { bucketHour } from "../normalize";

// VTurb = FUNNEL, scoped to ONE dashboard via its player ids. VTurb only knows
// clickid; we resolve clickid -> creative via this dashboard's conversions.

const dlog = (debug: boolean, ...a: unknown[]) => { if (debug) console.log("[VT]", ...a); };
const ymd = (d: Date) => d.toISOString().slice(0, 10);

export async function ingestVTurb(
  sql: Sql, dashboardId: string, apiKey: string, playerIds: string[], pitchSecond: number, debug: boolean,
): Promise<number> {
  const today = ymd(new Date());

  // clickid -> creative from this dashboard's recent conversions.
  const map = new Map<string, string>();
  const rows = await sql<{ clickid: string; creative_id: string }[]>`
    select clickid, creative_id from conversions
    where dashboard_id = ${dashboardId} and clickid is not null and creative_id is not null
      and conv_time > now() - interval '3 days'
  `;
  for (const r of rows) map.set(r.clickid, r.creative_id);

  const agg = new Map<string, any>();
  let written = 0;

  for (const player of playerIds) {
    const url = new URL(`https://api.vturb.com/v1/players/${player}/analytics`);
    url.searchParams.set("date", today);
    const res = await fetch(url.toString(), { headers: { Authorization: `Bearer ${apiKey}` } });
    if (!res.ok) { dlog(debug, `player ${player} -> ${res.status}: ${(await res.text()).slice(0, 200)}`); continue; }
    const json = (await res.json()) as any;
    const events: any[] = Array.isArray(json) ? json : json.events || json.data || [];
    if (debug) dlog(debug, `player ${player} sample`, JSON.stringify(events[0] ?? {}));

    for (const e of events) {
      const clickid = e.clickid || e.click_id;
      if (!clickid) continue;
      const creative = map.get(clickid);
      if (!creative) continue;
      const bucket = bucketHour(e.time ? new Date(e.time) : new Date());
      const key = `${bucket.getTime()}|${creative}|${player}`;
      const cur = agg.get(key) || { bucket, creative, player, plays: 0, pitch: 0, cta: 0 };
      const sec = Number(e.max_second ?? e.watched_seconds ?? 0) || 0;
      if (e.event === "play" || e.played) cur.plays++;
      if (sec >= pitchSecond) cur.pitch++;
      if (e.event === "cta" || e.cta_click) cur.cta++;
      agg.set(key, cur);
    }
  }

  for (const v of agg.values()) {
    const cnt = await sql<{ ic: number; purchases: number }[]>`
      select count(*) filter (where event_type='ic')::int as ic,
             count(*) filter (where event_type='purchase')::int as purchases
      from conversions
      where dashboard_id = ${dashboardId} and creative_id = ${v.creative}
        and date_trunc('hour', conv_time) = ${v.bucket}
    `;
    await sql`
      insert into funnel_snapshots (dashboard_id, bucket_hour, creative_id, player_id, plays, pitch_reached, cta_clicks, ic, purchases, updated_at)
      values (${dashboardId}, ${v.bucket}, ${v.creative}, ${v.player}, ${v.plays}, ${v.pitch}, ${v.cta}, ${cnt[0]?.ic ?? 0}, ${cnt[0]?.purchases ?? 0}, now())
      on conflict (dashboard_id, bucket_hour, creative_id) do update set
        player_id = excluded.player_id, plays = excluded.plays, pitch_reached = excluded.pitch_reached,
        cta_clicks = excluded.cta_clicks, ic = excluded.ic, purchases = excluded.purchases, updated_at = now()
    `;
    written++;
  }
  return written;
}
