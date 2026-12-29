import { useEffect } from 'react'

const APP = 'Black Cherry'

/** Nome da tela na aba do navegador e no histórico: "Vendas · Black Cherry". */
export function usePageTitle(title: string): void {
  useEffect(() => {
    document.title = title ? `${title} · ${APP}` : APP
    return () => {
      document.title = APP
    }
  }, [title])
}
