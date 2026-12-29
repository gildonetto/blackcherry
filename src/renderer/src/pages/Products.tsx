import { useEffect, useMemo, useRef, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router'
import { formatBRL } from '@shared/money'
import { plural } from '@shared/format'
import { lowStockLabel } from '@shared/dashboard'
import type { ProductListItem } from '@shared/domain'
import {
  DEFAULT_FILTERS,
  NO_CATEGORY,
  SORTS,
  STATUS_FILTERS,
  applyFilters,
  countByStatus,
  filtersFromParams,
  filtersToParams,
  hasActiveFilters,
  summarize,
  type InventoryFilters,
  type Sort,
  type StatusFilter
} from '@shared/inventory'
import { Button } from '../components/Button'
import { Icon } from '../components/Icon'
import { Monogram } from '../components/Logo'
import { LoadError, Loading } from '../components/LoadStates'
import { EmptyState, Page, PageHeader, StatusBadge } from '../components/Page'
import { useLoad } from '../lib/useLoad'
import { useTypedFilter } from '../lib/useTypedFilter'
import { sortSizes } from '../lib/productForm'
import { rememberInventorySearch } from '../lib/inventoryNav'
import { api, photoUrl } from '../lib/api'
import { useIsOwner } from '../lib/auth'

type View = 'catalogo' | 'tabela'
const VIEW_KEY = 'bc:inventario-visao'
/** Quantas combinações acabando aparecem na lista (o resto vira "e mais N"). */
const LOW_SHOWN = 3

function priceLabel(p: ProductListItem): string {
  return p.minPriceCents === p.maxPriceCents
    ? formatBRL(p.minPriceCents)
    : `a partir de ${formatBRL(p.minPriceCents)}`
}

function colorsLabel(colors: string[]): string {
  if (colors.length <= 3) return colors.join(', ')
  return `${colors.slice(0, 3).join(', ')} e mais ${colors.length - 3}`
}

function Thumb({ p, className }: { p: ProductListItem; className: string }): React.JSX.Element {
  return p.thumb ? (
    <img className={className} src={photoUrl(p.thumb)} alt="" loading="lazy" />
  ) : (
    <span className={`${className} ${className}--empty`}>
      <Monogram size={28} />
    </span>
  )
}

function Badges({ p }: { p: ProductListItem }): React.JSX.Element {
  return (
    <span className="inv-badges">
      <StatusBadge status={p.status} />
      {p.stale && (
        <span className="badge badge--parada" title="Tem estoque e não vende há um tempo">
          Parada
        </span>
      )}
    </span>
  )
}

/** Quais cores e tamanhos estão no fim: é o que ela precisa saber para repor. */
function RunningOut({ p }: { p: ProductListItem }): React.JSX.Element | null {
  if (p.status !== 'baixo') return null
  const more = p.lowVariants.length - LOW_SHOWN
  return (
    <span className="inv-low">
      {lowStockLabel(p.lowVariants.slice(0, LOW_SHOWN))}
      {more > 0 && ` · e mais ${more}`}
    </span>
  )
}

/**
 * Inventário: todas as peças em catálogo (fotos) ou tabela, com busca e filtros.
 * Os filtros ficam no endereço da tela — ao abrir uma peça e voltar, a busca continua lá.
 */
export function ProductsPage(): React.JSX.Element {
  const navigate = useNavigate()
  const isOwner = useIsOwner()
  const [params, setParams] = useSearchParams()
  const filters = useMemo(() => filtersFromParams(params), [params])
  const [view, setView] = useState<View>(
    () => (localStorage.getItem(VIEW_KEY) as View | null) ?? 'catalogo'
  )
  const searchRef = useRef<HTMLInputElement>(null)
  useEffect(() => rememberInventorySearch(params.toString()), [params])

  const products = useLoad(() => api.products.list())
  const categories = useLoad(() => api.categories.list())
  const all = useMemo(() => products.data ?? [], [products.data])

  const shown = useMemo(() => applyFilters(all, filters), [all, filters])
  const counts = useMemo(() => countByStatus(all), [all])
  const sizes = useMemo(() => sortSizes([...new Set(all.flatMap((p) => p.sizesInStock))]), [all])
  const total = summarize(shown)

  const setFilters = (patch: Partial<InventoryFilters>): void =>
    setParams(filtersToParams({ ...filters, ...patch }), { replace: true })
  const search = useTypedFilter(filters.q, (q) => setFilters({ q }))
  const clear = (): void => {
    setParams(filtersToParams({ ...DEFAULT_FILTERS, sort: filters.sort }), { replace: true })
    searchRef.current?.focus()
  }
  const changeView = (v: View): void => {
    setView(v)
    localStorage.setItem(VIEW_KEY, v)
  }

  const header = (
    <PageHeader
      title="Peças"
      subtitle={
        products.data
          ? `${plural(counts.todas, 'peça à venda', 'peças à venda')}${
              counts.arquivado ? ` · ${plural(counts.arquivado, 'arquivada', 'arquivadas')}` : ''
            }`
          : ' '
      }
      actions={
        isOwner && (
          <Button variant="primary" icon="add" onClick={() => navigate('/cadastrar')}>
            Cadastrar peça
          </Button>
        )
      }
    />
  )

  if (products.error) {
    return (
      <Page>
        {header}
        <LoadError
          title="Não foi possível carregar as peças"
          message={products.error}
          onRetry={products.reload}
        />
      </Page>
    )
  }
  if (products.data && all.length === 0) {
    return (
      <Page>
        {header}
        <EmptyState
          title="Nenhuma peça cadastrada ainda"
          text={
            isOwner
              ? 'Comece cadastrando a primeira peça, com fotos, cores e tamanhos.'
              : 'Quando a dona cadastrar as peças, elas aparecem aqui.'
          }
          action={
            isOwner && (
              <Button variant="primary" icon="add" onClick={() => navigate('/cadastrar')}>
                Cadastrar a primeira peça
              </Button>
            )
          }
        />
      </Page>
    )
  }

  return (
    <Page>
      {header}

      <div className="inv-toolbar">
        <label className="inv-search">
          <Icon name="search" className="inv-search__icon" />
          <input
            ref={searchRef}
            className="input"
            type="search"
            placeholder="Buscar por nome, código, cor ou tamanho"
            aria-label="Buscar peças"
            value={search.value}
            onChange={(e) => search.change(e.target.value)}
            onKeyDown={(e) => e.key === 'Escape' && search.change('')}
            autoFocus
          />
          {filters.q && (
            <button
              type="button"
              className="inv-search__clear"
              aria-label="Limpar busca"
              onClick={() => {
                setFilters({ q: '' })
                searchRef.current?.focus()
              }}
            >
              <Icon name="close" size={16} />
            </button>
          )}
        </label>

        <label className="inv-filter">
          <span>Categoria</span>
          <select
            className="input"
            value={filters.categoryId ?? ''}
            onChange={(e) =>
              setFilters({ categoryId: e.target.value === '' ? null : e.target.value })
            }
          >
            <option value="">Todas</option>
            {(categories.data ?? []).map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
            <option value={NO_CATEGORY}>Sem categoria</option>
          </select>
        </label>

        <label className="inv-filter">
          <span>Tem no tamanho</span>
          <select
            className="input"
            value={filters.size ?? ''}
            onChange={(e) => setFilters({ size: e.target.value || null })}
          >
            <option value="">Qualquer</option>
            {sizes.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
        </label>

        <label className="inv-filter">
          <span>Ordem</span>
          <select
            className="input"
            value={filters.sort}
            onChange={(e) => setFilters({ sort: e.target.value as Sort })}
          >
            {Object.entries(SORTS).map(([k, label]) => (
              <option key={k} value={k}>
                {label}
              </option>
            ))}
          </select>
        </label>
      </div>

      <div className="inv-bar">
        <div className="inv-status" role="group" aria-label="Situação">
          {(Object.keys(STATUS_FILTERS) as StatusFilter[]).map((k) => (
            <button
              key={k}
              type="button"
              className={`inv-status__btn${filters.status === k ? ' is-on' : ''}`}
              aria-pressed={filters.status === k}
              onClick={() => setFilters({ status: k })}
            >
              {STATUS_FILTERS[k]}
              <span className="inv-status__count">{counts[k]}</span>
            </button>
          ))}
        </div>
        <div className="inv-view" role="group" aria-label="Forma de exibir">
          <button
            type="button"
            className={view === 'catalogo' ? 'is-on' : ''}
            aria-pressed={view === 'catalogo'}
            onClick={() => changeView('catalogo')}
          >
            <Icon name="pieces" size={18} /> Catálogo
          </button>
          <button
            type="button"
            className={view === 'tabela' ? 'is-on' : ''}
            aria-pressed={view === 'tabela'}
            onClick={() => changeView('tabela')}
          >
            <Icon name="rows" size={18} /> Tabela
          </button>
        </div>
      </div>

      {shown.length > 0 && (
        <p className="inv-summary">
          <strong>{plural(total.products, 'peça', 'peças')}</strong>
          {' · '}
          {plural(total.units, 'unidade', 'unidades')} em estoque
          {' · '}
          {total.costCents !== null && (
            <>
              <span className="nowrap">{formatBRL(total.costCents)}</span> a custo
              {' · '}
            </>
          )}
          <span className="nowrap">{formatBRL(total.valueCents)}</span> a preço de venda
          {hasActiveFilters(filters) && (
            <button type="button" className="link-btn inv-summary__clear" onClick={clear}>
              Limpar filtros
            </button>
          )}
        </p>
      )}

      {!products.data && <Loading label="Carregando peças…" />}
      {products.data && shown.length === 0 && (
        <EmptyState
          title="Nenhuma peça encontrada"
          text={
            filters.q
              ? `Nada corresponde a “${filters.q}” com os filtros escolhidos. Confira a escrita ou limpe os filtros.`
              : 'Nenhuma peça nesta situação com os filtros escolhidos.'
          }
          action={<Button onClick={clear}>Limpar filtros</Button>}
        />
      )}

      {view === 'catalogo' ? (
        <ul className="catalog">
          {shown.map((p) => (
            <li key={p.id}>
              <Link
                to={`/pecas/${p.id}`}
                className={`catalog__item${p.totalQuantity === 0 ? ' is-out' : ''}`}
              >
                <Thumb p={p} className="catalog__img" />
                <span className="catalog__name">{p.name}</span>
                <span className="catalog__meta">
                  {p.sku}
                  {p.colors.length > 0 && ` · ${colorsLabel(p.colors)}`}
                </span>
                <span className="catalog__price">{priceLabel(p)}</span>
                <span className="catalog__stock">
                  <span className="catalog__qty">
                    {plural(p.totalQuantity, 'unidade', 'unidades')}
                  </span>
                  <Badges p={p} />
                  <RunningOut p={p} />
                </span>
              </Link>
            </li>
          ))}
        </ul>
      ) : (
        shown.length > 0 && (
          <div className="table-scroll">
            <table className="table inv-table">
              <thead>
                <tr>
                  <th className="inv-table__thumb" aria-hidden />
                  <th>Peça</th>
                  <th>Categoria</th>
                  <th>Cores</th>
                  <th title="Tamanhos que ainda têm peças">Tamanhos</th>
                  <th className="r">Estoque</th>
                  <th className="r">Preço</th>
                  <th>Situação</th>
                </tr>
              </thead>
              <tbody>
                {shown.map((p) => (
                  <tr key={p.id} onClick={() => navigate(`/pecas/${p.id}`)}>
                    <td className="inv-table__thumb">
                      <Thumb p={p} className="inv-thumb" />
                    </td>
                    <td>
                      <Link
                        to={`/pecas/${p.id}`}
                        className="inv-table__name"
                        onClick={(e) => e.stopPropagation()}
                      >
                        {p.name}
                      </Link>
                      <div className="row__meta nowrap">{p.sku}</div>
                    </td>
                    <td>{p.categoryName ?? '—'}</td>
                    <td>{colorsLabel(p.colors) || '—'}</td>
                    <td>{p.sizesInStock.length ? sortSizes(p.sizesInStock).join(' · ') : '—'}</td>
                    <td className="r" style={{ fontWeight: 700 }}>
                      {p.totalQuantity}
                    </td>
                    <td className="r">{priceLabel(p)}</td>
                    <td>
                      <Badges p={p} />
                      <RunningOut p={p} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )
      )}
    </Page>
  )
}
