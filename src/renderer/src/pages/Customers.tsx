import { useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router'
import {
  ABC_HELP,
  AGE_BANDS,
  MISSING_LABEL,
  birthdayMessage,
  dayMonth,
  emptyCustomerInput,
  formatWhatsapp,
  missYouMessage,
  whatsappLink,
  type CustomersPanel,
  type PanelBirthday
} from '@shared/customers'
import { formatBRL, formatPercent } from '@shared/money'
import { formatDate, plural } from '@shared/format'
import type { Period } from '@shared/history'
import { Button } from '../components/Button'
import { Icon } from '../components/Icon'
import { LoadError, Loading } from '../components/LoadStates'
import { EmptyState, Page, PageHeader } from '../components/Page'
import { Stat } from '../components/Stat'
import { PeriodPicker } from '../components/PeriodPicker'
import { CustomerEditor } from '../components/customers/CustomerEditor'
import { SearchError } from '../components/customers/SearchError'
import { api } from '../lib/api'
import { useToast } from '../lib/feedback'
import { useCustomerSearch } from '../lib/useCustomerSearch'
import { useLoad } from '../lib/useLoad'
import { usePeriod } from '../lib/usePeriod'

const PERIOD_OPTIONS: Period[] = ['mes', 'mesPassado', '30dias', '7dias']
/** Listas longas mostram as primeiras e um "ver todas". */
const SHORT = 10

/** "R$ 1.213,00" sem quebrar a linha entre o R$ e o número. */
const keepTogether = (money: string): string => money.replace(' ', '\u00a0')

/** Abre a conversa com a mensagem pronta. Só para quem aceita novidades. */
export function WhatsButton({
  phone,
  message,
  label = 'WhatsApp'
}: {
  phone: string
  message?: string
  label?: string
}): React.JSX.Element {
  return (
    <a
      className="btn btn--secondary btn--sm cust-wa"
      href={whatsappLink(phone, message)}
      target="_blank"
      rel="noopener noreferrer"
    >
      <Icon name="chat" size={16} />
      {label}
    </a>
  )
}

function MoreButton({
  total,
  open,
  onToggle
}: {
  total: number
  open: boolean
  onToggle: () => void
}): React.JSX.Element | null {
  if (total <= SHORT) return null
  return (
    <Button size="sm" variant="ghost" onClick={onToggle}>
      {open ? 'Mostrar menos' : `Ver todas (${total})`}
    </Button>
  )
}

/** Busca para abrir a ficha (a dona vê o número inteiro). */
function CustomerSearch(): React.JSX.Element {
  const [query, setQuery] = useState('')
  const { tooShort, searching, results, error, retry } = useCustomerSearch(query)
  return (
    <div className="cust-search">
      <div className="input-affix">
        <span className="input-affix__prefix">
          <Icon name="search" size={16} />
        </span>
        <input
          className="input"
          type="search"
          aria-label="Buscar cliente por nome ou WhatsApp"
          placeholder="Nome ou WhatsApp"
          autoComplete="off"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
      </div>
      {tooShort && <p className="cust-hint">Digite pelo menos 3 letras ou números.</p>}
      {searching && <p className="cust-hint">Buscando…</p>}
      {error && <SearchError message={error} onRetry={retry} />}
      {results && (
        <ul className="cust-results" aria-label="Clientes encontradas">
          {results.length === 0 && (
            <li className="cust-results__none">Nenhuma cliente encontrada.</li>
          )}
          {results.map((c) => (
            <li key={c.id}>
              <Link to={`/clientes/${c.id}`}>
                <strong>{c.name}</strong>
                <span>{formatWhatsapp(c.whatsapp)}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

function Birthdays({ p }: { p: CustomersPanel }): React.JSX.Element {
  const [tab, setTab] = useState<'semana' | 'mes'>('semana')
  const list: PanelBirthday[] = tab === 'semana' ? p.birthdaysWeek : p.birthdaysMonth
  return (
    <section className="fin-card" aria-labelledby="niver-title">
      <div className="cust-card__head">
        <h2 id="niver-title" className="fin-card__title">
          Aniversariantes
        </h2>
        <div className="seg" role="group" aria-label="Aniversariantes de quando">
          <button type="button" aria-pressed={tab === 'semana'} onClick={() => setTab('semana')}>
            Próximos 7 dias ({p.birthdaysWeek.length})
          </button>
          <button type="button" aria-pressed={tab === 'mes'} onClick={() => setTab('mes')}>
            Este mês ({p.birthdaysMonth.length})
          </button>
        </div>
      </div>
      {list.length === 0 ? (
        <p className="fin-card__text">
          {tab === 'semana'
            ? 'Ninguém faz aniversário nos próximos 7 dias.'
            : 'Ninguém faz aniversário este mês.'}
        </p>
      ) : (
        <ul className="cust-list">
          {list.map((b) => {
            const isToday = b.date === p.today
            const past = b.date < p.today
            return (
              <li key={b.id} className={past ? 'is-past' : undefined}>
                <span className={`cust-date num${isToday ? ' is-today' : ''}`}>
                  {isToday ? 'Hoje' : dayMonth(b.date)}
                </span>
                <span className="cust-list__main">
                  <Link to={`/clientes/${b.id}`}>{b.name}</Link>
                  <small>
                    {[b.turning !== null && `faz ${b.turning} anos`, past && 'já passou']
                      .filter(Boolean)
                      .join(' · ')}
                  </small>
                </span>
                {b.acceptsMarketing && b.whatsapp ? (
                  <WhatsButton
                    phone={b.whatsapp}
                    message={birthdayMessage(b.name)}
                    label="Parabéns"
                  />
                ) : (
                  <small className="cust-list__off">não aceita novidades</small>
                )}
              </li>
            )
          })}
        </ul>
      )}
    </section>
  )
}

function Ranking({ p }: { p: CustomersPanel }): React.JSX.Element {
  const [all, setAll] = useState(false)
  const shown = all ? p.ranking : p.ranking.slice(0, SHORT)
  return (
    <section className="fin-card" aria-labelledby="rank-title">
      <h2 id="rank-title" className="fin-card__title">
        Quem mais comprou no período
      </h2>
      {p.ranking.length === 0 ? (
        <p className="fin-card__text">Nenhuma venda com cliente identificada no período.</p>
      ) : (
        <>
          <ol className="rank">
            {shown.map((c, i) => (
              <li key={c.id}>
                <span className="rank__pos num">{i + 1}</span>
                <span className="rank__name">
                  <Link to={`/clientes/${c.id}`}>{c.name}</Link>{' '}
                  <span className={`abc abc--${c.abc}`} title={`Curva ${c.abc}`}>
                    {c.abc}
                  </span>
                </span>
                <span className="rank__val num">
                  {formatBRL(c.revenueCents)}
                  <small>
                    {plural(c.purchases, 'compra', 'compras')} · {plural(c.pieces, 'peça', 'peças')}
                  </small>
                </span>
              </li>
            ))}
          </ol>
          <MoreButton total={p.ranking.length} open={all} onToggle={() => setAll(!all)} />
        </>
      )}
    </section>
  )
}

function Abc({ p }: { p: CustomersPanel }): React.JSX.Element {
  const total = p.abc.reduce((s, x) => s + x.revenueCents, 0)
  return (
    <section className="fin-card" aria-labelledby="abc-title">
      <h2 id="abc-title" className="fin-card__title">
        Curva ABC
      </h2>
      {p.abc.length === 0 ? (
        <p className="fin-card__text">Aparece quando houver vendas com cliente no período.</p>
      ) : (
        <div className="table-scroll">
          <table className="table cust-abc">
            <thead>
              <tr>
                <th>Grupo</th>
                <th className="r">Clientes</th>
                <th className="r">Faturamento</th>
                <th className="r">Parte</th>
              </tr>
            </thead>
            <tbody>
              {p.abc.map((x) => (
                <tr key={x.class}>
                  <td>
                    <span className={`abc abc--${x.class}`}>{x.class}</span>
                    <span className="fin-table__sub">{ABC_HELP[x.class]}</span>
                  </td>
                  <td className="r">{x.customers}</td>
                  <td className="r">{formatBRL(x.revenueCents)}</td>
                  <td className="r">{formatPercent(total > 0 ? x.revenueCents / total : null)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p className="fin-card__note">
        Só vendas com cliente identificada. Poucas clientes no grupo A fazem a maior parte do
        faturamento: vale cuidar bem delas.
      </p>
    </section>
  )
}

function Ages({ p }: { p: CustomersPanel }): React.JSX.Element {
  const max = Math.max(1, ...p.ages.map((a) => a.customers))
  return (
    <section className="fin-card" aria-labelledby="age-title">
      <h2 id="age-title" className="fin-card__title">
        Faixa etária
      </h2>
      <ul className="cust-bars">
        {p.ages.map((a) => (
          <li key={a.band}>
            <span className="cust-bars__label">{AGE_BANDS[a.band]}</span>
            <span className="cust-bars__track" aria-hidden>
              <span
                className="cust-bars__bar"
                style={{ width: a.customers > 0 ? `${(a.customers / max) * 100}%` : 0 }}
              />
            </span>
            <span className="cust-bars__value num">{a.customers}</span>
          </li>
        ))}
      </ul>
      <p className="fin-card__note">Todas as clientes cadastradas, pela idade de hoje.</p>
    </section>
  )
}

function Idle({
  p,
  days,
  onDays
}: {
  p: CustomersPanel
  days: number
  onDays: (d: number) => void
}): React.JSX.Element {
  const [all, setAll] = useState(false)
  const shown = all ? p.idle : p.idle.slice(0, SHORT)
  return (
    <section className="fin-card" aria-labelledby="idle-title">
      <div className="cust-card__head">
        <h2 id="idle-title" className="fin-card__title">
          Sumidas ({p.idleCount})
        </h2>
        <div className="seg" role="group" aria-label="Sem comprar há">
          {[60, 90].map((d) => (
            <button key={d} type="button" aria-pressed={days === d} onClick={() => onDays(d)}>
              {d} dias
            </button>
          ))}
        </div>
      </div>
      <p className="fin-card__text">Já compraram, mas não voltam há mais de {days} dias.</p>
      {p.idle.length > 0 && (
        <>
          <ul className="cust-list">
            {shown.map((c) => (
              <li key={c.id}>
                <span className="cust-list__main">
                  <Link to={`/clientes/${c.id}`}>{c.name}</Link>
                  <small>
                    última compra {formatDate(c.lastPurchase)} · há {c.idleDays} dias ·{' '}
                    {formatBRL(c.totalCents)} no total
                  </small>
                </span>
                {c.acceptsMarketing && c.whatsapp ? (
                  <WhatsButton phone={c.whatsapp} message={missYouMessage(c.name)} />
                ) : (
                  <small className="cust-list__off">não aceita novidades</small>
                )}
              </li>
            ))}
          </ul>
          <MoreButton total={p.idle.length} open={all} onToggle={() => setAll(!all)} />
        </>
      )}
    </section>
  )
}

function Incomplete({ p }: { p: CustomersPanel }): React.JSX.Element {
  const [all, setAll] = useState(false)
  const shown = all ? p.incomplete : p.incomplete.slice(0, SHORT)
  return (
    <section className="fin-card" aria-labelledby="inc-title">
      <h2 id="inc-title" className="fin-card__title">
        Cadastros incompletos ({p.incompleteCount})
      </h2>
      {p.incomplete.length === 0 ? (
        <p className="fin-card__text">Todos os cadastros têm aniversário e Instagram.</p>
      ) : (
        <>
          <p className="fin-card__text">
            Sem aniversário ou Instagram. Complete na ficha quando ela voltar à loja.
          </p>
          <ul className="cust-list">
            {shown.map((c) => (
              <li key={c.id}>
                <span className="cust-list__main">
                  <Link to={`/clientes/${c.id}`}>{c.name}</Link>
                  <small>falta {c.missing.map((m) => MISSING_LABEL[m]).join(' e ')}</small>
                </span>
              </li>
            ))}
          </ul>
          <MoreButton total={p.incomplete.length} open={all} onToggle={() => setAll(!all)} />
        </>
      )}
    </section>
  )
}

export function CustomersPage(): React.JSX.Element {
  const [period, setPeriod] = usePeriod('mes')
  const [params, setParams] = useSearchParams()
  const idleDays = params.get('sumidas') === '90' ? 90 : 60
  const panel = useLoad(
    () => api.customers.panel(period.from, period.to, idleDays),
    [period.from, period.to, idleDays]
  )
  const p = panel.data
  const navigate = useNavigate()
  const toast = useToast()
  const [creating, setCreating] = useState(false)
  const setIdle = (d: number): void => {
    const q = new URLSearchParams(params)
    q.set('sumidas', String(d))
    setParams(q, { replace: true })
  }

  return (
    <Page>
      <PageHeader
        title="Clientes"
        subtitle="Só você vê. Quem compra, quanto, e quando vale mandar uma mensagem."
        actions={
          !creating && (
            <Button variant="primary" icon="add" onClick={() => setCreating(true)}>
              Cadastrar cliente
            </Button>
          )
        }
      />
      {creating && (
        <CustomerEditor
          title="Cadastrar cliente"
          initial={emptyCustomerInput()}
          saveLabel="Cadastrar"
          onCancel={() => setCreating(false)}
          onSave={async (value) => {
            const r = await api.customers.create(value)
            toast(
              r.status === 'exists'
                ? `Esse WhatsApp já é de ${r.customer.name}: abrimos a ficha dela.`
                : 'Cliente cadastrada.'
            )
            navigate(`/clientes/${r.customer.id}`)
          }}
        />
      )}
      <CustomerSearch />
      <PeriodPicker value={period} onChange={setPeriod} options={PERIOD_OPTIONS} custom />

      {panel.error && (
        <LoadError
          title="Não foi possível carregar as clientes"
          message={panel.error}
          onRetry={panel.reload}
        />
      )}
      {!p && !panel.error && <Loading />}
      {p && p.customersTotal === 0 && (
        <EmptyState
          title="Nenhuma cliente cadastrada ainda"
          text="Use “Cadastrar cliente” aqui em cima ou o campo Cliente da tela de venda."
        />
      )}
      {p && p.customersTotal > 0 && (
        <div className="fin" aria-busy={panel.status === 'loading'}>
          <div className="stats">
            <Stat label="Clientes cadastradas" value={String(p.customersTotal)} />
            <Stat
              label="Compraram no período"
              value={String(p.totals.buyers)}
              hint={
                p.totals.revenueCents > 0
                  ? `${formatPercent(p.totals.withCustomerCents / p.totals.revenueCents)} do faturamento com cliente`
                  : undefined
              }
            />
            <Stat
              label="Novas"
              value={String(p.totals.newCount)}
              hint={`primeira compra · ${keepTogether(formatBRL(p.totals.newCents))}`}
            />
            <Stat
              label="Voltaram a comprar"
              value={String(p.totals.returningCount)}
              hint={`já eram clientes · ${keepTogether(formatBRL(p.totals.returningCents))}`}
            />
          </div>
          <div className="fin-grid">
            <Birthdays p={p} />
            <Ranking p={p} />
          </div>
          <div className="fin-grid">
            <Abc p={p} />
            <Ages p={p} />
          </div>
          <div className="fin-grid">
            <Idle p={p} days={idleDays} onDays={setIdle} />
            <Incomplete p={p} />
          </div>
        </div>
      )}
    </Page>
  )
}
