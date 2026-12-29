import { createClient, type SupabaseClient } from '@supabase/supabase-js'

/**
 * Cliente do Supabase com a chave PÚBLICA (anon/publishable), lida do .env.local.
 * Ela pode ficar no app: quem protege os dados é a RLS do banco.
 * A chave secreta (service_role) nunca entra aqui.
 */
const url = import.meta.env.VITE_SUPABASE_URL as string | undefined
const key = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined

/** Chave secreta no formato novo (sb_secret_…) ou antigo (JWT com role service_role). */
function isSecretKey(k: string): boolean {
  if (k.startsWith('sb_secret_')) return true
  try {
    const payload = JSON.parse(atob(k.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')))
    return payload.role === 'service_role'
  } catch {
    return false
  }
}

/** Mensagem para configuração errada (aparece na tela, no lugar do app). */
export const CONFIG_ERROR =
  !url || !key
    ? 'O app não está configurado: falta o arquivo .env.local com VITE_SUPABASE_URL e VITE_SUPABASE_ANON_KEY.'
    : isSecretKey(key)
      ? 'A chave configurada é a SECRETA. Troque no .env.local pela chave pública (publishable/anon).'
      : null

export const SUPABASE_URL = url ?? 'http://localhost'
export const SUPABASE_KEY = CONFIG_ERROR ? 'chave-ausente' : key!

export const supabase: SupabaseClient = createClient(SUPABASE_URL, SUPABASE_KEY, {
  auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false }
})
