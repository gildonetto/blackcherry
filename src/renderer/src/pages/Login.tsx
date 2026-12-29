import { useState, type FormEvent } from 'react'
import { Button } from '../components/Button'
import { PasswordField, TextField } from '../components/Field'
import { Icon } from '../components/Icon'
import { Lockup } from '../components/Logo'
import { useAuth } from '../lib/auth'
import { usePageTitle } from '../lib/usePageTitle'

export function LoginPage({ notice }: { notice?: string }): React.JSX.Element {
  usePageTitle('Entrar')
  const { signIn } = useAuth()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState<string | null>(notice ?? null)
  const [busy, setBusy] = useState(false)

  const submit = async (e: FormEvent): Promise<void> => {
    e.preventDefault()
    if (!email.trim() || !password) {
      setError('Preencha o e-mail e a senha.')
      return
    }
    setBusy(true)
    setError(null)
    const err = await signIn(email, password)
    setBusy(false)
    if (err) setError(err)
  }

  return (
    <div className="login">
      <aside className="login__brand">
        <Lockup size={48} />
        <p className="login__tagline">Estoque e vendas</p>
      </aside>
      <main className="login__main">
        <form className="login__form" onSubmit={submit} noValidate>
          <h1 className="login__title">Entrar</h1>
          <p className="login__text">
            Use o e-mail e a senha que a dona da loja cadastrou para você.
          </p>
          <TextField
            label="E-mail"
            type="email"
            autoComplete="username"
            autoFocus
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
          <PasswordField
            label="Senha"
            autoComplete="current-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
          {error && (
            <p className="login__error" role="alert">
              <Icon name="alert" size={18} />
              {error}
            </p>
          )}
          <Button type="submit" variant="primary" block loading={busy}>
            Entrar
          </Button>
          <p className="login__help">Esqueceu a senha? Peça para a dona criar uma nova.</p>
        </form>
      </main>
    </div>
  )
}

/** Há um login salvo, mas não deu para conferir o acesso (quase sempre, falta de internet). */
export function UnreachablePage({ notice }: { notice: string }): React.JSX.Element {
  const { retry, signOut } = useAuth()
  const [busy, setBusy] = useState(false)

  const again = async (): Promise<void> => {
    setBusy(true)
    await retry()
    setBusy(false)
  }

  return (
    <div className="login">
      <aside className="login__brand">
        <Lockup size={48} />
      </aside>
      <main className="login__main">
        <div className="login__form">
          <h1 className="login__title">Não foi possível abrir</h1>
          <p className="login__error" role="alert">
            <Icon name="alert" size={18} />
            {notice}
          </p>
          <p className="login__text">Seu login continua salvo neste aparelho.</p>
          <Button variant="primary" block loading={busy} onClick={() => void again()}>
            Tentar de novo
          </Button>
          <Button variant="ghost" block onClick={() => void signOut()}>
            Sair e entrar com outra conta
          </Button>
        </div>
      </main>
    </div>
  )
}

/** Tela inteira para quando o app não consegue nem começar (configuração faltando). */
export function StartupProblem({ message }: { message: string }): React.JSX.Element {
  return (
    <div className="login">
      <aside className="login__brand">
        <Lockup size={48} />
      </aside>
      <main className="login__main">
        <div className="login__form">
          <h1 className="login__title">Falta configurar o app</h1>
          <p className="login__error" role="alert">
            <Icon name="alert" size={18} />
            {message}
          </p>
        </div>
      </main>
    </div>
  )
}
