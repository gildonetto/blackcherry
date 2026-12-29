import { useMemo, useRef, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import type { PaymentMethod } from '@shared/domain'
import { formatBRL } from '@shared/money'
import { formatDate } from '@shared/format'
import {
  addToCart,
  installmentLabel,
  MAX_INSTALLMENTS,
  paymentLabel,
  refreshCart,
  setLineQuantity,
  SHORT_PAYMENT,
  type CartLine,
  type SellProduct,
  type SellVariant
} from '@shared/sale'
import {
  exchangeBalance,
  returnable,
  returnProblem,
  toReturnPayload,
  type ReturnSelection,
  type SaleForReturn
} from '@shared/returns'
import type { RegisteredReturn } from '@shared/api'
import { Button } from '../components/Button'
import { IntegerField, SelectField, TextAreaField } from '../components/Field'
import { Icon } from '../components/Icon'
import { LoadError, Loading, PartError } from '../components/LoadStates'
import { Page, PageHeader } from '../components/Page'
import { SellPicker } from '../components/sale/SellPicker'
import { api } from '../lib/api'
import { useIsOwner } from '../lib/auth'
import { useToast } from '../lib/feedback'
import { newRequestId } from '../lib/saleDraft'
import { useLoad } from '../lib/useLoad'

type Kind = 'troca' | 'devolucao'
const METHODS = Object.keys(SHORT_PAYMENT) as PaymentMethod[]

function Stepper({
  value,
  max,
  label,
  onChange
}: {
  value: number
  max: number
  label: string
  onChange: (n: number) => void
}): React.JSX.Element {
  return (
    <div className="stepper" role="group" aria-label={label}>
      <button
        type="button"
        aria-label="Diminuir"
        disabled={value <= 0}
        onClick={() => onChange(value - 1)}
      >
        −
      </button>
      <span className="stepper__value num" aria-live="polite">
        {value}
      </span>
      <button
        type="button"
        aria-label="Aumentar"
        disabled={value >= max}
        onClick={() => onChange(value + 1)}
      >
        +
      </button>
    </div>
  )
}

function MethodButtons({
  value,
  onChange,
  label
}: {
  value: PaymentMethod | null
  onChange: (m: PaymentMethod) => void
  label: string
}): React.JSX.Element {
  return (
    <fieldset className="cart-block">
      <legend className="cart-block__label">{label}</legend>
      <div className="pay-grid">
        {METHODS.map((m) => (
          <button
            key={m}
            type="button"
            className="pay-btn"
            aria-pressed={value === m}
            onClick={() => onChange(m)}
          >
            {SHORT_PAYMENT[m]}
          </button>
        ))}
      </div>
    </fieldset>
  )
}

/** Sem número na tela: pede o número da venda (está no histórico e na tela de venda). */
function FindSale(): React.JSX.Element {
  const navigate = useNavigate()
  const [n, setN] = useState<number | null>(null)
  return (
    <Page>
      <PageHeader
        title="Troca ou devolução"
        subtitle="Comece pela venda em que a cliente comprou a peça."
      />
      <form
        className="find-sale"
        onSubmit={(e) => {
          e.preventDefault()
          if (n) navigate(`/troca/${n}`)
        }}
      >
        <IntegerField
          label="Número da venda"
          hint="Aparece no histórico de Vendas e ao registrar a venda (ex.: Venda nº 12)."
          value={n}
          onChange={setN}
          autoFocus
        />
        <Button type="submit" variant="primary" disabled={!n}>
          Buscar venda
        </Button>
      </form>
      <p className="sell-picker__more">
        Não sabe o número? Procure em <Link to="/vendas">Vendas</Link>.
      </p>
    </Page>
  )
}

function Done({
  result,
  sale
}: {
  result: RegisteredReturn
  sale: SaleForReturn
}): React.JSX.Element {
  const navigate = useNavigate()
  const paid = result.newSale?.totalCents ?? 0
  return (
    <Page>
      <div className="sell-done" role="status">
        <span className="sell-done__icon">
          <Icon name="check" size={32} />
        </span>
        <h2 className="sell-done__title">
          {result.kind === 'troca' ? 'Troca' : 'Devolução'} nº {result.number} registrada
        </h2>
        {result.refundCents > 0 && (
          <p className="sell-done__change">
            Devolva à cliente: <strong className="num">{formatBRL(result.refundCents)}</strong>
          </p>
        )}
        {paid > 0 && (
          <p className="sell-done__change">
            A cliente pagou a diferença: <strong className="num">{formatBRL(paid)}</strong>
          </p>
        )}
        {result.refundCents === 0 && paid === 0 && (
          <p className="sell-done__pay">Troca sem diferença de valor.</p>
        )}
        <p className="sell-done__pay">As peças devolvidas voltaram para o estoque.</p>
        <Button variant="primary" onClick={() => navigate(`/vendas/${sale.id}`)}>
          Ver a venda nº {sale.number}
        </Button>
      </div>
    </Page>
  )
}

/**
 * Troca: a cliente devolve peças e leva outras, acertando a diferença.
 * Devolução (só a dona): devolve peças e recebe o dinheiro de volta.
 * A conta do crédito é a mesma do banco; ele confere e grava.
 */
export function ExchangePage(): React.JSX.Element {
  const { number } = useParams()
  const n = Number(number)
  if (!number || !Number.isInteger(n) || n <= 0) return <FindSale />
  return <ExchangeForm key={n} number={n} />
}

function ExchangeForm({ number }: { number: number }): React.JSX.Element {
  const isOwner = useIsOwner()
  const navigate = useNavigate()
  const toast = useToast()
  const sale = useLoad(() => api.sales.forReturn(number), [number], { keep: false })
  const catalog = useLoad(() => api.sales.catalog())
  const searchRef = useRef<HTMLInputElement>(null)
  const [kind, setKind] = useState<Kind>('troca')
  const [sel, setSel] = useState<ReturnSelection>({})
  const [newCart, setNewCart] = useState<CartLine[]>([])
  const [payment, setPayment] = useState<PaymentMethod | null>(null)
  const [installments, setInstallments] = useState(1)
  const [refundMethod, setRefundMethod] = useState<PaymentMethod | null>(null)
  const [reason, setReason] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [result, setResult] = useState<RegisteredReturn | null>(null)
  // Se a internet cair ao confirmar, tentar de novo não registra a troca duas vezes.
  const [requestId] = useState(newRequestId)
  const [notes, setNotes] = useState<string[]>([])
  const [checkedCatalog, setCheckedCatalog] = useState<SellProduct[] | null>(null)
  const inCart = useMemo(() => new Map(newCart.map((l) => [l.variantId, l.quantity])), [newCart])

  // Catálogo recarregado (estoque ou preço mudou): acerta as peças novas já escolhidas.
  if (catalog.data && catalog.data !== checkedCatalog) {
    setCheckedCatalog(catalog.data)
    const r = refreshCart(newCart, catalog.data)
    setNewCart(r.cart)
    setNotes(r.notes)
  }

  if (!sale.data) {
    return (
      <Page>
        <PageHeader title={`Troca da venda nº ${number}`} />
        {sale.error ? (
          <LoadError
            title="Não foi possível abrir a venda"
            message={sale.error}
            onRetry={sale.reload}
          >
            <Button onClick={() => navigate('/troca')}>Buscar outra venda</Button>
          </LoadError>
        ) : (
          <Loading />
        )}
      </Page>
    )
  }
  const s = sale.data
  if (result) return <Done result={result} sale={s} />

  const cart = kind === 'troca' ? newCart : []
  const balance = exchangeBalance(s, sel, cart)
  const refundTo = refundMethod ?? s.paymentMethod

  function add(product: SellProduct, variant: SellVariant): boolean {
    const r = addToCart(newCart, product, variant)
    if (r.problem) {
      toast(r.problem, 'error')
      return false
    }
    setNewCart(r.cart)
    setError(null)
    return true
  }

  async function confirm(): Promise<void> {
    const problem = returnProblem({
      kind,
      sel,
      newCart: cart,
      balance,
      paymentMethod: payment,
      reason
    })
    if (problem) {
      setError(problem)
      return
    }
    setSaving(true)
    setError(null)
    try {
      const r = await api.sales.registerReturn({
        ...toReturnPayload({
          sale: s,
          kind,
          sel,
          newCart: cart,
          paymentMethod: balance.toPay > 0 ? payment : null,
          installments,
          refundMethod: refundTo,
          reason,
          isOwner
        }),
        request_id: requestId
      })
      setResult(r)
    } catch (err) {
      const message = (err as Error).message
      setError(message)
      if (/estoque|preço|não existe mais|arquivada/i.test(message)) catalog.reload()
    } finally {
      setSaving(false)
    }
  }

  return (
    <Page>
      <PageHeader
        title={`Troca ou devolução · venda nº ${s.number}`}
        subtitle={
          <>
            {formatDate(s.soldOn)} · {paymentLabel(s.paymentMethod, s.installments)} · pago{' '}
            {formatBRL(s.totalCents)}
            {s.sellerName && ` · vendida por ${s.sellerName}`}
            {s.customerName && ` · cliente ${s.customerName}`}
          </>
        }
        actions={
          <Button variant="ghost" onClick={() => navigate(-1)}>
            Voltar
          </Button>
        }
      />

      <div className="xchg">
        <div className="xchg__main">
          {isOwner && (
            <div className="seg xchg__kind" role="group" aria-label="O que a cliente quer">
              <button
                type="button"
                aria-pressed={kind === 'troca'}
                onClick={() => setKind('troca')}
              >
                Troca por outra peça
              </button>
              <button
                type="button"
                aria-pressed={kind === 'devolucao'}
                onClick={() => setKind('devolucao')}
              >
                Devolução com dinheiro de volta
              </button>
            </div>
          )}

          <section className="sale-block">
            <h2 className="sale-block__title">1. Peças que a cliente está devolvendo</h2>
            <ul className="xchg-items">
              {s.items.map((i) => {
                const max = returnable(i)
                return (
                  <li key={i.saleItemId} className={max === 0 ? 'xchg-item is-done' : 'xchg-item'}>
                    <div>
                      <strong>{i.productName}</strong>
                      <span className="sale-items__variant">
                        {i.color} · {i.size} · {formatBRL(i.unitPriceCents)} cada
                      </span>
                      <span className="xchg-item__left">
                        {max === 0
                          ? 'Já voltou toda'
                          : `Comprou ${i.quantity}${i.returned ? `, já voltou ${i.returned}` : ''}`}
                      </span>
                    </div>
                    {max > 0 && (
                      <Stepper
                        value={sel[i.saleItemId] ?? 0}
                        max={max}
                        label={`Quantas ${i.productName} (${i.color}, ${i.size}) voltam`}
                        onChange={(q) => {
                          setSel({ ...sel, [i.saleItemId]: q })
                          setError(null)
                        }}
                      />
                    )}
                  </li>
                )
              })}
            </ul>
          </section>

          {kind === 'troca' && (
            <section className="sale-block">
              <h2 className="sale-block__title">2. Peças novas que ela vai levar</h2>
              {notes.length > 0 && (
                <div className="sell-notice" role="status">
                  <ul>
                    {notes.map((n) => (
                      <li key={n}>{n}</li>
                    ))}
                  </ul>
                  <Button size="sm" variant="ghost" onClick={() => setNotes([])}>
                    Entendi
                  </Button>
                </div>
              )}
              {newCart.length > 0 && (
                <ul className="xchg-items xchg-items--new">
                  {newCart.map((l) => (
                    <li key={l.variantId} className="xchg-item">
                      <div>
                        <strong>{l.productName}</strong>
                        <span className="sale-items__variant">
                          {l.color} · {l.size} · {formatBRL(l.unitPriceCents)} cada
                        </span>
                      </div>
                      <Stepper
                        value={l.quantity}
                        max={l.available}
                        label={`Quantidade de ${l.productName} (${l.color}, ${l.size})`}
                        onChange={(q) => setNewCart(setLineQuantity(newCart, l.variantId, q))}
                      />
                    </li>
                  ))}
                </ul>
              )}
              {catalog.data ? (
                <SellPicker
                  catalog={catalog.data}
                  inCart={inCart}
                  onAdd={add}
                  searchRef={searchRef}
                  requireQuery
                  placeholder="Busque a peça nova: nome, código ou cor"
                />
              ) : catalog.error ? (
                <PartError message={catalog.error} onRetry={catalog.reload} />
              ) : (
                <p className="sell-picker__empty">Carregando peças…</p>
              )}
            </section>
          )}
        </div>

        <aside className="sale-block xchg__side">
          <h2 className="sale-block__title">
            {kind === 'troca' ? 'Acerto da troca' : 'Devolução'}
          </h2>
          <dl className="sale-totals">
            <dt>Valor das peças que voltam</dt>
            <dd className="num">{formatBRL(balance.credit)}</dd>
            {kind === 'troca' && (
              <>
                <dt>Peças novas</dt>
                <dd className="num">{formatBRL(balance.newItems)}</dd>
              </>
            )}
          </dl>
          {balance.credit > 0 && s.discountCents > 0 && (
            <p className="xchg__hint">Já com a parte do desconto que a cliente teve na compra.</p>
          )}

          {balance.toPay > 0 && (
            <>
              <p className="xchg__result xchg__result--pay">
                A cliente paga <strong className="num">{formatBRL(balance.toPay)}</strong>
              </p>
              <MethodButtons
                label="Como ela vai pagar a diferença"
                value={payment}
                onChange={(m) => {
                  setPayment(m)
                  setInstallments(1)
                  setError(null)
                }}
              />
              {payment === 'credito' && (
                <SelectField
                  label="Parcelas"
                  value={installments}
                  onChange={(e) => setInstallments(Number(e.target.value))}
                >
                  {Array.from({ length: MAX_INSTALLMENTS }, (_, i) => i + 1).map((k) => (
                    <option key={k} value={k}>
                      {k === 1 ? '1x (à vista)' : installmentLabel(balance.toPay, k)}
                    </option>
                  ))}
                </SelectField>
              )}
            </>
          )}
          {balance.toRefund > 0 && (
            <>
              <p className="xchg__result xchg__result--refund">
                Devolver à cliente <strong className="num">{formatBRL(balance.toRefund)}</strong>
              </p>
              <MethodButtons
                label="Como o dinheiro volta"
                value={refundTo}
                onChange={setRefundMethod}
              />
            </>
          )}
          {kind === 'troca' &&
            balance.credit > 0 &&
            balance.newItems > 0 &&
            balance.toPay === 0 &&
            balance.toRefund === 0 && <p className="xchg__result">Sem diferença de valor.</p>}

          <TextAreaField
            label={kind === 'troca' ? 'Motivo' : 'Motivo da devolução'}
            optional={kind === 'troca'}
            placeholder={kind === 'troca' ? 'Ex.: tamanho não serviu' : 'Ex.: defeito na costura'}
            value={reason}
            maxLength={500}
            rows={2}
            onChange={(e) => {
              setReason(e.target.value)
              setError(null)
            }}
          />

          {error && (
            <p className="sell-error" role="alert">
              <Icon name="alert" size={16} />
              {error}
            </p>
          )}
          <Button
            variant="primary"
            block
            loading={saving}
            className="sell-confirm"
            onClick={() => void confirm()}
          >
            {kind === 'troca' ? 'Confirmar troca' : 'Confirmar devolução'}
          </Button>
        </aside>
      </div>
    </Page>
  )
}
