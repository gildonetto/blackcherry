import { useLayoutEffect, useRef, type RefObject } from 'react'
import { useLocation, useNavigationType } from 'react-router'

/** Altura em que cada tela visitada estava (some ao fechar a aba). */
const saved = new Map<string, number>()
/** Tempo máximo esperando a lista carregar para voltar ao ponto em que estava. */
const WAIT_MS = 3000

/**
 * A área de conteúdo rola por dentro, então o navegador não cuida disso sozinho:
 * tela nova começa no topo; ao voltar, a lista reaparece no ponto em que estava.
 */
export function useContentScroll(ref: RefObject<HTMLElement | null>): void {
  const { key, pathname } = useLocation()
  const type = useNavigationType()
  const lastPath = useRef(pathname)

  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const samePage = lastPath.current === pathname // só mudou um filtro: não mexe
    lastPath.current = pathname
    const target = type === 'POP' ? (saved.get(key) ?? 0) : 0
    const go = (): void => el.scrollTo({ top: target, behavior: 'instant' })
    const remember = (): void => void saved.set(key, el.scrollTop)

    let watcher: ResizeObserver | null = null
    let timer: ReturnType<typeof setTimeout> | undefined
    const stop = (): void => {
      watcher?.disconnect()
      watcher = null
      clearTimeout(timer)
    }
    if (!samePage) {
      go()
      // Os dados ainda vão chegar e a página cresce: tenta de novo até alcançar o ponto.
      if (target > 0 && el.scrollTop < target && el.firstElementChild) {
        watcher = new ResizeObserver(() => {
          go()
          if (el.scrollTop >= target) stop()
        })
        watcher.observe(el.firstElementChild)
        timer = setTimeout(stop, WAIT_MS)
        // Se a pessoa rolar por conta própria, quem manda é ela.
        el.addEventListener('wheel', stop, { once: true, passive: true })
        el.addEventListener('touchmove', stop, { once: true, passive: true })
      }
    }
    el.addEventListener('scroll', remember, { passive: true })
    return () => {
      stop()
      el.removeEventListener('scroll', remember)
      el.removeEventListener('wheel', stop)
      el.removeEventListener('touchmove', stop)
    }
  }, [key, pathname, type, ref])
}
