import { Hono } from "hono";
import type { Env, Vars, RedTrackSettings, FacebookSettings, VTurbSettings } from "../types";
import { getSql } from "../db";
import { setSetting, getSetting } from "../settings";
import { runIngestion } from "../ingest";

const app = new Hono<{ Bindings: Env; Variables: Vars }>();

// Connection status without leaking secrets — returns which integrations are
// configured and a masked hint, plus non-secret config (subs, account ids...).
app.get("/settings/status", async (c) => {
  const sql = getSql(c.env);
  try {
    const rt = await getSetting<RedTrackSettings>(sql, c.env, "redtrack");
    const fb = await getSetting<FacebookSettings>(sql, c.env, "facebook");
    const vt = await getSetting<VTurbSettings>(sql, c.env, "vturb");
    const mask = (s?: string) => (s ? `••••${s.slice(-4)}` : null);
    return c.json({
      redtrack: rt ? { configured: true, key: mask(rt.apiKey), subCreative: rt.subCreative, subAccount: rt.subAccount, subClickid: rt.subClickid, subSource: rt.subSource, subProduct: rt.subProduct } : { configured: false },
      facebook: fb ? { configured: true, token: mask(fb.token), apiVersion: fb.apiVersion, accountIds: fb.accountIds } : { configured: false },
      vturb: vt ? { configured: true, key: mask(vt.apiKey), playerIds: vt.playerIds, pitchSecond: vt.pitchSecond } : { configured: false },
    });
  } finally {
    await sql.end({ timeout: 5 });
  }
});

app.post("/settings/redtrack", async (c) => {
  const b = await c.req.json<RedTrackSettings>();
  const sql = getSql(c.env);
  try {
    await setSetting(sql, c.env, "redtrack", b);
    return c.json({ ok: true });
  } finally {
    await sql.end({ timeout: 5 });
  }
});

app.post("/settings/facebook", async (c) => {
  const b = await c.req.json<FacebookSettings>();
  const sql = getSql(c.env);
  try {
    await setSetting(sql, c.env, "facebook", { ...b, apiVersion: b.apiVersion || "v21.0" });
    return c.json({ ok: true });
  } finally {
    await sql.end({ timeout: 5 });
  }
});

app.post("/settings/vturb", async (c) => {
  const b = await c.req.json<VTurbSettings>();
  const sql = getSql(c.env);
  try {
    await setSetting(sql, c.env, "vturb", { ...b, pitchSecond: Number(b.pitchSecond) || 40 });
    return c.json({ ok: true });
  } finally {
    await sql.end({ timeout: 5 });
  }
});

// Ad accounts CRUD (used by filters + drill-downs).
app.get("/accounts", async (c) => {
  const sql = getSql(c.env);
  try {
    return c.json({ accounts: await sql<any[]>`select * from ad_accounts order by name` });
  } finally {
    await sql.end({ timeout: 5 });
  }
});

app.post("/accounts", async (c) => {
  const b = await c.req.json<any>();
  const sql = getSql(c.env);
  try {
    const rows = await sql<any[]>`
      insert into ad_accounts (id, name, platform, source, status)
      values (${b.id}, ${b.name}, ${b.platform || "facebook"}, ${b.source ?? null}, ${b.status || "active"})
      on conflict (id) do update set name = excluded.name, source = excluded.source,
        platform = excluded.platform, status = excluded.status
      returning *`;
    return c.json({ account: rows[0] });
  } finally {
    await sql.end({ timeout: 5 });
  }
});

// Manual trigger of the ingestion cycle (handy after connecting credentials).
app.post("/settings/run-ingest", async (c) => {
  const res = await runIngestion(c.env);
  return c.json(res);
});

export default app;
