# Mercado Local

MVP do catálogo de relatórios econômicos locais por município e setor, com verificação numérica automática, comparador de mercados e pré-visualização em marca branca para contadores.

## Executar

```powershell
npm install
npm run dev
```

## Validação e Produção

```powershell
npm test
npm run lint
npm run build
npm run preview
```

## Configuração opcional de captura de leads

Por padrão, as solicitações registradas no modal são salvas no `localStorage` do navegador para demonstração. Para enviá-las a um endpoint externo (webhook, Formspree, API própria), defina em `.env.local`:

```env
VITE_LEADS_WEBHOOK_URL=https://seu-endpoint.exemplo/leads
```

## Importante

O protótipo usa dados sintéticos de demonstração, claramente identificados na interface.
Os números não devem ser usados para decisões reais. A integração com RAIS, Novo CAGED,
CNPJ aberto e IBGE (Fase 2) deve ser adicionada com políticas de ingestão, atribuição e
supressão de células menores que 5 estabelecimentos antes da publicação comercial.
