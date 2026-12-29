import { useCallback, useEffect, useState } from 'react'
import type { CustomerCard } from '@shared/customers'
import { api } from './api'

/** O banco só procura a partir de 3 letras ou números. */
const MIN = 3

export interface CustomerSearch {
  /** Texto buscado, sem espaços nas pontas. */
  q: string
  tooShort: boolean
  searching: boolean
  /** null enquanto não há resposta. Falha de internet vem em `error`, nunca como lista vazia. */
  results: CustomerCard[] | null
  error: string | null
  retry: () => void
}

/** Busca de cliente por nome ou WhatsApp enquanto a pessoa digita. */
export function useCustomerSearch(query: string): CustomerSearch {
  const q = query.trim()
  const active = q.length >= MIN
  const [answer, setAnswer] = useState<{
    q: string
    list: CustomerCard[] | null
    error: string | null
  } | null>(null)
  const [tick, setTick] = useState(0)

  useEffect(() => {
    if (!active) return
    let alive = true
    const t = setTimeout(() => {
      api.customers
        .search(q)
        .then((list) => alive && setAnswer({ q, list, error: null }))
        .catch((e: Error) => alive && setAnswer({ q, list: null, error: e.message }))
    }, 300)
    return () => {
      alive = false
      clearTimeout(t)
    }
  }, [q, active, tick])

  const retry = useCallback(() => {
    setAnswer(null)
    setTick((t) => t + 1)
  }, [])

  const mine = active && answer?.q === q ? answer : null
  return {
    q,
    tooShort: q.length > 0 && !active,
    searching: active && !mine,
    results: mine?.list ?? null,
    error: mine?.error ?? null,
    retry
  }
}
