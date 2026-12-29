import { useId, useState } from 'react'
import { formatBRL } from '@shared/money'
import { formatDate, plural, todaySP } from '@shared/format'
import { monthName } from '@shared/dashboard'
import {
  EXPENSE_CATEGORIES,
  expenseProblem,
  previousMonth,
  type Expense,
  type ExpenseInput
} from '@shared/finance'
import { Button } from '../Button'
import { Field, MoneyField, TextField } from '../Field'
import { Icon } from '../Icon'
import { PartError } from '../LoadStates'
import { api } from '../../lib/api'
import { useConfirm, useToast } from '../../lib/feedback'
import { useLoad } from '../../lib/useLoad'

function ExpenseForm({
  initial,
  onSaved,
  onCancel
}: {
  initial: Expense | null
  onSaved: () => void
  onCancel: () => void
}): React.JSX.Element {
  const toast = useToast()
  const listId = useId()
  const [form, setForm] = useState<ExpenseInput>(
    initial ?? { spentOn: todaySP(), description: '', category: '', amountCents: 0 }
  )
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const set = (patch: Partial<ExpenseInput>): void => {
    setForm({ ...form, ...patch })
    setError(null)
  }

  async function save(e: React.FormEvent): Promise<void> {
    e.preventDefault()
    const problem = expenseProblem(form)
    if (problem) return setError(problem)
    setSaving(true)
    try {
      await api.expenses.save(form, initial?.id)
      toast(initial ? 'Despesa alterada.' : `Despesa de ${formatBRL(form.amountCents)} lançada.`)
      onSaved()
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setSaving(false)
    }
  }

  return (
    <form className="exp-form" onSubmit={save}>
      <TextField
        label="Descrição"
        placeholder="Ex.: Aluguel de novembro"
        value={form.description}
        maxLength={200}
        autoFocus
        onChange={(e) => set({ description: e.target.value })}
      />
      <Field label="Categoria">
        {({ id, describedBy }) => (
          <>
            <input
              id={id}
              className="input"
              list={listId}
              aria-describedby={describedBy}
              placeholder="Escolha ou escreva"
              maxLength={60}
              value={form.category}
              onChange={(e) => set({ category: e.target.value })}
            />
            <datalist id={listId}>
              {EXPENSE_CATEGORIES.map((c) => (
                <option key={c} value={c} />
              ))}
            </datalist>
          </>
        )}
      </Field>
      <TextField
        label="Data"
        type="date"
        value={form.spentOn}
        onChange={(e) => set({ spentOn: e.target.value })}
      />
      <MoneyField
        label="Valor"
        value={form.amountCents}
        onChange={(v) => set({ amountCents: v })}
      />
      {error && (
        <p className="field__error exp-form__error" role="alert">
          <Icon name="alert" size={15} />
          {error}
        </p>
      )}
      <div className="exp-form__buttons">
        <Button variant="ghost" onClick={onCancel}>
          Cancelar
        </Button>
        <Button type="submit" variant="primary" loading={saving}>
          {initial ? 'Salvar' : 'Lançar despesa'}
        </Button>
      </div>
    </form>
  )
}

/** Despesas do período: lançar, editar, excluir e repetir as do mês passado. */
export function ExpensesSection({
  from,
  to,
  onChange
}: {
  from: string
  to: string
  onChange: () => void
}): React.JSX.Element {
  const toast = useToast()
  const confirm = useConfirm()
  const list = useLoad(() => api.expenses.list(from, to), [from, to])
  const [editing, setEditing] = useState<Expense | 'new' | null>(null)
  const [repeating, setRepeating] = useState(false)
  const month = todaySP().slice(0, 7)
  const prev = previousMonth(month)
  const total = (list.data ?? []).reduce((a, e) => a + e.amountCents, 0)

  const changed = (): void => {
    setEditing(null)
    list.reload()
    onChange()
  }

  async function remove(e: Expense): Promise<void> {
    const ok = await confirm({
      title: 'Excluir esta despesa?',
      message: `${e.description} — ${formatBRL(e.amountCents)} em ${formatDate(e.spentOn)}. Não dá para desfazer.`,
      confirmLabel: 'Excluir despesa',
      danger: true
    })
    if (!ok) return
    try {
      await api.expenses.remove(e.id)
      toast('Despesa excluída.')
      changed()
    } catch (err) {
      toast((err as Error).message, 'error')
    }
  }

  async function repeat(): Promise<void> {
    const ok = await confirm({
      title: `Repetir as despesas de ${monthName(prev + '-01')}?`,
      message: `Cada despesa de ${monthName(prev + '-01')} é copiada para ${monthName(month + '-01')}, no mesmo dia. As que já estiverem lançadas (mesma descrição e valor) ficam de fora. Depois dá para editar ou excluir.`,
      confirmLabel: 'Repetir'
    })
    if (!ok) return
    setRepeating(true)
    try {
      const r = await api.expenses.repeatPrevious(month)
      toast(
        r.added === 0
          ? r.skipped > 0
            ? 'Todas já estavam lançadas neste mês.'
            : `Não há despesas em ${monthName(prev + '-01')}.`
          : `${plural(r.added, 'despesa copiada', 'despesas copiadas')}${r.skipped > 0 ? ` (${r.skipped} já estava${r.skipped > 1 ? 'm' : ''} lançada${r.skipped > 1 ? 's' : ''})` : ''}.`
      )
      changed()
    } catch (err) {
      toast((err as Error).message, 'error')
    } finally {
      setRepeating(false)
    }
  }

  return (
    <section className="fin-section" aria-labelledby="exp-title">
      <div className="fin-section__head">
        <div>
          <h2 id="exp-title" className="fin-card__title">
            Despesas
          </h2>
          <p className="fin-card__text">
            Aluguel, embalagem, frete, contas… Compra de mercadoria <strong>não</strong> entra aqui:
            ela já aparece em “Compras de mercadoria”.
          </p>
        </div>
        <div className="fin-section__actions">
          <Button icon="rows" loading={repeating} onClick={() => void repeat()}>
            Repetir as de {monthName(prev + '-01')}
          </Button>
          <Button variant="primary" icon="add" onClick={() => setEditing('new')}>
            Lançar despesa
          </Button>
        </div>
      </div>

      {editing === 'new' && (
        <ExpenseForm initial={null} onSaved={changed} onCancel={() => setEditing(null)} />
      )}
      {list.error && <PartError message={list.error} onRetry={list.reload} />}
      {list.data && list.data.length === 0 && editing !== 'new' && (
        <p className="fin-card__text">Nenhuma despesa lançada neste período.</p>
      )}
      {list.data && list.data.length > 0 && (
        <ul className="exp-list">
          {list.data.map((e) =>
            editing !== 'new' && editing?.id === e.id ? (
              <li key={e.id}>
                <ExpenseForm initial={e} onSaved={changed} onCancel={() => setEditing(null)} />
              </li>
            ) : (
              <li key={e.id} className="exp">
                <span className="exp__when num">{formatDate(e.spentOn)}</span>
                <span className="exp__what">
                  <strong>{e.description}</strong>
                  <span>{e.category}</span>
                </span>
                <strong className="exp__amount num">{formatBRL(e.amountCents)}</strong>
                <span className="exp__actions">
                  <Button
                    size="sm"
                    variant="ghost"
                    icon="edit"
                    aria-label={`Editar ${e.description}`}
                    onClick={() => setEditing(e)}
                  />
                  <Button
                    size="sm"
                    variant="ghost"
                    icon="trash"
                    aria-label={`Excluir ${e.description}`}
                    onClick={() => void remove(e)}
                  />
                </span>
              </li>
            )
          )}
          <li className="exp exp--total">
            <span className="exp__what">
              <strong>Total</strong>
            </span>
            <strong className="exp__amount num">{formatBRL(total)}</strong>
          </li>
        </ul>
      )}
    </section>
  )
}
