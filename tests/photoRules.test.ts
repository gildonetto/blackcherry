import { readFileSync } from 'fs'
import { join } from 'path'
import { describe, expect, it } from 'vitest'
import {
  fitInside,
  isHeicBytes,
  newPhotoPaths,
  photoFileProblem,
  publicPhotoUrl
} from '@shared/photoRules'
import { PHOTO_FILE_RE } from '@shared/schemas'

const head = (name: string): Uint8Array =>
  new Uint8Array(readFileSync(join(import.meta.dirname, 'fixtures', name)).subarray(0, 12))

describe('regras das fotos', () => {
  it('reduz para caber no quadrado, sem aumentar fotos pequenas', () => {
    expect(fitInside(4000, 3000, 2000)).toEqual({ width: 2000, height: 1500 })
    expect(fitInside(3000, 4000, 640)).toEqual({ width: 480, height: 640 })
    expect(fitInside(800, 600, 2000)).toEqual({ width: 800, height: 600 })
  })

  it('reconhece HEIC do iPhone pelo conteúdo, não pela extensão', () => {
    expect(isHeicBytes(head('iphone.heic'))).toBe(true)
    expect(isHeicBytes(head('celular-girada.jpg'))).toBe(false)
    expect(isHeicBytes(new Uint8Array(4))).toBe(false)
  })

  it('recusa o que não é foto e arquivos enormes, com mensagem clara', () => {
    expect(photoFileProblem({ name: 'IMG_1.HEIC', size: 3e6 })).toBeNull()
    expect(photoFileProblem({ name: 'planilha.xlsx', size: 10 })).toMatch(/não é uma foto/)
    expect(photoFileProblem({ name: 'a.jpg', size: 61 * 1024 * 1024 })).toMatch(/grande demais/)
  })

  it('caminhos novos seguem o padrão aceito pelo banco e pelo Storage', () => {
    const p = newPhotoPaths('0b0c4f5e-6f0a-4c43-9d7e-1a2b3c4d5e6f', 'webp')
    expect(p).toEqual({
      file: 'grandes/0b0c4f5e-6f0a-4c43-9d7e-1a2b3c4d5e6f.webp',
      thumb: 'miniaturas/0b0c4f5e-6f0a-4c43-9d7e-1a2b3c4d5e6f.webp'
    })
    expect(PHOTO_FILE_RE.test(p.file) && PHOTO_FILE_RE.test(p.thumb)).toBe(true)
    expect(
      PHOTO_FILE_RE.test(newPhotoPaths('0b0c4f5e-6f0a-4c43-9d7e-1a2b3c4d5e6f', 'jpg').file)
    ).toBe(true)
    expect(PHOTO_FILE_RE.test('grandes/x.webp')).toBe(false)
  })

  it('endereço público da foto', () => {
    expect(publicPhotoUrl('https://abc.supabase.co/', 'grandes/x.webp')).toBe(
      'https://abc.supabase.co/storage/v1/object/public/fotos/grandes/x.webp'
    )
  })
})
