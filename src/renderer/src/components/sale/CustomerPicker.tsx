import { useState } from 'react'
import {
  customerProblem,
  emptyCustomerInput,
  formatWhatsapp,
  type CustomerCard,
  type CustomerInput
} from '@shared/customers'
import { todaySP } from '@shared/format'
import { Button } from '../Button'
import { Icon } from '../Icon'
import { api } from '../../lib/api'
import { useToast } from '../../lib/feedback'
import { useCustomerSearch } from '../../lib/useCustomerSearch'
import { CustomerFields } from '../customers/CustomerFields'
import { SearchError } from '../customers/SearchError'

/** Parece número de telefone? Então a busca vira o WhatsApp do cadastro novo. */
const looksLikePhone = (q: string): boolean => /^[\d\s()+.-]+$/.test(q.trim())

interface Props {
  value: CustomerCard | null
  onChange: (customer: CustomerCard | null) => void
}

/**
 * Cliente da venda (opcional): busca por nome ou WhatsApp a partir de 3 letras,
 * ou cadastro rápido. A vendedora recebe o WhatsApp mascarado do banco.
 */
export function CustomerPicker({ value, onChange }: Props): React.JSX.Element {
  const toast = useToast()
  const [query, setQuery] = useState('')
  const [creating, setCreating] = useState<CustomerInput | null>(null)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const { q, tooShort, searching, results, error: searchError, retry } = useCustomerSearch(query)

  function pick(c: CustomerCard): void {
    onChange(c)
    setQuery('')
    setCreating(null)
    setError(null)
  }

  function startCreate(): void {
    setError(null)
    setCreating({
      ...emptyCustomerInput(),
      ...(looksLikePhone(q) ? { whatsapp: q } : { name: q })
    })
  }

  async function create(): Promise<void> {
    if (!creating) return
    const problem = customerProblem(creating, Number(todaySP().slice(0, 4)))
    if (problem) {
      setError(problem)
      return
    }
    setSaving(true)
    try {
      const r = await api.customers.create(creating)
      pick(r.customer)
      toast(
        r.status === 'exists'
          ? `Esse WhatsApp já era de ${r.customer.name}: usamos o cadastro dela.`
          : 'Cliente cadastrada.'
      )
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setSaving(false)
    }
  }

  if (value) {
    return (
      <div className="cust-chosen">
        <Icon name="check" size={18} />
        <span className="cust-chosen__text">
          <strong>{value.name}</strong>
          {value.whatsapp && <span>{formatWhatsapp(value.whatsapp)}</span>}
        </span>
        <Button size="sm" variant="ghost" onClick={() => onChange(null)}>
          Trocar
        </Button>
      </div>
    )
  }

  if (creating) {
    const set = (patch: Partial<CustomerInput>): void => {
      setCreating({ ...creating, ...patch })
      setError(null)
    }
    return (
      <div className="cust-new">
        <CustomerFields value={creating} onChange={set} />
        {error && (
          <p className="sell-error" role="alert">
            <Icon name="alert" size={16} />
            {error}
          </p>
        )}
        <div className="cust-new__buttons">
          <Button variant="ghost" onClick={() => setCreating(null)}>
            Voltar
          </Button>
          <Button variant="primary" loading={saving} onClick={() => void create()}>
            Cadastrar e usar
          </Button>
        </div>
      </div>
    )
  }

  return (
    <div className="cust-pick">
      <div className="input-affix">
        <span className="input-affix__prefix">
          <Icon name="search" size={16} />
        </span>
        <input
          className="input"
          type="search"
          aria-label="Buscar cliente por nome ou WhatsApp"
          placeholder="Nome ou WhatsApp"
          autoComplete="off"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value)
            setError(null)
          }}
        />
      </div>
      {tooShort && <p className="cust-hint">Digite pelo menos 3 letras ou números.</p>}
      {searching && <p className="cust-hint">Buscando…</p>}
      {results && results.length > 0 && (
        <ul className="cust-results" aria-label="Clientes encontradas">
          {results.map((c) => (
            <li key={c.id}>
              <button type="button" onClick={() => pick(c)}>
                <strong>{c.name}</strong>
                <span>{formatWhatsapp(c.whatsapp)}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {searchError && <SearchError message={searchError} onRetry={retry} />}
      {results && results.length === 0 && <p className="cust-hint">Nenhuma cliente encontrada.</p>}
      {results && results.length === 8 && (
        <p className="cust-hint">Mostrando 8. Digite mais para achar a certa.</p>
      )}
      {error && (
        <p className="sell-error" role="alert">
          <Icon name="alert" size={16} />
          {error}
        </p>
      )}
      <Button size="sm" variant="ghost" icon="add" onClick={startCreate}>
        Cadastrar cliente nova
      </Button>
    </div>
  )
}
