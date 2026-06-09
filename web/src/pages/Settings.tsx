import { useEffect, useState } from "react";
import { api } from "../lib/api";

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="card" style={{ marginBottom: 16 }}>
      <div className="section-title" style={{ marginTop: 0 }}>{title}</div>
      {children}
    </div>
  );
}

export default function Settings() {
  const [status, setStatus] = useState<any>(null);
  const [msg, setMsg] = useState("");
  const reload = () => api.get<any>("/api/settings/status").then(setStatus).catch(() => {});
  useEffect(() => { reload(); }, []);
  const flash = (m: string) => { setMsg(m); setTimeout(() => setMsg(""), 3000); };

  // --- RedTrack ---
  const [rt, setRt] = useState({ apiKey: "", subCreative: "sub1", subAccount: "", subClickid: "", subSource: "", subProduct: "" });
  const saveRt = async () => { await api.post("/api/settings/redtrack", rt); flash("RedTrack salvo"); reload(); };

  // --- Facebook ---
  const [fb, setFb] = useState({ token: "", apiVersion: "v21.0", accountIds: "" });
  const saveFb = async () => {
    await api.post("/api/settings/facebook", { token: fb.token, apiVersion: fb.apiVersion, accountIds: fb.accountIds.split(",").map((s) => s.trim()).filter(Boolean) });
    flash("Facebook salvo"); reload();
  };

  // --- VTurb ---
  const [vt, setVt] = useState({ apiKey: "", playerIds: "", pitchSecond: 40 });
  const saveVt = async () => {
    await api.post("/api/settings/vturb", { apiKey: vt.apiKey, playerIds: vt.playerIds.split(",").map((s) => s.trim()).filter(Boolean), pitchSecond: Number(vt.pitchSecond) });
    flash("VTurb salvo"); reload();
  };

  // --- Products ---
  const [products, setProducts] = useState<any[]>([]);
  const [np, setNp] = useState({ id: "", name: "", breakeven_roas: 1.0 });
  const loadProducts = () => api.get<any>("/api/products").then((r) => setProducts(r.products));
  const saveProduct = async () => { await api.post("/api/products", np); setNp({ id: "", name: "", breakeven_roas: 1.0 }); loadProducts(); };
  const delProduct = async (id: string) => { await api.del(`/api/products/${id}`); loadProducts(); };

  // --- Accounts ---
  const [accounts, setAccounts] = useState<any[]>([]);
  const [na, setNa] = useState({ id: "", name: "", source: "" });
  const loadAccounts = () => api.get<any>("/api/accounts").then((r) => setAccounts(r.accounts));
  const saveAccount = async () => { await api.post("/api/accounts", na); setNa({ id: "", name: "", source: "" }); loadAccounts(); };

  // --- Dashboards ---
  const [dashboards, setDashboards] = useState<any[]>([]);
  const [nd, setNd] = useState({ name: "", source: "", account_id: "", product_id: "" });
  const loadDash = () => api.get<any>("/api/dashboards").then((r) => setDashboards(r.dashboards));
  const saveDash = async () => { await api.post("/api/dashboards", nd); setNd({ name: "", source: "", account_id: "", product_id: "" }); loadDash(); };
  const delDash = async (id: string) => { await api.del(`/api/dashboards/${id}`); loadDash(); };

  useEffect(() => { loadProducts(); loadAccounts(); loadDash(); }, []);

  const runIngest = async () => { flash("Rodando ingestão…"); const r = await api.post<any>("/api/settings/run-ingest", {}); flash("Ingestão: " + JSON.stringify(r.ran || r)); };

  return (
    <>
      <div className="topbar"><h1>Configurações</h1><div className="spacer" />{msg && <span className="pill">{msg}</span>}
        <button onClick={runIngest}>Rodar ingestão agora</button></div>

      <Section title={`RedTrack ${status?.redtrack?.configured ? "· conectado " + (status.redtrack.key || "") : ""}`}>
        <div className="row">
          <div className="field"><label>API Key</label><input value={rt.apiKey} onChange={(e) => setRt({ ...rt, apiKey: e.target.value })} placeholder={status?.redtrack?.key || "rt_..."} /></div>
          <div className="field"><label>Sub criativo</label><input value={rt.subCreative} onChange={(e) => setRt({ ...rt, subCreative: e.target.value })} /></div>
          <div className="field"><label>Sub conta</label><input value={rt.subAccount} onChange={(e) => setRt({ ...rt, subAccount: e.target.value })} /></div>
          <div className="field"><label>Sub clickid</label><input value={rt.subClickid} onChange={(e) => setRt({ ...rt, subClickid: e.target.value })} /></div>
          <div className="field"><label>Sub fonte</label><input value={rt.subSource} onChange={(e) => setRt({ ...rt, subSource: e.target.value })} /></div>
          <div className="field"><label>Sub produto</label><input value={rt.subProduct} onChange={(e) => setRt({ ...rt, subProduct: e.target.value })} /></div>
        </div>
        <button className="primary" onClick={saveRt}>Salvar RedTrack</button>
      </Section>

      <Section title={`Facebook ${status?.facebook?.configured ? "· conectado " + (status.facebook.token || "") : ""}`}>
        <div className="row">
          <div className="field" style={{ flex: 1 }}><label>Access Token</label><input value={fb.token} onChange={(e) => setFb({ ...fb, token: e.target.value })} placeholder={status?.facebook?.token || "EAAB..."} /></div>
          <div className="field"><label>Versão API</label><input value={fb.apiVersion} onChange={(e) => setFb({ ...fb, apiVersion: e.target.value })} /></div>
        </div>
        <div className="field"><label>IDs de conta (separados por vírgula, ex: act_123,act_456)</label>
          <input value={fb.accountIds} onChange={(e) => setFb({ ...fb, accountIds: e.target.value })} placeholder={(status?.facebook?.accountIds || []).join(", ")} /></div>
        <button className="primary" onClick={saveFb}>Salvar Facebook</button>
      </Section>

      <Section title={`VTurb ${status?.vturb?.configured ? "· conectado " + (status.vturb.key || "") : ""}`}>
        <div className="row">
          <div className="field" style={{ flex: 1 }}><label>API Key</label><input value={vt.apiKey} onChange={(e) => setVt({ ...vt, apiKey: e.target.value })} placeholder={status?.vturb?.key || ""} /></div>
          <div className="field"><label>Segundo do pitch</label><input type="number" value={vt.pitchSecond} onChange={(e) => setVt({ ...vt, pitchSecond: Number(e.target.value) })} /></div>
        </div>
        <div className="field"><label>Player IDs (vírgula)</label><input value={vt.playerIds} onChange={(e) => setVt({ ...vt, playerIds: e.target.value })} placeholder={(status?.vturb?.playerIds || []).join(", ")} /></div>
        <button className="primary" onClick={saveVt}>Salvar VTurb</button>
      </Section>

      <Section title="Produtos">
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

      <Section title="Contas de anúncio">
        <table><thead><tr><th>ID</th><th>Nome</th><th>Fonte</th></tr></thead>
          <tbody>{accounts.map((a) => <tr key={a.id}><td>{a.id}</td><td>{a.name}</td><td>{a.source}</td></tr>)}</tbody></table>
        <div className="row" style={{ marginTop: 10 }}>
          <input placeholder="id (ex 100100)" value={na.id} onChange={(e) => setNa({ ...na, id: e.target.value })} style={{ width: 130 }} />
          <input placeholder="nome" value={na.name} onChange={(e) => setNa({ ...na, name: e.target.value })} />
          <input placeholder="fonte" value={na.source} onChange={(e) => setNa({ ...na, source: e.target.value })} style={{ width: 130 }} />
          <button className="primary" onClick={saveAccount}>Adicionar</button>
        </div>
      </Section>

      <Section title="Dashboards (filtros salvos)">
        <table><thead><tr><th>Nome</th><th>Conta</th><th>Fonte</th><th>Produto</th><th></th></tr></thead>
          <tbody>{dashboards.map((d) => (
            <tr key={d.id}><td>{d.name}{d.is_default ? " ⭐" : ""}</td><td>{d.account_id || "—"}</td><td>{d.source || "—"}</td><td>{d.product_id || "—"}</td>
              <td className="num"><button className="ghost" onClick={() => delDash(d.id)}>×</button></td></tr>
          ))}</tbody></table>
        <div className="row" style={{ marginTop: 10 }}>
          <input placeholder="nome" value={nd.name} onChange={(e) => setNd({ ...nd, name: e.target.value })} />
          <input placeholder="conta id" value={nd.account_id} onChange={(e) => setNd({ ...nd, account_id: e.target.value })} style={{ width: 120 }} />
          <input placeholder="fonte" value={nd.source} onChange={(e) => setNd({ ...nd, source: e.target.value })} style={{ width: 120 }} />
          <input placeholder="produto id" value={nd.product_id} onChange={(e) => setNd({ ...nd, product_id: e.target.value })} style={{ width: 120 }} />
          <button className="primary" onClick={saveDash}>Adicionar</button>
        </div>
      </Section>
    </>
  );
}
