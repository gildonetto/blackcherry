import { useMemo, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import { MOVEMENT_TYPES, type MovementType } from '@shared/domain'
import { formatDateTime, plural } from '@shared/format'
import { matchesWords } from '@shared/inventory'
import type { Period } from '@shared/history'
import type { SellProduct, SellVariant } from '@shared/sale'
import { Button } from '../components/Button'
import { IntegerField, TextField } from '../components/Field'
import { Icon } from '../components/Icon'
import { LoadError, Loading, PartError } from '../components/LoadStates'
import { EmptyState, Page, PageHeader } from '../components/Page'
import { PeriodPicker } from '../components/PeriodPicker'
import { SellPicker } from '../components/sale/SellPicker'
import { api } from '../lib/api'
import { useIsOwner } from '../lib/auth'
import { useToast } from '../lib/feedback'
import { useLoad } from '../lib/useLoad'
import { usePeriod } from '../lib/usePeriod'
import { useTypedFilter } from '../lib/useTypedFilter'

const PERIOD_OPTIONS: Period[] = ['hoje', '7dias', '30dias', 'mes', 'mesPassado']
const IN_TYPES: MovementType[] = ['entrada', 'reposicao', 'devolucao', 'cancelamento']

const NO_CART = new Map<string, number>()

type AdjustKind = 'reposicao' | 'avaria_perda' | 'ajuste'
const ADJUST: Record<
  AdjustKind,
  { label: string; qty: string; reason: string; required: boolean }
> = {
  reposicao: {
    label: 'Chegou peça',
    qty: 'Quantas peças entraram?',
    reason: 'Observação (ex.: pedido da fábrica)',
    required: false
  },
  avaria_perda: {
    label: 'Perda ou avaria',
    qty: 'Quantas peças saíram?',
    reason: 'Motivo (ex.: peça manchada)',
    required: true
  },
  ajuste: {
    label: 'Contagem',
    qty: 'Quantas há na prateleira agora?',
    reason: 'Motivo (ex.: contagem do estoque)',
    required: true
  }
}

/** Dona: lança reposição, perda ou contagem (adjust_stock no banco). */
function AdjustPanel({
  onDone,
  onClose
}: {
  onDone: () => void
  onClose: () => void
}): React.JSX.Element {
  const toast = useToast()
  const catalog = useLoad(() => api.sales.catalog())
  const searchRef = useRef<HTMLInputElement>(null)
  const [chosen, setChosen] = useState<{ product: SellProduct; variant: SellVariant } | null>(null)
  const [kind, setKind] = useState<AdjustKind>('reposicao')
  const [qty, setQty] = useState<number | null>(null)
  const [reason, setReason] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const cfg = ADJUST[kind]
  const current = chosen?.variant.quantity ?? 0
  const after =
    qty === null
      ? null
      : kind === 'reposicao'
        ? current + qty
        : kind === 'avaria_perda'
          ? current - qty
          : qty

  async function save(): Promise<void> {
    if (!chosen) return setError('Escolha a peça, a cor e o tamanho.')
    if (qty === null || (kind !== 'ajuste' && qty === 0)) return setError('Informe a quantidade.')
    if (cfg.required && !reason.trim()) return setError('Escreva o motivo.')
    if (after !== null && after < 0) return setError(`Só há ${current} em estoque.`)
    setSaving(true)
    setError(null)
    try {
      await api.movements.adjust(chosen.variant.id, kind, qty, reason.trim())
      toast(
        `Estoque de ${chosen.product.name} (${chosen.variant.color}, ${chosen.variant.size}) agora: ${after}.`
      )
      setChosen(null)
      setQty(null)
      setReason('')
      catalog.reload()
      onDone()
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setSaving(false)
    }
  }

  return (
    <section className="adjust" aria-label="Lançar movimentação">
      <div>
        <h2 className="sale-block__title">1. Qual peça?</h2>
        {catalog.data ? (
          <SellPicker
            catalog={catalog.data}
            inCart={NO_CART}
            onAdd={(product, variant) => {
              setChosen({ product, variant })
              setError(null)
              return true
            }}
            searchRef={searchRef}
            allowEmpty
            requireQuery
            placeholder="Busque a peça: nome, cor ou código"
          />
        ) : catalog.error ? (
          <PartError message={catalog.error} onRetry={catalog.reload} />
        ) : (
          <p className="sell-picker__empty">Carregando peças…</p>
        )}
      </div>
      <div className="adjust__form">
        <h2 className="sale-block__title">2. O que aconteceu?</h2>
        {chosen ? (
          <div className="adjust__chosen">
            <strong>{chosen.product.name}</strong>
            {chosen.variant.color} · {chosen.variant.size} · estoque atual: {current}
          </div>
        ) : (
          <p className="sell-picker__more">Escolha a peça ao lado.</p>
        )}
        <div className="seg" role="group" aria-label="Tipo de movimentação">
          {(Object.keys(ADJUST) as AdjustKind[]).map((k) => (
            <button
              key={k}
              type="button"
              aria-pressed={kind === k}
              onClick={() => {
                setKind(k)
                setError(null)
              }}
            >
              {ADJUST[k].label}
            </button>
          ))}
        </div>
        <IntegerField label={cfg.qty} value={qty} onChange={setQty} />
        <TextField
          label={cfg.reason}
          optional={!cfg.required}
          value={reason}
          maxLength={300}
          onChange={(e) => setReason(e.target.value)}
        />
        {chosen && after !== null && (
          <p className="adjust__preview">
            Estoque vai de {current} para {after}.
          </p>
        )}
        {error && (
          <p className="sell-error" role="alert">
            <Icon name="alert" size={16} />
            {error}
          </p>
        )}
        <div className="sale-cancel__buttons">
          <Button variant="ghost" onClick={onClose}>
            Fechar
          </Button>
          <Button variant="primary" loading={saving} onClick={() => void save()}>
            Lançar
          </Button>
        </div>
      </div>
    </section>
  )
}

/** Entradas e saídas do estoque: vendas, trocas, reposições, perdas e contagens. */
export function MovementsPage(): React.JSX.Element {
  const isOwner = useIsOwner()
  const [period, setPeriod] = usePeriod('7dias')
  // Busca e tipo ficam no endereço: dá para abrir já filtrado e o "voltar" mantém o filtro.
  const [params, setParams] = useSearchParams()
  const q = params.get('q') ?? ''
  const asked = params.get('tipo') ?? ''
  const type = asked in MOVEMENT_TYPES ? (asked as MovementType) : ''
  const setFilter = (key: 'q' | 'tipo', value: string): void => {
    const next = new URLSearchParams(params)
    if (value) next.set(key, value)
    else next.delete(key)
    setParams(next, { replace: true })
  }
  const search = useTypedFilter(q, (v) => setFilter('q', v))
  const [adjusting, setAdjusting] = useState(false)
  const list = useLoad(() => api.movements.list(period.from, period.to), [period.from, period.to])

  const shown = useMemo(() => {
    return (list.data ?? []).filter(
      (m) =>
        (!type || m.type === type) &&
        matchesWords(q, [m.productName, m.sku, m.color, m.reason ?? '', m.byName ?? ''].join(' '), [
          m.size
        ])
    )
  }, [list.data, type, q])

  return (
    <Page>
      <PageHeader
        title="Movimentações"
        subtitle="Tudo que entrou e saiu do estoque, com motivo e quem fez."
        actions={
          isOwner && !adjusting ? (
            <Button variant="primary" icon="add" onClick={() => setAdjusting(true)}>
              Lançar entrada, perda ou contagem
            </Button>
          ) : undefined
        }
      />

      {adjusting && <AdjustPanel onDone={list.reload} onClose={() => setAdjusting(false)} />}

      <PeriodPicker value={period} onChange={setPeriod} options={PERIOD_OPTIONS} custom={isOwner} />
      <div className="mov-filters">
        <label className="inv-search">
          <Icon name="search" className="inv-search__icon" />
          <input
            className="input"
            type="search"
            placeholder="Buscar por peça, cor, tamanho ou motivo"
            aria-label="Buscar movimentações"
            value={search.value}
            onChange={(e) => search.change(e.target.value)}
          />
        </label>
        <select
          className="input"
          aria-label="Tipo"
          value={type}
          onChange={(e) => setFilter('tipo', e.target.value)}
        >
          <option value="">Todos os tipos</option>
          {(Object.keys(MOVEMENT_TYPES) as MovementType[]).map((t) => (
            <option key={t} value={t}>
              {MOVEMENT_TYPES[t]}
            </option>
          ))}
        </select>
      </div>

      {list.error && (
        <LoadError
          title="Não foi possível carregar as movimentações"
          message={list.error}
          onRetry={list.reload}
        />
      )}
      {!list.data && !list.error && <Loading label="Carregando movimentações…" />}
      {list.data && shown.length === 0 ? (
        <EmptyState
          title="Nenhuma movimentação"
          text="Nada entrou ou saiu do estoque com esses filtros."
        />
      ) : (
        <ul className="mov-list" aria-busy={list.status === 'loading'}>
          {shown.map((m) => {
            const isIn = m.quantity > 0
            const typeCls =
              IN_TYPES.includes(m.type) || (m.type === 'ajuste' && isIn) ? 'in' : 'out'
            return (
              <li key={m.id} className="mov">
                <span className="mov__when">
                  {formatDateTime(m.createdAt)}
                  {m.byName && <span> · {m.byName}</span>}
                </span>
                <span className="mov__type">
                  <span className={`mov-type mov-type--${typeCls}`}>{MOVEMENT_TYPES[m.type]}</span>
                </span>
                <span className="mov__what">
                  <strong>{m.productName}</strong>
                  <span>
                    {m.color} · {m.size}
                    {m.reason && ` · ${m.reason}`}
                    {m.saleId && (
                      <>
                        {' · '}
                        <Link to={`/vendas/${m.saleId}`}>ver venda</Link>
                      </>
                    )}
                  </span>
                </span>
                <span className={`mov__qty num ${isIn ? 'is-in' : 'is-out'}`}>
                  {isIn ? `+${m.quantity}` : `−${-m.quantity}`}
                </span>
                <span className="mov__balance num">
                  <strong>{m.balanceAfter}</strong>
                  ficou
                </span>
              </li>
            )
          })}
        </ul>
      )}
      {list.data && list.data.length > 0 && (
        <p className="sell-picker__more">
          {plural(shown.length, 'movimentação', 'movimentações')}
          {list.data.length >= 500 &&
            ' (as 500 mais recentes — escolha um período menor para ver mais)'}
        </p>
      )}
    </Page>
  )
}
