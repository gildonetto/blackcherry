import { useState } from 'react'
import { backupAge, backupProblem, backupSummary } from '@shared/backup'
import { todaySP } from '@shared/format'
import { Button } from '../Button'
import { Icon } from '../Icon'
import { Section } from '../Page'
import { api } from '../../lib/api'
import { saveFile } from '../../lib/download'
import { useToast } from '../../lib/feedback'

const LAST_KEY = 'bc:ultimo-backup'

/** Dona: baixa um arquivo com todos os dados da loja. */
export function BackupSection(): React.JSX.Element {
  const toast = useToast()
  const [last, setLast] = useState(() => localStorage.getItem(LAST_KEY))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const age = backupAge(last, todaySP())

  async function download(): Promise<void> {
    setBusy(true)
    setError(null)
    try {
      const backup = await api.backup.get()
      const problem = backupProblem(backup)
      if (problem) throw new Error(problem)
      const today = todaySP()
      saveFile(`black-cherry-backup-${today}.json`, JSON.stringify(backup), 'application/json')
      localStorage.setItem(LAST_KEY, today)
      setLast(today)
      toast(`Backup baixado: ${backupSummary(backup)}.`)
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Section
      title="Backup"
      text="Um arquivo com tudo: peças, estoque, vendas, trocas, clientes e despesas. Baixe uma vez por mês."
    >
      <p className={age.late ? 'backup-age is-late' : 'backup-age'}>
        <Icon name={age.late ? 'alert' : 'check'} size={16} />
        {age.text}
      </p>
      <Button variant="primary" icon="download" loading={busy} onClick={() => void download()}>
        Baixar backup
      </Button>
      {error && (
        <p className="field__error" role="alert" style={{ marginTop: 'var(--s4)' }}>
          <Icon name="alert" size={15} />
          {error}
        </p>
      )}
      <p className="field__hint backup-note">
        O arquivo tem nome e WhatsApp das clientes: guarde num lugar só seu e não mande por
        mensagem. As fotos das peças não entram nele. Para abrir os números no Excel, use
        Relatórios.
      </p>
    </Section>
  )
}
