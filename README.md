# Mercado Local — Plataforma Micro-SaaS de Relatórios Econômicos Locais

[![CI](https://github.com/PauloHFA/MicroSaaS-Relatorios-Mercado-Local/actions/workflows/ci.yml/badge.svg)](https://github.com/PauloHFA/MicroSaaS-Relatorios-Mercado-Local/actions/workflows/ci.yml)
![Python 3.12](https://img.shields.io/badge/Python-3.12-3776AB?logo=python&logoColor=white)
![FastAPI](https://img.shields.io/badge/FastAPI-0.115+-009688?logo=fastapi&logoColor=white)
![DuckDB](https://img.shields.io/badge/DuckDB-Parquet-FFF000?logo=duckdb&logoColor=black)
![React 19](https://img.shields.io/badge/React-19%20%2B%20TypeScript-61DAFB?logo=react&logoColor=black)
![Docker](https://img.shields.io/badge/Docker-Compose-2496ED?logo=docker&logoColor=white)

Plataforma completa de **inteligência econômica local por município e classe CNAE 2.0**, construída como micro-SaaS para **contadores (marca branca), redes de franquias, imobiliárias, consultorias e prefeituras**.

O projeto resolve o principal obstáculo de relatórios automatizados com IA — **ninguém confia nem paga por um relatório com número errado** — aplicando o princípio central:

> **O código SQL calcula todos os indicadores de forma determinística. A IA apenas redige a narrativa a partir do JSON de fatos, e um verificador automático audita cada número e a coerência das conclusões — bloqueando a publicação em caso de divergência.**

---

## Sumário

- [Para quem é o produto](#para-quem-é-o-produto)
- [Arquitetura de ponta a ponta](#arquitetura-de-ponta-a-ponta)
- [Fontes de dados oficiais e cobertura](#fontes-de-dados-oficiais-e-cobertura)
- [Funcionalidades implementadas](#funcionalidades-implementadas)
- [Estrutura do repositório](#estrutura-do-repositório)
- [Referência rápida da API REST](#referência-rápida-da-api-rest)
- [Como executar](#como-executar)
- [Variáveis de ambiente](#variáveis-de-ambiente)
- [Testes, CI/CD e automação mensal](#testes-cicd-e-automação-mensal)
- [Governança, LGPD e limitações metodológicas](#governança-lgpd-e-limitações-metodológicas)

---

## Para quem é o produto

| Público | Caso de uso principal | Recursos dedicados na plataforma |
|---|---|---|
| **Contadores** | Entregar análises de mercado como serviço consultivo para clientes MEI e pequenas empresas | **Modo Marca Branca** (logo, CRC e cor do escritório na tela e no PDF editorial) |
| **Franquias** | Decidir em quais cidades abrir a próxima unidade | **Radar de Oportunidades** (`/oportunidades`) + **Comparador lado a lado** (`/comparar`) |
| **Imobiliárias e construtoras** | Entender a dinâmica econômica, renda formal e densidade comercial de uma praça | Séries anuais 2022–2024, PIB municipal, massa salarial e alertas de mudança de tendência |
| **Consultorias e prefeituras** | Diagnósticos locais rápidos, auditáveis e exportáveis | **Exportação CSV (Excel PT-BR)**, **JSON de fatos**, **PDF vetorial** e **API REST** |

---

## Arquitetura de ponta a ponta

```mermaid
flowchart LR
    subgraph Dados["1. Ingestão & Warehouse (Python + DuckDB)"]
        IBGE["IBGE SIDRA API\n(CEMPRE 9528 · Pop 6579/4714 · PIB 5938)"]
        RFB["Conectores Locais\nCNPJ Aberto RFB · Novo CAGED PDET"]
        PQ["Parquet + DuckDB\n(build_facts.sql + Sigilo < 5)"]
        JSON["src/data/facts.generated.json\n(120 relatórios oficiais)"]
        IBGE --> PQ
        RFB -. opcional .-> PQ
        PQ --> JSON
    end

    subgraph Backend["2. API FastAPI (Narrativa, Segurança & Comércio)"]
        CACHE["Cache por (report_id, facts_hash)\n+ Orçamento Diário de Tokens"]
        LLM["Provedor de Narrativa\n(OpenAI · Gemini · Local)"]
        VER["Verificador Numérico + Semântico\n(Loop de Autocorreção / Bloqueio)"]
        PDF["PDF Vetorial (ReportLab)\nCSV/JSON · Stripe HMAC · JWT"]
        DB[("SQLite (dev)\nPostgreSQL 16 (prod)")]
        JSON --> CACHE --> LLM --> VER
        VER -- "divergência (até 3x)" --> LLM
        VER -- "aprovado" --> DB
        PDF --- DB
    end

    subgraph Frontend["3. Aplicação Web (React 19 + Vite + Nginx)"]
        UI["Catálogo Multi-Estado\nRelatório Auditado · Marca Branca\nComparador · Radar de Oportunidades"]
    end

    JSON --> UI
    Backend <--> UI
```

---

## Fontes de dados oficiais e cobertura

O pipeline em `pipeline/` consulta **ao vivo** a API oficial do **IBGE SIDRA** e persiste as tabelas normalizadas em **Parquet** e **DuckDB**:

| Fonte oficial | Tabela SIDRA / Origem | O que fornece |
|---|---|---|
| **IBGE CEMPRE** | Tabela `9528` (2022–2024) | Unidades locais ativas, pessoal ocupado assalariado e massa salarial anual por **município × classe CNAE 2.0** |
| **IBGE População** | Tabelas `6579` e `4714` | Estimativas populacionais recentes e Censo 2022 para cálculo de densidade por mil habitantes |
| **IBGE PIB Municipal** | Tabela `5938` | PIB municipal a preços correntes (R$ mil) e PIB per capita |
| **CNPJ Aberto (RFB)** *(conector pronto)* | `pipeline/ingest/cnpj_rfb.py` | Agrega aberturas/baixas de estabelecimentos locais em `pipeline/data/raw/cnpj/` descartando dados pessoais de sócios |
| **Novo CAGED (PDET/MTE)** *(conector pronto)* | `pipeline/ingest/caged_pdet.py` | Agrega saldo mensal de empregos formais a partir de arquivos `;` em `pipeline/data/raw/caged/` |

### Cobertura atual gerada no repositório

- **120 relatórios oficiais** cobrindo **12 municípios em 8 estados** × **10 classes CNAE 2.0**:
  - **Paraíba (PB):** João Pessoa, Campina Grande, Patos, Sousa e **Cabaceiras** *(município pequeno incluído propositalmente para demonstrar sigilo estatístico real `< 5` direto no SQL)*.
  - **Nordeste (outras capitais):** Recife (PE), Natal (RN), Fortaleza (CE) e Salvador (BA).
  - **Sudeste e Sul:** São Paulo (SP), Belo Horizonte (MG) e Curitiba (PR).
- **10 classes CNAE 2.0 distintas:** Padarias (`4721-1`), Farmácias (`4771-7`), Academias (`9313-1`), Serviços pessoais e pet (`9609-2`), Salões e barbearias (`9602-5`), Restaurantes (`5611-2`), Supermercados e mercadinhos (`4711-3`), Clínicas médicas e odontológicas (`8630-5`), Lojas de vestuário (`4781-4`) e Óticas (`4774-1`).

---

## Funcionalidades implementadas

### 1. Cálculo determinístico e sigilo estatístico na origem SQL
- O script [pipeline/sql/build_facts.sql](pipeline/sql/build_facts.sql) calcula no DuckDB todos os indicadores: densidade por mil habitantes, variações anuais (`2023 → 2024`), salário médio mensal estimado (`massa_salarial / assalariados / 13`) e benchmarks médios entre os mercados analisados.
- **Sigilo estatístico (`< 5` unidades locais):** células com menos de 5 estabelecimentos têm suas contagens, salários e séries anuais suprimidos como `NULL` **na própria consulta SQL** antes de gerar o `facts.generated.json` (garantindo que nenhum dado identificável vaze para o navegador, gráficos, CSV ou PDF).

### 2. Verificador numérico, revisão semântica e loop de autocorreção
- Presente no frontend ([src/data/reportEngine.ts](src/data/reportEngine.ts)) e no backend ([backend/verifier.py](backend/verifier.py) + [backend/engine.py](backend/engine.py)):
  - **Auditoria numérica:** extrai todos os números do texto gerado e confere cada um contra o mapa determinístico de fatos.
  - **Revisão semântica:** impede contradições direcionais (ex.: chamar queda anual de *"crescimento líquido"*), verifica proteção de células `< 5` e bloqueia afirmações absolutas como *"mercado saturado"* ou recomendações de investimento.
  - **Loop de autocorreção:** quando um LLM erra um número ou regra, o backend envia o feedback objetivo de correção automaticamente (até `MAX_CORRECTION_ATTEMPTS`). Se a divergência persistir, a narrativa é **bloqueada** e nunca entra no cache público.
  - **Auditoria transparente na interface:** cada relatório possui o botão **"Ver auditoria"**, exibindo cada número extraído mapeado ao seu campo exato do JSON de fatos.

### 3. Governança de custos de IA, cache e fila assíncrona
- **Cache incremental por `(report_id, facts_hash)`:** quando os dados oficiais de um município/setor não mudam, a API serve do cache consumindo **0 tokens**.
- **Orçamento diário de tokens (`DAILY_TOKEN_BUDGET`):** bloqueia novas gerações com `429` quando o limite diário é atingido.
- **Fila assíncrona com retomada (`/api/jobs` e `/api/jobs/resume`):** permite enfileirar gerações pesadas em segundo plano e retomar jobs pendentes após reinicialização.
- **Telemetria em tempo real (`/api/metrics`):** mede taxa de correção do verificador, taxa de cache hit, custo médio por relatório e consumo do orçamento diário.

### 4. Experiência analítica e comercial Micro-SaaS
- **Catálogo multi-estado:** busca sem acentos (cidade, estado, setor ou CNAE), filtro cascata por Estado/Cidade/Setor, filtros de tendência (*Em expansão*, *Em retração*, *Sigilo `< 5`*) e ordenação por indicador.
- **Comparador lado a lado (`/comparar`):** compara até 3 combinações de município × setor com destaque do líder por indicador, evolução anual comparada e URL compartilhável.
- **Radar de Oportunidades (`/oportunidades`):** analisa todas as praças de um mesmo CNAE contra a densidade média dos mercados analisados, destacando cidades com menor densidade relativa e cruzando com PIB per capita.
- **Modelo Freemium & Checkout:** 3 relatórios completos abertos como vitrine gratuita (*Padarias em Campina Grande*, *Farmácias em João Pessoa* e *Padarias em Cabaceiras*) + resumo executivo nos demais, com desbloqueio avulso (`R$ 49`), Assinatura + Alertas (`R$ 149/mês`), Marca Branca para Contadores (`R$ 299/mês`) e API B2B (`R$ 490/mês`). Pronto para **Stripe Checkout** real (`STRIPE_SECRET_KEY`) ou modo **sandbox** transparente.
- **Modo Marca Branca e PDF Editorial no Servidor:** personalização de nome do escritório, CRC/subtítulo, cor principal e logo na tela, além de geração de **PDF A4 binário no servidor (`/api/reports/{id}/pdf`)** via ReportLab com gráficos vetoriais 2022–2024.
- **Exportação B2B e Alertas:** download de **CSV (UTF-8 BOM com `;` para Excel PT-BR)**, **JSON de fatos** e cadastro de **alertas de mudança de tendência** (`/api/alerts` + `/api/alerts/evaluate`).

### 5. Segurança, observabilidade e escala
- **Autenticação Magic Link + JWT HS256** (`/api/auth/request-link`, `/api/auth/verify`, `/api/auth/me`).
- **Proteção administrativa por `X-Admin-Key`** em `/api/leads`, `/api/metrics`, `/api/jobs/resume` e `/api/alerts/evaluate`.
- **Stripe Webhook HMAC-SHA256** (`/api/webhooks/stripe`) com proteção anti-replay e bloqueio (`403`) de confirmação manual para pedidos Stripe reais.
- **Rate Limiting por IP/rota** (`429` + `Retry-After`).
- **Logs estruturados em JSON + `X-Request-ID`** ([backend/observability.py](backend/observability.py)) e persistência **multi-engine** (SQLite local por padrão ou **PostgreSQL 16** via `DATABASE_URL`).

---

## Estrutura do repositório

```text
.
├── pipeline/                      # Camada de dados reais (Python + DuckDB + Parquet)
│   ├── config.py                  # 12 municípios (8 estados), 10 CNAEs 2.0 e regra de sigilo (< 5)
│   ├── ingest/
│   │   ├── ibge.py                # Ingestão oficial IBGE SIDRA (9528, 6579, 4714, 5938) -> Parquet
│   │   ├── cnpj_rfb.py            # Conector CNPJ Aberto RFB (zero PII de sócios)
│   │   └── caged_pdet.py          # Conector Novo CAGED (PDET/MTE)
│   ├── sql/build_facts.sql        # SQL determinístico + benchmarks + sigilo < 5 na origem
│   ├── warehouse.py               # Carga dos Parquets no DuckDB + tabela de auditoria
│   ├── export_facts.py            # Exportador para src/data/facts.generated.json
│   ├── run_pipeline.py            # CLI orquestrador (`python -m pipeline.run_pipeline`)
│   └── tests/test_pipeline.py     # Testes pytest do SQL, sigilo e conectores
│
├── backend/                       # API REST FastAPI (IA, verificação, comércio, PDF e segurança)
│   ├── main.py                    # Rotas REST, middlewares de observabilidade e rate limit
│   ├── engine.py                  # Orquestrador de cache, orçamento, autocorreção e fila
│   ├── verifier.py                # Verificador numérico e semântico em Python
│   ├── llm.py                     # Adaptadores OpenAI, Gemini e determinístico local
│   ├── commerce.py                # Planos, checkout Stripe/sandbox, alertas e export CSV/HTML
│   ├── pdf_renderer.py            # Gerador de PDF A4 vetorial no servidor (ReportLab)
│   ├── security.py                # JWT HS256, X-Admin-Key, Stripe HMAC e SlidingWindowRateLimiter
│   ├── notifications.py           # Despacho de alertas via webhook ou log estruturado
│   ├── observability.py           # Logs JSON estruturados + X-Request-ID
│   ├── storage.py                 # Persistência multi-engine (SQLite local / PostgreSQL)
│   └── tests/                     # test_backend.py + test_security.py
│
├── src/                           # Frontend React 19 + TypeScript + Vite
│   ├── App.tsx                    # Roteamento, catálogo multi-estado e estado de conta
│   ├── components/
│   │   ├── ReportPage.tsx         # Relatório detalhado, auditoria, freemium, marca branca e exportação
│   │   ├── ComparePage.tsx        # Comparador lado a lado (até 3 mercados)
│   │   ├── OpportunitiesPage.tsx  # Radar de Oportunidades (lacunas de oferta por CNAE)
│   │   ├── CatalogSections.tsx    # Metodologia, telemetria da API e cartões de planos
│   │   ├── CheckoutModal.tsx      # Fluxo de desbloqueio avulso e assinatura
│   │   ├── AccountModal.tsx       # Painel Minha Conta, API key e gestão de alertas
│   │   └── RequestModal.tsx       # Solicitação de relatório sob demanda (leads)
│   ├── data/
│   │   ├── facts.generated.json   # 120 relatórios oficiais gerados pelo DuckDB
│   │   ├── reports.ts             # Tipagem e carregamento dos fatos
│   │   └── reportEngine.ts        # Motor de narrativa, formatação e verificador client-side
│   └── lib/                       # router.ts, api.ts, entitlements.ts, export.ts, leads.ts
│
├── deploy/nginx.conf              # Nginx SPA fallback + proxy reverso /api/ + headers de segurança
├── Dockerfile.backend             # Imagem Python 3.12 slim (não-root + healthcheck)
├── Dockerfile.frontend            # Multi-stage Node 22 -> Nginx 1.27
├── docker-compose.yml             # Stack local completa (SQLite)
├── docker-compose.prod.yml        # Stack de produção (PostgreSQL 16 + Backend + Nginx)
└── .github/workflows/
    ├── ci.yml                     # CI automático: pytest + vitest + oxlint + vite build + docker build
    └── refresh-data.yml           # Cron mensal de atualização dos dados IBGE com PR automático
```

---

## Referência rápida da API REST

Com o backend rodando, a documentação interativa **Swagger/OpenAPI** fica disponível em `http://localhost:8000/docs`.

| Grupo | Método e Rota | Descrição |
|---|---|---|
| **Saúde** | `GET /api/health` | Status da API, engine de banco (`sqlite`/`postgresql`), provedor LLM e total de relatórios |
| **Catálogo** | `GET /api/reports` | Lista relatórios com filtros `?city=`, `?sector=`, `?suppressed=` |
| **Catálogo** | `GET /api/reports/{id}` | Retorna o JSON determinístico completo de um relatório |
| **Narrativa IA** | `POST /api/reports/{id}/generate` | Gera/consulta cache da narrativa auditada (`{ "forceRefresh": false }`) |
| **Fila** | `POST /api/jobs` · `GET /api/jobs/{job_id}` | Enfileira geração assíncrona em background e consulta status |
| **Exportação** | `GET /api/reports/{id}/export?format=csv\|json` | Exporta CSV (Excel PT-BR) ou JSON respeitando sigilo `< 5` |
| **PDF / HTML** | `GET /api/reports/{id}/pdf` · `/editorial-html` | Gera PDF A4 vetorial binário (ReportLab) ou HTML editorial com marca branca |
| **Auth** | `POST /api/auth/request-link` · `/verify` · `GET /me` | Login por Magic Link e emissão de sessão **JWT HS256** |
| **Comercial** | `GET /api/plans` · `POST /api/checkout` · `/webhooks/stripe` | Planos, criação de pedido (Stripe/sandbox) e webhook assinado HMAC-SHA256 |
| **Conta & Alertas** | `GET /api/account/entitlements` · `POST/GET/DELETE /api/alerts` | Acessos desbloqueados, chave de API e monitoramento de mudança de tendência |
| **Operação (Admin)** | `GET /api/metrics` · `GET /api/leads` · `POST /api/alerts/evaluate` | Telemetria, leads e disparo de alertas (protegidos por `X-Admin-Key` quando configurada) |

---

## Como executar

### Opção 1 — Docker Compose (recomendado: frontend + backend integrados)

```powershell
# Desenvolvimento / demonstração local (SQLite persistente em volume Docker)
docker compose up --build

# Produção (com PostgreSQL 16)
docker compose -f docker-compose.prod.yml up --build
```

- **Aplicação web:** `http://localhost:8080` *(Nginx faz proxy automático de `/api/` para o backend)*
- **API Swagger:** `http://localhost:8000/docs`

### Opção 2 — Execução local passo a passo (sem Docker)

#### 1. Atualizar os dados oficiais do IBGE (DuckDB + Parquet)

```powershell
pip install -r pipeline/requirements.txt
python -m pipeline.run_pipeline

# Para reprocessar offline usando o cache bruto local:
python -m pipeline.run_pipeline --skip-download
```

#### 2. Iniciar o backend FastAPI

```powershell
pip install -r backend/requirements.txt
uvicorn backend.main:app --reload --port 8000
```

#### 3. Iniciar o frontend React

```powershell
npm install
# Opcional: crie .env.local com VITE_API_BASE_URL=http://localhost:8000 para conectar ao backend
npm run dev
```

---

## Variáveis de ambiente

Copie [.env.example](.env.example) para `.env` (ou `.env.local` no frontend) conforme o ambiente:

| Variável | Padrão | Descrição |
|---|---|---|
| `VITE_API_BASE_URL` | *(vazio)* | URL do backend (`http://localhost:8000`) ou `same-origin` atrás do Nginx/Docker |
| `VITE_LEADS_WEBHOOK_URL` | *(vazio)* | Webhook opcional para envio de leads quando rodando sem backend FastAPI |
| `LLM_PROVIDER` | `deterministic` | `deterministic` (custo zero), `openai` ou `gemini` |
| `LLM_MODEL` | `gpt-4o-mini` | Modelo usado quando `LLM_PROVIDER` for `openai` ou `gemini` |
| `OPENAI_API_KEY` / `GEMINI_API_KEY` | *(vazio)* | Chave da API externa do provedor escolhido |
| `DAILY_TOKEN_BUDGET` | `250000` | Limite diário de tokens consumidos pelo backend |
| `MAX_CORRECTION_ATTEMPTS` | `3` | Máximo de tentativas do loop de autocorreção antes de bloquear publicação |
| `STRIPE_SECRET_KEY` / `STRIPE_WEBHOOK_SECRET` | *(vazio)* | Ativa Stripe Checkout real e validação HMAC em `/api/webhooks/stripe` |
| `JWT_SECRET` | *(dev)* | Segredo HS256 para assinatura de tokens Magic Link e sessões |
| `ADMIN_API_KEY` | *(vazio)* | Quando definida, exige header `X-Admin-Key` em rotas operacionais/admin |
| `ALERTS_WEBHOOK_URL` | *(vazio)* | Webhook opcional para despacho automático dos alertas disparados |
| `DATABASE_URL` | *(vazio = SQLite)* | String `postgresql://...` para operar com PostgreSQL em produção |
| `RATE_LIMIT_PER_MINUTE` / `EXPENSIVE_RATE_LIMIT_PER_MINUTE` | `120` / `20` | Limites de requisições por minuto por IP |

---

## Testes, CI/CD e automação mensal

O projeto conta com **30 testes automatizados** cobrindo pipeline SQL, backend, segurança, PDF, verificador e frontend:

```powershell
# Testes Python (16 testes: pipeline DuckDB/Parquet, backend FastAPI, segurança, PDF e observabilidade)
pytest -v

# Testes Frontend (14 testes: 120 relatórios auditados, exportação CSV/JSON, freemium e rotas)
npm test

# Lint (Oxlint) e build de produção (TypeScript + Vite)
npm run lint
npm run build
```

- **CI contínuo ([.github/workflows/ci.yml](.github/workflows/ci.yml)):** a cada `push` ou `pull_request` na `main`, executa `pytest -v`, `npm test`, `npm run lint`, `npm run build` e valida o build das imagens `Dockerfile.backend` e `Dockerfile.frontend`.
- **Atualização mensal ([.github/workflows/refresh-data.yml](.github/workflows/refresh-data.yml)):** todo dia 5 às 06h UTC (ou sob demanda), executa o pipeline IBGE/DuckDB, roda `pytest` e abre automaticamente um Pull Request caso haja alterações nos dados oficiais.

---

## Governança, LGPD e limitações metodológicas

- **Privacidade (LGPD):** a plataforma processa exclusivamente **dados agregados por município e CNAE 2.0**, sem armazenar ou publicar nomes de sócios ou dados pessoais de trabalhadores.
- **Sigilo estatístico:** qualquer combinação município × CNAE com menos de **5 unidades locais** tem seus valores e séries suprimidos diretamente na camada SQL.
- **Defasagem e cobertura formal:** as séries anuais do **CEMPRE/IBGE** e do **PIB Municipal** possuem defasagem oficial de divulgação e retratam apenas organizações formais com CNPJ/vínculos assalariados — a economia informal e MEIs sem empregados não são cobertos integralmente. Além disso, **CNPJ ativo não equivale necessariamente a empresa em plena operação**.
- **Aviso de responsabilidade:** todos os relatórios têm caráter estritamente **informativo e analítico** e não constituem consultoria jurídica, contábil ou recomendação de investimento.
