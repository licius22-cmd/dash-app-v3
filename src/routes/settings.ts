import { Hono } from "hono";
import type { Env, Vars } from "../types";
import { getSql } from "../db";
import { setSetting, getRedTrackKey, getVTurbKey, getRedTrackFields } from "../settings";
import { runIngestion } from "../ingest";

const app = new Hono<{ Bindings: Env; Variables: Vars }>();
const mask = (s?: string | null) => (s ? `••••${s.slice(-4)}` : null);

// GET /api/settings/global — global API keys status (masked) + RedTrack fields.
app.get("/settings/global", async (c) => {
  const sql = getSql(c.env);
  try {
    const rt = await getRedTrackKey(sql, c.env);
    const vt = await getVTurbKey(sql, c.env);
    const fields = await getRedTrackFields(sql, c.env);
    return c.json({
      redtrack: { configured: !!rt, key: mask(rt) },
      vturb: { configured: !!vt, key: mask(vt) },
      redtrack_fields: fields,
    });
  } finally { await sql.end({ timeout: 5 }); }
});

app.post("/settings/redtrack", async (c) => {
  const b = await c.req.json<{ apiKey: string }>().catch(() => ({ apiKey: "" }));
  const sql = getSql(c.env);
  try { await setSetting(sql, c.env, "redtrack_api_key", { apiKey: b.apiKey }); return c.json({ ok: true }); }
  finally { await sql.end({ timeout: 5 }); }
});

app.post("/settings/vturb", async (c) => {
  const b = await c.req.json<{ apiKey: string }>().catch(() => ({ apiKey: "" }));
  const sql = getSql(c.env);
  try { await setSetting(sql, c.env, "vturb_api_key", { apiKey: b.apiKey }); return c.json({ ok: true }); }
  finally { await sql.end({ timeout: 5 }); }
});

// RedTrack field mapping (configurable; confirmed via DEBUG_INGEST).
app.post("/settings/redtrack-fields", async (c) => {
  const b = await c.req.json<any>().catch(() => ({}));
  const sql = getSql(c.env);
  try { await setSetting(sql, c.env, "redtrack_fields", b); return c.json({ ok: true }); }
  finally { await sql.end({ timeout: 5 }); }
});

// Manual ingestion trigger (runs the per-dashboard loop now).
app.post("/settings/run-ingest", async (c) => c.json(await runIngestion(c.env)));

// Recent ingest runs (optionally per dashboard) for diagnostics.
app.get("/settings/ingest-runs", async (c) => {
  const D = c.req.query("dashboard");
  const sql = getSql(c.env);
  try {
    const rows = D
      ? await sql<any[]>`select * from ingest_runs where dashboard_id = ${D} order by ran_at desc limit 30`
      : await sql<any[]>`select * from ingest_runs order by ran_at desc limit 30`;
    return c.json({ runs: rows });
  } finally { await sql.end({ timeout: 5 }); }
});

export default app;
