import { formatWhatsapp, normalizeWhatsapp, type CustomerInput } from '@shared/customers'
import { SelectField, TextAreaField, TextField } from '../Field'

const MONTHS = [
  'janeiro',
  'fevereiro',
  'março',
  'abril',
  'maio',
  'junho',
  'julho',
  'agosto',
  'setembro',
  'outubro',
  'novembro',
  'dezembro'
]

/**
 * Campos do cadastro da cliente: usados no cadastro rápido da venda (extras
 * recolhidos) e na edição da ficha (tudo aberto).
 */
export function CustomerFields({
  value,
  onChange,
  expanded
}: {
  value: CustomerInput
  onChange: (patch: Partial<CustomerInput>) => void
  /** Ficha: aniversário, Instagram e observação já abertos. */
  expanded?: boolean
}): React.JSX.Element {
  const phone = normalizeWhatsapp(value.whatsapp)
  const extras = (
    <>
      <div className="cust-birth">
        <SelectField
          label="Dia"
          value={value.birthDay ?? ''}
          onChange={(e) => onChange({ birthDay: e.target.value ? Number(e.target.value) : null })}
        >
          <option value="">—</option>
          {Array.from({ length: 31 }, (_, i) => i + 1).map((d) => (
            <option key={d} value={d}>
              {d}
            </option>
          ))}
        </SelectField>
        <SelectField
          label="Mês"
          value={value.birthMonth ?? ''}
          onChange={(e) => onChange({ birthMonth: e.target.value ? Number(e.target.value) : null })}
        >
          <option value="">—</option>
          {MONTHS.map((m, i) => (
            <option key={m} value={i + 1}>
              {m}
            </option>
          ))}
        </SelectField>
        <TextField
          label="Ano"
          inputMode="numeric"
          maxLength={4}
          value={value.birthYear ?? ''}
          onChange={(e) => {
            const digits = e.target.value.replace(/\D/g, '').slice(0, 4)
            onChange({ birthYear: digits ? Number(digits) : null })
          }}
        />
      </div>
      <TextField
        label="Instagram"
        optional
        placeholder="@ana.souza"
        autoComplete="off"
        value={value.instagram}
        maxLength={60}
        onChange={(e) => onChange({ instagram: e.target.value })}
      />
      <TextAreaField
        label="Observação"
        optional
        rows={2}
        value={value.notes}
        maxLength={500}
        hint={expanded ? 'Ex.: prefere tamanho M, gosta de cores escuras.' : undefined}
        onChange={(e) => onChange({ notes: e.target.value })}
      />
    </>
  )
  return (
    <>
      <TextField
        label="Nome"
        value={value.name}
        maxLength={80}
        autoComplete="off"
        autoFocus={!expanded && !value.name}
        onChange={(e) => onChange({ name: e.target.value })}
      />
      <TextField
        label="WhatsApp com DDD"
        type="tel"
        inputMode="tel"
        placeholder="(11) 98765-4321"
        value={value.whatsapp}
        autoComplete="off"
        autoFocus={!expanded && !!value.name && !value.whatsapp}
        hint={
          phone && formatWhatsapp(phone) !== value.whatsapp.trim()
            ? formatWhatsapp(phone)
            : undefined
        }
        onChange={(e) => onChange({ whatsapp: e.target.value })}
      />
      <label className="cust-check">
        <input
          type="checkbox"
          checked={value.acceptsMarketing}
          onChange={(e) => onChange({ acceptsMarketing: e.target.checked })}
        />
        Aceita receber novidades pelo WhatsApp
      </label>
      {expanded ? (
        extras
      ) : (
        <details className="cust-more">
          <summary>Aniversário, Instagram e observação (opcional)</summary>
          {extras}
        </details>
      )}
    </>
  )
}
