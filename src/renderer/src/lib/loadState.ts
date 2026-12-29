/**
 * Estado de um carregamento, sem React (testado em tests/loadState.test.ts).
 * Cada resultado guarda a `key` (filtro, período, id) para a qual foi buscado:
 * assim um número antigo nunca aparece com o nome do filtro novo.
 */
export type LoadState<T> =
  | { status: 'loading'; data: T | null; error: null }
  | { status: 'ready'; data: T; error: null }
  | { status: 'error'; data: T | null; error: string }

export interface Loaded<T> {
  key: string
  state: LoadState<T>
}

export const start = <T>(key: string): Loaded<T> => ({
  key,
  state: { status: 'loading', data: null, error: null }
})

export const loaded = <T>(key: string, data: T): Loaded<T> => ({
  key,
  state: { status: 'ready', data, error: null }
})

export const failed = <T>(prev: Loaded<T>, key: string, error: string): Loaded<T> => ({
  key,
  state: { status: 'error', data: prev.key === key ? prev.state.data : null, error }
})

export const reloading = <T>(prev: Loaded<T>): Loaded<T> => ({
  key: prev.key,
  state: { status: 'loading', data: prev.state.data, error: null }
})

/** O que a tela mostra para a `key` atual. `keep`: segura os dados anteriores até os novos chegarem. */
export function viewFor<T>(current: Loaded<T>, key: string, keep: boolean): LoadState<T> {
  if (current.key === key) return current.state
  return { status: 'loading', data: keep ? current.state.data : null, error: null }
}
