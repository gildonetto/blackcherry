import { createContext, useContext } from 'react'
import type { Profile } from '@shared/domain'
import type { AuthState } from './authState'

export interface AuthContextValue {
  state: AuthState
  /** Devolve null se deu certo, ou a mensagem de erro para mostrar. */
  signIn(email: string, password: string): Promise<string | null>
  /** Sai só deste aparelho; funciona mesmo sem internet. */
  signOut(): Promise<void>
  /** Confere o acesso de novo (depois de uma falha de internet). */
  retry(): Promise<void>
}

export const AuthContext = createContext<AuthContextValue>({
  state: { status: 'loading' },
  signIn: async () => 'Indisponível',
  signOut: async () => {},
  retry: async () => {}
})

export function useAuth(): AuthContextValue {
  return useContext(AuthContext)
}

/** Usuária logada (as telas internas só existem com login). */
export function useProfile(): Profile {
  const { state } = useAuth()
  if (state.status !== 'signedIn') throw new Error('Tela interna aberta sem login.')
  return state.profile
}

/** Dona vê custo, lucro, margem, financeiro e pode cadastrar/editar. */
export function useIsOwner(): boolean {
  const { state } = useAuth()
  return state.status === 'signedIn' && state.profile.role === 'dona'
}
