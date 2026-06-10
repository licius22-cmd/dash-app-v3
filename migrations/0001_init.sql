-- =====================================================================
-- Nutra Facebook Ads Performance Intelligence — Postgres schema (Supabase)
-- Per-dashboard isolation. Run against Supabase BEFORE first ingestion.
-- Idempotent: safe to re-run. (Existing DBs: see 0002_dashboard_isolation.sql)
-- =====================================================================

create extension if not exists pgcrypto;

-- ----------------------------------------------------------------------
-- Global registries (dimensions shared across dashboards)
-- ----------------------------------------------------------------------

create table if not exists ad_accounts (
  id          text primary key,            -- FB account id normalized (act_123 -> 123)
  name        text not null default '',
  platform    text not null default 'facebook',
  status      text not null default 'active',
  created_at  timestamptz not null default now()
);

create table if not exists products (
  id             text primary key,
  name           text not null,
  vertical       text not null default 'nutra',
  breakeven_roas numeric not null default 1.0,
  created_at     timestamptz not null default now()
);

-- Creative (IMG33) is the join key across all sources (canonical = IMG\d+).
create table if not exists creatives (
  id             text primary key,         -- canonical id (= canonical_code), e.g. "IMG33"
  canonical_code text not null,
  label          text,
  first_seen     timestamptz not null default now(),
  last_seen      timestamptz
);

-- ----------------------------------------------------------------------
-- Dashboards = isolated workspaces. Each carries its own source scope.
-- ----------------------------------------------------------------------
create table if not exists dashboards (
  id               uuid primary key default gen_random_uuid(),
  name             text not null,
  is_default       boolean not null default false,
  sort_order       int not null default 0,
  fb_account_ids   jsonb not null default '[]'::jsonb,   -- selected FB ad account ids
  rt_campaign_ids  jsonb not null default '[]'::jsonb,   -- RedTrack campaign ids
  vturb_player_ids jsonb not null default '[]'::jsonb,   -- VTurb player/VSL ids
  created_at       timestamptz not null default now()
);

-- Facebook System User tokens, 1+ per dashboard (one per BM), encrypted.
create table if not exists dashboard_fb_tokens (
  id           uuid primary key default gen_random_uuid(),
  dashboard_id uuid not null references dashboards(id) on delete cascade,
  label        text not null default '',     -- BM label
  token_enc    text not null,                -- AES-256-GCM(token)
  created_at   timestamptz not null default now()
);
create index if not exists idx_fbtok_dash on dashboard_fb_tokens (dashboard_id);

-- Global encrypted settings: redtrack_api_key, vturb_api_key, redtrack_fields...
create table if not exists app_settings (
  key         text primary key,
  value_enc   text not null,
  is_secret   boolean not null default true,
  updated_at  timestamptz not null default now()
);

-- ----------------------------------------------------------------------
-- Facts (all scoped by dashboard_id in the PK)
-- ----------------------------------------------------------------------

create table if not exists creative_snapshots (
  dashboard_id uuid not null,
  bucket_hour  timestamptz not null,
  account_id   text not null,
  creative_id  text not null,
  geo_country  text not null default '',
  geo_region   text not null default '',
  source       text not null default '',
  platform     text not null default 'facebook',
  product      text not null default '',
  spend        numeric not null default 0,
  impressions  bigint  not null default 0,
  reach        bigint  not null default 0,
  link_clicks  bigint  not null default 0,
  cpm          numeric not null default 0,
  ctr          numeric not null default 0,
  frequency    numeric not null default 0,
  rt_clicks    bigint  not null default 0,
  ic           bigint  not null default 0,
  purchases    bigint  not null default 0,
  revenue      numeric not null default 0,
  updated_at   timestamptz not null default now(),
  primary key (dashboard_id, bucket_hour, account_id, creative_id, geo_country, geo_region)
);
create index if not exists idx_cs_dash_creative on creative_snapshots (dashboard_id, creative_id, bucket_hour desc);
create index if not exists idx_cs_dash_account  on creative_snapshots (dashboard_id, account_id, bucket_hour desc);
create index if not exists idx_cs_dash_country  on creative_snapshots (dashboard_id, geo_country, bucket_hour desc);

create table if not exists conversions (
  id           text primary key,
  dashboard_id uuid not null,
  clickid      text,
  creative_id  text,
  account_id   text,
  geo_country  text default '',
  geo_region   text default '',
  source       text default '',
  product      text default '',
  campaign_id  text,
  event_type   text not null,                -- 'ic' | 'purchase'
  revenue      numeric not null default 0,
  click_time   timestamptz,
  conv_time    timestamptz,
  created_at   timestamptz not null default now()
);
create index if not exists idx_conv_dash_click on conversions (dashboard_id, click_time);
create index if not exists idx_conv_dash_creat on conversions (dashboard_id, creative_id, click_time);
create index if not exists idx_conv_clickid    on conversions (clickid);

create table if not exists funnel_snapshots (
  dashboard_id  uuid not null,
  bucket_hour   timestamptz not null,
  creative_id   text not null,
  player_id     text not null default '',
  plays         bigint not null default 0,
  pitch_reached bigint not null default 0,
  cta_clicks    bigint not null default 0,
  ic            bigint not null default 0,
  purchases     bigint not null default 0,
  updated_at    timestamptz not null default now(),
  primary key (dashboard_id, bucket_hour, creative_id)
);
create index if not exists idx_fs_dash_creative on funnel_snapshots (dashboard_id, creative_id, bucket_hour desc);

create table if not exists daily_snapshots (
  dashboard_id uuid not null,
  bucket_day   date not null,
  account_id   text not null,
  creative_id  text not null,
  geo_country  text not null default '',
  source       text not null default '',
  platform     text not null default 'facebook',
  product      text not null default '',
  spend        numeric not null default 0,
  impressions  bigint  not null default 0,
  reach        bigint  not null default 0,
  link_clicks  bigint  not null default 0,
  rt_clicks    bigint  not null default 0,
  ic           bigint  not null default 0,
  purchases    bigint  not null default 0,
  revenue      numeric not null default 0,
  primary key (dashboard_id, bucket_day, account_id, creative_id, geo_country)
);
create index if not exists idx_ds_dash_creative on daily_snapshots (dashboard_id, creative_id, bucket_day desc);

create table if not exists ingest_runs (
  id           bigserial primary key,
  dashboard_id uuid,
  source       text not null,
  ran_at       timestamptz not null default now(),
  ok           boolean not null,
  detail       text
);
create index if not exists idx_ingest_dash on ingest_runs (dashboard_id, source, ran_at desc);
