import { Icon } from '../Icon'

/** A busca falhou (internet): diz isso, em vez de "nenhuma cliente encontrada". */
export function SearchError({
  message,
  onRetry
}: {
  message: string
  onRetry: () => void
}): React.JSX.Element {
  return (
    <p className="sell-error" role="alert">
      <Icon name="alert" size={16} />
      <span>
        {message}{' '}
        <button type="button" className="link-btn" onClick={onRetry}>
          Tentar de novo
        </button>
      </span>
    </p>
  )
}
