import { useFilters, PERIODS } from "../lib/filters";

// In-dashboard filters: Período, Conta, Fonte, Plataforma, Produto.
// The active dashboard is chosen in the sidebar (not here).
export function FilterBar() {
  const { filters, setFilters, options, activeDash } = useFilters();
  return (
    <div className="row" style={{ marginBottom: 16 }}>
      {activeDash && <span className="pill">{activeDash.name}</span>}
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

// Shown by pages when no dashboard is selected yet.
export function NoDash() {
  return <div className="card empty">Selecione ou crie uma dashboard na barra lateral para ver os dados.</div>;
}
