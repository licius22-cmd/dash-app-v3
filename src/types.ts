import type { Hyperdrive } from "@cloudflare/workers-types";

export interface Env {
  DB: Hyperdrive;

  // Auth / crypto
  DASH_PASSWORD: string;
  SETTINGS_SECRET: string;

  // Decision-engine + ingestion params (strings from [vars]; parsed in config.ts)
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

  // When "1", ingestion logs raw upstream responses (RedTrack field discovery).
  DEBUG_INGEST?: string;

  // Optional GLOBAL credential fallbacks (Settings screen is preferred).
  REDTRACK_API_KEY?: string;
  VTURB_API_KEY?: string;
  FB_API_VERSION?: string;
  FB_BREAKDOWNS?: string;
}

export type Vars = { authed: boolean };

// ---- Dashboard scope ----
export interface Dashboard {
  id: string;
  name: string;
  is_default: boolean;
  sort_order: number;
  fb_account_ids: string[];
  rt_campaign_ids: string[];
  vturb_player_ids: string[];
}

export interface FbTokenRow {
  id: string;
  dashboard_id: string;
  label: string;
  token: string; // decrypted
}

// RedTrack response field mapping — configurable because exact field names vary
// per account; confirmed later via DEBUG_INGEST. Stored in app_settings.
export interface RedTrackFields {
  subCreative: string;   // sub param that holds the creative code (e.g. "sub1")
  campaignField: string; // field with the campaign id (e.g. "campaign_id")
  clickidField: string;  // field with the clickid
  countryField: string;
  regionField: string;
  revenueField: string;  // field with revenue/payout
  typeField: string;     // field with the conversion type
  icMatch: string;       // substring that marks an InitiateCheckout (lowercased)
  purchaseMatch: string; // substring that marks a purchase/sale
}

export const DEFAULT_RT_FIELDS: RedTrackFields = {
  subCreative: "sub1",
  campaignField: "campaign_id",
  clickidField: "clickid",
  countryField: "country",
  regionField: "region",
  revenueField: "revenue",
  typeField: "type",
  icMatch: "initiate",
  purchaseMatch: "purchase",
};
