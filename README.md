# Nutra Ads IQ — Dashboard de Inteligência de Performance (Facebook Ads)

Dashboard de performance para **nutra**, deployável na **Cloudflare**.

- **API + Cron**: Cloudflare **Workers** (Hono). Cron a cada 10 min puxa Facebook Marketing API, RedTrack e VTurb e grava no Postgres.
- **Frontend**: React (Vite) servido pelo Cloudflare **Pages**.
- **Banco**: Supabase Postgres acessado via **Cloudflare Hyperdrive** (binding `DB`) usando o driver **postgres.js**. Origem do Hyperdrive = pooler **Supavisor** do Supabase (porta `6543`, transaction mode).

O **criativo** (`IMG33`, regex `IMG\d+`) é a dimensão que casa todas as fontes; é normalizado para um ID canônico em todas elas.

## Isolamento por dashboard

Cada **dashboard** é um workspace isolado com seu próprio escopo de fontes. Todos os fatos (`creative_snapshots`, `conversions`, `funnel_snapshots`, `daily_snapshots`, `ingest_runs`) têm `dashboard_id` na PK, e **toda query de leitura recebe e filtra por `dashboard_id`** (param `?dashboard=`). A barra lateral lista as dashes empilhadas (estilo UTMify) com renomear / editar escopo / excluir / reordenar.

**Modelo de credenciais**
- **GLOBAL** (`app_settings`, AES-256-GCM com `SETTINGS_SECRET`): `redtrack_api_key`, `vturb_api_key`.
- **POR DASH**:
  - `dashboard_fb_tokens` — tokens de System User do Facebook (1+ por BM), criptografados, com label da BM.
  - `dashboards.fb_account_ids` (jsonb) — contas de anúncio FB selecionadas (via toggle na tela de config, que chama `/me/adaccounts` em cada token e junta tudo).
  - `dashboards.rt_campaign_ids` (jsonb) — campanhas do RedTrack daquela dash.
  - `dashboards.vturb_player_ids` (jsonb) — players/VSL daquela dash.

O cron roda **um loop por dashboard**, puxando só o que está no escopo de cada uma e gravando com `dashboard_id`. Os nomes de campo do RedTrack (qual sub é o criativo, campaign id, como vem o IC) são **configuráveis** (`app_settings.redtrack_fields`); com `DEBUG_INGEST=1` a ingestão loga a resposta crua de cada fonte para você confirmar os campos.

---

## Estrutura

```
.
├─ wrangler.toml            # Worker: binding Hyperdrive (DB) + Cron */10
├─ src/                     # Worker (API Hono + Cron)
│  ├─ index.ts              # fetch (API) + scheduled (cron)
│  ├─ db.ts                 # postgres.js sobre env.DB.connectionString (Hyperdrive)
│  ├─ crypto.ts             # AES-256-GCM (credenciais) + token HMAC (login)
│  ├─ settings.ts           # credenciais criptografadas em app_settings
│  ├─ config.ts             # parâmetros do motor de decisão (env)
│  ├─ engine/decision.ts    # cohort ROAS, sinal de morte, Escala Score, gate, funil
│  ├─ ingest/               # facebook.ts, redtrack.ts, vturb.ts + orquestrador/rollup/retention
│  └─ routes/               # summary, creatives, accounts, funnel, losers, geo, scale, dashboards, products, settings
├─ migrations/0001_init.sql # schema Postgres (rode no Supabase)
├─ scripts/seed.mjs         # dados fake p/ ver a dash antes das APIs
└─ web/                     # frontend Pages (React + Vite)
```

---

## Passo a passo de deploy na Cloudflare

### 0. Pré-requisitos
- Conta Cloudflare + Supabase.
- `npm install` na raiz e em `web/`.
- `npx wrangler login`.

### 1. Banco no Supabase
1. Crie um projeto no Supabase.
2. Aplique o schema: abra **SQL Editor** e cole `migrations/0001_init.sql` (ou via `psql`).
3. Pegue a connection string do **pooler Supavisor (transaction mode, porta 6543)**:
   - Supabase → **Project Settings → Database → Connection pooling**.
   - Formato: `postgres://postgres.<ref>:<PASSWORD>@aws-0-<region>.pooler.supabase.com:6543/postgres`

### 2. Hyperdrive apontando pro Supabase
```bash
npx wrangler hyperdrive create dash-app-v3-db \
  --connection-string="postgres://postgres.<ref>:<PASSWORD>@aws-0-<region>.pooler.supabase.com:6543/postgres"
```
Copie o **id** retornado e cole em `wrangler.toml` no bloco `[[hyperdrive]]` (`id = "..."`).

### 3. Secrets do Worker
```bash
npx wrangler secret put DASH_PASSWORD     # senha única de login
npx wrangler secret put SETTINGS_SECRET   # chave 32+ chars p/ AES-256-GCM
# Opcionais (ou use a tela de Configurações depois):
# npx wrangler secret put FB_TOKEN
# npx wrangler secret put REDTRACK_API_KEY
# npx wrangler secret put VTURB_API_KEY
```
Os demais parâmetros (`POLL_MINUTES`, `BREAKEVEN_ROAS`, `MATURITY_HOURS`, `MIN_CONV_FOR_DECISION`, `MIN_SPEND_FOR_DECISION`, `SCALE_MAX_SPEND`, `SCALE_MIN_ROAS`, `GEO_BAD_ROAS`, `GEO_BAD_DAYS`) já estão em `[vars]` no `wrangler.toml` e podem ser ajustados lá.

### 4. Deploy do Worker (API + Cron)
```bash
npx wrangler deploy
```
Isso publica a API e registra o **Cron Trigger** `*/10 * * * *`. Anote a URL do Worker (ex.: `https://dash-app-v3.<sub>.workers.dev`).

### 5. Frontend no Pages
**Conectando o repositório (recomendado):**
1. Cloudflare → **Workers & Pages → Create → Pages → Connect to Git** → repo `dash-app-v3`.
2. Build settings:
   - **Root directory**: `web`
   - **Build command**: `npm install && npm run build`
   - **Output directory**: `dist`
   - **Environment variable**: `VITE_API_BASE = https://dash-app-v3.<sub>.workers.dev`
3. Deploy. O `web/public/_redirects` já cuida do fallback SPA.

**Ou via CLI:**
```bash
cd web && npm run build && npx wrangler pages deploy dist --project-name dash-app-v3
```
Defina `VITE_API_BASE` antes do build se for via CLI:
```bash
VITE_API_BASE="https://dash-app-v3.<sub>.workers.dev" npm run build
```

### 6. CORS
`ALLOW_ORIGIN` (em `[vars]`) controla o CORS da API. Para produção, troque `*` pela URL do Pages (ex.: `https://dash-app-v3.pages.dev`).

---

## Seed (dados fake p/ ver a dash antes das APIs)

```bash
# aplica schema + popula 3 dias de dados horários, conversões e funil
DATABASE_URL="postgres://...:6543/postgres" node scripts/seed.mjs --with-schema
```
Cria **2 dashboards isolados**: **Escala BR** (criativos `IMG33` escala + `IMG28` morrendo, contas BR, GEOs BR/PT) e **Teste US** (`IMG41` prejuízo + `IMG07` estável, conta US, GEOs US/PT). Cada dash já vem com `fb_account_ids` / `rt_campaign_ids` / `vturb_player_ids` de exemplo, e todos os fatos marcados com o `dashboard_id` certo (PT é o país "ruim" pra ver a exclusão de GEO).

> Dica: pode usar a connection string **direta** (porta 5432) do Supabase para o seed; o pooler 6543 também funciona.

---

## Desenvolvimento local

```bash
# Worker (API + cron) em http://127.0.0.1:8787
cp .dev.vars.example .dev.vars   # preencha DASH_PASSWORD e SETTINGS_SECRET
npx wrangler dev                 # use localConnectionString no wrangler.toml p/ Hyperdrive local

# Frontend em http://localhost:5173 (faz proxy de /api -> :8787)
npm --prefix web run dev
```
Para testar o cron localmente: `wrangler dev` → endpoint `/__scheduled` ou use o botão **"Rodar ingestão agora"** na tela de Configurações (`POST /api/settings/run-ingest`).

---

## Motor de decisão (componentes expostos — sem semáforo cego)

- **ROAS por cohort** (`engine/decision.ts → cohortRoas`): receita atribuída à **hora do clique**; só conta como maduro o que passou de `MATURITY_HOURS` (default 6).
- **Sinal de morte** (`deathSignal`): leading indicators — CTR caindo, CPM subindo, frequência subindo, pitch-rate caindo. Severidade em 4 níveis (saudável / observar / desacelerar / pausar). **Não** usa regressão de ROAS.
- **Escala Score 0–100** (`scaleScore`): ROAS maduro + tendência de CPM + decay de CTR + frequência + headroom. Cor verde/amarelo/vermelho derivada, com cada componente visível.
- **Gate de volume** (`volumeGate`): toda recomendação respeita mínimos de conversões (`MIN_CONV_FOR_DECISION`) e gasto (`MIN_SPEND_FOR_DECISION`).
- **Fila de escala** (`/api/scale-queue`): criativos `< SCALE_MAX_SPEND` com ROAS maduro (lag-aware) `≥ SCALE_MIN_ROAS`, só se passaram o gate.
- **Exclusão de GEO** (`/api/geo/exclusions`): país com ROAS `< GEO_BAD_ROAS` por `GEO_BAD_DAYS` dias consecutivos (com mínimo de conversão) → lista pronta pra colar no Ads Manager.

## Histórico / retention
- Hora a hora (`creative_snapshots`, `funnel_snapshots`) por **14 dias**.
- Rollup diário (`daily_snapshots`) cobrindo **15–60 dias**.
- Job de retention (no cron, 1×/hora) apaga hourly > 14d e daily > 60d.

## Papéis das fontes (ingestão escopada por dashboard)
- **Facebook Marketing API** = custo (spend, impressions, reach, frequency, cpm, ctr, link_clicks) por conta × ad × país[× região]. Para cada token da dash, puxa só as contas em `fb_account_ids`, nível ad, criativo via `ad_name` (`IMG\d+`). Breakdowns configuráveis (`FB_BREAKDOWNS`, default `country,hourly_stats_aggregated_by_advertiser_time_zone` p/ granularidade horária).
- **RedTrack** = receita/atribuição. `/report` filtrado pelos `rt_campaign_ids` agrupado pelo sub do criativo; `/conversions` individuais (com `click_time`/`conv_time` e `campaign_id`) p/ cohort. Campos configuráveis em `app_settings.redtrack_fields`.
- **VTurb** = funil (plays, pitch_reached, cta_clicks). Puxa só os `vturb_player_ids` da dash; resolve `clickid`→criativo via RedTrack.

### Telas de Configuração
- **Global**: RedTrack API key, VTurb API key.
- **Por dash**: Facebook (adicionar/remover tokens de System User com label da BM; botão **"Listar contas"** que chama a API em cada token e mostra nome+status com toggle — precisa de escopo `ads_read`; se uma conta não aparece, o System User não tem acesso a ela na BM); RedTrack (ids de campanha); VTurb (player ids). Mais o registro global de Produtos.

> **Nutra não tem refund/chargeback** — não há ajuste de refund em nenhum cálculo.

> ⚠️ Os mapeamentos exatos de endpoints/campos de Facebook, RedTrack e VTurb em `src/ingest/*` seguem o formato comum dessas APIs e podem precisar de pequenos ajustes conforme a sua conta. O schema do banco e o motor de decisão são definitivos.
