-- =====================================================================
-- Nutra Facebook Ads Performance Intelligence — Postgres schema (Supabase)
-- Run this against your Supabase project (SQL editor or psql) BEFORE first
-- ingestion. Idempotent: safe to re-run.
-- =====================================================================

create extension if not exists pgcrypto;

-- ----------------------------------------------------------------------
-- Dimensions
-- ----------------------------------------------------------------------

create table if not exists ad_accounts (
  id          text primary key,            -- canonical account id (e.g. act_123 normalized to 123)
  name        text not null,
  platform    text not null default 'facebook',
  source      text,                        -- traffic source label (e.g. "FB-BR-1")
  status      text not null default 'active',
  created_at  timestamptz not null default now()
);

create table if not exists products (
  id          text primary key,
  name        text not null,
  vertical    text not null default 'nutra',
  breakeven_roas numeric not null default 1.0,
  created_at  timestamptz not null default now()
);

-- Creative (IMG33) is the join key across all sources. canonical_code is the
-- normalized uppercase IMG\d+ token; id is a stable surrogate (= canonical_code).
create table if not exists creatives (
  id             text primary key,         -- canonical id, equals canonical_code (e.g. "IMG33")
  canonical_code text not null unique,      -- "IMG33"
  label          text,                      -- human friendly name
  first_seen     timestamptz not null default now(),
  last_seen      timestamptz
);

-- Named dashboards = saved filter sets (UTMify style: multiple dashes).
create table if not exists dashboards (
  id          uuid primary key default gen_random_uuid(),
  name        text not null,
  -- saved filters
  account_id  text references ad_accounts(id) on delete set null,
  source      text,
  product_id  text references products(id) on delete set null,
  platform    text,
  is_default  boolean not null default false,
  sort_order  int not null default 0,
  created_at  timestamptz not null default now()
);

-- Encrypted credentials & runtime params (AES-256-GCM, value stored as base64).
create table if not exists app_settings (
  key         text primary key,            -- e.g. "redtrack", "facebook", "vturb"
  value_enc   text not null,               -- base64(iv | ciphertext | tag)
  is_secret   boolean not null default true,
  updated_at  timestamptz not null default now()
);

-- ----------------------------------------------------------------------
-- Facts
-- ----------------------------------------------------------------------

-- Hourly snapshot: one row per (hour, account, creative, country, region).
-- FB supplies cost/reach metrics; RedTrack supplies revenue/attribution.
create table if not exists creative_snapshots (
  bucket_hour  timestamptz not null,
  account_id   text not null,
  creative_id  text not null,
  geo_country  text not null default '',    -- '' = unknown/all (part of PK so cannot be null)
  geo_region   text not null default '',
  source       text not null default '',
  platform     text not null default 'facebook',
  product      text not null default '',
  -- Facebook (cost side)
  spend        numeric not null default 0,
  impressions  bigint  not null default 0,
  reach        bigint  not null default 0,
  link_clicks  bigint  not null default 0,
  cpm          numeric not null default 0,
  ctr          numeric not null default 0,
  frequency    numeric not null default 0,
  -- RedTrack (revenue side)
  rt_clicks    bigint  not null default 0,
  ic           bigint  not null default 0,    -- InitiateCheckout
  purchases    bigint  not null default 0,
  revenue      numeric not null default 0,
  updated_at   timestamptz not null default now(),
  primary key (bucket_hour, account_id, creative_id, geo_country, geo_region)
);
create index if not exists idx_cs_creative_hour on creative_snapshots (creative_id, bucket_hour desc);
create index if not exists idx_cs_account_hour  on creative_snapshots (account_id, bucket_hour desc);
create index if not exists idx_cs_country_hour  on creative_snapshots (geo_country, bucket_hour desc);

-- Individual conversions for cohort ROAS (attribute revenue to click_time).
create table if not exists conversions (
  id          text primary key,             -- RedTrack conversion id (idempotent upsert)
  clickid     text,
  creative_id text,
  account_id  text,
  geo_country text default '',
  geo_region  text default '',
  source      text default '',
  product     text default '',
  event_type  text not null,                -- 'ic' | 'purchase'
  revenue     numeric not null default 0,
  click_time  timestamptz,                  -- hour of the click (cohort anchor)
  conv_time   timestamptz,                  -- when the event happened
  created_at  timestamptz not null default now()
);
create index if not exists idx_conv_click_time on conversions (click_time);
create index if not exists idx_conv_creative   on conversions (creative_id, click_time);
create index if not exists idx_conv_clickid    on conversions (clickid);

-- VTurb funnel snapshot per (hour, creative). clickid->creative resolved upstream.
create table if not exists funnel_snapshots (
  bucket_hour   timestamptz not null,
  creative_id   text not null,
  plays         bigint not null default 0,
  pitch_reached bigint not null default 0,   -- passed configurable pitch second
  cta_clicks    bigint not null default 0,
  ic            bigint not null default 0,
  purchases     bigint not null default 0,
  updated_at    timestamptz not null default now(),
  primary key (bucket_hour, creative_id)
);
create index if not exists idx_fs_creative on funnel_snapshots (creative_id, bucket_hour desc);

-- Daily rollup (15..60 days). Hourly kept 14 days, daily kept 60 days.
create table if not exists daily_snapshots (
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
  primary key (bucket_day, account_id, creative_id, geo_country)
);
create index if not exists idx_ds_creative on daily_snapshots (creative_id, bucket_day desc);
create index if not exists idx_ds_country  on daily_snapshots (geo_country, bucket_day desc);

-- Bookkeeping for the cron (last successful poll per source).
create table if not exists ingest_runs (
  source     text not null,
  ran_at     timestamptz not null default now(),
  ok         boolean not null,
  detail     text,
  id         bigserial primary key
);
create index if not exists idx_ingest_source on ingest_runs (source, ran_at desc);
