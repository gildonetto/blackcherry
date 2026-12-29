# Notas técnicas

Sistema interno de estoque e vendas da Black Cherry Fitwear — app web instalável
(PWA) para computador e celular. Dados e fotos no Supabase.

**Stack:** React + TypeScript (Vite) · Supabase (Postgres + RLS + Storage) · zod · Vitest + PGlite

## Comandos

| Comando                                                       | O que faz                                                                                 |
| ------------------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| `npm run dev`                                                 | Abre em http://localhost:5173 (recarrega ao salvar)                                       |
| `npm run demo`                                                | App com dados inventados, na memória, em http://localhost:5180                            |
| `npm test`                                                    | Testes (regras, banco com RLS em PGlite)                                                  |
| `npm run test:telas`                                          | Visita as telas e testa os fluxos no Chrome; `-- --out pasta` fotografa                   |
| `npm run typecheck` · `lint`                                  | Verificação de tipos e padrões de código                                                  |
| `npm run build`                                               | Gera o site em `dist/`                                                                    |
| `npm run deploy`                                              | Build + publica no Cloudflare Pages (pede login na 1ª vez)                                |
| `npm run capture -- --out pasta`                              | Fotos das telas no Chrome; `--fotos` testa o processamento                                |
| `npx supabase db push --remote`                               | Aplica migrações novas no Supabase                                                        |
| `npx supabase functions deploy criar-usuaria --no-verify-jwt` | Publica a função que cria logins (usa a chave secreta só no servidor)                     |
| `npm run importar`                                            | Simula a importação do SQLite antigo (`-- --gravar` grava)                                |
| `npm run restaurar -- backup.json`                            | Transforma o backup baixado em `.sql` para um projeto Supabase vazio (não acessa a nuvem) |

Chaves em `.env.local` (modelo em `.env.example`), **só a chave pública**.
Vitrine de componentes: `#/design`.

## Estrutura

```
src/
  renderer/          app React (raiz do Vite)
    public/          manifest, ícones, _headers do Cloudflare
    src/lib/         supabase, api (dados), photos (preparar + Storage), auth
    src/pages/       telas · src/components/ peças de interface · styles/
  shared/            tipos, regras puras, validação, conversão banco ↔ telas
supabase/migrations/ esquema, RLS, funções e Storage (nunca editar as já aplicadas)
tests/               Vitest; tests/pg roda as migrações reais num Postgres embutido
scripts/             test.mjs (atalho do Vitest) e capture.mjs (Chrome sem janela)
  demo/              Supabase de mentira em cima das migrações reais: demonstração e teste de telas
```

## Regras do domínio

- Dinheiro sempre em **centavos inteiros**.
- Estoque só muda por funções do banco (`save_product`, `register_sale`, `adjust_stock`…),
  que registram a movimentação em `stock_movements`, com trava contra vendas simultâneas.
- Papéis: **dona** (tudo) e **vendedora** (sem custo, lucro, margem, financeiro). Garantido no banco (RLS).
- Vendas guardam cópia fixa de nome, SKU, preço e custo da época.
- Financeiro e relatórios: datas no fuso America/Sao_Paulo; venda cancelada não conta; troca e
  devolução contam no dia em que acontecem; compra de mercadoria fica fora do lucro. Nos
  relatórios, o desconto é repartido entre as peças sem sobrar centavo (a soma bate com o Financeiro).
- Exportação (CSV/Excel): todo texto que começa com `= + - @`, tab ou quebra de linha ganha um
  apóstrofo (proteção contra fórmula). O Excel usa o **SheetJS oficial** instalado de
  `https://cdn.sheetjs.com/xlsx-<versão>/xlsx-<versão>.tgz` — não trocar pelo pacote `xlsx` do
  npm, que é antigo e tem falhas conhecidas. PDF = página para imprimir (`/imprimir/...`).
- Clientes (LGPD): sem CPF; venda com cliente é opcional; nome + WhatsApp obrigatórios (um
  número por cliente). "Apagar cliente" **anonimiza**: some o dado pessoal, as vendas ficam.
  Vendedora busca com 3+ letras (até 8 resultados), vê o WhatsApp mascarado e pode cadastrar;
  painel, ficha, edição e relatório são só da dona. Mensagens de WhatsApp só para quem aceita
  novidades. Curva ABC: A enquanto o acumulado _antes_ da cliente for < 80%, B < 95%, depois C.
  Aniversário em 29/02 aparece em 28/02 nos anos não bissextos.
- Backup automático: Configurações → "Ligar" gera um script (`src/shared/driveScript.ts`) para colar
  em script.google.com. Todo dia ele chama `auto_backup_data` com uma chave própria (o banco guarda
  só o hash), salva o JSON no Drive e confirma com `auto_backup_saved`. Ficam os 90 mais recentes.
  O arquivo é o mesmo do backup manual e restaura do mesmo jeito.
- Backup: Configurações → "Baixar backup" (só a dona) gera um JSON com todas as tabelas
  (`export_backup`); fotos e senhas não entram. Para restaurar: projeto Supabase com as migrações
  aplicadas e sem peças nem vendas → `npm run restaurar -- backup.json` → colar o `.sql` no SQL
  Editor. A ida e volta é testada em `tests/pg/backup.test.ts`. Tabela nova precisa entrar em
  `TABLES` (`scripts/restaurar.mjs`); o teste avisa se faltar.
