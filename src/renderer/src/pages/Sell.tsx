import { useEffect, useMemo, useRef, useState } from 'react'
import { Link, useLocation } from 'react-router'
import { formatBRL } from '@shared/money'
import { plural } from '@shared/format'
import {
  addToCart,
  changeDue,
  emptySaleForm,
  paymentLabel,
  refreshCart,
  saleProblem,
  saleTotals,
  setLinePrice,
  setLineQuantity,
  SHORT_PAYMENT,
  toSalePayload,
  type CartLine,
  type DaySummary,
  type SaleForm,
  type SellProduct,
  type SellVariant
} from '@shared/sale'
import { Button } from '../components/Button'
import { Icon } from '../components/Icon'
import { EmptyState, Page, PageHeader } from '../components/Page'
import { SellCart } from '../components/sale/SellCart'
import { SellPicker } from '../components/sale/SellPicker'
import { api } from '../lib/api'
import { useProfile } from '../lib/auth'
import { useConfirm, useToast } from '../lib/feedback'
import { useLoad } from '../lib/useLoad'
import { useRefreshOnReturn } from '../lib/useRefreshOnReturn'
import { loadDraft, newRequestId, saveDraft } from '../lib/saleDraft'

interface Done {
  visit: string
  id: string
  number: number
  totalCents: number
  payment: string
  changeCents: number | null
}

function DayLine({ day }: { day: DaySummary | null }): React.JSX.Element | null {
  if (!day) return null
  if (day.count === 0) return <>Você ainda não registrou vendas hoje.</>
  return (
    <>
      Suas vendas hoje: <strong className="num">{formatBRL(day.netCents)}</strong> em{' '}
      {plural(day.count, 'venda', 'vendas')}
      {day.byMethod.length > 1 && (
        <span className="sell-day__methods">
          {day.byMethod
            .map((m) => `${SHORT_PAYMENT[m.method]} ${formatBRL(m.netCents)}`)
            .join(' · ')}
        </span>
      )}
    </>
  )
}

/**
 * Registrar venda. Computador: peças à esquerda, venda à direita (sempre à vista).
 * Celular: peças na tela toda e uma barra embaixo com o total; "Ver venda" abre o painel.
 */
export function SellPage(): React.JSX.Element {
  const profile = useProfile()
  const isOwner = profile.role === 'dona'
  const toast = useToast()
  const confirm = useConfirm()
  // Venda em andamento fica guardada neste aparelho: trocar de tela não perde nada.
  const [initial] = useState(() => loadDraft(profile.id))
  const [cart, setCart] = useState<CartLine[]>(initial.cart)
  const [form, setForm] = useState<SaleForm>(initial.form)
  const [requestId, setRequestId] = useState(initial.requestId)
  const [notes, setNotes] = useState<string[]>([])
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [cartOpen, setCartOpen] = useState(false)
  // O aviso de "venda registrada" vale só para esta visita: clicar de novo em
  // "Registrar venda" no menu (endereço igual, visita nova) abre uma venda nova.
  const { key: visit } = useLocation()
  const [finished, setFinished] = useState<Done | null>(null)
  const done = finished?.visit === visit ? finished : null
  const searchRef = useRef<HTMLInputElement>(null)
  const [checkedCatalog, setCheckedCatalog] = useState<SellProduct[] | null>(null)

  // Cada visita busca o estoque de agora: outra pessoa pode ter vendido ou cadastrado peças.
  const catalog = useLoad(() => api.sales.catalog(), [visit])
  const day = useLoad(() => api.sales.myDay())
  useRefreshOnReturn(() => {
    catalog.reload()
    day.reload()
  })

  // Catálogo novo (ao abrir ou depois de uma venda): confere a venda em andamento
  // — estoque, preço e peças que sumiram. (Ajuste de estado durante a renderização,
  // padrão do React para "quando X mudar, recalcule Y".)
  if (catalog.data && catalog.data !== checkedCatalog) {
    setCheckedCatalog(catalog.data)
    const r = refreshCart(cart, catalog.data)
    setCart(r.cart)
    if (r.notes.length) setNotes(r.notes)
  }

  useEffect(
    () => saveDraft(profile.id, { cart, form, requestId }),
    [cart, form, requestId, profile.id]
  )

  const totals = saleTotals(cart, form)
  const inCart = useMemo(() => new Map(cart.map((l) => [l.variantId, l.quantity])), [cart])

  function add(product: SellProduct, variant: SellVariant): boolean {
    const r = addToCart(cart, product, variant)
    if (r.problem) {
      toast(r.problem, 'error')
      return false
    }
    setCart(r.cart)
    setError(null)
    return true
  }

  function quantity(variantId: string, n: number): void {
    const next = setLineQuantity(cart, variantId, n)
    setCart(next)
    if (next.length === 0) {
      setCartOpen(false)
      setRequestId(newRequestId())
    }
  }

  function patchForm(patch: Partial<SaleForm>): void {
    setForm((f) => ({ ...f, ...patch }))
    setError(null)
  }

  function reset(): void {
    setCart([])
    setForm(emptySaleForm())
    setRequestId(newRequestId())
    setNotes([])
    setError(null)
    setCartOpen(false)
  }

  async function clear(): Promise<void> {
    const ok = await confirm({
      title: 'Limpar a venda?',
      message: 'As peças escolhidas saem da venda. O estoque não muda.',
      confirmLabel: 'Limpar venda',
      cancelLabel: 'Continuar vendendo'
    })
    if (ok) reset()
  }

  async function finish(): Promise<void> {
    const problem = saleProblem(cart, form)
    if (problem) {
      setError(problem)
      return
    }
    setSaving(true)
    setError(null)
    try {
      const sale = await api.sales.register({
        ...toSalePayload(cart, form, isOwner),
        request_id: requestId
      })
      setFinished({
        visit,
        id: sale.id,
        number: sale.number,
        totalCents: sale.totalCents,
        payment: paymentLabel(form.paymentMethod!, form.installments),
        changeCents:
          form.paymentMethod === 'dinheiro' ? changeDue(sale.totalCents, form.receivedCents) : null
      })
      reset()
      catalog.reload()
      day.reload()
    } catch (err) {
      const message = (err as Error).message
      setError(message)
      // Estoque ou preço mudaram desde que a tela abriu: atualiza e explica.
      if (/estoque|preço|não existe mais|arquivada/i.test(message)) catalog.reload()
    } finally {
      setSaving(false)
    }
  }

  function newSale(): void {
    setFinished(null)
    requestAnimationFrame(() => searchRef.current?.focus())
  }

  const header = (
    <PageHeader
      title="Registrar venda"
      subtitle={<span className="sell-day">{<DayLine day={day.data} />}</span>}
    />
  )

  if (done) {
    return (
      <Page>
        {header}
        <div className="sell-done" role="status">
          <span className="sell-done__icon">
            <Icon name="check" size={32} />
          </span>
          <h2 className="sell-done__title">Venda nº {done.number} registrada</h2>
          <p className="sell-done__total num">{formatBRL(done.totalCents)}</p>
          <p className="sell-done__pay">{done.payment}</p>
          {done.changeCents !== null && done.changeCents > 0 && (
            <p className="sell-done__change">
              Troco: <strong className="num">{formatBRL(done.changeCents)}</strong>
            </p>
          )}
          <Button variant="primary" icon="sale" onClick={newSale} autoFocus>
            Nova venda
          </Button>
          <Link to={`/vendas/${done.id}`}>Ver ou corrigir esta venda</Link>
        </div>
      </Page>
    )
  }

  if (catalog.status === 'error' && !catalog.data) {
    return (
      <Page>
        {header}
        <EmptyState
          title="Não foi possível abrir as peças"
          text={catalog.error}
          action={<Button onClick={catalog.reload}>Tentar de novo</Button>}
        />
      </Page>
    )
  }

  return (
    <Page>
      <div className={cart.length > 0 ? 'sell-page has-bar' : 'sell-page'}>
        {/* Título na coluna das peças: a venda começa no alto e cabe inteira na tela. */}
        <div className="sell">
          <div className="sell-main">
            {header}
            {catalog.data ? (
              <SellPicker
                catalog={catalog.data}
                inCart={inCart}
                onAdd={add}
                searchRef={searchRef}
              />
            ) : (
              <p className="sell-picker__empty">Carregando peças…</p>
            )}
          </div>
          <aside
            className={cartOpen ? 'sell-cart is-open' : 'sell-cart'}
            aria-label="Venda em andamento"
          >
            <SellCart
              cart={cart}
              form={form}
              totals={totals}
              isOwner={isOwner}
              notes={notes}
              error={error}
              saving={saving}
              onForm={patchForm}
              onQuantity={quantity}
              onPrice={(id, c) => setCart(setLinePrice(cart, id, c))}
              onDismissNotes={() => setNotes([])}
              onClear={() => void clear()}
              onConfirm={() => void finish()}
              onClose={() => setCartOpen(false)}
            />
          </aside>
        </div>

        {cart.length > 0 && !cartOpen && (
          <div className="sell-bar">
            <div className="sell-bar__sum">
              <span>{totals.count === 1 ? '1 peça' : `${totals.count} peças`}</span>
              <strong className="num">{formatBRL(totals.total)}</strong>
            </div>
            <Button variant="primary" onClick={() => setCartOpen(true)}>
              Ver venda
            </Button>
          </div>
        )}
      </div>
    </Page>
  )
}
