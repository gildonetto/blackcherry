/**
 * Decisões do login, sem React nem rede (testadas em tests/authState.test.ts).
 * Regra: só sai da conta quem perdeu o acesso. Falha de internet nunca tira
 * ninguém da tela nem apaga o login do aparelho.
 */
import type { Profile } from '@shared/domain'
import { friendlyDbError, type DbErrorLike } from '@shared/dbErrors'

export type AuthState =
  | { status: 'loading' }
  | { status: 'signedOut'; notice?: string }
  /** Há um login salvo, mas não deu para conferir o acesso (sem internet, por exemplo). */
  | { status: 'unreachable'; notice: string }
  | { status: 'signedIn'; profile: Profile }

export const ACCESS_OFF = 'Seu acesso está desativado. Fale com a dona da loja.'

const sameProfile = (a: Profile, b: Profile): boolean =>
  a.id === b.id && a.name === b.name && a.role === b.role && a.active === b.active

/** Próximo estado depois de buscar o perfil de `userId`. */
export function afterProfile(
  prev: AuthState,
  userId: string,
  result: { data: Profile | null; error: DbErrorLike | null }
): { state: AuthState; signOut: boolean } {
  const inside = prev.status === 'signedIn' && prev.profile.id === userId ? prev : null
  if (result.error) {
    return {
      state: inside ?? { status: 'unreachable', notice: friendlyDbError(result.error) },
      signOut: false
    }
  }
  if (!result.data?.active) {
    return { state: { status: 'signedOut', notice: ACCESS_OFF }, signOut: true }
  }
  const state: AuthState =
    inside && sameProfile(inside.profile, result.data)
      ? inside
      : { status: 'signedIn', profile: result.data }
  return { state, signOut: false }
}
