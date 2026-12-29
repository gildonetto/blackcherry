import { useId, useState } from 'react'
import { Link } from 'react-router'
import { formatBRL, formatPercent, marginOnPrice } from '@shared/money'
import {
  activeVariants,
  addColor,
  addSize,
  cellKey,
  fillAll,
  piecesIn,
  removeColor,
  removeSize,
  setCell,
  totals,
  variantPrice,
  type FormState
} from '../lib/productForm'
import { useConfirm, useToast } from '../lib/feedback'
import { Button } from './Button'
import { MoneyInput } from './Field'
import { Icon } from './Icon'

interface Props {
  state: FormState
  onChange: (s: FormState) => void
  colorOptions: string[]
  sizeOptions: string[]
  /** Combinações já vendidas: não podem ser removidas (só zeradas). */
  lockedKeys: Set<string>
  /** Editando uma peça já cadastrada: mostra o caminho certo para perdas e contagem. */
  editing?: boolean
}

export function VariantGrid({
  state,
  onChange,
  colorOptions,
  sizeOptions,
  lockedKeys,
  editing = false
}: Props): React.JSX.Element {
  const confirm = useConfirm()
  const toast = useToast()
  const listId = useId()
  const [newColor, setNewColor] = useState('')
  const [newSize, setNewSize] = useState('')
  const [fill, setFill] = useState('')

  const t = totals(state)
  const allSizes = [...sizeOptions, ...state.sizes.filter((s) => !sizeOptions.includes(s))]
  const suggestions = colorOptions
    .filter((c) => !state.colors.some((x) => x.toLowerCase() === c.toLowerCase()))
    .slice(0, 10)

  const hasLocked = (by: { color?: string; size?: string }): boolean =>
    [...lockedKeys].some((k) => {
      const [c, s] = k.split('|')
      return (
        (!by.color || c === by.color.toLowerCase()) && (!by.size || s === by.size.toLowerCase())
      )
    })

  async function dropColor(color: string): Promise<void> {
    if (hasLocked({ color })) {
      toast(
        `A cor ${color} já foi vendida e não pode ser removida. Deixe as quantidades em 0.`,
        'error'
      )
      return
    }
    const pieces = piecesIn(state, { color })
    if (
      pieces > 0 &&
      !(await confirm({
        title: `Remover a cor ${color}?`,
        message: `As ${pieces} peças dessa cor sairão do estoque desta peça.`,
        confirmLabel: 'Remover cor',
        danger: true
      }))
    )
      return
    onChange(removeColor(state, color))
  }

  async function toggleSize(size: string): Promise<void> {
    if (!state.sizes.includes(size)) {
      onChange(addSize(state, size))
      return
    }
    if (hasLocked({ size })) {
      toast(
        `O tamanho ${size} já foi vendido e não pode ser removido. Deixe as quantidades em 0.`,
        'error'
      )
      return
    }
    const pieces = piecesIn(state, { size })
    if (
      pieces > 0 &&
      !(await confirm({
        title: `Remover o tamanho ${size}?`,
        message: `As ${pieces} peças desse tamanho sairão do estoque desta peça.`,
        confirmLabel: 'Remover tamanho',
        danger: true
      }))
    )
      return
    onChange(removeSize(state, size))
  }

  function submitColor(e: React.FormEvent | React.KeyboardEvent): void {
    e.preventDefault()
    if (!newColor.trim()) return
    onChange(addColor(state, newColor))
    setNewColor('')
  }

  function submitSize(e: React.FormEvent | React.KeyboardEvent): void {
    e.preventDefault()
    if (!newSize.trim()) return
    onChange(addSize(state, newSize))
    setNewSize('')
  }

  return (
    <div>
      {/* Cores */}
      <div className="sub-label">Cores</div>
      {state.colors.length > 0 && (
        <div className="chips" style={{ marginBottom: 'var(--s3)' }}>
          {state.colors.map((c) => (
            <button
              key={c}
              type="button"
              className="chip chip--on"
              onClick={() => dropColor(c)}
              aria-label={`Remover a cor ${c}`}
            >
              {c}
              <span className="chip__remove">
                <Icon name="close" size={14} />
              </span>
            </button>
          ))}
        </div>
      )}
      {suggestions.length > 0 && (
        <div className="chips" style={{ marginBottom: 'var(--s3)' }}>
          {suggestions.map((c) => (
            <button
              key={c}
              type="button"
              className="chip chip--suggest"
              onClick={() => onChange(addColor(state, c))}
            >
              + {c}
            </button>
          ))}
        </div>
      )}
      <div className="adder">
        <input
          className="input"
          placeholder="Outra cor (ex.: Lilás)"
          list={listId}
          value={newColor}
          maxLength={40}
          aria-label="Nome de outra cor"
          onChange={(e) => setNewColor(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && submitColor(e)}
        />
        <datalist id={listId}>
          {colorOptions.map((c) => (
            <option key={c} value={c} />
          ))}
        </datalist>
        <Button size="sm" onClick={submitColor} disabled={!newColor.trim()}>
          Adicionar cor
        </Button>
      </div>

      {/* Tamanhos */}
      <div className="sub-label" style={{ marginTop: 'var(--s5)' }}>
        Tamanhos
      </div>
      <div className="chips" style={{ marginBottom: 'var(--s3)' }}>
        {allSizes.map((s) => {
          const on = state.sizes.includes(s)
          return (
            <button
              key={s}
              type="button"
              className={`chip${on ? ' chip--on' : ''}`}
              aria-pressed={on}
              onClick={() => toggleSize(s)}
              style={{ minWidth: 48, justifyContent: 'center' }}
            >
              {s}
            </button>
          )
        })}
      </div>
      <div className="adder" style={{ maxWidth: 300 }}>
        <input
          className="input"
          placeholder="Outro (ex.: XG, Único)"
          value={newSize}
          maxLength={12}
          aria-label="Outro tamanho"
          onChange={(e) => setNewSize(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && submitSize(e)}
        />
        <Button size="sm" onClick={submitSize} disabled={!newSize.trim()}>
          Adicionar
        </Button>
      </div>

      {/* Grade de quantidades */}
      {state.colors.length === 0 || state.sizes.length === 0 ? (
        <p className="field__hint" style={{ marginTop: 'var(--s5)' }}>
          Escolha pelo menos uma cor e um tamanho para informar as quantidades.
        </p>
      ) : (
        <>
          <p className="field__hint" style={{ marginTop: 'var(--s5)', maxWidth: 620 }}>
            Digite quantas peças você tem de cada combinação.{' '}
            <strong>Deixe em branco a combinação que não existe</strong> — o 0 indica que existe,
            mas acabou.
          </p>
          {editing && (
            <p className="notice qty-notice">
              <span>
                <Icon name="alert" size={15} /> Peça sumiu, estragou ou foi contada errado? Use{' '}
                <Link to="/movimentacoes">Movimentações → Perda ou Contagem</Link>.
              </span>
            </p>
          )}
          <div className="matrix-wrap">
            <table className="matrix">
              <thead>
                <tr>
                  <th />
                  {state.sizes.map((s) => (
                    <th key={s} scope="col">
                      {s}
                    </th>
                  ))}
                  <th className="total" scope="col">
                    Total
                  </th>
                </tr>
              </thead>
              <tbody>
                {state.colors.map((color) => (
                  <tr key={color}>
                    <th scope="row">{color}</th>
                    {state.sizes.map((size) => {
                      const key = cellKey(color, size)
                      const q = state.cells[key]?.quantity ?? null
                      const locked = lockedKeys.has(key)
                      return (
                        <td key={size}>
                          <input
                            className={`cell-input${q === null ? ' cell-input--empty' : ''}${locked ? ' cell-input--locked' : ''}`}
                            inputMode="numeric"
                            placeholder="—"
                            aria-label={`Quantidade ${color} tamanho ${size}`}
                            title={locked ? 'Já vendida: pode zerar, mas não remover.' : undefined}
                            value={q ?? ''}
                            onFocus={(e) => e.currentTarget.select()}
                            onChange={(e) => {
                              const digits = e.target.value.replace(/\D/g, '').slice(0, 5)
                              const quantity = digits === '' ? (locked ? 0 : null) : Number(digits)
                              onChange(setCell(state, color, size, { quantity }))
                            }}
                          />
                        </td>
                      )
                    })}
                    <td className="total">{t.byColor[color.toLowerCase()] ?? 0}</td>
                  </tr>
                ))}
              </tbody>
              {state.colors.length > 1 && (
                <tfoot>
                  <tr>
                    <th>Total</th>
                    {state.sizes.map((s) => (
                      <td key={s}>{t.bySize[s.toLowerCase()] ?? 0}</td>
                    ))}
                    <td className="total">{t.pieces}</td>
                  </tr>
                </tfoot>
              )}
            </table>
          </div>
          <div className="fill-all">
            Mesma quantidade em todas:
            <input
              className="cell-input"
              inputMode="numeric"
              aria-label="Quantidade para todas as combinações"
              value={fill}
              onChange={(e) => setFill(e.target.value.replace(/\D/g, '').slice(0, 5))}
            />
            <Button
              size="sm"
              disabled={fill === ''}
              onClick={() => {
                onChange(fillAll(state, Number(fill)))
                setFill('')
              }}
            >
              Aplicar
            </Button>
          </div>

          {state.perVariantPrice && <VariantPrices state={state} onChange={onChange} />}
        </>
      )}
    </div>
  )
}

function VariantPrices({
  state,
  onChange
}: {
  state: FormState
  onChange: (s: FormState) => void
}): React.JSX.Element {
  const rows = activeVariants(state)
  if (rows.length === 0) return <></>
  return (
    <div style={{ marginTop: 'var(--s6)', maxWidth: 820 }}>
      <div className="sub-label">Preço de cada combinação</div>
      <table className="table price-table">
        <thead>
          <tr>
            <th>Cor / tamanho</th>
            <th>Custo</th>
            <th>Preço de venda</th>
            <th className="r">Lucro</th>
            <th className="r">Margem</th>
          </tr>
        </thead>
        <tbody>
          {rows.map(({ color, size, key, cell }) => {
            const { costCents, priceCents } = variantPrice(state, cell)
            return (
              <tr key={key}>
                <td className="price-table__name">
                  {color} / {size}
                </td>
                <td data-label="Custo">
                  <MoneyInput
                    value={costCents}
                    aria-label={`Custo ${color} ${size}`}
                    onChange={(v) => onChange(setCell(state, color, size, { costCents: v }))}
                  />
                </td>
                <td data-label="Preço de venda">
                  <MoneyInput
                    value={priceCents}
                    aria-label={`Preço ${color} ${size}`}
                    onChange={(v) => onChange(setCell(state, color, size, { priceCents: v }))}
                  />
                </td>
                <td
                  className="r"
                  data-label="Lucro"
                  style={{ color: priceCents < costCents ? 'var(--cherry)' : undefined }}
                >
                  {formatBRL(priceCents - costCents)}
                </td>
                <td className="r" data-label="Margem">
                  {formatPercent(marginOnPrice(costCents, priceCents))}
                </td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}
