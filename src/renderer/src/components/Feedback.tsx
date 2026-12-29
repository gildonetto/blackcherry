import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import {
  ConfirmContext,
  ToastContext,
  type ConfirmFn,
  type ConfirmOptions,
  type ToastFn,
  type ToastKind
} from '../lib/feedback'
import { Button } from './Button'
import { Icon } from './Icon'

type Toast = { id: number; message: string; kind: ToastKind }

export function FeedbackProvider({ children }: { children: ReactNode }): React.JSX.Element {
  const [toasts, setToasts] = useState<Toast[]>([])
  const nextId = useRef(1)

  const toast = useCallback<ToastFn>((message, kind = 'success') => {
    const id = nextId.current++
    setToasts((t) => [...t, { id, message, kind }])
    // Erros ficam mais tempo na tela: dá tempo de ler com calma.
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), kind === 'error' ? 8000 : 4000)
  }, [])

  const [pending, setPending] = useState<
    (ConfirmOptions & { resolve: (ok: boolean) => void }) | null
  >(null)
  const confirm = useCallback<ConfirmFn>(
    (options) => new Promise<boolean>((resolve) => setPending({ ...options, resolve })),
    []
  )

  return (
    <ToastContext value={toast}>
      <ConfirmContext value={confirm}>
        {children}
        {pending && (
          <ConfirmDialog
            {...pending}
            onClose={(ok) => {
              pending.resolve(ok)
              setPending(null)
            }}
          />
        )}
        <div className="toasts" role="status" aria-live="polite">
          {toasts.map((t) => (
            <div key={t.id} className={`toast toast--${t.kind}`}>
              <Icon name={t.kind === 'error' ? 'alert' : 'check'} size={18} />
              {t.message}
            </div>
          ))}
        </div>
      </ConfirmContext>
    </ToastContext>
  )
}

function ConfirmDialog({
  title,
  message,
  confirmLabel,
  cancelLabel = 'Cancelar',
  danger,
  onClose
}: ConfirmOptions & { onClose: (ok: boolean) => void }): React.JSX.Element {
  const ref = useRef<HTMLDialogElement>(null)
  const cancelRef = useRef<HTMLButtonElement>(null)
  const confirmRef = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    ref.current?.showModal()
    ;(danger ? cancelRef : confirmRef).current?.focus()
  }, [danger])

  return (
    <dialog
      ref={ref}
      className={`dialog${danger ? ' dialog--danger' : ''}`}
      aria-labelledby="confirm-title"
      onCancel={(e) => {
        e.preventDefault()
        onClose(false)
      }}
    >
      <div className="dialog__body">
        <h2 id="confirm-title" className="dialog__title">
          {title}
        </h2>
        <div className="dialog__text">{message}</div>
      </div>
      <div className="dialog__actions">
        <Button ref={cancelRef} onClick={() => onClose(false)}>
          {cancelLabel}
        </Button>
        <Button
          ref={confirmRef}
          variant={danger ? 'danger' : 'primary'}
          onClick={() => onClose(true)}
        >
          {confirmLabel}
        </Button>
      </div>
    </dialog>
  )
}
