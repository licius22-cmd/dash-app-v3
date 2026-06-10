import type { Sql } from "./db";
import type { Env, Dashboard, FbTokenRow, RedTrackFields } from "./types";
import { DEFAULT_RT_FIELDS } from "./types";
import { encryptJSON, decryptJSON } from "./crypto";

// ---- Generic encrypted app_settings (GLOBAL) ----
export async function setSetting(sql: Sql, env: Env, key: string, value: unknown) {
  const blob = await encryptJSON(env.SETTINGS_SECRET, value);
  await sql`
    insert into app_settings (key, value_enc, is_secret, updated_at)
    values (${key}, ${blob}, true, now())
    on conflict (key) do update set value_enc = excluded.value_enc, updated_at = now()
  `;
}

export async function getSetting<T>(sql: Sql, env: Env, key: string): Promise<T | null> {
  const rows = await sql<{ value_enc: string }[]>`select value_enc from app_settings where key = ${key}`;
  if (!rows.length) return null;
  try {
    return await decryptJSON<T>(env.SETTINGS_SECRET, rows[0].value_enc);
  } catch {
    return null;
  }
}

// ---- Global API keys (RedTrack, VTurb) ----
export async function getRedTrackKey(sql: Sql, env: Env): Promise<string | null> {
  const s = await getSetting<{ apiKey: string }>(sql, env, "redtrack_api_key");
  return s?.apiKey || env.REDTRACK_API_KEY || null;
}
export async function getVTurbKey(sql: Sql, env: Env): Promise<string | null> {
  const s = await getSetting<{ apiKey: string }>(sql, env, "vturb_api_key");
  return s?.apiKey || env.VTURB_API_KEY || null;
}

export async function getRedTrackFields(sql: Sql, env: Env): Promise<RedTrackFields> {
  const s = await getSetting<Partial<RedTrackFields>>(sql, env, "redtrack_fields");
  return { ...DEFAULT_RT_FIELDS, ...(s || {}) };
}

// ---- Dashboards ----
function parseArr(v: unknown): string[] {
  if (Array.isArray(v)) return v.map(String);
  if (typeof v === "string") {
    try { const p = JSON.parse(v); return Array.isArray(p) ? p.map(String) : []; } catch { return []; }
  }
  return [];
}

export function rowToDashboard(r: any): Dashboard {
  return {
    id: r.id,
    name: r.name,
    is_default: r.is_default,
    sort_order: r.sort_order,
    fb_account_ids: parseArr(r.fb_account_ids),
    rt_campaign_ids: parseArr(r.rt_campaign_ids),
    vturb_player_ids: parseArr(r.vturb_player_ids),
  };
}

export async function listDashboards(sql: Sql): Promise<Dashboard[]> {
  const rows = await sql<any[]>`select * from dashboards order by sort_order, created_at`;
  return rows.map(rowToDashboard);
}

export async function getDashboard(sql: Sql, id: string): Promise<Dashboard | null> {
  const rows = await sql<any[]>`select * from dashboards where id = ${id}`;
  return rows.length ? rowToDashboard(rows[0]) : null;
}

// ---- Per-dashboard FB System User tokens (encrypted) ----
export async function getFbTokens(sql: Sql, env: Env, dashboardId: string): Promise<FbTokenRow[]> {
  const rows = await sql<{ id: string; dashboard_id: string; label: string; token_enc: string }[]>`
    select id, dashboard_id, label, token_enc from dashboard_fb_tokens where dashboard_id = ${dashboardId} order by created_at
  `;
  const out: FbTokenRow[] = [];
  for (const r of rows) {
    try {
      const token = await decryptJSON<string>(env.SETTINGS_SECRET, r.token_enc);
      out.push({ id: r.id, dashboard_id: r.dashboard_id, label: r.label, token });
    } catch { /* skip unreadable token */ }
  }
  return out;
}

export async function addFbToken(sql: Sql, env: Env, dashboardId: string, label: string, token: string) {
  const blob = await encryptJSON(env.SETTINGS_SECRET, token);
  const rows = await sql<any[]>`
    insert into dashboard_fb_tokens (dashboard_id, label, token_enc)
    values (${dashboardId}, ${label}, ${blob}) returning id, label, created_at
  `;
  return rows[0];
}

export async function deleteFbToken(sql: Sql, dashboardId: string, tokenId: string) {
  await sql`delete from dashboard_fb_tokens where id = ${tokenId} and dashboard_id = ${dashboardId}`;
}
