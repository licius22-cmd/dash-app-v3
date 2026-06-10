import type { Context } from "hono";
import type { Sql } from "../db";

export interface Filters {
  dashboardId: string;
  since: Date;
  hours: number;
  account?: string;
  source?: string;
  platform?: string;
  product?: string;
}

// Every read is scoped to a dashboard. `dashboard` (uuid) query param required.
export function parseFilters(c: Context): Filters | null {
  const q = c.req.query();
  const dashboardId = q.dashboard || "";
  if (!dashboardId) return null;
  const hours = Math.max(1, Math.min(24 * 14, Number(q.hours) || 24));
  const since = new Date(Date.now() - hours * 3600 * 1000);
  const pick = (v?: string) => (v && v !== "all" && v !== "" ? v : undefined);
  return {
    dashboardId, since, hours,
    account: pick(q.account), source: pick(q.source), platform: pick(q.platform), product: pick(q.product),
  };
}

// WHERE fragment for creative_snapshots, always scoped by dashboard_id.
export function csWhere(sql: Sql, f: Filters) {
  let frag = sql`dashboard_id = ${f.dashboardId} and bucket_hour >= ${f.since}`;
  if (f.account) frag = sql`${frag} and account_id = ${f.account}`;
  if (f.source) frag = sql`${frag} and source = ${f.source}`;
  if (f.platform) frag = sql`${frag} and platform = ${f.platform}`;
  if (f.product) frag = sql`${frag} and product = ${f.product}`;
  return frag;
}
