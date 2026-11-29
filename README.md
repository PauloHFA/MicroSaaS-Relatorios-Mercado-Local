# Mercado Local

Catálogo de relatórios de inteligência econômica local por município e classe CNAE 2.0, estruturado em três camadas ponta a ponta: **pipeline real em Python + DuckDB + Parquet** (IBGE SIDRA), **API FastAPI com geração sob demanda, verificador numérico/semântico, loop de autocorreção, cache, fila e orçamento diário de tokens**, e **frontend React + TypeScript** com comparador lado a lado e modo marca branca (PDF).

## Arquitetura (Fases 1, 2 e 3 concluídas)

1. **Ingestão e Warehouse determinístico (`pipeline/`)**
   - `pipeline/ingest/ibge.py`: ingestão ao vivo da API oficial do **IBGE SIDRA** — CEMPRE (`t/9528`, série anual 2022–2024 por classe CNAE 2.0), Estimativas Populacionais (`t/6579`), Censo 2022 (`t/4714`) e PIB Municipal (`t/5938`) em **Parquet**.
   - `pipeline/ingest/cnpj_rfb.py` e `pipeline/ingest/caged_pdet.py`: conectores DuckDB prontos para bases locais do **CNPJ Aberto (RFB)** (sem dados pessoais de sócios — LGPD) e **Novo CAGED (PDET/MTE)**.
   - `pipeline/sql/build_facts.sql` + `pipeline/warehouse.py`: calcula densidade por mil habitantes, variações anuais, salário médio mensal estimado e benchmarks estaduais, aplicando **sigilo estatístico (`< 5` unidades locais) diretamente na camada SQL**.
   - Gera `src/data/facts.generated.json` com **50 relatórios oficiais na Paraíba** (*João Pessoa, Campina Grande, Patos, Sousa e Cabaceiras* × 10 classes CNAE 2.0).

2. **Backend FastAPI — Narrativa com IA, Dupla Verificação e Governança de Custos (`backend/`)**
   - `backend/verifier.py`: extrai todos os números do texto gerado e audita contra o JSON de fatos, executa revisão semântica (coerência direcional, sigilo `< 5` e prudência interpretativa) e produz feedback estruturado para correção.
   - `backend/llm.py`: adaptadores para **OpenAI**, **Google Gemini** e provedor **determinístico local** (custo zero). O modelo recebe exclusivamente o JSON de fatos.
   - `backend/engine.py` + `backend/storage.py` (SQLite):
     - **Loop de autocorreção automática** (até `MAX_CORRECTION_ATTEMPTS`) e bloqueio rígido de publicação caso persista divergência.
     - **Cache por `(report_id, facts_hash)`** para regeneração incremental mensal (0 tokens quando os fatos não mudam).
     - **Orçamento diário de tokens (`DAILY_TOKEN_BUDGET`)**, **fila assíncrona com retomada (`/api/jobs`)**, **leads persistentes (`/api/leads`)** e **telemetria (`/api/metrics`)** (taxa de correção do verificador, cache hit rate e custo médio por relatório).

3. **Frontend React + Vite (`src/`)**
   - Catálogo com busca sem acentos, filtros de tendência/sigilo, ordenação, **comparador lado a lado (`/comparar`)**, **modo marca branca com upload de logo e exportação PDF**, painel expansível de auditoria e integração progressiva à API FastAPI.

## Como executar localmente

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
