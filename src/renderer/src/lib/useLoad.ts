import { useCallback, useEffect, useState } from 'react'
import { failed, loaded, reloading, start, viewFor, type LoadState } from './loadState'

/**
 * Carrega dados da nuvem e expõe reload().
 * `deps`: valores que, ao mudar, disparam um novo carregamento (ex.: filtros, id).
 * Enquanto o novo não chega, os dados anteriores ficam na tela (sem "piscar"), com
 * status 'loading'. Em fichas (peça, venda, cliente) use `keep: false`: não faz
 * sentido mostrar a anterior.
 */
export function useLoad<T>(
  loader: () => Promise<T>,
  deps: (string | number | undefined)[] = [],
  { keep = true }: { keep?: boolean } = {}
): LoadState<T> & { reload: () => void } {
  const key = JSON.stringify(deps)
  const [current, setCurrent] = useState(() => start<T>(key))
  const [tick, setTick] = useState(0)

  useEffect(() => {
    let alive = true
    loader()
      .then((data) => alive && setCurrent(loaded(key, data)))
      .catch((err: Error) => alive && setCurrent((c) => failed(c, key, err.message)))
    return () => {
      alive = false
    }
    // O loader é recriado a cada render; quem decide quando recarregar são tick e key.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tick, key])

  const reload = useCallback(() => {
    setCurrent((c) => reloading(c))
    setTick((t) => t + 1)
  }, [])

  return { ...viewFor(current, key, keep), reload }
}
