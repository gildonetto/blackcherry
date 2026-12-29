/**
 * Regras das fotos, sem depender do navegador (testáveis no Node).
 * O processamento em si (decodificar, reduzir, comprimir) fica em
 * src/renderer/src/lib/photos/prepare.ts.
 */

export const MAX_PHOTOS = 12
export const LARGE_PX = 2000
export const THUMB_PX = 640
export const MAX_SOURCE_BYTES = 60 * 1024 * 1024
export const PHOTO_BUCKET = 'fotos'
export const PHOTO_EXTENSIONS = ['jpg', 'jpeg', 'png', 'webp', 'heic', 'heif', 'avif']

export type PhotoExt = 'webp' | 'jpg'

/** Tamanho final cabendo num quadrado de `max` px, sem aumentar fotos pequenas. */
export function fitInside(
  width: number,
  height: number,
  max: number
): { width: number; height: number } {
  const scale = Math.min(1, max / Math.max(width, height))
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale))
  }
}

/** Arquivo HEIC/HEIF (iPhone), pela assinatura do arquivo — a extensão pode mentir. */
export function isHeicBytes(head: Uint8Array): boolean {
  if (head.length < 12) return false
  const brand = String.fromCharCode(...head.subarray(8, 12))
  const ftyp = String.fromCharCode(...head.subarray(4, 8))
  return ftyp === 'ftyp' && ['heic', 'heix', 'hevc', 'hevx', 'mif1', 'msf1'].includes(brand)
}

/** Mensagem de recusa antes de abrir o arquivo, ou null se pode tentar. */
export function photoFileProblem(file: { name: string; size: number }): string | null {
  const ext = file.name.split('.').pop()?.toLowerCase() ?? ''
  if (!PHOTO_EXTENSIONS.includes(ext)) {
    return `“${file.name}” não é uma foto. Use arquivos JPG, PNG, WEBP ou HEIC.`
  }
  if (file.size > MAX_SOURCE_BYTES) return `A foto “${file.name}” é grande demais (mais de 60 MB).`
  return null
}

/** Caminhos no Storage para uma foto nova: mesmo id na grande e na miniatura. */
export function newPhotoPaths(id: string, ext: PhotoExt): { file: string; thumb: string } {
  return { file: `grandes/${id}.${ext}`, thumb: `miniaturas/${id}.${ext}` }
}

/** Endereço público de uma foto do bucket. */
export function publicPhotoUrl(supabaseUrl: string, path: string): string {
  return `${supabaseUrl.replace(/\/+$/, '')}/storage/v1/object/public/${PHOTO_BUCKET}/${path}`
}
