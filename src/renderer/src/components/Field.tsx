import {
  useId,
  useState,
  type InputHTMLAttributes,
  type ReactNode,
  type SelectHTMLAttributes,
  type TextareaHTMLAttributes
} from 'react'
import { centsFromDigits, type Cents } from '@shared/money'
import { Icon } from './Icon'

interface FieldProps {
  label: string
  hint?: ReactNode
  error?: string | null
  optional?: boolean
  children: (ids: { id: string; describedBy?: string; invalid: boolean }) => ReactNode
}

/** Rótulo + controle + dica + erro, com a acessibilidade ligada corretamente. */
export function Field({ label, hint, error, optional, children }: FieldProps): React.JSX.Element {
  const id = useId()
  const hintId = hint ? `${id}-hint` : undefined
  const errorId = error ? `${id}-error` : undefined
  const describedBy = [errorId, hintId].filter(Boolean).join(' ') || undefined
  return (
    <div className="field">
      <label className="field__label" htmlFor={id}>
        {label}
        {optional && <span className="field__optional"> (opcional)</span>}
      </label>
      {children({ id, describedBy, invalid: !!error })}
      {error && (
        <span className="field__error" id={errorId} role="alert">
          <Icon name="alert" size={15} />
          {error}
        </span>
      )}
      {hint && !error && (
        <span className="field__hint" id={hintId}>
          {hint}
        </span>
      )}
    </div>
  )
}

type Base = Omit<FieldProps, 'children'>

export function TextField({
  label,
  hint,
  error,
  optional,
  ...input
}: Base & InputHTMLAttributes<HTMLInputElement>): React.JSX.Element {
  return (
    <Field label={label} hint={hint} error={error} optional={optional}>
      {({ id, describedBy, invalid }) => (
        <input
          id={id}
          className="input"
          aria-describedby={describedBy}
          aria-invalid={invalid}
          {...input}
        />
      )}
    </Field>
  )
}

/** Senha com botão para mostrar o que foi digitado (erro de digitação é a falha mais comum). */
export function PasswordField({
  label,
  hint,
  error,
  ...input
}: Omit<Base, 'optional'> &
  Omit<InputHTMLAttributes<HTMLInputElement>, 'type'>): React.JSX.Element {
  const [shown, setShown] = useState(false)
  return (
    <Field label={label} hint={hint} error={error}>
      {({ id, describedBy, invalid }) => (
        <span className="input-password">
          <input
            id={id}
            className="input"
            type={shown ? 'text' : 'password'}
            autoCapitalize="none"
            spellCheck={false}
            aria-describedby={describedBy}
            aria-invalid={invalid}
            {...input}
          />
          <button
            type="button"
            className="link-btn"
            aria-pressed={shown}
            aria-label={shown ? 'Esconder o que foi digitado' : 'Mostrar o que foi digitado'}
            onClick={() => setShown(!shown)}
          >
            {shown ? 'Esconder' : 'Mostrar'}
          </button>
        </span>
      )}
    </Field>
  )
}

export function TextAreaField({
  label,
  hint,
  error,
  optional,
  ...input
}: Base & TextareaHTMLAttributes<HTMLTextAreaElement>): React.JSX.Element {
  return (
    <Field label={label} hint={hint} error={error} optional={optional}>
      {({ id, describedBy, invalid }) => (
        <textarea
          id={id}
          className="input"
          aria-describedby={describedBy}
          aria-invalid={invalid}
          {...input}
        />
      )}
    </Field>
  )
}

export function SelectField({
  label,
  hint,
  error,
  optional,
  children,
  ...select
}: Base & SelectHTMLAttributes<HTMLSelectElement>): React.JSX.Element {
  return (
    <Field label={label} hint={hint} error={error} optional={optional}>
      {({ id, describedBy, invalid }) => (
        <select
          id={id}
          className="input"
          aria-describedby={describedBy}
          aria-invalid={invalid}
          {...select}
        >
          {children}
        </select>
      )}
    </Field>
  )
}

/**
 * Campo de dinheiro como em app de banco: ela digita só números e eles
 * preenchem da direita (1-2-9-9-0 → R$ 129,90). Sem vírgula, sem ambiguidade.
 */
type MoneyProps = {
  value: Cents
  onChange: (cents: Cents) => void
} & Omit<InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange' | 'type'>

/** Só o campo de dinheiro, sem rótulo (para tabelas). */
export function MoneyInput({ value, onChange, ...rest }: MoneyProps): React.JSX.Element {
  const shown = (value / 100).toLocaleString('pt-BR', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  })
  return (
    <div className="input-affix">
      <span className="input-affix__prefix">R$</span>
      <input
        className="input"
        inputMode="numeric"
        autoComplete="off"
        value={shown}
        onChange={(e) => onChange(centsFromDigits(e.target.value))}
        onFocus={(e) => {
          // Cursor sempre no fim: é ali que os dígitos entram.
          const el = e.currentTarget
          requestAnimationFrame(() => el.setSelectionRange(el.value.length, el.value.length))
        }}
        {...rest}
      />
    </div>
  )
}

export function MoneyField({
  label,
  hint,
  error,
  optional,
  ...money
}: Base & MoneyProps): React.JSX.Element {
  return (
    <Field label={label} hint={hint} error={error} optional={optional}>
      {({ id, describedBy, invalid }) => (
        <MoneyInput id={id} aria-describedby={describedBy} aria-invalid={invalid} {...money} />
      )}
    </Field>
  )
}

/** Número inteiro (quantidades, dias). Vazio enquanto ela apaga para redigitar. */
export function IntegerField({
  label,
  hint,
  error,
  optional,
  value,
  onChange,
  ...rest
}: Base & {
  value: number | null
  onChange: (n: number | null) => void
} & Omit<InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange' | 'type'>): React.JSX.Element {
  return (
    <Field label={label} hint={hint} error={error} optional={optional}>
      {({ id, describedBy, invalid }) => (
        <input
          id={id}
          className="input num"
          inputMode="numeric"
          autoComplete="off"
          aria-describedby={describedBy}
          aria-invalid={invalid}
          value={value ?? ''}
          onChange={(e) => {
            const digits = e.target.value.replace(/\D/g, '').slice(0, 6)
            onChange(digits === '' ? null : Number(digits))
          }}
          {...rest}
        />
      )}
    </Field>
  )
}
