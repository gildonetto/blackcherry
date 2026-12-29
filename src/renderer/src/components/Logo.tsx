/**
 * Monograma Black Cherry redesenhado em grade 2×2: dois triângulos retângulos
 * à esquerda e um semicírculo à direita, que se tocam no centro.
 * Usa currentColor para funcionar sobre fundo claro ou escuro.
 */
export function Monogram({
  size = 32,
  title
}: {
  size?: number
  title?: string
}): React.JSX.Element {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 124 124"
      fill="currentColor"
      role={title ? 'img' : undefined}
      aria-hidden={title ? undefined : true}
      aria-label={title}
    >
      <path d="M0 0H62L0 62Z" />
      <path d="M0 62H62L0 124Z" />
      <path d="M124 0A62 62 0 0 0 124 124Z" />
    </svg>
  )
}

/** Assinatura completa: monograma + "Black" (negrito) / "Cherry" (regular), como no logo. */
export function Lockup({ size = 36 }: { size?: number }): React.JSX.Element {
  const fontSize = size * 0.47
  return (
    <span
      style={{ display: 'inline-flex', alignItems: 'center', gap: size * 0.3 }}
      role="img"
      aria-label="Black Cherry"
    >
      <Monogram size={size} />
      <span
        aria-hidden
        style={{
          display: 'flex',
          flexDirection: 'column',
          fontSize,
          lineHeight: 1,
          letterSpacing: '-0.01em',
          gap: size * 0.06
        }}
      >
        <span style={{ fontWeight: 800 }}>Black</span>
        <span style={{ fontWeight: 400 }}>Cherry</span>
      </span>
    </span>
  )
}
