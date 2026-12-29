import { useEffect, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import { formatBRL } from '@shared/money'
import { formatDateTime, plural, todaySP } from '@shared/format'
import { SALE_CHANNELS, paymentLabel } from '@shared/sale'
import { saleWhen, type SaleView } from '@shared/history'
import { formatWhatsapp, type CustomerCard } from '@shared/customers'
import { Button } from '../components/Button'
import { TextAreaField } from '../components/Field'
import { Icon } from '../components/Icon'
import { LoadError, Loading } from '../components/LoadStates'
import { Page, PageHeader } from '../components/Page'
import { api } from '../lib/api'
import { useIsOwner, useProfile } from '../lib/auth'
import { useConfirm, useToast } from '../lib/feedback'
import { draftFromSale, hasDraft, saveDraft } from '../lib/saleDraft'
import { useLoad } from '../lib/useLoad'
import { SaleTags } from './Sales'

function Totals({ sale, isOwner }: { sale: SaleView; isOwner: boolean }): React.JSX.Element {
  return (
    <dl className="sale-totals">
      <dt>Peças</dt>
      <dd className="num">{formatBRL(sale.subtotalCents)}</dd>
      {sale.discountCents > 0 && (
        <>
          <dt>Desconto</dt>
          <dd className="num">− {formatBRL(sale.discountCents)}</dd>
        </>
      )}
      {sale.creditCents > 0 && (
        <>
          <dt>Crédito da troca</dt>
          <dd className="num">− {formatBRL(sale.creditCents)}</dd>
        </>
      )}
      <dt className="sale-totals__total">Pago</dt>
      <dd className="sale-totals__total num">{formatBRL(sale.totalCents)}</dd>
      {isOwner && sale.feeCents !== null && sale.feeCents > 0 && (
        <>
          <dt>Taxa da maquininha</dt>
          <dd className="num">{formatBRL(sale.feeCents)}</dd>
        </>
      )}
    </dl>
  )
}

function Returns({ sale }: { sale: SaleView }): React.JSX.Element | null {
  if (sale.returns.length === 0) return null
  const name = (id: string): string => {
    const i = sale.items.find((x) => x.id === id)
    return i ? `${i.productName} (${i.color}, ${i.size})` : 'peça'
  }
  return (
    <section className="sale-block">
      <h2 className="sale-block__title">Trocas e devoluções</h2>
      <ul className="returns">
        {sale.returns.map((r) => (
          <li key={r.id} className="returns__item">
            <div className="returns__head">
              <strong>
                {r.kind === 'troca' ? 'Troca' : 'Devolução'} nº {r.number}
              </strong>
              <span>
                {formatDateTime(r.createdAt)}
                {r.byName && ` · ${r.byName}`}
              </span>
            </div>
            <div>
              Voltou: {r.items.map((i) => `${i.quantity}× ${name(i.saleItemId)}`).join(', ')}
            </div>
            <div className="returns__money">
              Crédito {formatBRL(r.creditCents)}
              {r.refundCents > 0 && ` · devolvido à cliente ${formatBRL(r.refundCents)}`}
              {r.newSaleId && (
                <>
                  {' · '}
                  <Link to={`/vendas/${r.newSaleId}`}>ver a venda nova</Link>
                </>
              )}
            </div>
            {r.reason && <div className="returns__reason">Motivo: {r.reason}</div>}
          </li>
        ))}
      </ul>
    </section>
  )
}

/**
 * Cliente cadastrada: nome e WhatsApp (mascarado para a vendedora, pelo banco).
 * Vendas antigas mostram só o nome digitado; cliente apagada não mostra nada pessoal.
 */
function SaleCustomer({ sale }: { sale: SaleView }): React.JSX.Element {
  const isOwner = useIsOwner()
  const [card, setCard] = useState<CustomerCard | null>(null)
  useEffect(() => {
    if (!sale.customerId) return
    let alive = true
    api.customers
      .forSale(sale.id)
      .then((c) => alive && setCard(c))
      .catch(() => {})
    return () => {
      alive = false
    }
  }, [sale.id, sale.customerId])
  if (card?.anonymized) return <span className="sale-customer__gone">Cliente apagada</span>
  const name = card?.name ?? sale.customerName
  return (
    <span className="sale-customer">
      {isOwner && sale.customerId ? <Link to={`/clientes/${sale.customerId}`}>{name}</Link> : name}
      {card?.whatsapp && <span>{formatWhatsapp(card.whatsapp)}</span>}
    </span>
  )
}

/** Uma venda: peças, valores, trocas; a dona cancela ou corrige. */
export function SaleDetailPage(): React.JSX.Element {
  const { id = '' } = useParams()
  const navigate = useNavigate()
  const isOwner = useIsOwner()
  const profile = useProfile()
  const toast = useToast()
  const confirm = useConfirm()
  const sale = useLoad(() => api.sales.get(id), [id], { keep: false })
  const [cancelling, setCancelling] = useState(false)
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  if (!sale.data) {
    return (
      <Page>
        {sale.error ? (
          <LoadError
            title="Não foi possível abrir a venda"
            message={sale.error}
            onRetry={sale.reload}
          >
            <Button onClick={() => navigate('/vendas')}>Voltar para Vendas</Button>
          </LoadError>
        ) : (
          <Loading />
        )}
      </Page>
    )
  }
  const s = sale.data
  const open = s.status === 'concluida'
  const touched = s.returns.length > 0 || s.fromExchange !== null
  const canReturn = open && s.items.some((i) => i.quantity > i.returned)

  async function cancel(): Promise<void> {
    if (!reason.trim()) {
      setError('Escreva o motivo do cancelamento.')
      return
    }
    const ok = await confirm({
      title: `Cancelar a venda nº ${s.number}?`,
      message: 'As peças voltam para o estoque e a venda sai dos totais. Não dá para desfazer.',
      confirmLabel: 'Cancelar venda',
      cancelLabel: 'Voltar',
      danger: true
    })
    if (!ok) return
    setBusy(true)
    try {
      await api.sales.cancel(s.id, reason.trim())
      toast(`Venda nº ${s.number} cancelada. As peças voltaram ao estoque.`)
      setCancelling(false)
      sale.reload()
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  async function correct(): Promise<void> {
    const ok = await confirm({
      title: `Corrigir a venda nº ${s.number}?`,
      message: (
        <>
          A venda será <strong>cancelada</strong> e as mesmas peças vão para a tela de venda, para
          você ajustar e registrar de novo (com um número novo).
          {hasDraft(profile.id) && ' A venda que estava em andamento nessa tela será substituída.'}
        </>
      ),
      confirmLabel: 'Cancelar e refazer',
      cancelLabel: 'Voltar'
    })
    if (!ok) return
    setBusy(true)
    try {
      await api.sales.cancel(s.id, 'Corrigida: refeita na tela de venda')
      saveDraft(profile.id, draftFromSale(s, todaySP()))
      navigate('/vender')
    } catch (err) {
      setError((err as Error).message)
      setBusy(false)
    }
  }

  return (
    <Page>
      <PageHeader
        title={`Venda nº ${s.number}`}
        subtitle={
          <>
            {saleWhen(s)}
            {s.sellerName && ` · vendida por ${s.sellerName}`} <SaleTags sale={s} />
          </>
        }
        actions={
          <Button variant="ghost" onClick={() => navigate(-1)}>
            Voltar
          </Button>
        }
      />

      {s.fromExchange && (
        <p className="sale-note">
          <Icon name="swap" size={16} /> Venda nova da troca nº {s.fromExchange.number}.{' '}
          <Link to={`/vendas/${s.fromExchange.saleId}`}>Ver a venda original</Link>
        </p>
      )}
      {s.status === 'cancelada' && (
        <p className="sale-note sale-note--bad">
          <Icon name="alert" size={16} /> Cancelada{s.cancelReason && `: ${s.cancelReason}`}
        </p>
      )}

      <div className="sale-detail">
        <section className="sale-block">
          <h2 className="sale-block__title">Peças</h2>
          <table className="table sale-items">
            <thead>
              <tr>
                <th>Peça</th>
                <th className="num">Qtd.</th>
                <th className="num">Preço</th>
                <th className="num">Total</th>
              </tr>
            </thead>
            <tbody>
              {s.items.map((i) => (
                <tr key={i.id}>
                  <td>
                    <strong>{i.productName}</strong>
                    <span className="sale-items__variant">
                      {i.color} · {i.size} · {i.sku}
                    </span>
                    {i.returned > 0 && (
                      <span className="tag tag--troca">
                        {i.returned < i.quantity
                          ? plural(i.returned, 'voltou', 'voltaram')
                          : i.returned === 1
                            ? 'voltou'
                            : 'voltaram'}
                      </span>
                    )}
                  </td>
                  <td className="num">{i.quantity}</td>
                  <td className="num">{formatBRL(i.unitPriceCents)}</td>
                  <td className="num">{formatBRL(i.quantity * i.unitPriceCents)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <Totals sale={s} isOwner={isOwner} />
        </section>

        <aside className="sale-block sale-side">
          <dl className="sale-info">
            <dt>Pagamento</dt>
            <dd>{paymentLabel(s.paymentMethod, s.installments)}</dd>
            <dt>Canal</dt>
            <dd>{SALE_CHANNELS[s.channel]}</dd>
            {(s.customerName || s.customerId) && (
              <>
                <dt>Cliente</dt>
                <dd>
                  <SaleCustomer sale={s} />
                </dd>
              </>
            )}
            {s.notes && (
              <>
                <dt>Observação</dt>
                <dd>{s.notes}</dd>
              </>
            )}
          </dl>

          {open && (
            <div className="sale-actions">
              {canReturn && (
                <Button icon="swap" block onClick={() => navigate(`/troca/${s.number}`)}>
                  {isOwner ? 'Troca ou devolução' : 'Fazer troca'}
                </Button>
              )}
              {isOwner && !touched && (
                <>
                  <Button icon="edit" block onClick={() => void correct()} loading={busy}>
                    Corrigir venda
                  </Button>
                  {!cancelling ? (
                    <Button variant="ghost" icon="trash" block onClick={() => setCancelling(true)}>
                      Cancelar venda
                    </Button>
                  ) : (
                    <div className="sale-cancel">
                      <TextAreaField
                        label="Motivo do cancelamento"
                        value={reason}
                        maxLength={300}
                        rows={2}
                        autoFocus
                        onChange={(e) => {
                          setReason(e.target.value)
                          setError(null)
                        }}
                      />
                      <div className="sale-cancel__buttons">
                        <Button variant="ghost" onClick={() => setCancelling(false)}>
                          Voltar
                        </Button>
                        <Button variant="danger" loading={busy} onClick={() => void cancel()}>
                          Cancelar venda
                        </Button>
                      </div>
                    </div>
                  )}
                </>
              )}
              {isOwner && touched && (
                <p className="sale-actions__hint">
                  Esta venda tem troca ou devolução: para desfazer, use “Troca ou devolução”.
                </p>
              )}
              {error && (
                <p className="sell-error" role="alert">
                  <Icon name="alert" size={16} />
                  {error}
                </p>
              )}
            </div>
          )}
        </aside>
      </div>

      <Returns sale={s} />
    </Page>
  )
}
