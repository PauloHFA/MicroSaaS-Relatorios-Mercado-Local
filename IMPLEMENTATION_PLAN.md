# Plano de implementação — Mercado Local

## Objetivo

Criar o MVP de um catálogo de relatórios econômicos locais, com uma amostra de dados
por município e setor, página de relatório, verificação numérica automática e fluxo
de solicitação comercial.

## Escopo do MVP

1. Catálogo com busca por cidade e setor.
2. Base piloto com 3 municípios da Paraíba e 10 setores.
3. Cards com estabelecimentos e saldo em 12 meses.
4. Página detalhada com indicadores, narrativa, gráfico de tendência e fontes.
5. Verificador que impede a publicação quando números da narrativa não pertencem aos fatos.
6. Avisos sobre uso informal, MEI, CNPJ ativo e responsabilidade.
7. Modal de solicitação de relatório sob demanda.
8. Exportação por impressão/PDF do navegador.

## Arquitetura alvo

- Frontend React + TypeScript + Vite.
- Dados determinísticos em JSON/TypeScript no MVP.
- Camada futura de ingestão: Parquet/DuckDB.
- Cálculo SQL gera fatos por município/CNAE.
- IA recebe apenas o JSON de fatos e o texto passa por verificação numérica.
- Uma revisão semântica adicional valida coerência das conclusões.
- Cache de relatórios pagos e fila para geração sob demanda.

## Critérios de aceite

- Pesquisa funciona por texto, cidade e setor.
- Nenhum resultado mostra dados pessoais de sócios.
- A narrativa usa somente números presentes no conjunto de fatos.
- O relatório informa data e fontes dos dados.
- Dados do protótipo são identificados como amostra sintética.
- O número de estabelecimentos por mil habitantes é calculado pela população.
- O saldo é calculado por abertura menos baixas.
- O fluxo de solicitação conclui com confirmação.
- Layout responde em desktop e celular.
- Build de produção conclui sem erros.
