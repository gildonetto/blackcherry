import { useState } from 'react'
import { PAYMENT_METHODS, type PaymentMethod } from '@shared/domain'
import { formatBRL } from '@shared/money'
import { todaySP } from '@shared/format'
import {
  changeDue,
  installmentLabel,
  MAX_INSTALLMENTS,
  SALE_CHANNELS,
  SHORT_PAYMENT,
  type CartLine,
  type SaleChannel,
  type SaleForm,
  type SaleTotals
} from '@shared/sale'
import { Button } from '../Button'
import { MoneyField, MoneyInput, SelectField, TextField } from '../Field'
import { Icon } from '../Icon'
import { Monogram } from '../Logo'
import { Money } from '../Page'
import { CustomerPicker } from './CustomerPicker'
import { photoUrl } from '../../lib/api'

interface Props {
  cart: CartLine[]
  form: SaleForm
  totals: SaleTotals
  isOwner: boolean
  notes: string[]
  error: string | null
  saving: boolean
  onForm: (patch: Partial<SaleForm>) => void
  onQuantity: (variantId: string, quantity: number) => void
  onPrice: (variantId: string, cents: number) => void
  onDismissNotes: () => void
  onClear: () => void
  onConfirm: () => void
  /** Celular: fecha o painel e volta às peças. */
  onClose: () => void
}

function PriceEditor({
  line,
  onPrice
}: {
  line: CartLine
  onPrice: (cents: number) => void
}): React.JSX.Element {
  const [editing, setEditing] = useState(false)
  const custom = line.unitPriceCents !== line.catalogPriceCents
  if (editing) {
    return (
      <span className="cart-line__price-edit">
        <MoneyInput
          value={line.unitPriceCents}
          onChange={onPrice}
          onBlur={() => setEditing(false)}
          onKeyDown={(e) => (e.key === 'Enter' || e.key === 'Escape') && setEditing(false)}
          aria-label={`Preço de ${line.productName} nesta venda`}
          autoFocus
        />
      </span>
    )
  }
  return (
    <button type="button" className="cart-line__price" onClick={() => setEditing(true)}>
      {formatBRL(line.unitPriceCents)} cada
      {custom && <span> (cadastro {formatBRL(line.catalogPriceCents)})</span>}
      <Icon name="edit" size={14} />
    </button>
  )
}

function Line({
  line,
  isOwner,
  onQuantity,
  onPrice
}: {
  line: CartLine
  isOwner: boolean
  onQuantity: Props['onQuantity']
  onPrice: Props['onPrice']
}): React.JSX.Element {
  const name = `${line.productName} (${line.color}, ${line.size})`
  return (
    <li className="cart-line">
      {line.thumb ? (
        <img className="cart-line__thumb" src={photoUrl(line.thumb)} alt="" />
      ) : (
        <span className="cart-line__thumb cart-line__thumb--empty">
          <Monogram size={18} />
        </span>
      )}
      <div className="cart-line__info">
        <span className="cart-line__name">{line.productName}</span>
        <span className="cart-line__variant">
          {line.color} · {line.size}
        </span>
        {isOwner ? (
          <PriceEditor line={line} onPrice={(c) => onPrice(line.variantId, c)} />
        ) : (
          <span className="cart-line__each">{formatBRL(line.unitPriceCents)} cada</span>
        )}
      </div>
      <div className="cart-line__right">
        <div className="stepper" role="group" aria-label={`Quantidade de ${name}`}>
          <button
            type="button"
            aria-label={line.quantity === 1 ? `Tirar ${name} da venda` : 'Diminuir'}
            onClick={() => onQuantity(line.variantId, line.quantity - 1)}
          >
            {line.quantity === 1 ? <Icon name="trash" size={16} /> : '−'}
          </button>
          <span className="stepper__value num" aria-live="polite">
            {line.quantity}
          </span>
          <button
            type="button"
            aria-label="Aumentar"
            disabled={line.quantity >= line.available}
            title={line.quantity >= line.available ? 'Não há mais em estoque' : undefined}
            onClick={() => onQuantity(line.variantId, line.quantity + 1)}
          >
            +
          </button>
        </div>
        <Money cents={line.quantity * line.unitPriceCents} className="cart-line__total" />
      </div>
    </li>
  )
}

/** Lado direito da venda: peças escolhidas, desconto, pagamento e confirmar. */
export function SellCart(p: Props): React.JSX.Element {
  const { cart, form, totals, isOwner, onForm } = p
  const change =
    form.paymentMethod === 'dinheiro' ? changeDue(totals.total, form.receivedCents) : null
  const pct = form.discount.mode === 'percentual' ? form.discount.percent : 0

  return (
    <>
      <div className="sell-cart__head">
        <button type="button" className="sell-cart__back" onClick={p.onClose}>
          <Icon name="arrowRight" size={18} className="flip" />
          Escolher mais peças
        </button>
        <h2 className="sell-cart__title">
          Venda <span>{totals.count === 1 ? '1 peça' : `${totals.count} peças`}</span>
        </h2>
        {cart.length > 0 && (
          <Button variant="ghost" size="sm" onClick={p.onClear}>
            Limpar
          </Button>
        )}
      </div>

      <div className="sell-cart__body">
        {p.notes.length > 0 && (
          <div className="sell-notice" role="status">
            <strong>A venda foi atualizada:</strong>
            <ul>
              {p.notes.map((n) => (
                <li key={n}>{n}</li>
              ))}
            </ul>
            <Button size="sm" variant="ghost" onClick={p.onDismissNotes}>
              Entendi
            </Button>
          </div>
        )}

        {cart.length === 0 ? (
          <p className="sell-cart__empty">
            Busque a peça ao lado e escolha a cor e o tamanho. Com leitor de código de barras, é só
            ler a etiqueta.
          </p>
        ) : (
          <>
            <ul className="cart-lines">
              {cart.map((l) => (
                <Line
                  key={l.variantId}
                  line={l}
                  isOwner={isOwner}
                  onQuantity={p.onQuantity}
                  onPrice={p.onPrice}
                />
              ))}
            </ul>

            <div className="cart-block">
              <span className="cart-block__label" id="desconto">
                Desconto
              </span>
              <div className="cart-discount">
                <div className="seg" role="group" aria-labelledby="desconto">
                  <button
                    type="button"
                    aria-pressed={form.discount.mode === 'valor'}
                    onClick={() => onForm({ discount: { mode: 'valor', cents: 0 } })}
                  >
                    R$
                  </button>
                  <button
                    type="button"
                    aria-pressed={form.discount.mode === 'percentual'}
                    onClick={() => onForm({ discount: { mode: 'percentual', percent: 0 } })}
                  >
                    %
                  </button>
                </div>
                {form.discount.mode === 'valor' ? (
                  <MoneyInput
                    aria-label="Desconto em reais"
                    value={form.discount.cents}
                    onChange={(cents) => onForm({ discount: { mode: 'valor', cents } })}
                  />
                ) : (
                  <div className="input-affix input-affix--suffix">
                    <input
                      className="input num"
                      inputMode="numeric"
                      aria-label="Desconto em porcentagem"
                      value={pct || ''}
                      placeholder="0"
                      onChange={(e) => {
                        const n = Number(e.target.value.replace(/\D/g, '').slice(0, 3))
                        onForm({ discount: { mode: 'percentual', percent: Math.min(n, 100) } })
                      }}
                    />
                    <span className="input-affix__suffix">%</span>
                  </div>
                )}
              </div>
            </div>

            <fieldset className="cart-block">
              <legend className="cart-block__label">Forma de pagamento</legend>
              <div className="pay-grid">
                {(Object.keys(PAYMENT_METHODS) as PaymentMethod[]).map((m) => (
                  <button
                    key={m}
                    type="button"
                    className="pay-btn"
                    aria-pressed={form.paymentMethod === m}
                    onClick={() => onForm({ paymentMethod: m, installments: 1 })}
                  >
                    {SHORT_PAYMENT[m]}
                  </button>
                ))}
              </div>
            </fieldset>

            {form.paymentMethod === 'credito' && (
              <SelectField
                label="Parcelas"
                value={form.installments}
                onChange={(e) => onForm({ installments: Number(e.target.value) })}
              >
                {Array.from({ length: MAX_INSTALLMENTS }, (_, i) => i + 1).map((n) => (
                  <option key={n} value={n}>
                    {n === 1 ? '1x (à vista)' : installmentLabel(totals.total, n)}
                  </option>
                ))}
              </SelectField>
            )}

            {form.paymentMethod === 'dinheiro' && (
              <MoneyField
                label="Valor recebido"
                optional
                value={form.receivedCents}
                onChange={(receivedCents) => onForm({ receivedCents })}
                error={change !== null && change < 0 ? 'Valor menor que o total da venda.' : null}
                hint={
                  change !== null && change >= 0 ? (
                    <strong className="cart-change">Troco: {formatBRL(change)}</strong>
                  ) : (
                    'Para calcular o troco.'
                  )
                }
              />
            )}

            <div className="cart-block">
              <span className="cart-block__label">
                Cliente <span className="field__optional">(opcional)</span>
              </span>
              <CustomerPicker value={form.customer} onChange={(customer) => onForm({ customer })} />
            </div>

            <details className="cart-more">
              <summary>
                {isOwner ? 'Canal, data e observação' : 'Canal e observação'}
                <span>
                  {[SALE_CHANNELS[form.channel], form.soldOn && 'outra data']
                    .filter(Boolean)
                    .join(' · ')}
                </span>
              </summary>
              <div className="cart-more__fields">
                <SelectField
                  label="Canal"
                  value={form.channel}
                  onChange={(e) => onForm({ channel: e.target.value as SaleChannel })}
                >
                  {(Object.keys(SALE_CHANNELS) as SaleChannel[]).map((c) => (
                    <option key={c} value={c}>
                      {SALE_CHANNELS[c]}
                    </option>
                  ))}
                </SelectField>
                {isOwner && (
                  <TextField
                    label="Data da venda"
                    type="date"
                    hint="Deixe como está para hoje. Use para lançar uma venda esquecida."
                    max={todaySP()}
                    value={form.soldOn || todaySP()}
                    onChange={(e) =>
                      onForm({ soldOn: e.target.value === todaySP() ? '' : e.target.value })
                    }
                  />
                )}
                <TextField
                  label="Observação"
                  optional
                  value={form.notes}
                  maxLength={500}
                  onChange={(e) => onForm({ notes: e.target.value })}
                />
              </div>
            </details>
          </>
        )}
      </div>

      {cart.length > 0 && (
        <div className="sell-cart__foot">
          <dl className="cart-totals">
            {totals.discount > 0 && (
              <>
                <dt>Subtotal</dt>
                <dd className="num">{formatBRL(totals.subtotal)}</dd>
                <dt>Desconto</dt>
                <dd className="num">− {formatBRL(totals.discount)}</dd>
              </>
            )}
            <dt className="cart-totals__total">Total</dt>
            <dd className="cart-totals__total num">{formatBRL(totals.total)}</dd>
          </dl>
          {p.error && (
            <p className="sell-error" role="alert">
              <Icon name="alert" size={16} />
              {p.error}
            </p>
          )}
          <Button
            variant="primary"
            block
            loading={p.saving}
            onClick={p.onConfirm}
            className="sell-confirm"
          >
            Confirmar venda
          </Button>
        </div>
      )}
    </>
  )
}
