import { describe, expect, it } from 'vitest'
import type { Profile } from '@shared/domain'
import { ACCESS_OFF, afterProfile, type AuthState } from '../src/renderer/src/lib/authState'

const ana: Profile = { id: 'ana', name: 'Ana', role: 'dona', active: true }
const inA: AuthState = { status: 'signedIn', profile: ana }
const netError = { message: 'TypeError: Failed to fetch' }

describe('login depois de buscar o perfil', () => {
  it('perfil ativo entra', () => {
    expect(afterProfile({ status: 'loading' }, 'ana', { data: ana, error: null })).toEqual({
      state: inA,
      signOut: false
    })
  })
  it('internet caiu com ela já dentro: continua na tela, sem perder o que fazia', () => {
    const r = afterProfile(inA, 'ana', { data: null, error: netError })
    expect(r.state).toBe(inA)
    expect(r.signOut).toBe(false)
  })
  it('internet caiu ao abrir: oferece tentar de novo, sem apagar o login', () => {
    const r = afterProfile({ status: 'loading' }, 'ana', { data: null, error: netError })
    expect(r.state.status).toBe('unreachable')
    expect(r.signOut).toBe(false)
  })
  it('erro ao trocar de usuária não mostra os dados da anterior', () => {
    const r = afterProfile(inA, 'bia', { data: null, error: netError })
    expect(r.state.status).toBe('unreachable')
  })
  it('acesso desativado ou perfil apagado sai, mesmo já estando dentro', () => {
    for (const data of [{ ...ana, active: false }, null]) {
      const r = afterProfile(inA, 'ana', { data, error: null })
      expect(r).toEqual({ state: { status: 'signedOut', notice: ACCESS_OFF }, signOut: true })
    }
  })
  it('nada mudou: devolve o mesmo estado (a tela não redesenha à toa)', () => {
    expect(afterProfile(inA, 'ana', { data: { ...ana }, error: null }).state).toBe(inA)
  })
  it('papel mudou: atualiza', () => {
    const r = afterProfile(inA, 'ana', { data: { ...ana, role: 'vendedora' }, error: null })
    expect(r.state).toEqual({ status: 'signedIn', profile: { ...ana, role: 'vendedora' } })
  })
})
