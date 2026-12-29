import { useState } from 'react'
import { ROLE_LABEL, type Profile, type Role } from '@shared/domain'
import { newUserProblem } from '@shared/users'
import { Button } from '../Button'
import { TextField } from '../Field'
import { Icon } from '../Icon'
import { PartError } from '../LoadStates'
import { Section } from '../Page'
import { api } from '../../lib/api'
import { useProfile } from '../../lib/auth'
import { useConfirm, useToast } from '../../lib/feedback'
import { useLoad } from '../../lib/useLoad'

function NewUserForm({
  onCreated,
  onClose
}: {
  onCreated: () => void
  onClose: () => void
}): React.JSX.Element {
  const toast = useToast()
  const [form, setForm] = useState({ name: '', email: '', password: '' })
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const field = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement>) => {
    setForm({ ...form, [k]: e.target.value })
    setError(null)
  }

  async function save(e: React.FormEvent): Promise<void> {
    e.preventDefault()
    const problem = newUserProblem(form)
    if (problem) return setError(problem)
    setSaving(true)
    try {
      await api.users.create({
        name: form.name.trim(),
        email: form.email.trim(),
        password: form.password
      })
      toast(`Login de ${form.name.trim()} criado. Passe o e-mail e a senha para ela.`)
      onCreated()
      onClose()
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setSaving(false)
    }
  }

  return (
    <form className="user-new" onSubmit={save}>
      <TextField label="Nome" value={form.name} maxLength={80} autoFocus onChange={field('name')} />
      <TextField
        label="E-mail"
        type="email"
        autoComplete="off"
        value={form.email}
        onChange={field('email')}
      />
      <TextField
        label="Senha inicial"
        hint="8+ caracteres, letras e números. Ela pode trocar depois em “Minha conta”."
        type="text"
        autoComplete="off"
        value={form.password}
        onChange={field('password')}
      />
      {error && (
        <p className="field__error" role="alert">
          <Icon name="alert" size={15} />
          {error}
        </p>
      )}
      <div className="sale-cancel__buttons">
        <Button variant="ghost" onClick={onClose}>
          Cancelar
        </Button>
        <Button type="submit" variant="primary" loading={saving}>
          Criar login
        </Button>
      </div>
    </form>
  )
}

/** Dona: quem usa o app, papel de cada uma e acesso ligado ou desligado. */
export function UsersSection(): React.JSX.Element {
  const me = useProfile()
  const toast = useToast()
  const confirm = useConfirm()
  const users = useLoad(() => api.users.list())
  const [adding, setAdding] = useState(false)
  const [busy, setBusy] = useState<string | null>(null)

  async function change(u: Profile, role: Role, active: boolean): Promise<void> {
    if (role === 'dona' && u.role !== 'dona') {
      const ok = await confirm({
        title: `Tornar ${u.name} dona?`,
        message: 'Ela passa a ver custos, lucro e financeiro, e pode mudar tudo no app.',
        confirmLabel: 'Tornar dona'
      })
      if (!ok) return
    }
    if (!active && u.active) {
      const ok = await confirm({
        title: `Desligar o acesso de ${u.name}?`,
        message:
          'Ela não consegue mais entrar. As vendas dela continuam nos relatórios. Dá para religar depois.',
        confirmLabel: 'Desligar acesso',
        danger: true
      })
      if (!ok) return
    }
    setBusy(u.id)
    try {
      await api.users.setRole(u.id, role, active)
      toast(
        `${u.name}: ${ROLE_LABEL[role].toLowerCase()}, acesso ${active ? 'ligado' : 'desligado'}.`
      )
      users.reload()
    } catch (err) {
      toast((err as Error).message, 'error')
    } finally {
      setBusy(null)
    }
  }

  return (
    <Section
      title="Usuárias"
      text="Quem entra no app. Vendedora registra vendas e trocas e vê estoque e preço de venda; não vê custo, lucro nem financeiro."
    >
      {!adding ? (
        <div style={{ marginBottom: 'var(--s5)' }}>
          <Button variant="primary" icon="add" onClick={() => setAdding(true)}>
            Nova vendedora
          </Button>
        </div>
      ) : (
        <NewUserForm onCreated={users.reload} onClose={() => setAdding(false)} />
      )}
      {users.error && <PartError message={users.error} onRetry={users.reload} />}
      <div className="rows" style={{ maxWidth: 720 }}>
        {users.data?.map((u) => {
          const self = u.id === me.id
          return (
            <div key={u.id} className={`row user-row${u.active ? '' : ' is-off'}`}>
              <div className="row__main">
                <div style={{ fontWeight: 600 }}>
                  {u.name}
                  {self && ' (você)'}
                </div>
                <div className="row__meta">{u.active ? 'Acesso ligado' : 'Acesso desligado'}</div>
              </div>
              <select
                className="input user-row__role"
                aria-label={`Papel de ${u.name}`}
                value={u.role}
                disabled={self || busy === u.id}
                onChange={(e) => void change(u, e.target.value as Role, u.active)}
              >
                {(Object.keys(ROLE_LABEL) as Role[]).map((r) => (
                  <option key={r} value={r}>
                    {ROLE_LABEL[r]}
                  </option>
                ))}
              </select>
              {self ? (
                <span className="user-row__gap" />
              ) : (
                <Button
                  size="sm"
                  variant="ghost"
                  loading={busy === u.id}
                  onClick={() => void change(u, u.role, !u.active)}
                >
                  {u.active ? 'Desligar' : 'Religar'}
                </Button>
              )}
            </div>
          )
        })}
      </div>
    </Section>
  )
}
