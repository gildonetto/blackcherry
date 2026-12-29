import { useSearchParams } from 'react-router'
import { PERIODS, periodRange, type Period } from '@shared/history'
import { todaySP } from '@shared/format'

export interface PeriodState {
  period: Period | 'outro'
  from: string
  to: string
}

/**
 * Período escolhido, guardado no endereço da tela (?p=7dias ou ?de=…&ate=…):
 * ao abrir uma venda e voltar, o filtro continua o mesmo.
 */
export function usePeriod(fallback: Period): [PeriodState, (next: PeriodState) => void] {
  const [params, setParams] = useSearchParams()
  const today = todaySP()
  const p = params.get('p')
  const de = params.get('de')
  const ate = params.get('ate')
  let state: PeriodState
  if (p === 'outro' && de && ate) state = { period: 'outro', from: de, to: ate }
  else {
    const period = p && p in PERIODS ? (p as Period) : fallback
    state = { period, ...periodRange(period, today) }
  }
  const set = (next: PeriodState): void => {
    const q = new URLSearchParams(params)
    q.set('p', next.period)
    if (next.period === 'outro') {
      q.set('de', next.from)
      q.set('ate', next.to)
    } else {
      q.delete('de')
      q.delete('ate')
    }
    setParams(q, { replace: true })
  }
  return [state, set]
}
