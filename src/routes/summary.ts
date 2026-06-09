import { Hono } from "hono";
import type { Env, Vars } from "../types";
import { getSql } from "../db";
import { parseFilters, csWhere } from "./queries";
import { funnelLevers } from "../engine/decision";

const app = new Hono<{ Bindings: Env; Variables: Vars }>();

// GET /api/summary — top cards + funnel for the Resumo screen.
app.get("/summary", async (c) => {
  const f = parseFilters(c);
  const sql = getSql(c.env);
  try {
    const where = csWhere(sql, f);
    const totals = await sql<any[]>`
      select
        coalesce(sum(revenue),0)      as revenue,
        coalesce(sum(spend),0)        as spend,
        coalesce(sum(purchases),0)::int as sales,
        coalesce(sum(ic),0)::int        as ic,
        coalesce(sum(rt_clicks),0)::int as rt_clicks,
        coalesce(sum(link_clicks),0)::int as link_clicks
      from creative_snapshots where ${where}
    `;
    const t = totals[0];
    const revenue = Number(t.revenue), spend = Number(t.spend);
    const profit = revenue - spend;

    // Funnel: clicks (RedTrack, fallback FB link clicks) -> pitch -> IC -> sales
    const fn = await sql<any[]>`
      select coalesce(sum(plays),0)::int as plays, coalesce(sum(pitch_reached),0)::int as pitch
      from funnel_snapshots where bucket_hour >= ${f.since}
    `;
    const clicks = Number(t.rt_clicks) || Number(t.link_clicks);
    const levers = funnelLevers(Number(fn[0].plays) || clicks, Number(fn[0].pitch), Number(t.ic), Number(t.sales));

    return c.json({
      cards: {
        faturamento_liquido: revenue,
        gasto: spend,
        roas: spend > 0 ? revenue / spend : 0,
        lucro: profit,
        roi: spend > 0 ? profit / spend : 0,
        vendas: Number(t.sales),
        ic: Number(t.ic),
        cliques: clicks,
      },
      funnel: {
        cliques: clicks,
        pitch: Number(fn[0].pitch),
        ic: Number(t.ic),
        vendas: Number(t.sales),
        levers,
      },
      filters: { hours: f.hours },
    });
  } finally {
    await sql.end({ timeout: 5 });
  }
});

// GET /api/filters — distinct values to populate the filter dropdowns.
app.get("/filters", async (c) => {
  const sql = getSql(c.env);
  try {
    const accounts = await sql<any[]>`select id, name from ad_accounts order by name`;
    const products = await sql<any[]>`select id, name from products order by name`;
    const sources = await sql<any[]>`select distinct source from creative_snapshots where source <> '' order by 1`;
    const platforms = await sql<any[]>`select distinct platform from creative_snapshots where platform <> '' order by 1`;
    return c.json({
      accounts,
      products,
      sources: sources.map((r) => r.source),
      platforms: platforms.map((r) => r.platform),
    });
  } finally {
    await sql.end({ timeout: 5 });
  }
});

export default app;
