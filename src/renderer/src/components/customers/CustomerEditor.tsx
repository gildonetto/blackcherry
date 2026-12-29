import { useState } from 'react'
import { customerProblem, type CustomerInput } from '@shared/customers'
import { todaySP } from '@shared/format'
import { Button } from '../Button'
import { Icon } from '../Icon'
import { CustomerFields } from './CustomerFields'

/** Formulário completo da cliente (cadastrar ou editar). `onSave` faz a gravação. */
export function CustomerEditor({
  title,
  initial,
  saveLabel = 'Salvar',
  onSave,
  onCancel
}: {
  title: string
  initial: CustomerInput
  saveLabel?: string
  onSave: (value: CustomerInput) => Promise<void>
  onCancel: () => void
}): React.JSX.Element {
  const [value, setValue] = useState(initial)
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)

  async function save(): Promise<void> {
    const problem = customerProblem(value, Number(todaySP().slice(0, 4)))
    if (problem) {
      setError(problem)
      return
    }
    setSaving(true)
    try {
      await onSave(value)
    } catch (e) {
      setError((e as Error).message)
      setSaving(false)
    }
  }

  return (
    <section className="fin-card cust-edit" aria-labelledby="edit-title">
      <h2 id="edit-title" className="fin-card__title">
        {title}
      </h2>
      <CustomerFields
        expanded
        value={value}
        onChange={(patch) => {
          setValue((v) => ({ ...v, ...patch }))
          setError(null)
        }}
      />
      {error && (
        <p className="sell-error" role="alert">
          <Icon name="alert" size={16} />
          {error}
        </p>
      )}
      <div className="cust-new__buttons">
        <Button variant="ghost" onClick={onCancel}>
          Cancelar
        </Button>
        <Button variant="primary" loading={saving} onClick={() => void save()}>
          {saveLabel}
        </Button>
      </div>
    </section>
  )
}
