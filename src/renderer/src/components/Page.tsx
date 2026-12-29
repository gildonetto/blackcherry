import type { ReactNode } from 'react'
import { formatBRL, type Cents } from '@shared/money'
import { STOCK_STATUS_LABEL, type StockStatus } from '@shared/domain'
import { Monogram } from './Logo'
import { usePageTitle } from '../lib/usePageTitle'

export function Page({ children }: { children: ReactNode }): React.JSX.Element {
  return <div className="page">{children}</div>
}

export function PageHeader({
  title,
  subtitle,
  actions
}: {
  title: string
  subtitle?: ReactNode
  actions?: ReactNode
}): React.JSX.Element {
  usePageTitle(title)
  return (
    <header className="page-header">
      <div>
        <h1 className="page-header__title">{title}</h1>
        {subtitle && <p className="page-header__subtitle">{subtitle}</p>}
      </div>
      {actions && <div className="page-header__actions">{actions}</div>}
    </header>
  )
}

export function Section({
  title,
  text,
  children
}: {
  title: string
  text?: ReactNode
  children: ReactNode
}): React.JSX.Element {
  return (
    <section className="section">
      <div>
        <h2 className="section__title">{title}</h2>
        {text && <p className="section__text">{text}</p>}
      </div>
      <div>{children}</div>
    </section>
  )
}

export function EmptyState({
  title,
  text,
  action
}: {
  title: string
  text?: ReactNode
  action?: ReactNode
}): React.JSX.Element {
  return (
    <div className="empty">
      <span className="empty__mark">
        <Monogram size={56} />
      </span>
      <h2 className="empty__title">{title}</h2>
      {text && <p className="empty__text">{text}</p>}
      {action}
    </div>
  )
}

export function StatusBadge({ status }: { status: StockStatus }): React.JSX.Element {
  return <span className={`badge badge--${status}`}>{STOCK_STATUS_LABEL[status]}</span>
}

export function Money({
  cents,
  className
}: {
  cents: Cents
  className?: string
}): React.JSX.Element {
  return <span className={['num', className].filter(Boolean).join(' ')}>{formatBRL(cents)}</span>
}
