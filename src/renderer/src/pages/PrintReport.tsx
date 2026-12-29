import { useEffect, useState } from 'react'
import { Link, useParams, useSearchParams } from 'react-router'
import { formatBRL, formatInt, formatPercent } from '@shared/money'
import { formatDate, formatDateTime, plural, todaySP } from '@shared/format'
import { SHORT_PAYMENT } from '@shared/sale'
import { margin, netPieces, type FinanceSummary } from '@shared/dashboard'
import type { Expense } from '@shared/finance'
import { fileBase } from '@shared/export'
import {
  cashLines,
  groupStock,
  resultLines,
  type FinanceLine,
  type StockRow
} from '@shared/reports'
import { Button } from '../components/Button'
import { Icon } from '../components/Icon'
import { PartError } from '../components/LoadStates'
import { Lockup } from '../components/Logo'
import { api } from '../lib/api'
import { useProfile } from '../lib/auth'
import { useLoad } from '../lib/useLoad'

export type PrintDoc = 'financeiro' | 'estoque' | 'contagem'

const TITLES: Record<PrintDoc, string> = {
  financeiro: 'Financeiro do período',
  estoque: 'Estoque atual',
  contagem: 'Lista de contagem'
}

const ISO = /^\d{4}-\d{2}-\d{2}$/

/** Cabeçalho de toda folha impressa: marca, título, período e quem emitiu. */
function DocHeader({ title, sub }: { title: string; sub: string }): React.JSX.Element {
  const profile = useProfile()
  const [now] = useState(() => new Date().toISOString())
  return (
    <header className="doc__head">
      <Lockup size={34} />
      <div className="doc__title">
        <h1>{title}</h1>
        <p>{sub}</p>
      </div>
      <p className="doc__meta">
        Emitido em {formatDateTime(now)}
        <br />
        por {profile.name}
      </p>
    </header>
  )
}

// ─── Financeiro ──────────────────────────────────────────────────────────────

function Lines({ lines }: { lines: FinanceLine[] }): React.JSX.Element {
  return (
    <table className="doc-table doc-lines">
      <tbody>
        {lines.map((l) => (
          <tr key={l.label} className={l.total ? 'is-total' : undefined}>
            <th scope="row">{l.label}</th>
            <td className={`r${l.cents < 0 && l.total ? ' is-neg' : ''}`}>
              {l.cents < 0 ? `− ${formatBRL(-l.cents)}` : formatBRL(l.cents)}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}

function FinanceDoc({
  s,
  expenses
}: {
  s: FinanceSummary
  expenses: Expense[]
}): React.JSX.Element {
  const expenseTotal = expenses.reduce((a, e) => a + e.amountCents, 0)
  return (
    <>
      <div className="doc-kpis">
        <div>
          <span>Faturamento</span>
          <strong>{formatBRL(s.netRevenueCents)}</strong>
          <small>{plural(s.salesCount, 'venda', 'vendas')}</small>
        </div>
        <div>
          <span>Lucro do período</span>
          <strong className={s.netProfitCents < 0 ? 'is-neg' : undefined}>
            {formatBRL(s.netProfitCents)}
          </strong>
          <small>margem {formatPercent(margin(s.netProfitCents, s.netRevenueCents))}</small>
        </div>
        <div>
          <span>Peças vendidas</span>
          <strong>{formatInt(netPieces(s))}</strong>
          <small>{s.piecesReturned > 0 ? `${s.piecesReturned} voltaram` : ' '}</small>
        </div>
        <div>
          <span>Ticket médio</span>
          <strong>
            {s.salesCount > 0 ? formatBRL(Math.round(s.receivedCents / s.salesCount)) : '—'}
          </strong>
          <small>por venda</small>
        </div>
      </div>

      <div className="doc-cols">
        <section className="doc-sec">
          <h2>Resultado do período</h2>
          <Lines lines={resultLines(s)} />
        </section>
        <section className="doc-sec">
          <h2>Lucro × dinheiro em caixa</h2>
          <Lines lines={cashLines(s)} />
          <p className="doc-note">
            Compra de mercadoria não é despesa: o custo da peça só entra no lucro quando ela é
            vendida. Mas é dinheiro que saiu, por isso aparece aqui. Estimativa: despesas pagas na
            data lançada e compras pagas na entrada da mercadoria.
          </p>
        </section>
      </div>

      {s.byMethod.length > 0 && (
        <section className="doc-sec">
          <h2>Por forma de pagamento</h2>
          <table className="doc-table">
            <thead>
              <tr>
                <th>Forma</th>
                <th className="r">Vendas</th>
                <th className="r">Recebido</th>
                <th className="r">Devolvido</th>
                <th className="r">Taxa</th>
              </tr>
            </thead>
            <tbody>
              {s.byMethod.map((m) => (
                <tr key={m.method}>
                  <td>{SHORT_PAYMENT[m.method]}</td>
                  <td className="r">{m.salesCount}</td>
                  <td className="r">{formatBRL(m.receivedCents)}</td>
                  <td className="r">{formatBRL(m.refundCents)}</td>
                  <td className="r">{formatBRL(m.feeCents)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}

      {s.byCategory.length > 0 && (
        <section className="doc-sec">
          <h2>Por categoria de peça</h2>
          <table className="doc-table">
            <thead>
              <tr>
                <th>Categoria</th>
                <th className="r">Peças</th>
                <th className="r">Faturamento</th>
                <th className="r">Lucro bruto</th>
                <th className="r">Margem</th>
              </tr>
            </thead>
            <tbody>
              {s.byCategory.map((c) => (
                <tr key={c.categoryId ?? 'sem'}>
                  <td>{c.name}</td>
                  <td className="r">{c.pieces}</td>
                  <td className="r">{formatBRL(c.revenueCents)}</td>
                  <td className="r">{formatBRL(c.revenueCents - c.costCents)}</td>
                  <td className="r">
                    {formatPercent(margin(c.revenueCents - c.costCents, c.revenueCents))}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}

      {s.topProducts.length > 0 && (
        <section className="doc-sec">
          <h2>Mais vendidas no período</h2>
          <table className="doc-table">
            <thead>
              <tr>
                <th className="r">#</th>
                <th>Peça</th>
                <th className="r">Peças</th>
                <th className="r">Faturamento</th>
              </tr>
            </thead>
            <tbody>
              {s.topProducts.map((p, i) => (
                <tr key={p.productId ?? p.name}>
                  <td className="r">{i + 1}</td>
                  <td>{p.name}</td>
                  <td className="r">{p.pieces}</td>
                  <td className="r">{formatBRL(p.revenueCents)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}

      <section className="doc-sec">
        <h2>Despesas</h2>
        {expenses.length === 0 ? (
          <p className="doc-note">Nenhuma despesa lançada no período.</p>
        ) : (
          <table className="doc-table">
            <thead>
              <tr>
                <th>Data</th>
                <th>Descrição</th>
                <th>Categoria</th>
                <th className="r">Valor</th>
              </tr>
            </thead>
            <tbody>
              {expenses.map((e) => (
                <tr key={e.id}>
                  <td>{formatDate(e.spentOn)}</td>
                  <td>{e.description}</td>
                  <td>{e.category}</td>
                  <td className="r">{formatBRL(e.amountCents)}</td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr>
                <th colSpan={3}>Total</th>
                <td className="r">{formatBRL(expenseTotal)}</td>
              </tr>
            </tfoot>
          </table>
        )}
      </section>
    </>
  )
}

// ─── Estoque e lista de contagem ─────────────────────────────────────────────

function StockDoc({ rows }: { rows: StockRow[] }): React.JSX.Element {
  const g = groupStock(rows)
  return (
    <>
      <div className="doc-kpis">
        <div>
          <span>Peças em estoque</span>
          <strong>{formatInt(g.pieces)}</strong>
          <small>{plural(g.groups.length, 'modelo', 'modelos')}</small>
        </div>
        <div>
          <span>Valor investido (a custo)</span>
          <strong>{formatBRL(g.costCents)}</strong>
          <small>o que as peças custaram</small>
        </div>
        <div>
          <span>Valor de venda</span>
          <strong>{formatBRL(g.valueCents)}</strong>
          <small>a preço de etiqueta</small>
        </div>
        <div>
          <span>Lucro potencial</span>
          <strong>{formatBRL(g.valueCents - g.costCents)}</strong>
          <small>margem {formatPercent(margin(g.valueCents - g.costCents, g.valueCents))}</small>
        </div>
      </div>
      {g.withoutCost > 0 && (
        <p className="doc-note doc-note--warn">
          {plural(g.withoutCost, 'combinação com estoque está', 'combinações com estoque estão')}{' '}
          sem custo cadastrado: o valor investido fica menor e o lucro potencial, maior.
        </p>
      )}
      <table className="doc-table doc-stock">
        <thead>
          <tr>
            <th>Cor</th>
            <th>Tamanho</th>
            <th>Código de barras</th>
            <th className="r">Qtd</th>
            <th className="r">Custo</th>
            <th className="r">Preço</th>
            <th className="r">Valor a custo</th>
            <th className="r">Valor de venda</th>
          </tr>
        </thead>
        {g.groups.map((p) => (
          <tbody key={p.sku}>
            <tr className="doc-group">
              <th colSpan={3} scope="rowgroup">
                {p.name} <span>· {p.sku}</span>
                {p.category && <span> · {p.category}</span>}
              </th>
              <td className="r">{p.pieces}</td>
              <td colSpan={2} />
              <td className="r">{formatBRL(p.costCents)}</td>
              <td className="r">{formatBRL(p.valueCents)}</td>
            </tr>
            {p.rows.map((r) => (
              <tr key={r.sku} className={r.quantity === 0 ? 'is-zero' : undefined}>
                <td>{r.color}</td>
                <td>{r.size}</td>
                <td className="mono">{r.barcode}</td>
                <td className="r">{r.quantity}</td>
                <td className="r">
                  {r.unitCostCents === null ? 'sem custo' : formatBRL(r.unitCostCents)}
                </td>
                <td className="r">{formatBRL(r.priceCents)}</td>
                <td className="r">{formatBRL(r.quantity * (r.unitCostCents ?? 0))}</td>
                <td className="r">{formatBRL(r.quantity * r.priceCents)}</td>
              </tr>
            ))}
          </tbody>
        ))}
        <tfoot>
          <tr>
            <th colSpan={3}>Total</th>
            <td className="r">{formatInt(g.pieces)}</td>
            <td colSpan={2} />
            <td className="r">{formatBRL(g.costCents)}</td>
            <td className="r">{formatBRL(g.valueCents)}</td>
          </tr>
        </tfoot>
      </table>
    </>
  )
}

function CountDoc({
  rows,
  showSystem
}: {
  rows: StockRow[]
  showSystem: boolean
}): React.JSX.Element {
  const g = groupStock(rows)
  return (
    <>
      <p className="doc-note">
        Conte cada cor e tamanho e anote em <strong>Contei</strong>. Depois, para cada diferença,
        lance no app em <strong>Movimentações → Contagem</strong>.
        {!showSystem &&
          ' A quantidade do sistema foi escondida para a contagem não ser influenciada.'}
      </p>
      <table className="doc-table doc-count">
        <thead>
          <tr>
            <th>Cor</th>
            <th>Tamanho</th>
            <th>Código de barras</th>
            {showSystem && <th className="r">Sistema</th>}
            <th className="c">Contei</th>
            {showSystem && <th className="c">Diferença</th>}
          </tr>
        </thead>
        {g.groups.map((p) => (
          <tbody key={p.sku}>
            <tr className="doc-group">
              <th colSpan={showSystem ? 6 : 4} scope="rowgroup">
                {p.name} <span>· {p.sku}</span>
              </th>
            </tr>
            {p.rows.map((r) => (
              <tr key={r.sku}>
                <td>{r.color}</td>
                <td>{r.size}</td>
                <td className="mono">{r.barcode}</td>
                {showSystem && <td className="r">{r.quantity}</td>}
                <td className="c">
                  <span className="box" />
                </td>
                {showSystem && (
                  <td className="c">
                    <span className="box" />
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        ))}
      </table>
      <div className="doc-sign">
        <span>Contado por: ______________________________</span>
        <span>Data: ____/____/________</span>
        <span>Conferido por: ______________________________</span>
      </div>
    </>
  )
}

// ─── Página ──────────────────────────────────────────────────────────────────

/**
 * Versão para imprimir (ou "Salvar como PDF") dos relatórios. Fica fora do menu do
 * app: na tela mostra uma barra com Voltar e Imprimir; no papel, só o documento.
 */
export function PrintReportPage(): React.JSX.Element {
  const { doc: param } = useParams()
  const [params] = useSearchParams()
  const doc: PrintDoc = param === 'estoque' || param === 'contagem' ? param : 'financeiro'
  const today = todaySP()
  const de = params.get('de') ?? ''
  const ate = params.get('ate') ?? ''
  const valid = ISO.test(de) && ISO.test(ate) && de <= ate
  const from = valid ? de : `${today.slice(0, 8)}01`
  const to = valid ? ate : today
  const [showSystem, setShowSystem] = useState(true)

  const data = useLoad(async () => {
    if (doc === 'financeiro') {
      const [s, expenses] = await Promise.all([
        api.finance.summary(from, to),
        api.expenses.list(from, to)
      ])
      return { kind: 'financeiro' as const, s, expenses }
    }
    return { kind: 'estoque' as const, rows: await api.reports.stock() }
  }, [doc, from, to])

  // O nome do PDF salvo vem do título da página.
  const file = doc === 'financeiro' ? fileBase('financeiro', from, to) : fileBase(doc, today, today)
  useEffect(() => {
    const old = document.title
    document.title = file
    return () => {
      document.title = old
    }
  }, [file])

  const sub =
    doc === 'financeiro'
      ? `Período: ${from === to ? formatDate(from) : `${formatDate(from)} a ${formatDate(to)}`}`
      : `Posição de ${formatDate(today)}`

  return (
    <div className="print-page">
      <div className="print-bar">
        <Link to={`/relatorios?${params.toString()}`} className="btn btn--ghost">
          <Icon name="arrowRight" size={18} className="flip" /> Voltar
        </Link>
        <div className="print-bar__text">
          <strong>{TITLES[doc]}</strong>
          <span>
            Clique em <b>Imprimir ou salvar PDF</b>. Para o PDF, escolha <b>Salvar como PDF</b> no
            destino.
          </span>
        </div>
        {doc === 'contagem' && (
          <label className="print-bar__check">
            <input
              type="checkbox"
              checked={showSystem}
              onChange={(e) => setShowSystem(e.target.checked)}
            />
            Mostrar a quantidade do sistema
          </label>
        )}
        <Button
          variant="primary"
          icon="download"
          disabled={!data.data}
          onClick={() => window.print()}
        >
          Imprimir ou salvar PDF
        </Button>
      </div>

      <article className="doc" aria-busy={data.status === 'loading'}>
        <DocHeader title={TITLES[doc]} sub={sub} />
        {data.error && <PartError message={data.error} onRetry={data.reload} />}
        {data.status === 'loading' && !data.data && <p className="doc-note">Carregando…</p>}
        {data.data?.kind === 'financeiro' && (
          <FinanceDoc s={data.data.s} expenses={data.data.expenses} />
        )}
        {data.data?.kind === 'estoque' &&
          (data.data.rows.length === 0 ? (
            <p className="doc-note">Nenhuma peça cadastrada.</p>
          ) : doc === 'contagem' ? (
            <CountDoc rows={data.data.rows} showSystem={showSystem} />
          ) : (
            <StockDoc rows={data.data.rows} />
          ))}
      </article>
    </div>
  )
}
