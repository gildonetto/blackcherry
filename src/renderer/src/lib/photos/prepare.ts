/**
 * Prepara uma foto no próprio navegador, antes de enviar:
 *  - corrige a rotação da câmera (EXIF);
 *  - abre HEIC do iPhone (libheif em WebAssembly, carregado só quando precisa);
 *  - reduz para 2000px (ficha da peça) e 640px (miniatura das listas);
 *  - comprime em WebP (ou JPEG, se o navegador não gerar WebP — ex.: Safari).
 */
import { loadPart } from '@shared/lazy'
import { fitInside, isHeicBytes, LARGE_PX, THUMB_PX, type PhotoExt } from '@shared/photoRules'

export interface PreparedPhoto {
  large: Blob
  thumb: Blob
  ext: PhotoExt
}

async function decodeHeic(file: File): Promise<ImageBitmap> {
  const { default: decode } = await loadPart(() => import('heic-decode'))
  const buffer = new Uint8Array(await file.arrayBuffer())
  const { width, height, data } = await decode({ buffer })
  return createImageBitmap(new ImageData(new Uint8ClampedArray(data), width, height))
}

async function decode(file: File): Promise<ImageBitmap> {
  const head = new Uint8Array(await file.slice(0, 12).arrayBuffer())
  if (isHeicBytes(head)) {
    // Safari abre HEIC sozinho; nos outros navegadores usamos a libheif.
    try {
      return await createImageBitmap(file, { imageOrientation: 'from-image' })
    } catch {
      return decodeHeic(file)
    }
  }
  return createImageBitmap(file, { imageOrientation: 'from-image' })
}

function draw(source: CanvasImageSource, width: number, height: number): HTMLCanvasElement {
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('Canvas indisponível')
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(source, 0, 0, width, height)
  return canvas
}

function encode(canvas: HTMLCanvasElement, type: string, quality: number): Promise<Blob> {
  return new Promise((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Falha ao comprimir'))), type, quality)
  )
}

/** Reduz em etapas de no máximo 2× (fica mais nítido que reduzir de uma vez). */
function downscale(source: ImageBitmap | HTMLCanvasElement, max: number): HTMLCanvasElement {
  const target = fitInside(source.width, source.height, max)
  let current: CanvasImageSource = source
  let w = source.width
  let h = source.height
  while (w / 2 > target.width && h / 2 > target.height) {
    w = Math.round(w / 2)
    h = Math.round(h / 2)
    current = draw(current, w, h)
  }
  return draw(current, target.width, target.height)
}

export async function preparePhoto(file: File): Promise<PreparedPhoto> {
  const bitmap = await decode(file)
  try {
    const largeCanvas = downscale(bitmap, LARGE_PX)
    const thumbCanvas = downscale(largeCanvas, THUMB_PX)
    let large = await encode(largeCanvas, 'image/webp', 0.86)
    // Navegador sem WebP devolve PNG: usamos JPEG, que todos geram.
    const ext: PhotoExt = large.type === 'image/webp' ? 'webp' : 'jpg'
    const type = ext === 'webp' ? 'image/webp' : 'image/jpeg'
    if (ext === 'jpg') large = await encode(largeCanvas, type, 0.86)
    const thumb = await encode(thumbCanvas, type, 0.8)
    return { large, thumb, ext }
  } finally {
    bitmap.close()
  }
}
