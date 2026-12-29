import { useState } from 'react'
import { passwordProblem } from '@shared/users'
import { Button } from '../Button'
import { PasswordField } from '../Field'
import { Section } from '../Page'
import { api } from '../../lib/api'
import { useToast } from '../../lib/feedback'

/** Troca a senha de quem está usando o app. */
export function PasswordSection(): React.JSX.Element {
  const toast = useToast()
  const [pw, setPw] = useState('')
  const [again, setAgain] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)

  async function save(e: React.FormEvent): Promise<void> {
    e.preventDefault()
    const problem = passwordProblem(pw) ?? (pw !== again ? 'As duas senhas não são iguais.' : null)
    if (problem) return setError(problem)
    setSaving(true)
    setError(null)
    try {
      await api.users.changeMyPassword(pw)
      setPw('')
      setAgain('')
      toast('Senha trocada. Use a nova no próximo login.')
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setSaving(false)
    }
  }

  return (
    <Section title="Minha senha" text="Pelo menos 8 caracteres, com letras e números.">
      <form onSubmit={save} className="pw-form">
        <PasswordField
          label="Senha nova"
          autoComplete="new-password"
          value={pw}
          onChange={(e) => {
            setPw(e.target.value)
            setError(null)
          }}
        />
        <PasswordField
          label="Repita a senha nova"
          autoComplete="new-password"
          value={again}
          error={error}
          onChange={(e) => {
            setAgain(e.target.value)
            setError(null)
          }}
        />
        <div>
          <Button type="submit" variant="primary" loading={saving} disabled={!pw || !again}>
            Trocar senha
          </Button>
        </div>
      </form>
    </Section>
  )
}
