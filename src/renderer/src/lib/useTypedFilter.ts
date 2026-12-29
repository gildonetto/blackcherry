import { useState } from 'react'

/**
 * Campo de busca que fica guardado no endereço da tela.
 * O roteador atualiza o endereço em segundo plano; se o campo mostrasse direto o valor do
 * endereço, corrigir uma letra no meio jogaria o cursor para o fim. Aqui o que foi digitado
 * aparece na hora, e o campo só copia o endereço quando a mudança veio de fora (ex.: "Limpar").
 */
export function useTypedFilter(
  value: string,
  save: (value: string) => void
): { value: string; change: (value: string) => void } {
  const [text, setText] = useState(value)
  const [seen, setSeen] = useState(value)
  /** Digitou e o endereço ainda não chegou lá: valores intermediários são ignorados. */
  const [waiting, setWaiting] = useState(false)

  if (value !== seen) {
    setSeen(value)
    if (value === text) setWaiting(false)
    else if (!waiting) setText(value)
  }

  return {
    value: text,
    change: (next) => {
      setText(next)
      setWaiting(next !== value)
      save(next)
    }
  }
}
