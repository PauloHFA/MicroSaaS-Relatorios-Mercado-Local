# Mercado Local

Plataforma micro-SaaS completa de relatórios de inteligência econômica local por município e classe CNAE 2.0, estruturada em **4 fases ponta a ponta**: pipeline real em **Python + DuckDB + Parquet** (IBGE SIDRA), **API FastAPI** com narrativa sob demanda, verificador numérico/semântico, autocorreção, cache, fila e orçamento de tokens, **camada comercial** (freemium, checkout Stripe/sandbox, alertas de tendência, exportação CSV/JSON e HTML editorial) e **frontend React + TypeScript** com comparador lado a lado e modo marca branca (PDF).

## Arquitetura (Fases 1, 2, 3 e 4 concluídas)

1. **Ingestão e Warehouse determinístico (`pipeline/`)**
   - `pipeline/ingest/ibge.py`: ingestão ao vivo da API oficial do **IBGE SIDRA** — CEMPRE (`t/9528`, série anual 2022–2024 por classe CNAE 2.0), Estimativas Populacionais (`t/6579`), Censo 2022 (`t/4714`) e PIB Municipal (`t/5938`) em **Parquet**.
   - `pipeline/ingest/cnpj_rfb.py` e `pipeline/ingest/caged_pdet.py`: conectores DuckDB prontos para bases locais do **CNPJ Aberto (RFB)** (sem dados pessoais de sócios — LGPD) e **Novo CAGED (PDET/MTE)**.
   - `pipeline/sql/build_facts.sql` + `pipeline/warehouse.py`: calcula densidade por mil habitantes, variações anuais, salário médio mensal estimado e benchmarks estaduais, aplicando **sigilo estatístico (`< 5` unidades locais) diretamente na camada SQL**.
   - Gera `src/data/facts.generated.json` com **120 relatórios oficiais em 12 municípios de 8 estados** (*João Pessoa, Campina Grande, Patos, Sousa, Cabaceiras, Recife, Natal, Fortaleza, Salvador, São Paulo, Belo Horizonte e Curitiba* × 10 classes CNAE 2.0), atualizado automaticamente todo mês via `.github/workflows/refresh-data.yml`.

2. **Backend FastAPI — IA, Segurança, PDF Editorial e Observabilidade (`backend/`)**
   - `backend/verifier.py`, `backend/llm.py`, `backend/engine.py`: adaptadores **OpenAI**, **Gemini** e **determinístico local**, loop de autocorreção, cache por `facts_hash`, fila com retomada (`/api/jobs`), orçamento diário (`DAILY_TOKEN_BUDGET`) e telemetria (`/api/metrics`).
   - `backend/security.py`: autenticação **Magic Link + JWT HS256**, proteção de endpoints operacionais com `X-Admin-Key`, validação **HMAC-SHA256 de webhooks do Stripe (`/api/webhooks/stripe`)** e **rate limiting** por IP/rota.
   - `backend/pdf_renderer.py`: geração de **PDF editorial binário no servidor (`/api/reports/{id}/pdf`)** via ReportLab com gráficos vetoriais, marca branca e sigilo `< 5`.
   - `backend/observability.py` + `backend/storage.py`: logs estruturados em JSON com `X-Request-ID` e persistência multi-engine (**SQLite local** ou **PostgreSQL** via `DATABASE_URL` + `docker-compose.prod.yml`).

3. **Camada Comercial Micro-SaaS e Radar de Oportunidades**
   - **Modelo freemium:** 3 relatórios completos de vitrine gratuita + resumo nos demais, com desbloqueio avulso (`R$ 49`), Assinatura + Alertas (`R$ 149/mês`), Marca Branca Contadores (`R$ 299/mês`) e API B2B (`R$ 490/mês`).
   - **Radar de Oportunidades (`/oportunidades`):** ranking de lacunas de oferta por CNAE comparando densidade local contra a média dos mercados analisados + PIB per capita.
   - **Alertas de mudança de tendência (`/api/alerts`, `/api/alerts/evaluate` + `backend/notifications.py`)** e **exportação CSV/JSON/PDF**.

4. **Frontend React + Vite (`src/`)**
   - Catálogo multi-estado com busca sem acentos, filtros de tendência/sigilo, ordenação, **comparador lado a lado (`/comparar`)**, **Radar de Oportunidades (`/oportunidades`)**, **modo marca branca** e painel **Minha Conta**.

## Executar com Docker Compose (Frontend + Backend integrados)

```powershell
# Ambiente local (SQLite persistente)
docker compose up --build

# Ambiente de produção (com PostgreSQL 16)
docker compose -f docker-compose.prod.yml up --build
```

- Aplicação web (Nginx + proxy `/api/`): `http://localhost:8080`
- Documentação interativa da API (Swagger/OpenAPI): `http://localhost:8000/docs`
- Variáveis configuráveis: consulte [.env.example](.env.example).

## Como executar localmente (sem Docker)

### 1. Atualizar dados oficiais do IBGE (DuckDB + Parquet)

```powershell
pip install -r pipeline/requirements.txt
python -m pipeline.run_pipeline
# Reprocessamento offline a partir do cache bruto local:
python -m pipeline.run_pipeline --skip-download
```

### 2. Iniciar o backend FastAPI (Fase 3)

```powershell
pip install -r backend/requirements.txt
uvicorn backend.main:app --reload --port 8000
```

Variáveis opcionais do backend:

```env
LLM_PROVIDER=deterministic        # deterministic | openai | gemini
LLM_MODEL=gpt-4o-mini             # ou gemini-2.5-flash
OPENAI_API_KEY=...
GEMINI_API_KEY=...
DAILY_TOKEN_BUDGET=250000
MAX_CORRECTION_ATTEMPTS=3
```

### 3. Iniciar o frontend React

```powershell
npm install
npm run dev
```

Para conectar o frontend à API FastAPI local (narrativa sob demanda, leads em SQLite e telemetria ao vivo), crie `.env.local`:

```env
VITE_API_BASE_URL=http://localhost:8000
```

## Testes, Lint e Produção

```powershell
pytest -v
npm test
npm run lint
npm run build
npm run preview
```

## Aviso metodológico e legal

Os relatórios utilizam exclusivamente dados agregados públicos oficiais do IBGE (sem nomes de sócios, em conformidade com a LGPD), com supressão automática na origem SQL para células menores que 5 unidades locais. As bases anuais do CEMPRE e do PIB possuem defasagem oficial de divulgação e não cobrem integralmente a informalidade ou MEIs sem assalariados. O conteúdo é estritamente informativo e não constitui consultoria de investimento.
