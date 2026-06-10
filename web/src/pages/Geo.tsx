import { useFilters, usePolling } from "../lib/filters";
import { qs } from "../lib/api";
import { FilterBar, NoDash } from "../components/FilterBar";
import { Badge, fmtMoney, fmtX, fmtNum } from "../components/ui";

export default function Geo() {
  const { activeId, filters, buildQuery } = useFilters();
  const top = usePolling<any>(() => (activeId ? `/api/geo/top${buildQuery()}` : ""), [activeId, JSON.stringify(filters)], 60000);
  const excl = usePolling<any>(() => (activeId ? `/api/geo/exclusions${qs({ dashboard: activeId })}` : ""), [activeId], 120000);

  return (
    <>
      <div className="topbar"><h1>País & Estado</h1></div>
      <FilterBar />
      {!activeId && <NoDash />}
      {activeId && (
        <>
          <div className="grid" style={{ gridTemplateColumns: "1fr 1fr" }}>
            <div className="card">
              <div className="section-title" style={{ marginTop: 0 }}>Países mais vendendo</div>
              <table>
                <thead><tr><th>País</th><th className="num">Receita</th><th className="num">Vendas</th><th className="num">ROAS</th></tr></thead>
                <tbody>{(top.data?.countries || []).map((c: any) => (
                  <tr key={c.country}><td>{c.country}</td><td className="num">{fmtMoney(c.revenue)}</td><td className="num">{fmtNum(c.sales)}</td>
                    <td className="num"><Badge color={c.roas >= 1 ? "green" : "red"}>{fmtX(c.roas)}</Badge></td></tr>
                ))}</tbody>
              </table>
            </div>
            <div className="card">
              <div className="section-title" style={{ marginTop: 0 }}>Estados/regiões mais vendendo</div>
              <table>
                <thead><tr><th>Região</th><th className="num">Receita</th><th className="num">Vendas</th><th className="num">ROAS</th></tr></thead>
                <tbody>{(top.data?.regions || []).map((r: any, i: number) => (
                  <tr key={i}><td>{r.country}/{r.region}</td><td className="num">{fmtMoney(r.revenue)}</td><td className="num">{fmtNum(r.sales)}</td>
                    <td className="num">{fmtX(r.roas)}</td></tr>
                ))}</tbody>
              </table>
            </div>
          </div>

          <div className="section-title">Exclusão de GEO semi-automática</div>
          <div className="card">
            <div className="muted" style={{ marginBottom: 10 }}>
              Países com ROAS &lt; {excl.data?.threshold.roas} por {excl.data?.threshold.days} dias consecutivos (com mínimo de conversão).
            </div>
            {(excl.data?.exclude || []).length === 0 && <div className="empty">Nenhum país para excluir agora.</div>}
            {(excl.data?.exclude || []).map((e: any) => (
              <div className="row" key={e.country} style={{ borderBottom: "1px solid var(--border)", padding: "8px 0" }}>
                <strong>{e.country}</strong>
                <div className="right row">
                  {e.days.map((d: any, i: number) => <span className="pill" key={i}>{fmtX(d.roas)}</span>)}
                  <span className="muted">{e.total_sales} vendas · {fmtMoney(e.total_spend)}</span>
                </div>
              </div>
            ))}
            {excl.data?.paste_list && (
              <>
                <div className="section-title">Cole no Ads Manager</div>
                <div className="codebox">{excl.data.paste_list}</div>
                <button style={{ marginTop: 10 }} onClick={() => navigator.clipboard.writeText(excl.data.paste_list)}>Copiar lista</button>
              </>
            )}
          </div>
        </>
      )}
    </>
  );
}
