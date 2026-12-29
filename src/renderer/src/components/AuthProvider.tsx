import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { isAuthRetryableFetchError } from '@supabase/supabase-js'
import type { Profile } from '@shared/domain'
import { friendlyDbError } from '@shared/dbErrors'
import { supabase } from '../lib/supabase'
import { AuthContext } from '../lib/auth'
import { afterProfile, type AuthState } from '../lib/authState'
import { api } from '../lib/api'

const CLEANUP_KEY = 'bc:limpeza-fotos'

/** Uma vez por dia, quando a dona entra: apaga fotos de cadastros abandonados. */
function cleanupPhotosDaily(): void {
  const last = Number(localStorage.getItem(CLEANUP_KEY) ?? 0)
  if (Date.now() - last < 86_400_000) return
  localStorage.setItem(CLEANUP_KEY, String(Date.now()))
  api.photos
    .cleanupOrphans()
    .then((n) => n > 0 && console.info(`${n} fotos sem uso apagadas`))
    .catch((err) => console.error(err))
}

/** Sai só deste aparelho: o login guardado aqui é apagado mesmo sem internet. */
async function signOutHere(): Promise<void> {
  await supabase.auth.signOut({ scope: 'local' })
}

/** Mantém a sessão (fica logada entre aberturas do app) e o perfil de quem entrou. */
export function AuthProvider({ children }: { children: ReactNode }): React.JSX.Element {
  const [state, setState] = useState<AuthState>({ status: 'loading' })
  /** Estado mais recente, para decidir sem esperar a tela redesenhar. */
  const latest = useRef(state)
  /** Só a última conferência vale: uma resposta atrasada não desfaz a saída da conta. */
  const turn = useRef(0)

  const check = useCallback(async (): Promise<void> => {
    const mine = ++turn.current
    const set = (next: AuthState): boolean => {
      if (turn.current !== mine) return false
      latest.current = next
      setState(next)
      return true
    }
    try {
      const { data, error } = await supabase.auth.getSession()
      if (error && isAuthRetryableFetchError(error)) throw error
      if (!data.session) {
        set(latest.current.status === 'signedOut' ? latest.current : { status: 'signedOut' })
        return
      }
      // O aparelho já sabe que está sem internet: avisa na hora, sem tentar por vários segundos.
      if (!navigator.onLine) throw new TypeError('Failed to fetch')
      const userId = data.session.user.id
      const profile = await supabase
        .from('profiles')
        .select('id, name, role, active')
        .eq('id', userId)
        .maybeSingle<Profile>()
      const next = afterProfile(latest.current, userId, profile)
      if (!set(next.state)) return
      if (next.signOut) await signOutHere()
      else if (next.state.status === 'signedIn' && next.state.profile.role === 'dona') {
        cleanupPhotosDaily()
      }
    } catch (err) {
      // Sem internet para renovar o login: quem já está dentro continua na tela.
      if (latest.current.status === 'signedIn') return
      set({ status: 'unreachable', notice: friendlyDbError(err as Error) })
    }
  }, [])

  const cancel = useCallback((): void => {
    turn.current += 1
  }, [])

  useEffect(() => {
    const { data } = supabase.auth.onAuthStateChange((event) => {
      const changed = event === 'INITIAL_SESSION' || event === 'SIGNED_IN' || event === 'SIGNED_OUT'
      const cameBack = event === 'TOKEN_REFRESHED' && latest.current.status !== 'signedIn'
      // Chamar o Supabase dentro deste aviso pode travar: adiamos para depois.
      if (changed || cameBack) setTimeout(() => void check(), 0)
    })
    const online = (): void => {
      if (latest.current.status === 'unreachable') void check()
    }
    window.addEventListener('online', online)
    return () => {
      cancel()
      data.subscription.unsubscribe()
      window.removeEventListener('online', online)
    }
  }, [check, cancel])

  const signIn = useCallback(async (email: string, password: string) => {
    const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password })
    return error ? friendlyDbError(error) : null
  }, [])

  const value = useMemo(
    () => ({ state, signIn, signOut: signOutHere, retry: check }),
    [state, signIn, check]
  )
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}
