import { useMemo, useState, type RefObject } from 'react'
import { formatBRL } from '@shared/money'
import {
  findByCode,
  searchCatalog,
  stockOf,
  type SellProduct,
  type SellVariant
} from '@shared/sale'
import { Icon } from '../Icon'
import { Monogram } from '../Logo'
import { photoUrl } from '../../lib/api'
import { sortSizes } from '../../lib/productForm'

const LIMIT = 40

type AddFn = (product: SellProduct, variant: SellVariant) => boolean

function priceLabel(p: SellProduct): string {
  const prices = p.variants.map((v) => v.priceCents)
  const min = Math.min(...prices)
  return min === Math.max(...prices) ? formatBRL(min) : `a partir de ${formatBRL(min)}`
}

/** Cores na ordem do cadastro; tamanhos na ordem PP, P, M, G, GG… */
function byColor(p: SellProduct): { color: string; variants: SellVariant[] }[] {
  const groups = new Map<string, SellVariant[]>()
  for (const v of p.variants) groups.set(v.color, [...(groups.get(v.color) ?? []), v])
  return [...groups].map(([color, vs]) => {
    const order = sortSizes(vs.map((v) => v.size))
    return {
      color,
      variants: [...vs].sort((a, b) => order.indexOf(a.size) - order.indexOf(b.size))
    }
  })
}

function VariantChooser({
  product,
  inCart,
  onAdd,
  allowEmpty
}: {
  product: SellProduct
  inCart: Map<string, number>
  onAdd: AddFn
  allowEmpty: boolean
}): React.JSX.Element {
  const samePrice = new Set(product.variants.map((v) => v.priceCents)).size === 1
  return (
    <div className="sell-choose">
      {byColor(product).map(({ color, variants }) => (
        <div key={color} className="sell-choose__color">
          <div className="sell-choose__label">
            {color}
            {!samePrice && <span> · {formatBRL(variants[0].priceCents)}</span>}
          </div>
          <div className="sell-choose__sizes">
            {variants.map((v) => {
              const n = inCart.get(v.id) ?? 0
              return (
                <button
                  key={v.id}
                  type="button"
                  className="size-btn"
                  disabled={!allowEmpty && v.quantity === 0}
                  onClick={() => onAdd(product, v)}
                  aria-label={`${color}, tamanho ${v.size}: ${v.quantity === 0 ? 'esgotado' : `${v.quantity} em estoque`}${n ? `, ${n} na venda` : ''}`}
                >
                  <span className="size-btn__size">{v.size}</span>
                  <span className="size-btn__qty">
                    {v.quantity === 0 ? 'esgotado' : `${v.quantity} un.`}
                  </span>
                  {n > 0 && <span className="size-btn__badge">{n}</span>}
                </button>
              )
            })}
          </div>
        </div>
      ))}
    </div>
  )
}

/**
 * Lado esquerdo da venda: busca (ou leitor de código de barras) e as peças.
 * Peça com uma variação só entra na venda com um clique; com várias, abre os tamanhos.
 */
export function SellPicker({
  catalog,
  inCart,
  onAdd,
  searchRef,
  allowEmpty,
  requireQuery,
  placeholder = 'Nome, cor, tamanho ou código de barras'
}: {
  catalog: SellProduct[]
  inCart: Map<string, number>
  onAdd: AddFn
  searchRef: RefObject<HTMLInputElement | null>
  /** Reposição/contagem: deixa escolher também o que está esgotado. */
  allowEmpty?: boolean
  /** Só lista peças depois de digitar algo (troca e ajuste: a lista inteira atrapalha). */
  requireQuery?: boolean
  placeholder?: string
}): React.JSX.Element {
  const [query, setQuery] = useState('')
  const [openId, setOpenId] = useState<string | null>(null)
  const found = useMemo(() => searchCatalog(catalog, query), [catalog, query])
  const waiting = !!requireQuery && query.trim() === ''
  const shown = waiting ? [] : found.slice(0, LIMIT)

  function pick(p: SellProduct): void {
    if (p.variants.length === 1) onAdd(p, p.variants[0])
    else setOpenId((id) => (id === p.id ? null : p.id))
  }

  function onKeyDown(e: React.KeyboardEvent<HTMLInputElement>): void {
    if (e.key === 'Escape') setQuery('')
    if (e.key !== 'Enter') return
    e.preventDefault()
    // Leitor de código de barras "digita" o código e aperta Enter.
    const hit = findByCode(catalog, query)
    if (hit) {
      if (onAdd(hit.product, hit.variant)) setQuery('')
      return
    }
    if (shown.length === 1) pick(shown[0])
  }

  return (
    <section className="sell-picker" aria-label="Escolher peças">
      <label className="inv-search">
        <Icon name="search" className="inv-search__icon" />
        <input
          ref={searchRef}
          className="input"
          type="search"
          placeholder={placeholder}
          aria-label="Buscar peça"
          autoComplete="off"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={onKeyDown}
        />
        {query && (
          <button
            type="button"
            className="inv-search__clear"
            aria-label="Limpar busca"
            onClick={() => {
              setQuery('')
              searchRef.current?.focus()
            }}
          >
            <Icon name="close" size={16} />
          </button>
        )}
      </label>

      {waiting ? null : shown.length === 0 ? (
        <p className="sell-picker__empty">
          {catalog.length === 0
            ? 'Nenhuma peça cadastrada ainda.'
            : `Nenhuma peça encontrada para “${query}”.`}
        </p>
      ) : (
        <ul className="sell-list">
          {shown.map((p) => {
            const stock = stockOf(p)
            const open = openId === p.id
            const n = p.variants.reduce((s, v) => s + (inCart.get(v.id) ?? 0), 0)
            const single = p.variants.length === 1
            return (
              <li
                key={p.id}
                className={['sell-item', open && 'is-open', stock === 0 && 'is-out']
                  .filter(Boolean)
                  .join(' ')}
              >
                <button
                  type="button"
                  className="sell-item__head"
                  onClick={() => pick(p)}
                  disabled={!allowEmpty && single && stock === 0}
                  aria-expanded={single ? undefined : open}
                >
                  {p.thumb ? (
                    <img
                      className="sell-item__thumb"
                      src={photoUrl(p.thumb)}
                      alt=""
                      loading="lazy"
                    />
                  ) : (
                    <span className="sell-item__thumb sell-item__thumb--empty">
                      <Monogram size={22} />
                    </span>
                  )}
                  <span className="sell-item__text">
                    <span className="sell-item__name">{p.name}</span>
                    <span className="sell-item__meta">
                      {p.sku} · {stock === 0 ? 'esgotada' : `${stock} em estoque`}
                    </span>
                  </span>
                  <span className="sell-item__side">
                    <span className="sell-item__price num">{priceLabel(p)}</span>
                    {n > 0 && <span className="sell-item__count">{n} na venda</span>}
                  </span>
                  <Icon
                    name={single ? 'add' : 'arrowRight'}
                    size={18}
                    className="sell-item__chev"
                  />
                </button>
                {open && (
                  <VariantChooser
                    product={p}
                    inCart={inCart}
                    onAdd={onAdd}
                    allowEmpty={!!allowEmpty}
                  />
                )}
              </li>
            )
          })}
        </ul>
      )}
      {waiting && catalog.length > 0 && (
        <p className="sell-picker__more">Digite para procurar entre as {catalog.length} peças.</p>
      )}
      {!waiting && found.length > shown.length && (
        <p className="sell-picker__more">
          Mostrando {shown.length} de {found.length}. Digite para encontrar as outras.
        </p>
      )}
    </section>
  )
}
