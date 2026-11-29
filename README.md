# Mercado Local

Catálogo de relatórios de inteligência econômica local por município e classe CNAE 2.0, com **pipeline real em Python + DuckDB + Parquet** alimentado por dados públicos oficiais do IBGE (SIDRA), sigilo estatístico automático (`< 5` estabelecimentos), verificador numérico/semântico, comparador lado a lado e modo marca branca com exportação em PDF.

## Arquitetura atual (Fases 1 e 2 concluídas)

- **Ingestão oficial (`pipeline/ingest/`):**
  - `ibge.py`: consulta a API oficial do **IBGE SIDRA** — CEMPRE (`t/9528`, série 2022–2024 por classe CNAE 2.0), Estimativas Populacionais (`t/6579`), Censo 2022 (`t/4714`) e PIB Municipal (`t/5938`) — e grava tabelas normalizadas em **Parquet**.
  - `cnpj_rfb.py`: conector preparado para CSVs do **CNPJ Aberto (Receita Federal)** em `pipeline/data/raw/cnpj/`, descartando dados pessoais de sócios (LGPD).
  - `caged_pdet.py`: conector preparado para arquivos `;` do **Novo CAGED (PDET/MTE)** em `pipeline/data/raw/caged/`.
- **Warehouse determinístico (`pipeline/warehouse.py` + `pipeline/sql/build_facts.sql`):**
  - Carrega os Parquets no **DuckDB**, registra metadados de carga, calcula densidade por mil habitantes, variações anuais, salário médio mensal estimado e benchmarks estaduais.
  - Aplica **sigilo estatístico direto na camada SQL** (células com `< 5` unidades locais têm valores e séries anuais suprimidos como `NULL` antes de chegar ao frontend).
- **Frontend e auditoria (`src/`):**
  - Consome `src/data/facts.generated.json` (50 relatórios oficiais na Paraíba: João Pessoa, Campina Grande, Patos, Sousa e Cabaceiras × 10 classes CNAE 2.0).
  - Verificador automático audita cada número e coerência direcional da narrativa contra o JSON de fatos, bloqueando publicação em caso de divergência.

## Executar o pipeline de dados (Python + DuckDB)

```powershell
pip install -r pipeline/requirements.txt
python -m pipeline.run_pipeline
# Para reprocessar offline usando o cache local já baixado:
python -m pipeline.run_pipeline --skip-download
```

## Executar a aplicação web

```powershell
npm install
npm run dev
```

## Testes, Lint e Produção

```powershell
pytest pipeline/tests
npm test
npm run lint
npm run build
npm run preview
```

## Configuração opcional de captura de leads

Por padrão, as solicitações registradas no modal são salvas no `localStorage` do navegador. Para enviá-las a um endpoint externo (webhook, Formspree ou API própria), defina em `.env.local`:

```env
VITE_LEADS_WEBHOOK_URL=https://seu-endpoint.exemplo/leads
```

## Aviso metodológico e legal

Os relatórios utilizam dados agregados públicos oficiais do IBGE (sem nomes de sócios, em conformidade com a LGPD) com supressão de células menores que 5 unidades locais. As bases anuais do CEMPRE e do PIB possuem defasagem oficial de divulgação e não cobrem integralmente a economia informal ou MEIs sem assalariados. O conteúdo tem caráter estritamente informativo e não constitui consultoria de investimento.
