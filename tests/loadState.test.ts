import { describe, expect, it } from 'vitest'
import { failed, loaded, start, viewFor } from '../src/renderer/src/lib/loadState'

describe('carregamento das telas', () => {
  const nov = loaded('nov', 100)
  it('mudou o filtro: avisa que está carregando e mantém o número anterior', () => {
    expect(viewFor(nov, 'dez', true)).toEqual({ status: 'loading', data: 100, error: null })
  })
  it('ficha de outra pessoa/peça: não mostra a anterior enquanto carrega', () => {
    expect(viewFor(nov, 'dez', false)).toEqual({ status: 'loading', data: null, error: null })
  })
  it('falhou o filtro novo: não deixa o número antigo com o nome do período novo', () => {
    expect(viewFor(failed(nov, 'dez', 'Sem internet'), 'dez', true)).toEqual({
      status: 'error',
      data: null,
      error: 'Sem internet'
    })
  })
  it('falhou ao atualizar o mesmo filtro: mantém o que já estava certo', () => {
    expect(viewFor(failed(nov, 'nov', 'Sem internet'), 'nov', true)).toEqual({
      status: 'error',
      data: 100,
      error: 'Sem internet'
    })
  })
  it('começo e recarga', () => {
    expect(viewFor(start<number>('nov'), 'nov', true).status).toBe('loading')
    expect(viewFor(nov, 'nov', true)).toEqual({ status: 'ready', data: 100, error: null })
  })
})
