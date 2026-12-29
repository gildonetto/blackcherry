import { formatBRL, formatPercent } from '@shared/money'
import { plural } from '@shared/format'
import { margin, type FinanceSummary } from '@shared/dashboard'

type Line =
  | { kind: 'plus' | 'minus'; label: string; cents: number; hint?: string }
  | { kind: 'total' | 'grand'; label: string; cents: number; hint?: string }

/** "− R$ 20,00"; se o valor vier negativo numa linha de subtrair, vira "+". */
function signed(kind: Line['kind'], cents: number): string {
  if (cents === 0) return formatBRL(0)
  if (kind === 'minus') return cents < 0 ? `+ ${formatBRL(-cents)}` : `− ${formatBRL(cents)}`
  if (kind === 'plus') return formatBRL(cents)
  return cents < 0 ? `− ${formatBRL(-cents)}` : formatBRL(cents)
}

function Lines({ lines }: { lines: Line[] }): React.JSX.Element {
  return (
    <dl className="stmt">
      {lines.map((l) => (
        <div key={l.label} className={`stmt__row stmt__row--${l.kind}`}>
          <dt>
            {l.label}
            {l.hint && <span className="stmt__hint">{l.hint}</span>}
          </dt>
          <dd
            className={`num${(l.kind === 'total' || l.kind === 'grand') && l.cents < 0 ? ' is-neg' : ''}`}
          >
            {signed(l.kind, l.cents)}
          </dd>
        </div>
      ))}
    </dl>
  )
}

/** Resultado do período: da venda ao lucro. */
export function Statement({ s }: { s: FinanceSummary }): React.JSX.Element {
  const gm = margin(s.grossProfitCents, s.netRevenueCents)
  const nm = margin(s.netProfitCents, s.netRevenueCents)
  const lines: Line[] = [
    {
      kind: 'plus',
      label: 'Vendas a preço de etiqueta',
      cents: s.grossCents,
      hint: plural(s.salesCount, 'venda', 'vendas')
    },
    { kind: 'minus', label: 'Descontos', cents: s.discountCents },
    {
      kind: 'minus',
      label: 'Peças que voltaram',
      cents: s.returnedCents,
      hint:
        s.returnsCount > 0
          ? `${plural(s.returnsCount, 'troca ou devolução', 'trocas e devoluções')}, já com a parte do desconto`
          : undefined
    },
    {
      kind: 'total',
      label: 'Faturamento',
      cents: s.netRevenueCents,
      hint: 'o que as clientes pagaram de fato'
    },
    {
      kind: 'minus',
      label: 'Custo das peças vendidas',
      cents: s.cogsCents,
      hint: 'custo de cada peça no dia da venda'
    },
    {
      kind: 'total',
      label: 'Lucro bruto',
      cents: s.grossProfitCents,
      hint: gm === null ? undefined : `margem ${formatPercent(gm)}`
    },
    { kind: 'minus', label: 'Taxas da maquininha', cents: s.feeCents },
    {
      kind: 'minus',
      label: 'Perdas, avarias e contagem',
      cents: s.lossCents,
      hint:
        s.lossCents < 0
          ? 'a contagem achou mais peças do que sumiram'
          : 'a custo, lançadas em Movimentações'
    },
    { kind: 'minus', label: 'Despesas', cents: s.expenseCents },
    {
      kind: 'grand',
      label: 'Lucro do período',
      cents: s.netProfitCents,
      hint: nm === null ? undefined : `margem ${formatPercent(nm)} sobre o faturamento`
    }
  ]
  return (
    <section className="fin-card" aria-labelledby="stmt-title">
      <h2 id="stmt-title" className="fin-card__title">
        Resultado do período
      </h2>
      <Lines lines={lines} />
    </section>
  )
}

/**
 * Lucro × caixa: compras de mercadoria ficam FORA do lucro (viram estoque), mas
 * são dinheiro que saiu. Aqui elas aparecem separadas, com o saldo estimado.
 */
export function CashBox({ s }: { s: FinanceSummary }): React.JSX.Element {
  const balance = s.receivedCents - s.refundCents - s.feeCents - s.expenseCents - s.purchaseCents
  const lines: Line[] = [
    { kind: 'plus', label: 'Entrou das vendas', cents: s.receivedCents },
    { kind: 'minus', label: 'Devolvido às clientes', cents: s.refundCents },
    { kind: 'minus', label: 'Taxas da maquininha', cents: s.feeCents },
    { kind: 'minus', label: 'Despesas', cents: s.expenseCents },
    {
      kind: 'minus',
      label: 'Compras de mercadoria',
      cents: s.purchaseCents,
      hint: `${plural(s.purchasePieces, 'peça', 'peças')} que entraram no estoque, a custo`
    },
    { kind: 'grand', label: 'Saldo de caixa estimado', cents: balance }
  ]
  return (
    <section className="fin-card fin-card--cash" aria-labelledby="cash-title">
      <span className="fin-card__tag">Fora da conta do lucro</span>
      <h2 id="cash-title" className="fin-card__title">
        Lucro × dinheiro em caixa
      </h2>
      <p className="fin-card__text">
        <strong>Compra de mercadoria não é despesa</strong>: a peça vira estoque e o custo dela só
        entra no lucro quando é vendida. Mas é dinheiro que saiu. Por isso, num mês de compra grande
        o caixa fica abaixo do lucro; num mês que vende estoque antigo, fica acima.
      </p>
      <Lines lines={lines} />
      <p className="fin-card__note">
        Estimativa: considera as despesas como pagas na data lançada e as compras pagas na entrada
        da mercadoria.
      </p>
    </section>
  )
}
