import React, { createContext, useContext, useEffect, useState } from "react";
import { api } from "./api";

export interface FilterState {
  hours: number;
  account: string;
  source: string;
  platform: string;
  product: string;
}

interface Dashboard {
  id: string; name: string; account_id?: string; source?: string; product_id?: string; platform?: string; is_default?: boolean;
}
interface FilterOptions {
  accounts: { id: string; name: string }[];
  products: { id: string; name: string }[];
  sources: string[];
  platforms: string[];
}

interface Ctx {
  filters: FilterState;
  setFilters: (f: Partial<FilterState>) => void;
  options: FilterOptions;
  dashboards: Dashboard[];
  activeDash: string;
  setActiveDash: (id: string) => void;
  refresh: () => void;
}

const FilterCtx = createContext<Ctx>(null as any);
export const useFilters = () => useContext(FilterCtx);

const PERIODS = [
  { label: "6h", hours: 6 },
  { label: "24h", hours: 24 },
  { label: "3d", hours: 72 },
  { label: "7d", hours: 168 },
  { label: "14d", hours: 336 },
];
export { PERIODS };

export function FilterProvider({ children }: { children: React.ReactNode }) {
  const [filters, setF] = useState<FilterState>({ hours: 24, account: "all", source: "all", platform: "all", product: "all" });
  const [options, setOptions] = useState<FilterOptions>({ accounts: [], products: [], sources: [], platforms: [] });
  const [dashboards, setDashboards] = useState<Dashboard[]>([]);
  const [activeDash, setActiveDash] = useState("");

  const setFilters = (f: Partial<FilterState>) => setF((p) => ({ ...p, ...f }));

  useEffect(() => {
    api.get<FilterOptions>("/api/filters").then(setOptions).catch(() => {});
    api.get<{ dashboards: Dashboard[] }>("/api/dashboards").then((r) => {
      setDashboards(r.dashboards);
      const def = r.dashboards.find((d) => d.is_default) || r.dashboards[0];
      if (def) applyDash(def);
    }).catch(() => {});
  }, []);

  const applyDash = (d: Dashboard) => {
    setActiveDash(d.id);
    setF((p) => ({
      ...p,
      account: d.account_id || "all",
      source: d.source || "all",
      product: d.product_id || "all",
      platform: d.platform || "all",
    }));
  };

  const onSelectDash = (id: string) => {
    const d = dashboards.find((x) => x.id === id);
    if (d) applyDash(d);
    else { setActiveDash(""); setF((p) => ({ ...p, account: "all", source: "all", product: "all", platform: "all" })); }
  };

  const [tick, setTick] = useState(0);
  const refresh = () => setTick((t) => t + 1);

  return (
    <FilterCtx.Provider value={{ filters, setFilters, options, dashboards, activeDash, setActiveDash: onSelectDash, refresh }}>
      <div key={tick} style={{ display: "contents" }}>{children}</div>
    </FilterCtx.Provider>
  );
}

// Auto-refreshing data hook. Re-fetches on filter change and every `intervalMs`.
export function usePolling<T>(path: () => string, deps: any[], intervalMs = 60000) {
  const [data, setData] = useState<T | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    const load = () => {
      api.get<T>(path()).then((d) => { if (alive) { setData(d); setError(null); } })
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
