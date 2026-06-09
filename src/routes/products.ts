import { Hono } from "hono";
import type { Env, Vars } from "../types";
import { getSql } from "../db";

const app = new Hono<{ Bindings: Env; Variables: Vars }>();

app.get("/products", async (c) => {
  const sql = getSql(c.env);
  try {
    return c.json({ products: await sql<any[]>`select * from products order by name` });
  } finally {
    await sql.end({ timeout: 5 });
  }
});

app.post("/products", async (c) => {
  const b = await c.req.json<any>();
  const sql = getSql(c.env);
  try {
    const rows = await sql<any[]>`
      insert into products (id, name, vertical, breakeven_roas)
      values (${b.id}, ${b.name}, ${b.vertical || "nutra"}, ${Number(b.breakeven_roas) || 1.0})
      on conflict (id) do update set name = excluded.name, vertical = excluded.vertical,
        breakeven_roas = excluded.breakeven_roas
      returning *`;
    return c.json({ product: rows[0] });
  } finally {
    await sql.end({ timeout: 5 });
  }
});

app.delete("/products/:id", async (c) => {
  const sql = getSql(c.env);
  try {
    await sql`delete from products where id = ${c.req.param("id")}`;
    return c.json({ ok: true });
  } finally {
    await sql.end({ timeout: 5 });
  }
});

export default app;
