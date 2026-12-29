/** Backup: um arquivo com todas as tabelas (gerado por export_backup no banco). */
import { formatDateTime, plural } from './format'

export interface Backup {
  programa: 'black-cherry-gestao'
  formato: number
  gerado_em: string
  tabelas: Record<string, unknown[]>
}

/** Confere se veio tudo antes de dizer à dona que o backup está pronto. */
export function backupProblem(b: Backup | null): string | null {
  if (b?.programa !== 'black-cherry-gestao' || !Array.isArray(b.tabelas?.products))
    return 'O backup veio incompleto. Tente de novo.'
  return null
}

/** "12 peças · 72 vendas · 8 clientes" */
export function backupSummary(b: Backup): string {
  const n = (t: string): number => b.tabelas[t]?.length ?? 0
  return [
    plural(n('products'), 'peça', 'peças'),
    plural(n('sales'), 'venda', 'vendas'),
    plural(n('customers'), 'cliente', 'clientes')
  ].join(' · ')
}

/** Depois disso, a tela lembra de baixar outro. */
export const BACKUP_REMINDER_DAYS = 30

/** "hoje", "ontem", "há 12 dias"; null = nunca neste aparelho. */
export function backupAge(last: string | null, today: string): { text: string; late: boolean } {
  if (!last) return { text: 'Nenhum backup baixado neste aparelho.', late: true }
  const days = Math.max(0, Math.round((Date.parse(today) - Date.parse(last)) / 86_400_000))
  const when = days === 0 ? 'hoje' : days === 1 ? 'ontem' : `há ${days} dias`
  return { text: `Último backup neste aparelho: ${when}.`, late: days > BACKUP_REMINDER_DAYS }
}

export interface AutoBackupStatus {
  enabledAt: string
  /** Última vez que o script confirmou o arquivo salvo no Drive. */
  lastSavedAt: string | null
}

/** O script roda todo dia; com mais de 2 dias sem arquivo, algo parou. */
export function autoBackupState(
  s: AutoBackupStatus | null,
  now: number
): { text: string; late: boolean } {
  if (!s) return { text: 'Desligado.', late: false }
  if (!s.lastSavedAt) return { text: 'Falta colar o script no Google e rodar.', late: true }
  const late = now - Date.parse(s.lastSavedAt) > 2 * 86_400_000
  const when = formatDateTime(s.lastSavedAt)
  return late
    ? { text: `Parado: o último foi salvo no Drive em ${when}.`, late }
    : { text: `Ligado. Último salvo no Drive em ${when}.`, late }
}
