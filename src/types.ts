import type { Hyperdrive } from "@cloudflare/workers-types";

export interface Env {
  // Hyperdrive binding -> Supabase Postgres (Supavisor pooler)
  DB: Hyperdrive;

  // Auth / crypto secrets
  DASH_PASSWORD: string;
  SETTINGS_SECRET: string;

  // Runtime params (strings from wrangler [vars]; parsed in config.ts)
  POLL_MINUTES?: string;
  BREAKEVEN_ROAS?: string;
  MATURITY_HOURS?: string;
  MIN_CONV_FOR_DECISION?: string;
  MIN_SPEND_FOR_DECISION?: string;
  SCALE_MAX_SPEND?: string;
  SCALE_MIN_ROAS?: string;
  GEO_BAD_ROAS?: string;
  GEO_BAD_DAYS?: string;
  PITCH_SECOND_DEFAULT?: string;
  ALLOW_ORIGIN?: string;

  // Optional credential fallbacks (Settings screen is preferred)
  FB_TOKEN?: string;
  FB_API_VERSION?: string;
  FB_ACCOUNT_IDS?: string;
  REDTRACK_API_KEY?: string;
  REDTRACK_SUBS?: string;
  VTURB_API_KEY?: string;
  VTURB_PLAYER_IDS?: string;
  VTURB_PITCH_SECOND?: string;
}

export type Vars = { authed: boolean };

// Decoded credential bundles stored (encrypted) in app_settings.
export interface RedTrackSettings {
  apiKey: string;
  subCreative?: string;   // sub param holding the creative code
  subAccount?: string;
  subClickid?: string;
  subSource?: string;
  subProduct?: string;
}

export interface FacebookSettings {
  token: string;
  apiVersion: string;     // e.g. "v21.0"
  accountIds: string[];   // ["act_123", ...]
}

export interface VTurbSettings {
  apiKey: string;
  playerIds: string[];
  pitchSecond: number;    // second of the pitch to count "pitch_reached"
}
