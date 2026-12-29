import { Link, useNavigate } from 'react-router'
import { formatBRL } from '@shared/money'
import { formatDate, plural } from '@shared/format'
import { itemsLabel, saleWhen, type Period, type SaleView } from '@shared/history'
import { paymentLabel } from '@shared/sale'
import { Button } from '../components/Button'
import { LoadError, Loading } from '../components/LoadStates'
import { EmptyState, Page, PageHeader } from '../components/Page'
import { Stat } from '../components/Stat'
import { PeriodPicker } from '../components/PeriodPicker'
import { usePeriod } from '../lib/usePeriod'
import { api } from '../lib/api'
import { useIsOwner } from '../lib/auth'
import { useLoad } from '../lib/useLoad'

const OWNER_PERIODS: Period[] = ['hoje', 'ontem', '7dias', '30dias', 'mes', 'mesPassado']
const SELLER_PERIODS: Period[] = ['hoje', 'ontem', '7dias', '30dias']

/** Selos da venda: cancelada, troca, devolução. */
export function SaleTags({ sale }: { sale: SaleView }): React.JSX.Element | null {
  const tags: [string, string][] = []
  if (sale.status === 'cancelada') tags.push(['cancelada', 'Cancelada'])
  if (sale.fromExchange) tags.push(['troca', `Da troca nº ${sale.fromExchange.number}`])
  const kinds = new Set(sale.returns.map((r) => r.kind))
  if (kinds.has('troca')) tags.push(['troca', 'Teve troca'])
  if (kinds.has('devolucao')) tags.push(['devolucao', 'Teve devolução'])
  if (tags.length === 0) return null
  return (
    <span className="sale-tags">
      {tags.map(([k, label]) => (
        <span key={label} className={`tag tag--${k}`}>
          {label}
        </span>
      ))}
    </span>
  )
}

/**
 * Histórico de vendas. Dona: todas, com descontos por vendedora e taxas.
 * Vendedora: só as dela, até 30 dias (garantido no banco).
 */
export function SalesPage(): React.JSX.Element {
  const isOwner = useIsOwner()
  const navigate = useNavigate()
  const [period, setPeriod] = usePeriod('hoje')
  const sales = useLoad(() => api.sales.list(period.from, period.to), [period.from, period.to])
  const totals = useLoad(() => api.sales.totals(period.from, period.to), [period.from, period.to])
  const t = totals.data
  const range =
    period.from === period.to
      ? formatDate(period.from)
      : `${formatDate(period.from)} a ${formatDate(period.to)}`

  return (
    <Page>
      <PageHeader
        title="Vendas"
        subtitle={isOwner ? 'Todas as vendas da loja.' : 'Suas vendas dos últimos 30 dias.'}
        actions={
          <>
            <Button icon="swap" onClick={() => navigate('/troca')}>
              Troca ou devolução
            </Button>
            <Button variant="primary" icon="sale" onClick={() => navigate('/vender')}>
              Registrar venda
            </Button>
          </>
        }
      />

      <PeriodPicker
        value={period}
        onChange={setPeriod}
        options={isOwner ? OWNER_PERIODS : SELLER_PERIODS}
        custom={isOwner}
      />

      <div className="stats" aria-live="polite" aria-busy={totals.status === 'loading'}>
        <Stat
          label={`Vendido · ${range}`}
          value={t ? formatBRL(t.netCents) : '—'}
          hint={
            t && t.refundCents > 0
              ? `já descontados ${formatBRL(t.refundCents)} devolvidos`
              : undefined
          }
        />
        <Stat label="Vendas" value={t ? String(t.count) : '—'} />
        <Stat label="Descontos dados" value={t ? formatBRL(t.discountCents) : '—'} />
        {isOwner && (
          <Stat
            label="Taxas da maquininha"
            value={t?.feeCents != null ? formatBRL(t.feeCents) : '—'}
          />
        )}
      </div>

      {isOwner && t && t.bySeller.length > 0 && (
        <section className="by-seller">
          <h2 className="by-seller__title">Por vendedora</h2>
          <div className="table-scroll">
            <table className="table">
              <thead>
                <tr>
                  <th>Vendedora</th>
                  <th className="num">Vendas</th>
                  <th className="num by-seller__discount">Descontos</th>
                  <th className="num">Vendido</th>
                </tr>
              </thead>
              <tbody>
                {t.bySeller.map((s) => (
                  <tr key={s.sellerId ?? '?'}>
                    <td>{s.sellerName}</td>
                    <td className="num">{s.count}</td>
                    <td className="num by-seller__discount">{formatBRL(s.discountCents)}</td>
                    <td className="num">
                      <strong>{formatBRL(s.netCents)}</strong>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {(sales.error || totals.error) && (
        <LoadError
          title="Não foi possível carregar as vendas"
          message={(sales.error ?? totals.error)!}
          onRetry={() => {
            sales.reload()
            totals.reload()
          }}
        />
      )}
      {!sales.data && !sales.error && <Loading label="Carregando vendas…" />}

      {sales.data && sales.data.length === 0 ? (
        <EmptyState
          title="Nenhuma venda neste período"
          text="Escolha outro período acima ou registre uma venda."
        />
      ) : (
        <ul className="sale-list" aria-busy={sales.status === 'loading'}>
          {sales.data?.map((s) => (
            <li key={s.id}>
              <Link
                to={`/vendas/${s.id}`}
                className={s.status === 'cancelada' ? 'sale-row is-cancelled' : 'sale-row'}
              >
                <span className="sale-row__num">nº {s.number}</span>
                <span className="sale-row__when">{saleWhen(s)}</span>
                <span className="sale-row__items">
                  {itemsLabel(s.items)}
                  <SaleTags sale={s} />
                </span>
                <span className="sale-row__meta">
                  {paymentLabel(s.paymentMethod, s.installments)}
                  {isOwner && s.sellerName && ` · ${s.sellerName}`}
                  {s.discountCents > 0 && (
                    <span className="sale-row__discount">
                      {' '}
                      · desconto {formatBRL(s.discountCents)}
                    </span>
                  )}
                </span>
                <strong className="sale-row__total num">{formatBRL(s.totalCents)}</strong>
              </Link>
            </li>
          ))}
        </ul>
      )}
      {sales.data && sales.data.length >= 500 && (
        <p className="sell-picker__more">
          Mostrando as 500 mais recentes. Escolha um período menor para ver as outras.
        </p>
      )}
      {sales.data && sales.data.length > 0 && (
        <p className="sell-picker__more">
          {plural(sales.data.length, 'venda', 'vendas')} na lista.
        </p>
      )}
    </Page>
  )
}
