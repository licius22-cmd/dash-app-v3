import { qs } from "../lib/api";
import { useFilters, usePolling } from "../lib/filters";
import { FilterBar } from "../components/FilterBar";
import { Kpi, Funnel, fmtMoney, fmtNum, fmtX, fmtPct } from "../components/ui";

interface SummaryResp {
  cards: { faturamento_liquido: number; gasto: number; roas: number; lucro: number; roi: number; vendas: number; ic: number; cliques: number };
  funnel: { cliques: number; pitch: number; ic: number; vendas: number; levers: { hook: number; vsl: number; offer: number; weakest: string; diagnosis: string } };
}

export default function Summary() {
  const { filters } = useFilters();
  const query = qs({ ...filters });
  // Auto-refresh every 60s.
  const { data, error } = usePolling<SummaryResp>(() => `/api/summary${query}`, [JSON.stringify(filters)], 60000);

  return (
    <>
      <div className="topbar"><h1>Resumo</h1><div className="spacer" /><span className="live"><span className="dot" /> atualiza a cada 60s</span></div>
      <FilterBar />
      {error && <div className="card neg">Erro: {error}</div>}
      {data && (
        <>
          <div className="grid cards">
            <Kpi label="Faturamento líquido" value={fmtMoney(data.cards.faturamento_liquido)} />
            <Kpi label="Gasto" value={fmtMoney(data.cards.gasto)} />
            <Kpi label="ROAS" value={fmtX(data.cards.roas)} tone={data.cards.roas >= 1 ? "pos" : "neg"} />
            <Kpi label="Lucro" value={fmtMoney(data.cards.lucro)} tone={data.cards.lucro >= 0 ? "pos" : "neg"} />
            <Kpi label="ROI" value={fmtPct(data.cards.roi)} tone={data.cards.roi >= 0 ? "pos" : "neg"} />
            <Kpi label="Vendas" value={fmtNum(data.cards.vendas)} />
            <Kpi label="IC" value={fmtNum(data.cards.ic)} />
            <Kpi label="Cliques" value={fmtNum(data.cards.cliques)} />
          </div>

          <div className="section-title">Funil — Cliques → Pitch → IC → Vendas</div>
          <div className="card">
            <Funnel steps={[
              { label: "Cliques", n: data.funnel.cliques },
              { label: "Pitch", n: data.funnel.pitch },
              { label: "IC", n: data.funnel.ic },
              { label: "Vendas", n: data.funnel.vendas },
            ]} />
            <div className="muted" style={{ marginTop: 12 }}>{data.funnel.levers.diagnosis}</div>
          </div>
        </>
      )}
    </>
  );
}
