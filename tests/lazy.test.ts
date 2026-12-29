import { describe, expect, it } from 'vitest'
import { loadPart, PartLoadError } from '@shared/lazy'

describe('partes do app baixadas na hora', () => {
  it('entrega o módulo quando ele vem', async () => {
    expect(await loadPart(async () => 'ok')).toBe('ok')
  })
  it('falha vira aviso em português, com o erro original guardado para o suporte', async () => {
    const original = new TypeError('Failed to fetch dynamically imported module: /assets/x.js')
    const e = await loadPart(() => Promise.reject(original)).catch((x: Error) => x)
    expect(e).toBeInstanceOf(PartLoadError)
    expect((e as Error).message).toMatch(/recarregue a página/)
    expect((e as Error).cause).toBe(original)
  })
})
