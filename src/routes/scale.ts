import { Hono } from "hono";
import type { Env, Vars } from "../types";
import { getSql } from "../db";
import { params } from "../config";
import { creativeMetrics } from "./creatives";

const app = new Hono<{ Bindings: Env; Variables: Vars }>();

// GET /api/scale-queue — creatives ready to scale.
// Criteria: spend < SCALE_MAX_SPEND, lag-aware mature ROAS >= SCALE_MIN_ROAS,
// and the volume gate has passed.
app.get("/scale-queue", async (c) => {
  const p = params(c.env);
  const hours = Math.max(4, Math.min(336, Number(c.req.query("hours")) || 24));
  const since = new Date(Date.now() - hours * 3600 * 1000);
  const sql = getSql(c.env);
  try {
    const candidates = await sql<any[]>`
      select creative_id, sum(spend) as spend from creative_snapshots
      where bucket_hour >= ${since}
      group by creative_id having sum(spend) > 0 and sum(spend) < ${p.scaleMaxSpend}
      order by sum(revenue) desc limit 60
    `;
    const queue: any[] = [];
    for (const row of candidates) {
      const m = await creativeMetrics(sql, c.env, row.creative_id, hours);
      const roas = m.cohort_roas.roas; // lag-aware (mature only)
      if (m.totals.spend < p.scaleMaxSpend && roas >= p.scaleMinRoas && m.volume_gate.passed) {
        queue.push({
          creative_id: m.creative_id,
          spend: m.totals.spend,
          headroom: Math.max(0, p.scaleMaxSpend - m.totals.spend),
          cohort_roas: roas,
          scale_score: m.scale_score.score,
          scale_color: m.scale_score.color,
          components: m.scale_score.components,
          best_account: m.best_account,
          mature_conversions: m.cohort_roas.matureConversions,
        });
      }
    }
    queue.sort((a, b) => b.scale_score - a.scale_score);
    return c.json({
      queue,
      criteria: { scaleMaxSpend: p.scaleMaxSpend, scaleMinRoas: p.scaleMinRoas, maturityHours: p.maturityHours },
    });
  } finally {
    await sql.end({ timeout: 5 });
  }
});

export default app;
