import { useState } from 'react'
import type { Category, Settings } from '@shared/domain'
import { Button } from '../components/Button'
import { IntegerField, TextField } from '../components/Field'
import { useConfirm, useToast } from '../lib/feedback'
import { Icon } from '../components/Icon'
import { PartError } from '../components/LoadStates'
import { Page, PageHeader, Section } from '../components/Page'
import { useLoad } from '../lib/useLoad'
import { api } from '../lib/api'
import { AutoBackupSection } from '../components/settings/AutoBackupSection'
import { BackupSection } from '../components/settings/BackupSection'
import { FeesSection } from '../components/settings/FeesSection'
import { PasswordSection } from '../components/settings/PasswordSection'
import { UsersSection } from '../components/settings/UsersSection'

export function SettingsPage(): React.JSX.Element {
  return (
    <Page>
      <PageHeader
        title="Configurações"
        subtitle="Usuárias, taxas, alertas de estoque, categorias, sua senha e backup."
      />
      <UsersSection />
      <FeesSection />
      <StockSettings />
      <Categories />
      <PasswordSection />
      <AutoBackupSection />
      <BackupSection />
      <DataInfo />
    </Page>
  )
}

function StockSettings(): React.JSX.Element {
  const settings = useLoad(() => api.settings.get())
  // O formulário só monta com os dados já carregados; a key o reinicia após salvar.
  return settings.data ? (
    <StockSettingsForm
      key={JSON.stringify(settings.data)}
      initial={settings.data}
      onSaved={settings.reload}
    />
  ) : (
    <Section title="Alertas de estoque">
      {settings.error && <PartError message={settings.error} onRetry={settings.reload} />}
    </Section>
  )
}

function StockSettingsForm({
  initial,
  onSaved
}: {
  initial: Settings
  onSaved: () => void
}): React.JSX.Element {
  const toast = useToast()
  const [low, setLow] = useState<number | null>(initial.lowStockThreshold)
  const [stale, setStale] = useState<number | null>(initial.staleDays)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const changed = low !== initial.lowStockThreshold || stale !== initial.staleDays

  async function save(): Promise<void> {
    if (low === null || stale === null) {
      setError('Preencha os dois campos antes de salvar.')
      return
    }
    setSaving(true)
    setError(null)
    try {
      await api.settings.update({ lowStockThreshold: low, staleDays: stale })
      toast('Configurações salvas.')
      onSaved()
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setSaving(false)
    }
  }

  return (
    <Section
      title="Alertas de estoque"
      text="Definem quando uma peça aparece como “estoque baixo” ou “parada” no início e nos relatórios."
    >
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(2, minmax(0, 260px))',
          gap: 'var(--s5)'
        }}
      >
        <IntegerField
          label="Estoque baixo a partir de"
          hint="Quantidade por cor e tamanho. Ex.: 2 = avisa quando restarem 2 ou menos."
          value={low}
          onChange={setLow}
        />
        <IntegerField
          label="Peça parada após (dias)"
          hint="Peça com estoque e sem nenhuma venda nesse período."
          value={stale}
          onChange={setStale}
        />
      </div>
      {error && (
        <p className="field__error" role="alert" style={{ marginTop: 'var(--s4)' }}>
          <Icon name="alert" size={15} />
          {error}
        </p>
      )}
      <div style={{ marginTop: 'var(--s5)' }}>
        <Button variant="primary" onClick={save} loading={saving} disabled={!changed}>
          Salvar alterações
        </Button>
      </div>
    </Section>
  )
}

function Categories(): React.JSX.Element {
  const toast = useToast()
  const confirm = useConfirm()
  const categories = useLoad(() => api.categories.list())
  const [name, setName] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [adding, setAdding] = useState(false)
  const [editing, setEditing] = useState<{ id: string; name: string; error: string | null } | null>(
    null
  )

  async function add(e: React.FormEvent): Promise<void> {
    e.preventDefault()
    setAdding(true)
    setError(null)
    try {
      const c = await api.categories.create(name)
      setName('')
      categories.reload()
      toast(`Categoria “${c.name}” criada.`)
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setAdding(false)
    }
  }

  async function saveRename(): Promise<void> {
    if (!editing) return
    try {
      await api.categories.rename(editing.id, editing.name)
      setEditing(null)
      categories.reload()
      toast('Nome da categoria alterado.')
    } catch (err) {
      setEditing({ ...editing, error: (err as Error).message })
    }
  }

  async function remove(c: Category): Promise<void> {
    const ok = await confirm({
      title: `Excluir a categoria “${c.name}”?`,
      message:
        c.productCount > 0
          ? `${c.productCount} ${c.productCount === 1 ? 'peça ficará' : 'peças ficarão'} sem categoria. Nenhuma peça será apagada.`
          : 'Nenhuma peça usa esta categoria.',
      confirmLabel: 'Excluir categoria',
      danger: true
    })
    if (!ok) return
    try {
      await api.categories.remove(c.id)
      categories.reload()
      toast(`Categoria “${c.name}” excluída.`)
    } catch (err) {
      toast((err as Error).message, 'error')
    }
  }

  return (
    <Section title="Categorias" text="Usadas para organizar as peças e nos filtros e relatórios.">
      <form
        className="inline-form"
        onSubmit={add}
        style={{ maxWidth: 560, marginBottom: 'var(--s5)' }}
      >
        <TextField
          label="Nova categoria"
          placeholder="Ex.: Saia"
          value={name}
          onChange={(e) => setName(e.target.value)}
          error={error}
          maxLength={60}
        />
        <Button type="submit" variant="primary" icon="add" loading={adding} disabled={!name.trim()}>
          Adicionar
        </Button>
      </form>

      {categories.error && <PartError message={categories.error} onRetry={categories.reload} />}

      <div className="rows" style={{ maxWidth: 560 }}>
        {categories.data?.map((c) =>
          editing?.id === c.id ? (
            <form
              key={c.id}
              className="row"
              onSubmit={(e) => {
                e.preventDefault()
                saveRename()
              }}
            >
              <div className="row__main">
                <TextField
                  label={`Novo nome para “${c.name}”`}
                  value={editing.name}
                  error={editing.error}
                  autoFocus
                  maxLength={60}
                  onChange={(e) => setEditing({ ...editing, name: e.target.value, error: null })}
                  onKeyDown={(e) => e.key === 'Escape' && setEditing(null)}
                />
              </div>
              <Button size="sm" variant="ghost" onClick={() => setEditing(null)}>
                Cancelar
              </Button>
              <Button size="sm" variant="primary" type="submit">
                Salvar
              </Button>
            </form>
          ) : (
            <div key={c.id} className="row">
              <div className="row__main">
                <div style={{ fontWeight: 600 }}>{c.name}</div>
                <div className="row__meta">
                  {c.productCount === 0
                    ? 'Nenhuma peça'
                    : `${c.productCount} ${c.productCount === 1 ? 'peça' : 'peças'}`}
                </div>
              </div>
              <Button
                size="sm"
                variant="ghost"
                icon="edit"
                onClick={() => setEditing({ id: c.id, name: c.name, error: null })}
              >
                Renomear
              </Button>
              <Button size="sm" variant="ghost" icon="trash" onClick={() => remove(c)}>
                Excluir
              </Button>
            </div>
          )
        )}
      </div>
    </Section>
  )
}

function DataInfo(): React.JSX.Element {
  return (
    <Section title="Sobre o app" text="Os dados e as fotos ficam guardados na nuvem (Supabase).">
      <div className="rows" style={{ maxWidth: 720 }}>
        <div className="row">
          <div className="row__main">
            <div style={{ fontWeight: 600 }}>Versão</div>
            <div className="row__meta">Black Cherry Gestão {__APP_VERSION__}</div>
          </div>
        </div>
      </div>
    </Section>
  )
}
