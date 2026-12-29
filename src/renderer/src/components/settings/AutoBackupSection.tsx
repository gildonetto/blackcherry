import { useRef, useState } from 'react'
import { autoBackupState } from '@shared/backup'
import { DRIVE_KEEP } from '@shared/driveScript'
import { Button } from '../Button'
import { Icon } from '../Icon'
import { PartError } from '../LoadStates'
import { Section } from '../Page'
import { api } from '../../lib/api'
import { useConfirm, useToast } from '../../lib/feedback'
import { useLoad } from '../../lib/useLoad'

/** Dona: liga o backup diário no Google Drive (gera o script para colar lá). */
export function AutoBackupSection(): React.JSX.Element {
  const toast = useToast()
  const confirm = useConfirm()
  const load = useLoad(async () => ({ status: await api.backup.autoStatus(), at: Date.now() }))
  const [script, setScript] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const area = useRef<HTMLTextAreaElement>(null)
  const status = load.data?.status ?? null
  const state = load.data && autoBackupState(status, load.data.at)

  async function change(action: () => Promise<string | null>): Promise<void> {
    setBusy(true)
    try {
      setScript(await action())
      load.reload()
    } catch (e) {
      toast((e as Error).message, 'error')
    } finally {
      setBusy(false)
    }
  }

  async function enable(): Promise<void> {
    if (status) {
      const ok = await confirm({
        title: 'Gerar outro script?',
        message: 'O script que está no Google para de funcionar. Você vai precisar colar o novo.',
        confirmLabel: 'Gerar outro'
      })
      if (!ok) return
    }
    await change(() => api.backup.enableAuto())
  }

  async function disable(): Promise<void> {
    const ok = await confirm({
      title: 'Desligar o backup automático?',
      message: 'Nenhum arquivo novo vai para o Drive. Os que já estão lá continuam.',
      confirmLabel: 'Desligar',
      danger: true
    })
    if (!ok) return
    await change(async () => {
      await api.backup.disableAuto()
      return null
    })
  }

  async function copy(): Promise<void> {
    try {
      await navigator.clipboard.writeText(script!)
      toast('Script copiado.')
    } catch {
      area.current?.select()
      toast('Não deu para copiar sozinho. O texto está selecionado: copie com Ctrl+C.', 'error')
    }
  }

  return (
    <Section
      title="Backup automático"
      text={`Todo dia, de madrugada, o Google salva um arquivo de backup no seu Drive. Ficam os ${DRIVE_KEEP} mais recentes.`}
    >
      {load.error && <PartError message={load.error} onRetry={load.reload} />}
      {state && (
        <>
          <p className={state.late ? 'backup-age is-late' : 'backup-age'}>
            {status && <Icon name={state.late ? 'alert' : 'check'} size={16} />}
            {state.text}
          </p>
          <div className="backup-actions">
            <Button
              variant={status ? 'secondary' : 'primary'}
              loading={busy}
              onClick={() => void enable()}
            >
              {status ? 'Gerar outro script' : 'Ligar backup automático'}
            </Button>
            {status && (
              <Button variant="ghost" disabled={busy} onClick={() => void disable()}>
                Desligar backup automático
              </Button>
            )}
          </div>
        </>
      )}
      {script && (
        <div className="backup-setup">
          <ol>
            <li>Copie o script abaixo. Ele só aparece agora.</li>
            <li>
              Abra{' '}
              <a href="https://script.google.com/create" target="_blank" rel="noreferrer">
                script.google.com/create
              </a>{' '}
              com a conta Google que vai guardar os arquivos.
            </li>
            <li>Apague o que estiver lá, cole o script e salve (Ctrl+S).</li>
            <li>
              Confira se a função escolhida é <b>ligar</b> e clique em <b>Executar</b>.
            </li>
            <li>
              Autorize com a sua conta. O Google deve avisar que o app não foi verificado, porque o
              script é só seu: abra <b>Avançado</b> e continue.
            </li>
            <li>Volte aqui e recarregue a página: deve aparecer “Ligado”.</li>
          </ol>
          <Button variant="primary" onClick={() => void copy()}>
            Copiar script
          </Button>
          <textarea
            ref={area}
            className="input"
            aria-label="Script do backup automático"
            readOnly
            rows={6}
            value={script}
            onFocus={(e) => e.target.select()}
          />
          <p className="field__hint">
            Não mande este texto para ninguém: ele dá acesso aos dados da loja. Se vazar, clique em
            “Gerar outro script”.
          </p>
        </div>
      )}
    </Section>
  )
}
