import { Hono } from "hono";
import type { Env, Vars } from "../types";
import { getSql } from "../db";
import { funnelLevers } from "../engine/decision";

const app = new Hono<{ Bindings: Env; Variables: Vars }>();

// GET /api/funnel?dashboard=... — VTurb × RedTrack funnel, 3 levers (scoped).
app.get("/funnel", async (c) => {
  const D = c.req.query("dashboard");
  if (!D) return c.json({ error: "dashboard obrigatório" }, 400);
  const hours = Math.max(1, Math.min(336, Number(c.req.query("hours")) || 24));
  const since = new Date(Date.now() - hours * 3600 * 1000);
  const creative = c.req.query("creative");
  const sql = getSql(c.env);
  try {
    const rows = await sql<any[]>`
      select fs.creative_id, c.label,
             sum(fs.plays)::int as plays, sum(fs.pitch_reached)::int as pitch,
             sum(fs.cta_clicks)::int as cta, sum(fs.ic)::int as ic, sum(fs.purchases)::int as sales
      from funnel_snapshots fs left join creatives c on c.id = fs.creative_id
      where fs.dashboard_id = ${D} and fs.bucket_hour >= ${since} ${creative ? sql`and fs.creative_id = ${creative}` : sql``}
      group by fs.creative_id, c.label order by plays desc
    `;
    const perCreative = rows.map((r) => ({ ...r, levers: funnelLevers(Number(r.plays), Number(r.pitch), Number(r.ic), Number(r.sales)) }));
    const tot = rows.reduce((a, r) => ({
      plays: a.plays + Number(r.plays), pitch: a.pitch + Number(r.pitch), ic: a.ic + Number(r.ic), sales: a.sales + Number(r.sales),
    }), { plays: 0, pitch: 0, ic: 0, sales: 0 });
    return c.json({ total: { ...tot, levers: funnelLevers(tot.plays, tot.pitch, tot.ic, tot.sales) }, creatives: perCreative });
  } finally {
    await sql.end({ timeout: 5 });
  }
});

export default app;
