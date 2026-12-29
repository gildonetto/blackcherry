import { PERIODS, periodRange, type Period } from '@shared/history'
import type { PeriodState } from '../lib/usePeriod'
import { todaySP } from '@shared/format'

/** Botões de período; "Outro" (datas livres) só quando `custom` (dona). */
export function PeriodPicker({
  value,
  onChange,
  options,
  custom
}: {
  value: PeriodState
  onChange: (next: PeriodState) => void
  options: Period[]
  custom?: boolean
}): React.JSX.Element {
  const today = todaySP()
  return (
    <div className="period">
      <div className="period__chips" role="group" aria-label="Período">
        {options.map((p) => (
          <button
            key={p}
            type="button"
            className="chip"
            aria-pressed={value.period === p}
            onClick={() => onChange({ period: p, ...periodRange(p, today) })}
          >
            {PERIODS[p]}
          </button>
        ))}
        {custom && (
          <button
            type="button"
            className="chip"
            aria-pressed={value.period === 'outro'}
            onClick={() => onChange({ ...value, period: 'outro' })}
          >
            Outras datas
          </button>
        )}
      </div>
      {value.period === 'outro' && (
        <div className="period__dates">
          <label>
            De
            <input
              className="input"
              type="date"
              max={value.to}
              value={value.from}
              onChange={(e) => e.target.value && onChange({ ...value, from: e.target.value })}
            />
          </label>
          <label>
            Até
            <input
              className="input"
              type="date"
              min={value.from}
              max={today}
              value={value.to}
              onChange={(e) => e.target.value && onChange({ ...value, to: e.target.value })}
            />
          </label>
        </div>
      )}
    </div>
  )
}
