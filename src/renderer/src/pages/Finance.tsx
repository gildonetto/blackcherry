import { Link } from 'react-router'
import { formatBRL, formatInt, formatPercent } from '@shared/money'
import { plural } from '@shared/format'
import { SHORT_PAYMENT } from '@shared/sale'
import { lossReason, margin, netPieces, type FinanceSummary } from '@shared/dashboard'
import type { Period } from '@shared/history'
import { LoadError, Loading } from '../components/LoadStates'
import { Page, PageHeader } from '../components/Page'
import { Stat } from '../components/Stat'
import { PeriodPicker } from '../components/PeriodPicker'
import { CashBox, Statement } from '../components/finance/Statement'
import { ExpensesSection } from '../components/finance/ExpensesSection'
import { api } from '../lib/api'
import { useLoad } from '../lib/useLoad'
import { usePeriod } from '../lib/usePeriod'

const PERIOD_OPTIONS: Period[] = ['mes', 'mesPassado', '30dias', '7dias', 'hoje']

function ByMethod({ s }: { s: FinanceSummary }): React.JSX.Element | null {
  if (s.byMethod.length === 0) return null
  return (
    <section className="fin-card" aria-labelledby="bm-title">
      <h2 id="bm-title" className="fin-card__title">
        Por forma de pagamento
      </h2>
      <div className="table-scroll">
        <table className="table fin-table">
          <thead>
            <tr>
              <th>Forma</th>
              <th className="r">Vendas</th>
              <th className="r">Recebido</th>
              <th className="r">Taxa</th>
            </tr>
          </thead>
          <tbody>
            {s.byMethod.map((m) => (
              <tr key={m.method}>
                <td>
                  {SHORT_PAYMENT[m.method]}
                  {m.refundCents > 0 && (
                    <span className="fin-table__sub">devolvido {formatBRL(m.refundCents)}</span>
                  )}
                </td>
                <td className="r">{m.salesCount}</td>
                <td className="r">{formatBRL(m.receivedCents)}</td>
                <td className="r">
                  {formatBRL(m.feeCents)}
                  {m.feeCents > 0 && (
                    <span className="fin-table__sub">
                      {formatPercent(margin(m.feeCents, m.receivedCents))}
                    </span>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  )
}

function ByCategory({ s }: { s: FinanceSummary }): React.JSX.Element | null {
  if (s.byCategory.length === 0) return null
  return (
    <section className="fin-card" aria-labelledby="bc-title">
      <h2 id="bc-title" className="fin-card__title">
        Por categoria de peça
      </h2>
      <div className="table-scroll">
        <table className="table fin-table">
          <thead>
            <tr>
              <th>Categoria</th>
              <th className="r">Peças</th>
              <th className="r">Faturamento</th>
              <th className="r">Lucro bruto</th>
            </tr>
          </thead>
          <tbody>
            {s.byCategory.map((c) => (
              <tr key={c.categoryId ?? 'sem'}>
                <td>{c.name}</td>
                <td className="r">{c.pieces}</td>
                <td className="r">{formatBRL(c.revenueCents)}</td>
                <td className="r">
                  {formatBRL(c.revenueCents - c.costCents)}
                  <span className="fin-table__sub">
                    {formatPercent(margin(c.revenueCents - c.costCents, c.revenueCents))}
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="fin-card__note">
        Já descontadas as peças que voltaram. Pode diferir do total em centavos.
      </p>
    </section>
  )
}

function TopProducts({ s }: { s: FinanceSummary }): React.JSX.Element | null {
  if (s.topProducts.length === 0) return null
  return (
    <section className="fin-card" aria-labelledby="tp-title">
      <h2 id="tp-title" className="fin-card__title">
        Mais vendidas no período
      </h2>
      <ol className="rank">
        {s.topProducts.map((p, i) => (
          <li key={p.productId ?? p.name}>
            <span className="rank__pos num">{i + 1}</span>
            <span className="rank__name">
              {p.productId ? <Link to={`/pecas/${p.productId}`}>{p.name}</Link> : p.name}
            </span>
            <span className="rank__val num">
              {plural(p.pieces, 'peça', 'peças')}
              <small>{formatBRL(p.revenueCents)}</small>
            </span>
          </li>
        ))}
      </ol>
    </section>
  )
}

/** Financeiro (só a dona): resultado do período, lucro × caixa, detalhes e despesas. */
export function FinancePage(): React.JSX.Element {
  const [period, setPeriod] = usePeriod('mes')
  const sum = useLoad(() => api.finance.summary(period.from, period.to), [period.from, period.to])
  const s = sum.data

  return (
    <Page>
      <PageHeader
        title="Financeiro"
        subtitle="Só você vê. Vendas, custos, despesas e lucro do período."
      />
      <PeriodPicker value={period} onChange={setPeriod} options={PERIOD_OPTIONS} custom />

      {sum.error && (
        <LoadError
          title="Não foi possível carregar o financeiro"
          message={sum.error}
          onRetry={sum.reload}
        />
      )}
      {!s && !sum.error && <Loading />}
      {s && (
        <div className="fin" aria-busy={sum.status === 'loading'}>
          <div className="stats">
            <Stat
              label="Faturamento"
              value={formatBRL(s.netRevenueCents)}
              hint={plural(s.salesCount, 'venda', 'vendas')}
            />
            <Stat
              label="Lucro"
              value={formatBRL(s.netProfitCents)}
              negative={s.netProfitCents < 0}
              hint={
                lossReason(s)?.replace(' do mês', ' do período') ??
                `margem ${formatPercent(margin(s.netProfitCents, s.netRevenueCents))}`
              }
            />
            <Stat
              label="Peças vendidas"
              value={formatInt(netPieces(s))}
              hint={s.piecesReturned > 0 ? `${s.piecesReturned} voltaram` : undefined}
            />
            <Stat
              label="Ticket médio"
              value={s.salesCount > 0 ? formatBRL(Math.round(s.receivedCents / s.salesCount)) : '—'}
              hint="por venda"
            />
          </div>
          <div className="fin-grid">
            <Statement s={s} />
            <CashBox s={s} />
          </div>
          <div className="fin-grid">
            <ByMethod s={s} />
            <ByCategory s={s} />
          </div>
          <TopProducts s={s} />
        </div>
      )}
      <ExpensesSection from={period.from} to={period.to} onChange={sum.reload} />
    </Page>
  )
}
