import { Hono } from "hono";
import type { Env, Vars } from "../types";
import { getSql } from "../db";
import { creativeMetrics } from "./creatives";

const app = new Hono<{ Bindings: Env; Variables: Vars }>();

// GET /api/losers — Prejuízo / sem potencial de escala.
// Flags creatives that are unprofitable or whose death signal says slow/pause,
// with the recommended action + death-signal reasons. Volume gate respected.
app.get("/losers", async (c) => {
  const hours = Math.max(1, Math.min(336, Number(c.req.query("hours")) || 24));
  const since = new Date(Date.now() - hours * 3600 * 1000);
  const sql = getSql(c.env);
  try {
    const candidates = await sql<any[]>`
      select creative_id from creative_snapshots
      where bucket_hour >= ${since}
      group by creative_id having sum(spend) > 0
      order by sum(spend) desc limit 60
    `;
    const out: any[] = [];
    for (const row of candidates) {
      const m = await creativeMetrics(sql, c.env, row.creative_id, hours);
      const profit = m.totals.revenue - m.totals.spend;
      const sev = m.death_signal.severity;
      const flagged = profit < 0 || sev === "slow_down" || sev === "pause";
      if (!flagged) continue;

      let action = "Observar";
      if (m.volume_gate.passed) {
        if (sev === "pause" || (profit < 0 && m.cohort_roas.roas < 0.8)) action = "Pausar";
        else if (sev === "slow_down" || profit < 0) action = "Reduzir orçamento";
      } else {
        action = "Aguardar volume (gate não passou)";
      }

      out.push({
        creative_id: m.creative_id,
        spend: m.totals.spend,
        revenue: m.totals.revenue,
        profit,
        cohort_roas: m.cohort_roas.roas,
        severity: sev,
        action,
        reasons: m.death_signal.reasons,
        death_components: m.death_signal.components,
        volume_gate: m.volume_gate,
      });
    }
    out.sort((a, b) => a.profit - b.profit);
    return c.json({ losers: out });
  } finally {
    await sql.end({ timeout: 5 });
  }
});

export default app;
