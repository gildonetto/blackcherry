import { useState } from 'react'
import { formatBRL } from '@shared/money'
import { shortBRL } from '@shared/dashboard'

type Day = { day: string; netCents: number }

const ddmm = (d: string): string => `${d.slice(8, 10)}/${d.slice(5, 7)}`
const weekday = (d: string): string => {
  const [y, m, dd] = d.split('-').map(Number)
  return new Date(y, m - 1, dd).toLocaleDateString('pt-BR', { weekday: 'short' }).replace('.', '')
}

/** Topo "redondo" do eixo: 1, 2, 2,5 ou 5 × 10ⁿ, acima do maior valor. */
function niceMax(v: number): number {
  if (v <= 0) return 10000
  const pow = 10 ** Math.floor(Math.log10(v))
  const step = [1, 2, 2.5, 5, 10].find((f) => f * pow >= v) ?? 10
  return step * pow
}

/**
 * Vendas por dia (líquidas de devoluções). Uma série só: uma cor, sem legenda;
 * passar o mouse ou tocar numa barra mostra o dia e o valor. Tabela escondida
 * para leitores de tela.
 */
export function DailyBars({ days }: { days: Day[] }): React.JSX.Element {
  const [hover, setHover] = useState<number | null>(null)
  const max = niceMax(Math.max(0, ...days.map((d) => d.netCents)))
  const total = days.reduce((a, d) => a + d.netCents, 0)
  const best = days.reduce((a, d, i) => (d.netCents > days[a].netCents ? i : a), 0)
  const ticks = [max, max / 2, 0]
  const shown = hover ?? null

  return (
    <figure className="bars">
      <div
        className="bars__plot"
        role="img"
        aria-label={`Vendas por dia nos últimos 30 dias: ${formatBRL(total)} no total.`}
      >
        <div className="bars__grid" aria-hidden>
          {ticks.map((t) => (
            <div key={t} className="bars__tick" style={{ bottom: `${(t / max) * 100}%` }}>
              <span>{shortBRL(t)}</span>
            </div>
          ))}
        </div>
        <div className="bars__cols" onMouseLeave={() => setHover(null)}>
          {days.map((d, i) => {
            const h = Math.max(0, d.netCents) / max
            return (
              <button
                key={d.day}
                type="button"
                className={`bars__col${hover === i ? ' is-on' : ''}`}
                aria-label={`${ddmm(d.day)}: ${formatBRL(d.netCents)}`}
                onMouseEnter={() => setHover(i)}
                onFocus={() => setHover(i)}
                onBlur={() => setHover(null)}
                onClick={() => setHover(i)}
              >
                {h > 0 && <span className="bars__bar" style={{ height: `${h * 100}%` }} />}
              </button>
            )
          })}
        </div>
        {shown !== null && (
          <div
            className="bars__tip"
            style={{ left: `${((shown + 0.5) / days.length) * 100}%` }}
            role="status"
          >
            <span>
              {weekday(days[shown].day)}, {ddmm(days[shown].day)}
            </span>
            <strong className="num">{formatBRL(days[shown].netCents)}</strong>
          </div>
        )}
      </div>
      <div className="bars__x" aria-hidden>
        <span>{ddmm(days[0].day)}</span>
        <span>{ddmm(days[Math.floor(days.length / 2)].day)}</span>
        <span>hoje</span>
      </div>
      <figcaption className="bars__caption">
        Total: <strong className="num">{formatBRL(total)}</strong>
        {days[best].netCents > 0 && (
          <>
            {' '}
            · melhor dia: {ddmm(days[best].day)} ({formatBRL(days[best].netCents)})
          </>
        )}
      </figcaption>
      <table className="visually-hidden">
        <caption>Vendas por dia</caption>
        <tbody>
          {days.map((d) => (
            <tr key={d.day}>
              <th scope="row">{ddmm(d.day)}</th>
              <td>{formatBRL(d.netCents)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </figure>
  )
}
