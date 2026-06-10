import { Hono } from "hono";
import type { Env, Vars } from "../types";
import { getSql } from "../db";
import { listDashboards, getDashboard, getFbTokens, addFbToken, deleteFbToken } from "../settings";
import { listAdAccounts } from "../ingest/facebook";

const app = new Hono<{ Bindings: Env; Variables: Vars }>();

// ---- Dashboards CRUD ----
app.get("/dashboards", async (c) => {
  const sql = getSql(c.env);
  try { return c.json({ dashboards: await listDashboards(sql) }); }
  finally { await sql.end({ timeout: 5 }); }
});

app.post("/dashboards", async (c) => {
  const b = await c.req.json<any>().catch(() => ({}));
  const sql = getSql(c.env);
  try {
    const cnt = await sql<any[]>`select count(*)::int as n from dashboards`;
    const rows = await sql<any[]>`
      insert into dashboards (name, is_default, sort_order)
      values (${b.name || "Nova dash"}, ${cnt[0].n === 0}, ${b.sort_order ?? cnt[0].n})
      returning *`;
    return c.json({ dashboard: rows[0] });
  } finally { await sql.end({ timeout: 5 }); }
});

// Update name / default / sort_order / scope arrays (any subset).
app.put("/dashboards/:id", async (c) => {
  const id = c.req.param("id");
  const b = await c.req.json<any>().catch(() => ({}));
  const sql = getSql(c.env);
  try {
    const cur = await getDashboard(sql, id);
    if (!cur) return c.json({ error: "not found" }, 404);
    const name = b.name ?? cur.name;
    const is_default = b.is_default ?? cur.is_default;
    const sort_order = b.sort_order ?? cur.sort_order;
    const fb = JSON.stringify(b.fb_account_ids ?? cur.fb_account_ids);
    const rt = JSON.stringify(b.rt_campaign_ids ?? cur.rt_campaign_ids);
    const vt = JSON.stringify(b.vturb_player_ids ?? cur.vturb_player_ids);
    if (is_default) await sql`update dashboards set is_default = false where id <> ${id}`;
    const rows = await sql<any[]>`
      update dashboards set name = ${name}, is_default = ${is_default}, sort_order = ${sort_order},
        fb_account_ids = ${fb}::jsonb, rt_campaign_ids = ${rt}::jsonb, vturb_player_ids = ${vt}::jsonb
      where id = ${id} returning *`;
    return c.json({ dashboard: rows[0] });
  } finally { await sql.end({ timeout: 5 }); }
});

app.delete("/dashboards/:id", async (c) => {
  const sql = getSql(c.env);
  try { await sql`delete from dashboards where id = ${c.req.param("id")}`; return c.json({ ok: true }); }
  finally { await sql.end({ timeout: 5 }); }
});

// Reorder: body { ids: [...] } in desired order.
app.post("/dashboards/reorder", async (c) => {
  const b = await c.req.json<{ ids: string[] }>().catch(() => ({ ids: [] }));
  const sql = getSql(c.env);
  try {
    for (let i = 0; i < b.ids.length; i++) await sql`update dashboards set sort_order = ${i} where id = ${b.ids[i]}`;
    return c.json({ ok: true });
  } finally { await sql.end({ timeout: 5 }); }
});

// ---- Per-dash Facebook System User tokens ----
app.get("/dashboards/:id/fb-tokens", async (c) => {
  const sql = getSql(c.env);
  try {
    const rows = await sql<any[]>`select id, label, created_at from dashboard_fb_tokens where dashboard_id = ${c.req.param("id")} order by created_at`;
    return c.json({ tokens: rows });
  } finally { await sql.end({ timeout: 5 }); }
});

app.post("/dashboards/:id/fb-tokens", async (c) => {
  const b = await c.req.json<{ label: string; token: string }>().catch(() => ({ label: "", token: "" }));
  if (!b.token) return c.json({ error: "token obrigatório" }, 400);
  const sql = getSql(c.env);
  try {
    const row = await addFbToken(sql, c.env, c.req.param("id"), b.label || "BM", b.token);
    return c.json({ token: row });
  } finally { await sql.end({ timeout: 5 }); }
});

app.delete("/dashboards/:id/fb-tokens/:tokenId", async (c) => {
  const sql = getSql(c.env);
  try { await deleteFbToken(sql, c.req.param("id"), c.req.param("tokenId")); return c.json({ ok: true }); }
  finally { await sql.end({ timeout: 5 }); }
});

// "Listar contas": call FB on EACH token, merge accounts, mark which are selected.
// Needs ads_read scope; accounts not returned = System User has no BM access.
app.get("/dashboards/:id/fb-accounts", async (c) => {
  const id = c.req.param("id");
  const sql = getSql(c.env);
  try {
    const dash = await getDashboard(sql, id);
    if (!dash) return c.json({ error: "not found" }, 404);
    const tokens = await getFbTokens(sql, c.env, id);
    const apiVersion = c.env.FB_API_VERSION || "v21.0";
    const seen = new Map<string, any>();
    const warnings: string[] = [];
    for (const tk of tokens) {
      try {
        const accs = await listAdAccounts(tk.token, tk.label, apiVersion);
        for (const a of accs) if (!seen.has(a.id)) seen.set(a.id, a);
      } catch (e: any) {
        warnings.push(`Token "${tk.label}": ${String(e?.message ?? e).slice(0, 160)}`);
      }
    }
    const selected = new Set(dash.fb_account_ids);
    const accounts = [...seen.values()].map((a) => ({ ...a, selected: selected.has(a.id) }));
    // Register names in the global ad_accounts registry for nicer labels elsewhere.
    for (const a of accounts) {
      await sql`insert into ad_accounts (id, name) values (${a.id}, ${a.name})
        on conflict (id) do update set name = excluded.name`;
    }
    if (!accounts.length && tokens.length) warnings.push("Nenhuma conta retornada — verifique se o System User tem acesso às contas na BM e escopo ads_read.");
    return c.json({ accounts, warnings, selected: dash.fb_account_ids });
  } finally { await sql.end({ timeout: 5 }); }
});

export default app;
