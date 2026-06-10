import { Hono } from "hono";
import type { Env, Vars } from "../types";
import { getSql } from "../db";
import { params } from "../config";

const app = new Hono<{ Bindings: Env; Variables: Vars }>();

// GET /api/geo/top?dashboard=... — country & state mais vendendo (scoped).
app.get("/geo/top", async (c) => {
  const D = c.req.query("dashboard");
  if (!D) return c.json({ error: "dashboard obrigatório" }, 400);
  const hours = Math.max(1, Math.min(336, Number(c.req.query("hours")) || 24));
  const since = new Date(Date.now() - hours * 3600 * 1000);
  const sql = getSql(c.env);
  try {
    const countries = await sql<any[]>`
      select geo_country as country, sum(revenue) as revenue, sum(spend) as spend, sum(purchases)::int as sales,
             case when sum(spend) > 0 then sum(revenue)/sum(spend) else 0 end as roas
      from creative_snapshots where dashboard_id = ${D} and bucket_hour >= ${since} and geo_country <> ''
      group by geo_country order by revenue desc limit 30
    `;
    const regions = await sql<any[]>`
      select geo_country as country, geo_region as region, sum(revenue) as revenue, sum(purchases)::int as sales,
             case when sum(spend) > 0 then sum(revenue)/sum(spend) else 0 end as roas
      from creative_snapshots where dashboard_id = ${D} and bucket_hour >= ${since} and geo_region <> ''
      group by geo_country, geo_region order by revenue desc limit 30
    `;
    return c.json({ countries, regions });
  } finally {
    await sql.end({ timeout: 5 });
  }
});

// GET /api/geo/exclusions?dashboard=... — semi-automatic GEO exclusion (scoped).
app.get("/geo/exclusions", async (c) => {
  const D = c.req.query("dashboard");
  if (!D) return c.json({ error: "dashboard obrigatório" }, 400);
  const p = params(c.env);
  const sql = getSql(c.env);
  try {
    const since = new Date(Date.now() - (p.geoBadDays + 1) * 24 * 3600 * 1000);
    const daily = await sql<any[]>`
      select geo_country as country, date_trunc('day', bucket_hour)::date as day,
             sum(spend) as spend, sum(revenue) as revenue, sum(purchases)::int as sales,
             case when sum(spend) > 0 then sum(revenue)/sum(spend) else 0 end as roas
      from creative_snapshots
      where dashboard_id = ${D} and bucket_hour >= ${since} and geo_country <> ''
      group by geo_country, day order by country, day desc
    `;
    const byCountry = new Map<string, any[]>();
    for (const r of daily) {
      if (!byCountry.has(r.country)) byCountry.set(r.country, []);
      byCountry.get(r.country)!.push(r);
    }
    const exclude: any[] = [];
    for (const [country, days] of byCountry) {
      const recent = days.slice(0, p.geoBadDays);
      if (recent.length < p.geoBadDays) continue;
      const totalSales = recent.reduce((a, d) => a + Number(d.sales), 0);
      const allBad = recent.every((d) => Number(d.roas) < p.geoBadRoas);
      if (allBad && totalSales >= Math.max(3, p.minConvForDecision / 2)) {
        exclude.push({
          country, days: recent.map((d) => ({ day: d.day, roas: Number(d.roas), spend: Number(d.spend), sales: Number(d.sales) })),
          total_spend: recent.reduce((a, d) => a + Number(d.spend), 0), total_sales: totalSales,
        });
      }
    }
    return c.json({ threshold: { roas: p.geoBadRoas, days: p.geoBadDays }, exclude, paste_list: exclude.map((e) => e.country).join(", ") });
  } finally {
    await sql.end({ timeout: 5 });
  }
});

export default app;
