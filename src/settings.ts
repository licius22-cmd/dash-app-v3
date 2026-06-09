import type { Sql } from "./db";
import type { Env, RedTrackSettings, FacebookSettings, VTurbSettings } from "./types";
import { encryptJSON, decryptJSON } from "./crypto";

// Encrypted credential storage in app_settings. Values are AES-256-GCM blobs.

export async function setSetting(sql: Sql, env: Env, key: string, value: unknown) {
  const blob = await encryptJSON(env.SETTINGS_SECRET, value);
  await sql`
    insert into app_settings (key, value_enc, is_secret, updated_at)
    values (${key}, ${blob}, true, now())
    on conflict (key) do update set value_enc = excluded.value_enc, updated_at = now()
  `;
}

export async function getSetting<T>(sql: Sql, env: Env, key: string): Promise<T | null> {
  const rows = await sql<{ value_enc: string }[]>`
    select value_enc from app_settings where key = ${key}
  `;
  if (!rows.length) return null;
  try {
    return await decryptJSON<T>(env.SETTINGS_SECRET, rows[0].value_enc);
  } catch {
    return null;
  }
}

// Resolved credentials: DB settings first, env-var fallbacks second.
export async function getRedTrack(sql: Sql, env: Env): Promise<RedTrackSettings | null> {
  const s = await getSetting<RedTrackSettings>(sql, env, "redtrack");
  if (s?.apiKey) return s;
  if (env.REDTRACK_API_KEY) {
    let subs: Partial<RedTrackSettings> = {};
    try {
      subs = env.REDTRACK_SUBS ? JSON.parse(env.REDTRACK_SUBS) : {};
    } catch {}
    return { apiKey: env.REDTRACK_API_KEY, subCreative: "sub1", ...subs };
  }
  return null;
}

export async function getFacebook(sql: Sql, env: Env): Promise<FacebookSettings | null> {
  const s = await getSetting<FacebookSettings>(sql, env, "facebook");
  if (s?.token) return s;
  if (env.FB_TOKEN) {
    return {
      token: env.FB_TOKEN,
      apiVersion: env.FB_API_VERSION || "v21.0",
      accountIds: (env.FB_ACCOUNT_IDS || "").split(",").map((x) => x.trim()).filter(Boolean),
    };
  }
  return null;
}

export async function getVTurb(sql: Sql, env: Env): Promise<VTurbSettings | null> {
  const s = await getSetting<VTurbSettings>(sql, env, "vturb");
  if (s?.apiKey) return s;
  if (env.VTURB_API_KEY) {
    return {
      apiKey: env.VTURB_API_KEY,
      playerIds: (env.VTURB_PLAYER_IDS || "").split(",").map((x) => x.trim()).filter(Boolean),
      pitchSecond: Number(env.VTURB_PITCH_SECOND) || 40,
    };
  }
  return null;
}
