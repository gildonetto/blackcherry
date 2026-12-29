/**
 * Fotos no Supabase Storage (bucket "fotos"). Quem pode enviar/apagar é
 * decidido no banco (só a dona); aqui só preparamos e enviamos.
 */
import type { SupabaseClient } from '@supabase/supabase-js'
import type { PhotoApi } from '@shared/api'
import type { PhotoFiles, PhotoImportResult } from '@shared/domain'
import { PartLoadError } from '@shared/lazy'
import { friendlyDbError } from '@shared/dbErrors'
import {
  newPhotoPaths,
  PHOTO_BUCKET,
  photoFileProblem,
  publicPhotoUrl,
  type PhotoExt
} from '@shared/photoRules'
import { PHOTO_FILE_RE } from '@shared/schemas'
import { SUPABASE_URL } from '../supabase'
import { preparePhoto } from './prepare'

const ONE_YEAR = '31536000' // nomes nunca se repetem: o navegador pode guardar para sempre

const extOf = (path: string): PhotoExt => (path.endsWith('.jpg') ? 'jpg' : 'webp')

export function createPhotoStore(sb: SupabaseClient): PhotoApi {
  const bucket = (): ReturnType<SupabaseClient['storage']['from']> => sb.storage.from(PHOTO_BUCKET)

  async function put(path: string, blob: Blob): Promise<void> {
    const { error } = await bucket().upload(path, blob, {
      contentType: blob.type,
      cacheControl: ONE_YEAR,
      upsert: false
    })
    if (error) throw error
  }

  async function remove(photos: PhotoFiles[]): Promise<void> {
    const paths = photos.flatMap((p) => [p.file, p.thumb])
    if (paths.length === 0) return
    const { error } = await bucket().remove(paths)
    if (error) throw new Error(friendlyDbError(error))
  }

  async function uploadOne(file: File): Promise<PhotoFiles> {
    const problem = photoFileProblem(file)
    if (problem) throw new Error(problem)
    let prepared
    try {
      prepared = await preparePhoto(file)
    } catch (err) {
      console.error(err)
      if (err instanceof PartLoadError) throw err
      throw new Error(
        `Não foi possível abrir a foto “${file.name}”. Ela pode estar danificada — tente exportá-la de novo do celular.`,
        { cause: err }
      )
    }
    const paths = newPhotoPaths(crypto.randomUUID(), prepared.ext)
    try {
      await put(paths.file, prepared.large)
      await put(paths.thumb, prepared.thumb)
    } catch (err) {
      console.error(err)
      await remove([paths]).catch(() => {})
      throw new Error(`Não foi possível enviar “${file.name}”. ${friendlyDbError(err as never)}`, {
        cause: err
      })
    }
    return paths
  }

  return {
    async upload(files): Promise<PhotoImportResult> {
      const result: PhotoImportResult = { photos: [], errors: [] }
      for (const f of files) {
        try {
          result.photos.push(await uploadOne(f))
        } catch (err) {
          result.errors.push((err as Error).message)
        }
      }
      return result
    },

    async existing(photos) {
      const checks = await Promise.all(
        photos.map(async (p) => {
          if (!PHOTO_FILE_RE.test(p.file) || !PHOTO_FILE_RE.test(p.thumb)) return false
          try {
            const r = await fetch(publicPhotoUrl(SUPABASE_URL, p.thumb), { method: 'HEAD' })
            return r.ok
          } catch {
            return false
          }
        })
      )
      return photos.filter((_, i) => checks[i])
    },

    async copy(photos) {
      const copies: PhotoFiles[] = []
      try {
        for (const p of photos) {
          const c = newPhotoPaths(crypto.randomUUID(), extOf(p.file))
          for (const [from, to] of [
            [p.file, c.file],
            [p.thumb, c.thumb]
          ]) {
            const { error } = await bucket().copy(from, to)
            if (error) throw error
          }
          copies.push(c)
        }
        return copies
      } catch (err) {
        console.error(err)
        await remove(copies).catch(() => {})
        throw new Error(friendlyDbError(err as never), { cause: err })
      }
    },

    remove,

    async cleanupOrphans() {
      const { data, error } = await sb.rpc('orphan_photos')
      if (error || !Array.isArray(data) || data.length === 0) return 0
      const { error: rmError } = await bucket().remove(data as string[])
      return rmError ? 0 : data.length
    }
  }
}
