/** Número de destaque no alto das telas (faturamento, vendas, clientes…). */
export function Stat({
  label,
  value,
  hint,
  negative
}: {
  label: string
  value: string
  hint?: string
  negative?: boolean
}): React.JSX.Element {
  return (
    <div className="stat">
      <span className="stat__label">{label}</span>
      <strong className={`stat__value num${negative ? ' is-neg' : ''}`}>{value}</strong>
      {hint && <span className="stat__hint">{hint}</span>}
    </div>
  )
}
