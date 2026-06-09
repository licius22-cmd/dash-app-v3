import { useFilters, PERIODS } from "../lib/filters";

// Shared dashboard selector + filters (Período, Conta, Fonte, Plataforma, Produto).
export function FilterBar({ showDash = true }: { showDash?: boolean }) {
  const { filters, setFilters, options, dashboards, activeDash, setActiveDash } = useFilters();
  return (
    <div className="row" style={{ marginBottom: 16 }}>
      {showDash && (
        <select value={activeDash} onChange={(e) => setActiveDash(e.target.value)} title="Dashboard">
          <option value="">— Dashboards —</option>
          {dashboards.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
        </select>
      )}
      <select value={filters.hours} onChange={(e) => setFilters({ hours: Number(e.target.value) })}>
        {PERIODS.map((p) => <option key={p.hours} value={p.hours}>{p.label}</option>)}
      </select>
      <select value={filters.account} onChange={(e) => setFilters({ account: e.target.value })}>
        <option value="all">Todas as contas</option>
        {options.accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
      </select>
      <select value={filters.source} onChange={(e) => setFilters({ source: e.target.value })}>
        <option value="all">Todas as fontes</option>
        {options.sources.map((s) => <option key={s} value={s}>{s}</option>)}
      </select>
      <select value={filters.platform} onChange={(e) => setFilters({ platform: e.target.value })}>
        <option value="all">Todas plataformas</option>
        {options.platforms.map((s) => <option key={s} value={s}>{s}</option>)}
      </select>
      <select value={filters.product} onChange={(e) => setFilters({ product: e.target.value })}>
        <option value="all">Todos produtos</option>
        {options.products.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
      </select>
    </div>
  );
}
