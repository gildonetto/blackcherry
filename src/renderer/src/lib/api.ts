import type { Api } from '@shared/api'
import { publicPhotoUrl } from '@shared/photoRules'
import { createSupabaseDataApi } from './data/supabaseApi'
import { createPhotoStore } from './photos/storage'
import { supabase, SUPABASE_KEY, SUPABASE_URL } from './supabase'

/**
 * Ponto único que as telas usam: `api.products.list()`, `api.photos.upload()`…
 * Dados e fotos vêm do Supabase.
 */
const photos = createPhotoStore(supabase)

export const api: Api = {
  ...createSupabaseDataApi(supabase, photos, { url: SUPABASE_URL, key: SUPABASE_KEY }),
  photos
}

/** Endereço para exibir uma foto (grande ou miniatura) numa <img>. */
export const photoUrl = (path: string): string => publicPhotoUrl(SUPABASE_URL, path)
