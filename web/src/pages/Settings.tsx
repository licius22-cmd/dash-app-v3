import { useEffect, useState } from "react";
import { api } from "../lib/api";
import { useFilters } from "../lib/filters";

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return <div className="card" style={{ marginBottom: 16 }}><div className="section-title" style={{ marginTop: 0 }}>{title}</div>{children}</div>;
}

// Editable chip list of ids (campaigns / players).
function IdList({ ids, onChange, placeholder }: { ids: string[]; onChange: (v: string[]) => void; placeholder: string }) {
  const [val, setVal] = useState("");
  const add = () => { const v = val.trim(); if (v && !ids.includes(v)) onChange([...ids, v]); setVal(""); };
  return (
    <div>
      <div className="row" style={{ marginBottom: 8 }}>
        {ids.map((id) => <span className="pill" key={id}>{id} <a style={{ cursor: "pointer" }} onClick={() => onChange(ids.filter((x) => x !== id))}>×</a></span>)}
        {!ids.length && <span className="muted">nenhum</span>}
      </div>
      <div className="row">
        <input placeholder={placeholder} value={val} onChange={(e) => setVal(e.target.value)} onKeyDown={(e) => e.key === "Enter" && add()} />
        <button onClick={add}>Adicionar</button>
      </div>
    </div>
  );
}

export default function Settings() {
  const { activeId, activeDash, dashboards, reloadDashboards, selectDash } = useFilters();
  const [msg, setMsg] = useState("");
  const flash = (m: string) => { setMsg(m); setTimeout(() => setMsg(""), 3500); };

  // ---- Global keys ----
  const [global, setGlobal] = useState<any>(null);
  const [rtKey, setRtKey] = useState("");
  const [vtKey, setVtKey] = useState("");
  const loadGlobal = () => api.get<any>("/api/settings/global").then(setGlobal).catch(() => {});
  useEffect(() => { loadGlobal(); }, []);
  const saveRtKey = async () => { await api.post("/api/settings/redtrack", { apiKey: rtKey }); setRtKey(""); flash("RedTrack key salva"); loadGlobal(); };
  const saveVtKey = async () => { await api.post("/api/settings/vturb", { apiKey: vtKey }); setVtKey(""); flash("VTurb key salva"); loadGlobal(); };

  // ---- Per-dash ----
  const [tokens, setTokens] = useState<any[]>([]);
  const [label, setLabel] = useState(""); const [token, setToken] = useState("");
  const [accounts, setAccounts] = useState<any[]>([]); const [warnings, setWarnings] = useState<string[]>([]);
  const [selAccts, setSelAccts] = useState<Set<string>>(new Set());
  const [rtCampaigns, setRtCampaigns] = useState<string[]>([]);
  const [vtPlayers, setVtPlayers] = useState<string[]>([]);
  const [loadingAccts, setLoadingAccts] = useState(false);

  const loadTokens = () => activeId && api.get<any>(`/api/dashboards/${activeId}/fb-tokens`).then((r) => setTokens(r.tokens)).catch(() => {});
  useEffect(() => {
    setAccounts([]); setWarnings([]);
    if (activeDash) { setSelAccts(new Set(activeDash.fb_account_ids)); setRtCampaigns(activeDash.rt_campaign_ids); setVtPlayers(activeDash.vturb_player_ids); }
    loadTokens();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeId]);

  const addToken = async () => { if (!token) return; await api.post(`/api/dashboards/${activeId}/fb-tokens`, { label, token }); setLabel(""); setToken(""); flash("Token adicionado"); loadTokens(); };
  const delToken = async (id: string) => { await api.del(`/api/dashboards/${activeId}/fb-tokens/${id}`); loadTokens(); };

  const listAccounts = async () => {
    setLoadingAccts(true);
    try {
      const r = await api.get<any>(`/api/dashboards/${activeId}/fb-accounts`);
      setAccounts(r.accounts); setWarnings(r.warnings || []); setSelAccts(new Set(r.selected || []));
    } catch (e: any) { flash("Erro ao listar: " + e.message); } finally { setLoadingAccts(false); }
  };
  const toggleAcct = (id: string) => setSelAccts((s) => { const n = new Set(s); n.has(id) ? n.delete(id) : n.add(id); return n; });

  const saveScope = async (patch: any) => { await api.put(`/api/dashboards/${activeId}`, patch); await reloadDashboards(); flash("Escopo salvo"); };
  const saveAccounts = () => saveScope({ fb_account_ids: [...selAccts] });

  // ---- Products ----
  const [products, setProducts] = useState<any[]>([]);
  const [np, setNp] = useState({ id: "", name: "", breakeven_roas: 1.0 });
  const loadProducts = () => api.get<any>("/api/products").then((r) => setProducts(r.products));
  useEffect(() => { loadProducts(); }, []);
  const saveProduct = async () => { await api.post("/api/products", np); setNp({ id: "", name: "", breakeven_roas: 1.0 }); loadProducts(); };
  const delProduct = async (id: string) => { await api.del(`/api/products/${id}`); loadProducts(); };

  const runIngest = async () => { flash("Rodando ingestão…"); const r = await api.post<any>("/api/settings/run-ingest", {}); flash("Ingestão: " + (r.dashboards ?? 0) + " dashes"); };

  return (
    <>
      <div className="topbar"><h1>Configurações</h1><div className="spacer" />{msg && <span className="pill">{msg}</span>}
        <button onClick={runIngest}>Rodar ingestão agora</button></div>

      <Section title="Global — chaves de API">
        <div className="row">
          <div className="field"><label>RedTrack API key {global?.redtrack?.configured && <span className="muted">({global.redtrack.key})</span>}</label>
            <input value={rtKey} onChange={(e) => setRtKey(e.target.value)} placeholder="rt_..." type="password" /></div>
          <button className="primary" onClick={saveRtKey}>Salvar</button>
        </div>
        <div className="row" style={{ marginTop: 8 }}>
          <div className="field"><label>VTurb API key {global?.vturb?.configured && <span className="muted">({global.vturb.key})</span>}</label>
            <input value={vtKey} onChange={(e) => setVtKey(e.target.value)} placeholder="..." type="password" /></div>
          <button className="primary" onClick={saveVtKey}>Salvar</button>
        </div>
      </Section>

      <div className="section-title">Por dashboard</div>
      {!activeDash ? <div className="card empty">Selecione uma dash na barra lateral para configurar Facebook / RedTrack / VTurb.</div> : (
        <>
          <div className="row" style={{ marginBottom: 10 }}>
            <span className="muted">Configurando:</span>
            <select value={activeId} onChange={(e) => selectDash(e.target.value)}>
              {dashboards.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
            </select>
          </div>

          <Section title="Facebook — tokens de System User (1 por BM)">
            <table><thead><tr><th>BM (label)</th><th>Criado</th><th></th></tr></thead>
              <tbody>{tokens.map((t) => (
                <tr key={t.id}><td>{t.label}</td><td className="muted">{new Date(t.created_at).toLocaleDateString("pt-BR")}</td>
                  <td className="num"><button className="ghost" onClick={() => delToken(t.id)}>×</button></td></tr>
              ))}{!tokens.length && <tr><td colSpan={3} className="muted">nenhum token</td></tr>}</tbody></table>
            <div className="row" style={{ marginTop: 10 }}>
              <input placeholder="Label da BM" value={label} onChange={(e) => setLabel(e.target.value)} style={{ width: 160 }} />
              <input placeholder="Access token (System User, escopo ads_read)" value={token} onChange={(e) => setToken(e.target.value)} type="password" style={{ flex: 1 }} />
              <button className="primary" onClick={addToken}>Adicionar token</button>
            </div>

            <div className="row" style={{ marginTop: 14 }}>
              <button onClick={listAccounts} disabled={loadingAccts || !tokens.length}>{loadingAccts ? "Listando…" : "Listar contas"}</button>
              {accounts.length > 0 && <button className="primary" onClick={saveAccounts}>Salvar contas selecionadas ({selAccts.size})</button>}
            </div>
            {warnings.map((w, i) => <div className="muted" key={i} style={{ marginTop: 6 }}>⚠ {w}</div>)}
            {accounts.length > 0 && (
              <table style={{ marginTop: 10 }}><thead><tr><th></th><th>Conta</th><th>ID</th><th>Status</th><th>BM</th></tr></thead>
                <tbody>{accounts.map((a) => (
                  <tr key={a.id}>
                    <td><input type="checkbox" checked={selAccts.has(a.id)} onChange={() => toggleAcct(a.id)} /></td>
                    <td>{a.name}</td><td className="muted">{a.id}</td>
                    <td><span className={`badge ${a.status.includes("ativa") ? "b-green" : "b-muted"}`}>{a.status}</span></td>
                    <td className="muted">{a.tokenLabel}</td>
                  </tr>
                ))}</tbody></table>
            )}
          </Section>

          <Section title="RedTrack — ids de campanha desta dash">
            <IdList ids={rtCampaigns} onChange={setRtCampaigns} placeholder="campaign id" />
            <button className="primary" style={{ marginTop: 10 }} onClick={() => saveScope({ rt_campaign_ids: rtCampaigns })}>Salvar campanhas</button>
          </Section>

          <Section title="VTurb — players/VSL desta dash">
            <IdList ids={vtPlayers} onChange={setVtPlayers} placeholder="player id" />
            <button className="primary" style={{ marginTop: 10 }} onClick={() => saveScope({ vturb_player_ids: vtPlayers })}>Salvar players</button>
          </Section>
        </>
      )}

      <Section title="Produtos (registro global)">
        <table><thead><tr><th>ID</th><th>Nome</th><th className="num">Breakeven ROAS</th><th></th></tr></thead>
          <tbody>{products.map((p) => (
            <tr key={p.id}><td>{p.id}</td><td>{p.name}</td><td className="num">{p.breakeven_roas}</td>
              <td className="num"><button className="ghost" onClick={() => delProduct(p.id)}>×</button></td></tr>
          ))}</tbody></table>
        <div className="row" style={{ marginTop: 10 }}>
          <input placeholder="id" value={np.id} onChange={(e) => setNp({ ...np, id: e.target.value })} style={{ width: 120 }} />
          <input placeholder="nome" value={np.name} onChange={(e) => setNp({ ...np, name: e.target.value })} />
          <input type="number" step="0.1" value={np.breakeven_roas} onChange={(e) => setNp({ ...np, breakeven_roas: Number(e.target.value) })} style={{ width: 110 }} />
          <button className="primary" onClick={saveProduct}>Adicionar</button>
        </div>
      </Section>
    </>
  );
}
