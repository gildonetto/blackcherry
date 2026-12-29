import { createContext, useContext, type ReactNode } from 'react'

export type ToastKind = 'success' | 'error'
export type ToastFn = (message: string, kind?: ToastKind) => void

export interface ConfirmOptions {
  title: string
  message: ReactNode
  confirmLabel: string
  cancelLabel?: string
  /** Ação irreversível: barra cereja e foco inicial no "Cancelar". */
  danger?: boolean
}
export type ConfirmFn = (options: ConfirmOptions) => Promise<boolean>

export const ToastContext = createContext<ToastFn>(() => {})
export const ConfirmContext = createContext<ConfirmFn>(async () => false)

/** Aviso rápido no canto da tela: toast('Peça salva.') ou toast(msg, 'error'). */
export function useToast(): ToastFn {
  return useContext(ToastContext)
}

/** Pergunta de confirmação: `if (await confirm({...})) { ... }`. */
export function useConfirm(): ConfirmFn {
  return useContext(ConfirmContext)
}
