import { Hono } from "hono";
import type { Env, Vars } from "../types";
import { getSql } from "../db";

const app = new Hono<{ Bindings: Env; Variables: Vars }>();

// Named dashboards = saved filter sets (multiple UTMify-style dashes).
app.get("/dashboards", async (c) => {
  const sql = getSql(c.env);
  try {
    const rows = await sql<any[]>`select * from dashboards order by sort_order, created_at`;
    return c.json({ dashboards: rows });
  } finally {
    await sql.end({ timeout: 5 });
  }
});

app.post("/dashboards", async (c) => {
  const b = await c.req.json<any>();
  const sql = getSql(c.env);
  try {
    const rows = await sql<any[]>`
      insert into dashboards (name, account_id, source, product_id, platform, is_default, sort_order)
      values (${b.name}, ${b.account_id ?? null}, ${b.source ?? null}, ${b.product_id ?? null},
              ${b.platform ?? null}, ${!!b.is_default}, ${Number(b.sort_order) || 0})
      returning *`;
    return c.json({ dashboard: rows[0] });
  } finally {
    await sql.end({ timeout: 5 });
  }
});

app.put("/dashboards/:id", async (c) => {
  const b = await c.req.json<any>();
  const sql = getSql(c.env);
  try {
    const rows = await sql<any[]>`
      update dashboards set
        name = ${b.name}, account_id = ${b.account_id ?? null}, source = ${b.source ?? null},
        product_id = ${b.product_id ?? null}, platform = ${b.platform ?? null},
        is_default = ${!!b.is_default}, sort_order = ${Number(b.sort_order) || 0}
      where id = ${c.req.param("id")} returning *`;
    return c.json({ dashboard: rows[0] ?? null });
  } finally {
    await sql.end({ timeout: 5 });
  }
});

app.delete("/dashboards/:id", async (c) => {
  const sql = getSql(c.env);
  try {
    await sql`delete from dashboards where id = ${c.req.param("id")}`;
    return c.json({ ok: true });
  } finally {
    await sql.end({ timeout: 5 });
  }
});

export default app;
