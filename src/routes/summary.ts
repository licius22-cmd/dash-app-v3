import { Hono } from "hono";
import type { Env, Vars } from "../types";
import { getSql } from "../db";
import { parseFilters, csWhere } from "./queries";
import { funnelLevers } from "../engine/decision";

const app = new Hono<{ Bindings: Env; Variables: Vars }>();

// GET /api/summary?dashboard=...  — cards + funnel for the Resumo screen.
app.get("/summary", async (c) => {
  const f = parseFilters(c);
  if (!f) return c.json({ error: "dashboard obrigatório" }, 400);
  const sql = getSql(c.env);
  try {
    const where = csWhere(sql, f);
    const totals = await sql<any[]>`
      select coalesce(sum(revenue),0) as revenue, coalesce(sum(spend),0) as spend,
             coalesce(sum(purchases),0)::int as sales, coalesce(sum(ic),0)::int as ic,
             coalesce(sum(rt_clicks),0)::int as rt_clicks, coalesce(sum(link_clicks),0)::int as link_clicks
      from creative_snapshots where ${where}
    `;
    const t = totals[0];
    const revenue = Number(t.revenue), spend = Number(t.spend);
    const profit = revenue - spend;

    const fn = await sql<any[]>`
      select coalesce(sum(plays),0)::int as plays, coalesce(sum(pitch_reached),0)::int as pitch
      from funnel_snapshots where dashboard_id = ${f.dashboardId} and bucket_hour >= ${f.since}
    `;
    const clicks = Number(t.rt_clicks) || Number(t.link_clicks);
    const levers = funnelLevers(Number(fn[0].plays) || clicks, Number(fn[0].pitch), Number(t.ic), Number(t.sales));

    return c.json({
      cards: {
        faturamento_liquido: revenue, gasto: spend,
        roas: spend > 0 ? revenue / spend : 0, lucro: profit, roi: spend > 0 ? profit / spend : 0,
        vendas: Number(t.sales), ic: Number(t.ic), cliques: clicks,
      },
      funnel: { cliques: clicks, pitch: Number(fn[0].pitch), ic: Number(t.ic), vendas: Number(t.sales), levers },
      filters: { hours: f.hours },
    });
  } finally {
    await sql.end({ timeout: 5 });
  }
});

// GET /api/filters?dashboard=... — distinct sub-filter values within the dash.
app.get("/filters", async (c) => {
  const dashboardId = c.req.query("dashboard");
  if (!dashboardId) return c.json({ error: "dashboard obrigatório" }, 400);
  const sql = getSql(c.env);
  try {
    const accounts = await sql<any[]>`
      select distinct cs.account_id as id, coalesce(a.name, cs.account_id) as name
      from creative_snapshots cs left join ad_accounts a on a.id = cs.account_id
      where cs.dashboard_id = ${dashboardId} and cs.account_id <> '' order by 2
    `;
    const products = await sql<any[]>`select distinct product from creative_snapshots where dashboard_id = ${dashboardId} and product <> '' order by 1`;
    const sources = await sql<any[]>`select distinct source from creative_snapshots where dashboard_id = ${dashboardId} and source <> '' order by 1`;
    const platforms = await sql<any[]>`select distinct platform from creative_snapshots where dashboard_id = ${dashboardId} and platform <> '' order by 1`;
    return c.json({
      accounts,
      products: products.map((r) => ({ id: r.product, name: r.product })),
      sources: sources.map((r) => r.source),
      platforms: platforms.map((r) => r.platform),
    });
  } finally {
    await sql.end({ timeout: 5 });
  }
});

export default app;
