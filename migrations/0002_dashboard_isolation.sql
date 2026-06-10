-- =====================================================================
-- Migration: per-dashboard isolation (from the original single-scope schema).
-- Already applied on the live Supabase project. Provided for fresh/old DBs.
-- Idempotent.
-- =====================================================================

-- dashboards: drop old single-scope filter columns, add jsonb scope arrays.
alter table dashboards drop column if exists account_id;
alter table dashboards drop column if exists source;
alter table dashboards drop column if exists product_id;
alter table dashboards drop column if exists platform;
alter table dashboards add column if not exists fb_account_ids   jsonb not null default '[]'::jsonb;
alter table dashboards add column if not exists rt_campaign_ids  jsonb not null default '[]'::jsonb;
alter table dashboards add column if not exists vturb_player_ids jsonb not null default '[]'::jsonb;

create table if not exists dashboard_fb_tokens (
  id           uuid primary key default gen_random_uuid(),
  dashboard_id uuid not null references dashboards(id) on delete cascade,
  label        text not null default '',
  token_enc    text not null,
  created_at   timestamptz not null default now()
);
create index if not exists idx_fbtok_dash on dashboard_fb_tokens (dashboard_id);

-- ad_accounts: source moved onto the fact rows / dashboards; drop it.
alter table ad_accounts drop column if exists source;

-- conversions.campaign_id, funnel_snapshots.player_id, ingest_runs.dashboard_id
alter table conversions      add column if not exists campaign_id text;
alter table funnel_snapshots add column if not exists player_id   text not null default '';
alter table ingest_runs      add column if not exists dashboard_id uuid;

-- NOTE: adding dashboard_id to the fact PKs requires a rebuild. On the live DB
-- this was done at table (re)creation time. For an in-place migration of an old
-- DB with data, recreate the fact tables with the new PK from 0001_init.sql.
