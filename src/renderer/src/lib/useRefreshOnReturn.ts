import { useEffect, useRef } from 'react'

/** Trocar de aba por um instante não recarrega nada; depois disso, os dados podem ter mudado. */
const STALE_MS = 60_000

/**
 * Recarrega quando a pessoa volta para o app (celular desbloqueado, aba reaberta):
 * a outra pode ter vendido ou cadastrado peças nesse meio-tempo.
 */
export function useRefreshOnReturn(reload: () => void): void {
  const latest = useRef(reload)
  useEffect(() => {
    latest.current = reload
  })
  useEffect(() => {
    let hiddenAt = 0
    const onChange = (): void => {
      if (document.visibilityState === 'hidden') hiddenAt = Date.now()
      else if (hiddenAt && Date.now() - hiddenAt > STALE_MS) latest.current()
    }
    document.addEventListener('visibilitychange', onChange)
    return () => document.removeEventListener('visibilitychange', onChange)
  }, [])
}
