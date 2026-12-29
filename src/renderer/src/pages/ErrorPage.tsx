import { isRouteErrorResponse, useNavigate, useRouteError } from 'react-router'
import { Button } from '../components/Button'
import { EmptyState, Page } from '../components/Page'

/** Texto técnico do erro, para quem for dar suporte (fica recolhido). */
function technicalDetail(error: unknown): string {
  if (error instanceof Error) return `${error.name}: ${error.message}\n\n${error.stack ?? ''}`
  if (isRouteErrorResponse(error)) return `${error.status} ${error.statusText}`
  return String(error)
}

/**
 * Exibida quando uma tela falha ao abrir. Em vez de uma mensagem técnica em
 * inglês, explica em português e oferece um caminho de volta.
 */
export function ErrorPage({ notFound: forceNotFound }: { notFound?: boolean }): React.JSX.Element {
  const error = useRouteError()
  const navigate = useNavigate()
  const notFound = forceNotFound || (isRouteErrorResponse(error) && error.status === 404)
  if (!notFound) console.error(error)

  return (
    <Page>
      <EmptyState
        title={notFound ? 'Esta tela não existe' : 'Algo deu errado nesta tela'}
        text={
          notFound
            ? 'Use o menu para escolher para onde ir.'
            : 'Seus dados estão seguros. Clique em “Recarregar”; se o problema continuar, feche e abra o app.'
        }
        action={
          notFound ? (
            <Button variant="primary" icon="home" onClick={() => navigate('/')}>
              Voltar ao início
            </Button>
          ) : (
            <div style={{ display: 'flex', gap: 'var(--s3)' }}>
              <Button variant="primary" onClick={() => location.reload()}>
                Recarregar
              </Button>
              <Button icon="home" onClick={() => navigate('/')}>
                Voltar ao início
              </Button>
            </div>
          )
        }
      />
      {!notFound && (
        <details style={{ marginTop: 'var(--s6)', color: 'var(--text-3)' }}>
          <summary style={{ cursor: 'pointer' }}>Detalhes técnicos (para suporte)</summary>
          <pre style={{ whiteSpace: 'pre-wrap', fontSize: 'var(--fs-xs)', marginTop: 'var(--s3)' }}>
            {technicalDetail(error)}
          </pre>
        </details>
      )}
    </Page>
  )
}
