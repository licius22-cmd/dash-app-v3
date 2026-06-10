import { Fragment, useState } from "react";
import { api, qs } from "../lib/api";
import { useFilters, usePolling } from "../lib/filters";
import { FilterBar, NoDash } from "../components/FilterBar";
import { Badge, fmtMoney, fmtNum, fmtX } from "../components/ui";

export default function Accounts() {
  const { activeId, filters, buildQuery } = useFilters();
  const { data } = usePolling<{ accounts: any[] }>(() => (activeId ? `/api/accounts/day${buildQuery()}` : ""), [activeId, JSON.stringify(filters)], 60000);
  const [open, setOpen] = useState<string | null>(null);
  const [creatives, setCreatives] = useState<any[]>([]);

  const drill = async (id: string) => {
    if (open === id) { setOpen(null); return; }
    setOpen(id);
    const r = await api.get<{ creatives: any[] }>(`/api/accounts/${id}/creatives${qs({ dashboard: activeId, hours: filters.hours })}`);
    setCreatives(r.creatives);
  };

  return (
    <>
      <div className="topbar"><h1>Contas no dia</h1></div>
      <FilterBar />
      {!activeId && <NoDash />}
      {activeId && (
        <div className="card">
          <table>
            <thead><tr><th>Conta</th><th>Fonte</th><th className="num">Gasto</th><th className="num">Receita</th><th className="num">Lucro</th><th className="num">ROAS</th><th className="num">Vendas</th></tr></thead>
            <tbody>
              {(data?.accounts || []).map((a) => (
                <Fragment key={a.account_id}>
                  <tr className="clickable" onClick={() => drill(a.account_id)}>
                    <td>{open === a.account_id ? "▾" : "▸"} {a.name}</td>
                    <td className="muted">{a.source || "—"}</td>
                    <td className="num">{fmtMoney(a.spend)}</td>
                    <td className="num">{fmtMoney(a.revenue)}</td>
                    <td className={`num ${a.profit >= 0 ? "pos" : "neg"}`}>{fmtMoney(a.profit)}</td>
                    <td className="num"><Badge color={a.roas >= 1 ? "green" : "red"}>{fmtX(a.roas)}</Badge></td>
                    <td className="num">{fmtNum(a.sales)}</td>
                  </tr>
                  {open === a.account_id && creatives.map((c) => (
                    <tr key={a.account_id + c.creative_id} style={{ background: "rgba(91,140,255,.05)" }}>
                      <td style={{ paddingLeft: 32 }} className="muted">↳ {c.creative_id} {c.label}</td>
                      <td></td>
                      <td className="num">{fmtMoney(c.spend)}</td>
                      <td className="num">{fmtMoney(c.revenue)}</td>
                      <td className={`num ${c.profit >= 0 ? "pos" : "neg"}`}>{fmtMoney(c.profit)}</td>
                      <td className="num">{fmtX(c.roas)}</td>
                      <td className="num">{fmtNum(c.sales)}</td>
                    </tr>
                  ))}
                </Fragment>
              ))}
            </tbody>
          </table>
          {!data?.accounts?.length && <div className="empty">Sem dados no período.</div>}
        </div>
      )}
    </>
  );
}
