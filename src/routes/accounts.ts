import { Hono } from "hono";
import type { Env, Vars } from "../types";
import { getSql } from "../db";

const app = new Hono<{ Bindings: Env; Variables: Vars }>();

// GET /api/accounts/day — accounts ordered by profit (Contas no dia).
app.get("/accounts/day", async (c) => {
  const hours = Math.max(1, Math.min(336, Number(c.req.query("hours")) || 24));
  const since = new Date(Date.now() - hours * 3600 * 1000);
  const sql = getSql(c.env);
  try {
    const rows = await sql<any[]>`
      select cs.account_id, coalesce(a.name, cs.account_id) as name, a.source,
             sum(cs.spend) as spend, sum(cs.revenue) as revenue,
             sum(cs.revenue) - sum(cs.spend) as profit,
             sum(cs.purchases)::int as sales, sum(cs.ic)::int as ic,
             case when sum(cs.spend) > 0 then sum(cs.revenue)/sum(cs.spend) else 0 end as roas
      from creative_snapshots cs left join ad_accounts a on a.id = cs.account_id
      where cs.bucket_hour >= ${since}
      group by cs.account_id, a.name, a.source order by profit desc
    `;
    return c.json({ accounts: rows });
  } finally {
    await sql.end({ timeout: 5 });
  }
});

// GET /api/accounts/:id/creatives — creatives of one account (drill-down).
app.get("/accounts/:id/creatives", async (c) => {
  const hours = Math.max(1, Math.min(336, Number(c.req.query("hours")) || 24));
  const since = new Date(Date.now() - hours * 3600 * 1000);
  const sql = getSql(c.env);
  try {
    const rows = await sql<any[]>`
      select cs.creative_id, c.label,
             sum(cs.spend) as spend, sum(cs.revenue) as revenue,
             sum(cs.revenue) - sum(cs.spend) as profit,
             sum(cs.purchases)::int as sales,
             case when sum(cs.spend) > 0 then sum(cs.revenue)/sum(cs.spend) else 0 end as roas
      from creative_snapshots cs left join creatives c on c.id = cs.creative_id
      where cs.account_id = ${c.req.param("id")} and cs.bucket_hour >= ${since}
      group by cs.creative_id, c.label order by profit desc
    `;
    return c.json({ creatives: rows });
  } finally {
    await sql.end({ timeout: 5 });
  }
});

export default app;
