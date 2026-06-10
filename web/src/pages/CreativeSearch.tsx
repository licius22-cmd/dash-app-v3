import { useState } from "react";
import { useFilters, usePolling } from "../lib/filters";
import { FilterBar, NoDash } from "../components/FilterBar";
import { Kpi, Badge, ScoreBar, Components, Spark, fmtMoney, fmtX, fmtPct, fmtNum, severityColor, severityLabel } from "../components/ui";

export default function CreativeSearch() {
  const { activeId, filters, buildQuery } = useFilters();
  const [sel, setSel] = useState("");
  const [search, setSearch] = useState("");

  const list = usePolling<{ creatives: any[] }>(() => (activeId ? `/api/creatives${buildQuery()}` : ""), [activeId, filters.hours], 0);
  const detail = usePolling<any>(() => (activeId && sel ? `/api/creatives/${sel}${buildQuery()}` : ""), [activeId, sel, filters.hours], 60000);

  const creatives = (list.data?.creatives || []).filter((c) => !search || c.creative_id.toLowerCase().includes(search.toLowerCase()));

  if (!activeId) return (<><div className="topbar"><h1>Buscar criativo</h1></div><NoDash /></>);

  return (
    <>
      <div className="topbar"><h1>Buscar criativo</h1></div>
      <div className="row" style={{ marginBottom: 14 }}>
        <input placeholder="Buscar IMG…" value={search} onChange={(e) => setSearch(e.target.value)} style={{ width: 200 }} />
        <select value={sel} onChange={(e) => setSel(e.target.value)} style={{ minWidth: 240 }}>
          <option value="">— Selecione um criativo —</option>
          {creatives.map((c) => <option key={c.creative_id} value={c.creative_id}>{c.creative_id} · {c.label || ""} ({fmtX(c.roas)})</option>)}
        </select>
        <FilterBar />
      </div>

      {!sel && (
        <div className="card">
          <table>
            <thead><tr><th>Criativo</th><th className="num">Gasto</th><th className="num">Receita</th><th className="num">Vendas</th><th className="num">ROAS</th></tr></thead>
            <tbody>
              {creatives.map((c) => (
                <tr key={c.creative_id} className="clickable" onClick={() => setSel(c.creative_id)}>
                  <td>{c.creative_id} <span className="muted">{c.label}</span></td>
                  <td className="num">{fmtMoney(c.spend)}</td>
                  <td className="num">{fmtMoney(c.revenue)}</td>
                  <td className="num">{fmtNum(c.sales)}</td>
                  <td className="num"><Badge color={c.roas >= 1 ? "green" : "red"}>{fmtX(c.roas)}</Badge></td>
                </tr>
              ))}
            </tbody>
          </table>
          {!creatives.length && <div className="empty">Sem criativos no período.</div>}
        </div>
      )}

      {sel && detail.data && (() => {
        const d = detail.data;
        return (
          <>
            <div className="topbar"><h1 style={{ fontSize: 18 }}>{d.creative_id}</h1>
              <Badge color={severityColor(d.death_signal.severity)}>{severityLabel(d.death_signal.severity)}</Badge>
              <div className="spacer" /><button className="ghost" onClick={() => setSel("")}>← voltar</button>
            </div>
            <div className="grid cards">
              <Kpi label="ROI total" value={fmtPct(d.totals.roi_total)} tone={d.totals.roi_total >= 0 ? "pos" : "neg"} />
              <Kpi label="ROAS maduro (cohort)" value={fmtX(d.cohort_roas.roas)} sub={`mat. ${d.cohort_roas.maturityHours}h · ${d.cohort_roas.matureConversions} conv`} />
              <Kpi label="Gasto" value={fmtMoney(d.totals.spend)} />
              <Kpi label="Receita" value={fmtMoney(d.totals.revenue)} />
              <Kpi label="Melhor conta" value={d.best_account?.name || "—"} sub={d.best_account ? `lucro ${fmtMoney(d.best_account.profit)}` : ""} />
            </div>
            <div className="grid" style={{ gridTemplateColumns: "1fr 1fr", marginTop: 14 }}>
              <div className="card">
                <div className="section-title" style={{ marginTop: 0 }}>Escala Score</div>
                <div className="row"><div style={{ fontSize: 30, fontWeight: 700 }}>{d.scale_score.score}</div>
                  <div style={{ flex: 1 }}><ScoreBar score={d.scale_score.score} color={d.scale_score.color} /></div></div>
                <Components items={d.scale_score.components.map((c: any) => ({ label: c.label, points: c.points, max: c.max, note: c.note }))} />
              </div>
              <div className="card">
                <div className="section-title" style={{ marginTop: 0 }}>Sinal de morte (leading indicators)</div>
                <div className="row"><Badge color={severityColor(d.death_signal.severity)}>{severityLabel(d.death_signal.severity)}</Badge>
                  <span className="muted">danger {d.death_signal.score}/100</span></div>
                <Components items={d.death_signal.components.map((c: any) => ({ label: c.label, points: c.points, note: `${(c.deltaPct * 100).toFixed(0)}% · ${c.note}` }))} />
              </div>
            </div>
            <div className="section-title">Tendência de ROAS</div>
            <div className="card">
              <Spark data={d.roas_trend.map((t: any) => Number(t.roas))} width={600} height={70} />
              <div className="muted">{d.roas_trend.length} pontos horários</div>
            </div>
          </>
        );
      })()}
    </>
  );
}
