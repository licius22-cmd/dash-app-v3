import React, { createContext, useContext, useEffect, useState } from "react";
import { api, qs } from "./api";

export interface Dashboard {
  id: string; name: string; is_default: boolean; sort_order: number;
  fb_account_ids: string[]; rt_campaign_ids: string[]; vturb_player_ids: string[];
}
export interface FilterState { hours: number; account: string; source: string; platform: string; product: string; }
interface FilterOptions { accounts: { id: string; name: string }[]; products: { id: string; name: string }[]; sources: string[]; platforms: string[]; }

interface Ctx {
  dashboards: Dashboard[];
  activeId: string;
  activeDash: Dashboard | null;
  selectDash: (id: string) => void;
  reloadDashboards: () => Promise<Dashboard[]>;
  createDash: (name: string) => Promise<void>;
  renameDash: (id: string, name: string) => Promise<void>;
  deleteDash: (id: string) => Promise<void>;
  reorderDash: (ids: string[]) => Promise<void>;
  filters: FilterState;
  setFilters: (f: Partial<FilterState>) => void;
  options: FilterOptions;
  buildQuery: (extra?: Record<string, string | number | undefined>) => string;
}

const FilterCtx = createContext<Ctx>(null as any);
export const useFilters = () => useContext(FilterCtx);

export const PERIODS = [
  { label: "6h", hours: 6 }, { label: "24h", hours: 24 }, { label: "3d", hours: 72 },
  { label: "7d", hours: 168 }, { label: "14d", hours: 336 },
];

export function FilterProvider({ children }: { children: React.ReactNode }) {
  const [dashboards, setDashboards] = useState<Dashboard[]>([]);
  const [activeId, setActiveId] = useState<string>(localStorage.getItem("active_dash") || "");
  const [filters, setF] = useState<FilterState>({ hours: 24, account: "all", source: "all", platform: "all", product: "all" });
  const [options, setOptions] = useState<FilterOptions>({ accounts: [], products: [], sources: [], platforms: [] });

  const setFilters = (f: Partial<FilterState>) => setF((p) => ({ ...p, ...f }));
  const selectDash = (id: string) => {
    setActiveId(id); localStorage.setItem("active_dash", id);
    setF((p) => ({ ...p, account: "all", source: "all", platform: "all", product: "all" }));
  };

  const reloadDashboards = async () => {
    const r = await api.get<{ dashboards: Dashboard[] }>("/api/dashboards");
    setDashboards(r.dashboards);
    setActiveId((cur) => {
      if (cur && r.dashboards.some((d) => d.id === cur)) return cur;
      const def = r.dashboards.find((d) => d.is_default) || r.dashboards[0];
      if (def) { localStorage.setItem("active_dash", def.id); return def.id; }
      return "";
    });
    return r.dashboards;
  };

  const createDash = async (name: string) => { const r = await api.post<{ dashboard: Dashboard }>("/api/dashboards", { name }); await reloadDashboards(); selectDash(r.dashboard.id); };
  const renameDash = async (id: string, name: string) => { await api.put(`/api/dashboards/${id}`, { name }); await reloadDashboards(); };
  const deleteDash = async (id: string) => { await api.del(`/api/dashboards/${id}`); await reloadDashboards(); };
  const reorderDash = async (ids: string[]) => { await api.post("/api/dashboards/reorder", { ids }); await reloadDashboards(); };

  useEffect(() => { reloadDashboards().catch(() => {}); }, []);
  useEffect(() => {
    if (!activeId) { setOptions({ accounts: [], products: [], sources: [], platforms: [] }); return; }
    api.get<FilterOptions>(`/api/filters${qs({ dashboard: activeId })}`).then(setOptions).catch(() => {});
  }, [activeId]);

  const buildQuery = (extra: Record<string, string | number | undefined> = {}) =>
    qs({ dashboard: activeId, hours: filters.hours, account: filters.account, source: filters.source, platform: filters.platform, product: filters.product, ...extra });

  const activeDash = dashboards.find((d) => d.id === activeId) || null;

  return (
    <FilterCtx.Provider value={{ dashboards, activeId, activeDash, selectDash, reloadDashboards, createDash, renameDash, deleteDash, reorderDash, filters, setFilters, options, buildQuery }}>
      {children}
    </FilterCtx.Provider>
  );
}

// Auto-refreshing fetch. Skips when path() is falsy (e.g. no dashboard selected).
export function usePolling<T>(path: () => string, deps: any[], intervalMs = 60000) {
  const [data, setData] = useState<T | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    const p = path();
    if (!p) { setLoading(false); setData(null); return; }
    const load = () => {
      api.get<T>(p).then((d) => { if (alive) { setData(d); setError(null); } })
        .catch((e) => { if (alive) setError(e.message); })
        .finally(() => { if (alive) setLoading(false); });
    };
    load();
    const id = intervalMs ? setInterval(load, intervalMs) : undefined;
    return () => { alive = false; if (id) clearInterval(id); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);

  return { data, loading, error };
}
