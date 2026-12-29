import { Link, useNavigate } from 'react-router'
import { formatBRL, formatInt, formatPercent } from '@shared/money'
import { plural } from '@shared/format'
import { PAYMENT_METHODS } from '@shared/domain'
import {
  change,
  longDate,
  lossReason,
  lowStockLabel,
  margin,
  monthName,
  netPieces,
  type Dashboard
} from '@shared/dashboard'
import { Button } from '../components/Button'
import { Icon } from '../components/Icon'
import { Monogram } from '../components/Logo'
import { LoadError, Loading } from '../components/LoadStates'
import { Page, PageHeader } from '../components/Page'
import { DailyBars } from '../components/home/DailyBars'
import { api, photoUrl } from '../lib/api'
import { useIsOwner, useProfile } from '../lib/auth'
import { useLoad } from '../lib/useLoad'

type Owner = NonNullable<Dashboard['owner']>

function Figure({
  label,
  value,
  hint,
  big,
  warning
}: {
  label: string
  value: string
  hint?: React.ReactNode
  big?: boolean
  /** Valor negativo: número em vermelho e a frase do porquê. */
  warning?: string | null
}): React.JSX.Element {
  return (
    <div className={`kpi__fig${big ? ' kpi__fig--big' : ''}${warning ? ' kpi__fig--neg' : ''}`}>
      <span className="kpi__label">{label}</span>
      <strong className="kpi__value num">{value}</strong>
      {warning && (
        <span className="kpi__neg" role="note">
          <Icon name="alert" size={15} /> {warning}
        </span>
      )}
      {hint && <span className="kpi__hint">{hint}</span>}
    </div>
  )
}

function Change({
  value,
  prevLabel
}: {
  value: number | null
  prevLabel: string
}): React.JSX.Element {
  if (value === null) return <>sem vendas no mesmo período de {prevLabel}</>
  const up = value >= 0
  return (
    <>
      <span className={up ? 'trend trend--up' : 'trend trend--down'}>
        {up ? '▲' : '▼'} {formatPercent(Math.abs(value))}
      </span>{' '}
      em relação ao mesmo período de {prevLabel}
    </>
  )
}

/** REALIZADO: o que já aconteceu neste mês (vendas feitas). */
function Realized({ o, today }: { o: Owner; today: string }): React.JSX.Element {
  const m = o.month
  const prev = monthName(o.prevMonth.from)
  const day = Number(today.slice(8, 10))
  return (
    <section className="kpi kpi--real" aria-labelledby="kpi-real">
      <header className="kpi__head">
        <span className="kpi__tag">Realizado</span>
        <h2 id="kpi-real" className="kpi__title">
          {monthName(today)} até hoje
        </h2>
        <p className="kpi__sub">
          {day === 1 ? 'Hoje' : `Do dia 1 ao dia ${day}`} · dinheiro de vendas que já aconteceram
        </p>
      </header>
      <div className="kpi__grid">
        <Figure
          big
          label="Faturamento do mês"
          value={formatBRL(m.netRevenueCents)}
          hint={
            <Change
              value={change(m.netRevenueCents, o.prevMonth.netRevenueCents)}
              prevLabel={prev}
            />
          }
        />
        <Figure
          big
          label="Lucro realizado do mês"
          value={formatBRL(m.netProfitCents)}
          warning={lossReason(m)}
          hint={`margem ${formatPercent(margin(m.netProfitCents, m.netRevenueCents))} · já tirados custo das peças, taxas, perdas e despesas`}
        />
        <Figure
          label="Peças vendidas no mês"
          value={formatInt(netPieces(m))}
          hint={
            m.piecesReturned > 0
              ? `${m.piecesSold} vendidas, ${m.piecesReturned} voltaram em trocas/devoluções`
              : plural(m.salesCount, 'venda', 'vendas')
          }
        />
      </div>
      <Link to="/financeiro" className="kpi__more">
        Ver o financeiro completo <Icon name="arrowRight" size={16} />
      </Link>
    </section>
  )
}

/** POTENCIAL: o estoque de hoje, se tudo for vendido pelo preço cheio. */
function Potential({ o }: { o: Owner }): React.JSX.Element {
  const s = o.stock
  return (
    <section className="kpi kpi--pot" aria-labelledby="kpi-pot">
      <header className="kpi__head">
        <span className="kpi__tag">Potencial</span>
        <h2 id="kpi-pot" className="kpi__title">
          Estoque de hoje
        </h2>
        <p className="kpi__sub">
          Ainda não é dinheiro: é o que daria se tudo fosse vendido pelo preço cheio
        </p>
      </header>
      <div className="kpi__grid">
        <Figure label="Peças em estoque" value={formatInt(s.pieces)} />
        <Figure
          label="Valor investido"
          value={formatBRL(s.costCents)}
          hint="o que as peças custaram"
        />
        <Figure
          label="Valor potencial de venda"
          value={formatBRL(s.valueCents)}
          hint="a preço de etiqueta"
        />
        <Figure
          label="Lucro potencial"
          value={formatBRL(s.profitCents)}
          hint="venda − custo, sem descontos e taxas"
        />
        <Figure
          label="Margem média"
          value={formatPercent(margin(s.profitCents, s.valueCents))}
          hint="lucro ÷ preço de venda"
        />
      </div>
      {s.withoutCost > 0 && (
        <p className="kpi__warn">
          <Icon name="alert" size={16} />
          {plural(s.withoutCost, 'combinação está', 'combinações estão')} sem custo cadastrado: o
          lucro potencial aparece maior do que é.
        </p>
      )}
    </section>
  )
}

function StockAlerts({ o, threshold }: { o: Owner; threshold: number }): React.JSX.Element {
  const c = o.counts
  const tiles = [
    {
      to: '/pecas?situacao=baixo',
      label: 'Estoque baixo',
      value: c.lowProducts,
      hint: `${plural(c.lowProducts, 'peça', 'peças')} com alguma cor/tamanho com ${threshold} ou menos`,
      tone: 'warn'
    },
    {
      to: '/pecas?situacao=esgotado',
      label: 'Esgotadas',
      value: c.soldoutProducts,
      hint: `${plural(c.soldoutVariants, 'combinação zerada', 'combinações zeradas')} no total`,
      tone: 'bad'
    },
    {
      to: '/pecas?situacao=parada',
      label: 'Paradas',
      value: c.staleProducts,
      hint: 'com estoque e sem vender há muito tempo',
      tone: 'muted'
    }
  ]
  return (
    <div className="alerts">
      {tiles.map((t) => (
        <Link key={t.to} to={t.to} className={`alert-tile alert-tile--${t.tone}`}>
          <span className="alert-tile__label">{t.label}</span>
          <strong className="alert-tile__value num">{t.value}</strong>
          <span className="alert-tile__hint">{t.hint}</span>
        </Link>
      ))}
    </div>
  )
}

function Today({ d, isOwner }: { d: Dashboard; isOwner: boolean }): React.JSX.Element {
  const t = d.todaySales
  return (
    <section className="today" aria-labelledby="today-title">
      <h2 id="today-title" className="home-title">
        {isOwner ? 'Vendas de hoje' : 'Suas vendas de hoje'}
      </h2>
      <div className="today__row">
        <div>
          <strong className="today__value num">{formatBRL(t.netCents)}</strong>
          <span className="today__count">{plural(t.salesCount, 'venda', 'vendas')}</span>
        </div>
        {t.byMethod.length > 0 && (
          <ul className="today__methods">
            {t.byMethod.map((m) => (
              <li key={m.method}>
                {PAYMENT_METHODS[m.method]} <strong className="num">{formatBRL(m.netCents)}</strong>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  )
}

function LowStock({ d }: { d: Dashboard }): React.JSX.Element {
  return (
    <section className="home-list" aria-labelledby="low-title">
      <h2 id="low-title" className="home-title">
        Acabando
      </h2>
      <p className="home-list__sub">Cores e tamanhos com {d.lowStockThreshold} ou menos peças.</p>
      {d.lowStock.length === 0 ? (
        <p className="home-list__empty">Nada acabando.</p>
      ) : (
        <ul>
          {d.lowStock.map((p) => (
            <li key={p.productId}>
              <Link to={`/pecas/${p.productId}`} className="home-item">
                {p.thumb ? (
                  <img className="home-item__img" src={photoUrl(p.thumb)} alt="" />
                ) : (
                  <span className="home-item__img home-item__img--empty">
                    <Monogram size={18} />
                  </span>
                )}
                <span className="home-item__text">
                  <strong>{p.name}</strong>
                  <span>{lowStockLabel(p.variants)}</span>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

function TopProducts({ o }: { o: Owner }): React.JSX.Element {
  const top = o.month.topProducts.slice(0, 5)
  return (
    <section className="home-list" aria-labelledby="top-title">
      <h2 id="top-title" className="home-title">
        Mais vendidas do mês
      </h2>
      {top.length === 0 ? (
        <p className="home-list__empty">Nenhuma venda neste mês ainda.</p>
      ) : (
        <ol className="rank">
          {top.map((p, i) => (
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
      )}
    </section>
  )
}

function Stale({ o }: { o: Owner }): React.JSX.Element {
  return (
    <section className="home-list" aria-labelledby="stale-title">
      <h2 id="stale-title" className="home-title">
        Paradas há mais tempo
      </h2>
      {o.stale.length === 0 ? (
        <p className="home-list__empty">Nenhuma peça parada.</p>
      ) : (
        <ul>
          {o.stale.map((p) => (
            <li key={p.productId}>
              <Link to={`/pecas/${p.productId}`} className="home-item home-item--plain">
                <span className="home-item__text">
                  <strong>{p.name}</strong>
                  <span>
                    {plural(p.quantity, 'peça', 'peças')} ·{' '}
                    {p.lastSoldOn
                      ? `sem vender há ${p.idleDays} dias`
                      : `nunca vendeu (${p.idleDays} dias)`}
                  </span>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

/** Início: para a vendedora, o dia dela e o que está acabando; para a dona, o resumo do negócio. */
export function HomePage(): React.JSX.Element {
  const navigate = useNavigate()
  const isOwner = useIsOwner()
  const me = useProfile()
  const dash = useLoad(() => api.dashboard.get())
  const d = dash.data

  return (
    <Page>
      <PageHeader
        title={`Olá, ${me.name.split(' ')[0]}`}
        subtitle={d ? longDate(d.today) : ' '}
        actions={
          <>
            <Button icon="swap" onClick={() => navigate('/troca')}>
              Fazer troca
            </Button>
            <Button variant="primary" icon="sale" onClick={() => navigate('/vender')}>
              Registrar venda
            </Button>
          </>
        }
      />
      {dash.error && (
        <LoadError
          title="Não foi possível carregar o início"
          message={dash.error}
          onRetry={dash.reload}
        />
      )}
      {!d && !dash.error && <Loading />}
      {d && (
        <div className="home" aria-busy={dash.status === 'loading'}>
          <Today d={d} isOwner={isOwner} />
          {d.owner && (
            <>
              <div className="kpis">
                <Realized o={d.owner} today={d.today} />
                <Potential o={d.owner} />
              </div>
              <StockAlerts o={d.owner} threshold={d.lowStockThreshold} />
              <section className="home-chart" aria-labelledby="chart-title">
                <h2 id="chart-title" className="home-title">
                  Vendas por dia — últimos 30 dias
                </h2>
                <DailyBars days={d.owner.daily} />
              </section>
            </>
          )}
          <div className="home-lists">
            <LowStock d={d} />
            {d.owner && <TopProducts o={d.owner} />}
            {d.owner && <Stale o={d.owner} />}
          </div>
        </div>
      )}
    </Page>
  )
}
