import { useState } from 'react'
import type { PaymentMethod } from '@shared/domain'
import { bpToPercent, percentToBp, type FeeRow } from '@shared/history'
import { MAX_INSTALLMENTS } from '@shared/sale'
import { Button } from '../Button'
import { Field } from '../Field'
import { Icon } from '../Icon'
import { PartError } from '../LoadStates'
import { Section } from '../Page'
import { api } from '../../lib/api'
import { useToast } from '../../lib/feedback'
import { useLoad } from '../../lib/useLoad'

const key = (m: PaymentMethod, n: number): string => `${m}:${n}`
const MAIN: { method: PaymentMethod; label: string }[] = [
  { method: 'debito', label: 'Débito' },
  { method: 'credito', label: 'Crédito à vista' },
  { method: 'pix', label: 'Pix' },
  { method: 'outro', label: 'Outro' }
]
const SPLITS = Array.from({ length: MAX_INSTALLMENTS - 1 }, (_, i) => i + 2)

function FeeInput({
  label,
  value,
  placeholder,
  onChange
}: {
  label: string
  value: string
  placeholder?: string
  onChange: (v: string) => void
}): React.JSX.Element {
  const bad = Number.isNaN(percentToBp(value))
  return (
    <div className="fee-input">
      <Field label={label} error={bad ? 'Ex.: 3,49' : null}>
        {({ id, describedBy, invalid }) => (
          <input
            id={id}
            className="input"
            inputMode="decimal"
            aria-describedby={describedBy}
            aria-invalid={invalid}
            placeholder={placeholder ?? '0,00'}
            value={value}
            onChange={(e) => onChange(e.target.value)}
          />
        )}
      </Field>
    </div>
  )
}

function FeesForm({
  initial,
  onSaved
}: {
  initial: FeeRow[]
  onSaved: () => void
}): React.JSX.Element {
  const toast = useToast()
  const start = Object.fromEntries(
    initial.map((r) => [key(r.paymentMethod, r.installments), bpToPercent(r.rateBp)])
  )
  const [values, setValues] = useState<Record<string, string>>(start)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const get = (m: PaymentMethod, n: number): string => values[key(m, n)] ?? ''
  const set = (m: PaymentMethod, n: number) => (v: string) => {
    setValues((old) => ({ ...old, [key(m, n)]: v }))
    setError(null)
  }
  const oneX = get('credito', 1)

  async function save(): Promise<void> {
    const rows: FeeRow[] = []
    for (const [k, text] of Object.entries(values)) {
      const bp = percentToBp(text)
      if (bp === null) continue
      if (Number.isNaN(bp)) return setError('Confira as taxas marcadas em vermelho (ex.: 3,49).')
      const [m, n] = k.split(':')
      rows.push({ paymentMethod: m as PaymentMethod, installments: Number(n), rateBp: bp })
    }
    setSaving(true)
    try {
      await api.fees.save(rows)
      toast('Taxas salvas. Valem para as próximas vendas.')
      onSaved()
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setSaving(false)
    }
  }

  return (
    <>
      <div className="fees">
        {MAIN.map((f) => (
          <FeeInput
            key={f.method}
            label={`${f.label} (%)`}
            value={get(f.method, 1)}
            onChange={set(f.method, 1)}
          />
        ))}
      </div>
      <h3 className="fees-title">Crédito parcelado (%) — vazio usa a taxa do crédito à vista</h3>
      <div className="fees">
        {SPLITS.map((n) => (
          <FeeInput
            key={n}
            label={`${n}x`}
            value={get('credito', n)}
            placeholder={oneX || '0,00'}
            onChange={set('credito', n)}
          />
        ))}
      </div>
      {error && (
        <p className="field__error" role="alert" style={{ marginTop: 'var(--s4)' }}>
          <Icon name="alert" size={15} />
          {error}
        </p>
      )}
      <div style={{ marginTop: 'var(--s5)' }}>
        <Button variant="primary" onClick={() => void save()} loading={saving}>
          Salvar taxas
        </Button>
      </div>
    </>
  )
}

/** Dona: percentual cobrado pela maquininha em cada forma de pagamento. */
export function FeesSection(): React.JSX.Element {
  const fees = useLoad(() => api.fees.list())
  return (
    <Section
      title="Taxas da maquininha"
      text="Percentual descontado em cada forma de pagamento. Só você vê; entra no cálculo do lucro. Mudanças valem para as vendas seguintes."
    >
      {fees.error && <PartError message={fees.error} onRetry={fees.reload} />}
      {fees.data && (
        <FeesForm key={JSON.stringify(fees.data)} initial={fees.data} onSaved={fees.reload} />
      )}
    </Section>
  )
}
