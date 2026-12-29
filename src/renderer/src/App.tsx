import type { ReactNode } from 'react'
import { createHashRouter, RouterProvider } from 'react-router'
import { AuthProvider } from './components/AuthProvider'
import { FeedbackProvider } from './components/Feedback'
import { Loading } from './components/LoadStates'
import { EmptyState, Page } from './components/Page'
import { useAuth, useIsOwner } from './lib/auth'
import { CONFIG_ERROR } from './lib/supabase'
import { AppShell } from './layout/AppShell'
import { DesignSystemPage } from './pages/DesignSystem'
import { ErrorPage } from './pages/ErrorPage'
import { LoginPage, StartupProblem, UnreachablePage } from './pages/Login'
import { ReportsPage } from './pages/Reports'
import { PrintReportPage } from './pages/PrintReport'
import { ProductDetailPage } from './pages/ProductDetail'
import { ProductFormPage } from './pages/ProductForm'
import { ProductsPage } from './pages/Products'
import { SellPage } from './pages/Sell'
import { SalesPage } from './pages/Sales'
import { SaleDetailPage } from './pages/SaleDetail'
import { ExchangePage } from './pages/Exchange'
import { SettingsPage } from './pages/Settings'
import { MovementsPage } from './pages/Movements'
import { HomePage } from './pages/Home'
import { FinancePage } from './pages/Finance'
import { AccountPage } from './pages/Account'
import { CustomersPage } from './pages/Customers'
import { CustomerDetailPage } from './pages/CustomerDetail'

/**
 * Telas só da dona. A proteção de verdade está no banco (RLS); aqui só evitamos
 * mostrar uma tela que não funcionaria para a vendedora.
 */
function OwnerOnly({ children }: { children: ReactNode }): React.JSX.Element {
  if (useIsOwner()) return <>{children}</>
  return (
    <Page>
      <EmptyState
        title="Só a dona acessa esta tela"
        text="Se precisar de algo daqui, fale com a dona da loja."
      />
    </Page>
  )
}

// Hash router: o endereço depois do # não vai ao servidor, então a hospedagem não precisa de regras.
const router = createHashRouter([
  // Versão para imprimir/salvar PDF: fora do menu do app (só o documento no papel).
  {
    path: 'imprimir/:doc',
    errorElement: <ErrorPage />,
    element: (
      <OwnerOnly>
        <PrintReportPage />
      </OwnerOnly>
    )
  },
  {
    element: <AppShell />,
    errorElement: <ErrorPage />,
    children: [
      {
        index: true,
        element: <HomePage />
      },
      {
        path: 'vender',
        element: <SellPage />
      },
      { path: 'vendas', element: <SalesPage /> },
      { path: 'vendas/:id', element: <SaleDetailPage /> },
      { path: 'troca', element: <ExchangePage /> },
      { path: 'troca/:number', element: <ExchangePage /> },
      { path: 'pecas', element: <ProductsPage /> },
      { path: 'pecas/:id', element: <ProductDetailPage /> },
      {
        path: 'pecas/:id/editar',
        element: (
          <OwnerOnly>
            <ProductFormPage />
          </OwnerOnly>
        )
      },
      {
        path: 'cadastrar',
        element: (
          <OwnerOnly>
            <ProductFormPage />
          </OwnerOnly>
        )
      },
      {
        path: 'movimentacoes',
        element: <MovementsPage />
      },
      {
        path: 'financeiro',
        element: (
          <OwnerOnly>
            <FinancePage />
          </OwnerOnly>
        )
      },
      {
        path: 'clientes',
        element: (
          <OwnerOnly>
            <CustomersPage />
          </OwnerOnly>
        )
      },
      {
        path: 'clientes/:id',
        element: (
          <OwnerOnly>
            <CustomerDetailPage />
          </OwnerOnly>
        )
      },
      {
        path: 'relatorios',
        element: (
          <OwnerOnly>
            <ReportsPage />
          </OwnerOnly>
        )
      },
      {
        path: 'configuracoes',
        element: (
          <OwnerOnly>
            <SettingsPage />
          </OwnerOnly>
        )
      },
      { path: 'conta', element: <AccountPage /> },
      // Vitrine de componentes para revisão visual; não há link para ela no menu.
      { path: 'design', element: <DesignSystemPage /> },
      { path: '*', element: <ErrorPage notFound /> }
    ]
  }
])

/** Sem login, só a tela de entrar; com login, o app. */
function Gate(): React.JSX.Element | null {
  const { state } = useAuth()
  if (state.status === 'loading') return <Loading label="Abrindo…" />
  if (state.status === 'unreachable') return <UnreachablePage notice={state.notice} />
  if (state.status === 'signedOut') return <LoginPage key={state.notice} notice={state.notice} />
  return <RouterProvider router={router} />
}

export default function App(): React.JSX.Element {
  if (CONFIG_ERROR) return <StartupProblem message={CONFIG_ERROR} />
  return (
    <AuthProvider>
      <FeedbackProvider>
        <Gate />
      </FeedbackProvider>
    </AuthProvider>
  )
}
