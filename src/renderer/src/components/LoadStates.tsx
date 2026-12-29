import type { ReactNode } from 'react'
import { Button } from './Button'
import { EmptyState } from './Page'

/** "Carregando…" que só aparece se demorar (evita piscar quando a internet está boa). */
export function Loading({ label = 'Carregando…' }: { label?: string }): React.JSX.Element {
  return (
    <p className="loading" role="status">
      <span className="btn__spinner" />
      {label}
    </p>
  )
}

/** O mesmo aviso, em uma linha, para uma parte da tela (o resto continua funcionando). */
export function PartError({
  message,
  onRetry
}: {
  message: string
  onRetry: () => void
}): React.JSX.Element {
  return (
    <div className="part-error" role="alert">
      <p className="field__error">{message}</p>
      <Button size="sm" onClick={onRetry}>
        Tentar de novo
      </Button>
    </div>
  )
}

/** Algo não carregou: diz o quê, por quê, e oferece tentar de novo. */
export function LoadError({
  title,
  message,
  onRetry,
  children
}: {
  title: string
  message: string
  onRetry: () => void
  /** Outra saída além de tentar de novo (ex.: voltar para a lista). */
  children?: ReactNode
}): React.JSX.Element {
  return (
    <div role="alert">
      <EmptyState
        title={title}
        text={message}
        action={
          <div className="load-error__actions">
            <Button variant="primary" onClick={onRetry}>
              Tentar de novo
            </Button>
            {children}
          </div>
        }
      />
    </div>
  )
}
