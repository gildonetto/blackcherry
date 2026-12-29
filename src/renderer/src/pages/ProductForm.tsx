import { useEffect, useMemo, useRef, useState } from 'react'
import { useBlocker, useNavigate, useParams } from 'react-router'
import type { Category, ProductDetail, ProductFormOptions } from '@shared/domain'
import { formatBRL, formatPercent, marginOnPrice, markupOnCost } from '@shared/money'
import { productInputSchema } from '@shared/schemas'
import { plural } from '@shared/format'
import { Button } from '../components/Button'
import { MoneyField, SelectField, TextAreaField, TextField } from '../components/Field'
import { Icon } from '../components/Icon'
import { LoadError } from '../components/LoadStates'
import { Page, PageHeader, Section } from '../components/Page'
import { PhotoPicker } from '../components/PhotoPicker'
import { VariantGrid } from '../components/VariantGrid'
import { useConfirm, useToast } from '../lib/feedback'
import {
  cellKey,
  emptyForm,
  formFromProduct,
  hasContent,
  isDirty,
  toInput,
  totals,
  type FormState
} from '../lib/productForm'
import { useLoad } from '../lib/useLoad'
import { api } from '../lib/api'

const DRAFT_KEY = 'bc:rascunho-peca'
const NEW_CATEGORY = '__nova__'

type Errors = Partial<Record<'name' | 'sku' | 'price' | 'variants' | 'photos' | 'form', string>>

function readDraft(): FormState | null {
  try {
    const raw = localStorage.getItem(DRAFT_KEY)
    return raw ? (JSON.parse(raw) as FormState) : null
  } catch {
    return null
  }
}

/** Página: carrega opções, categorias e (na edição) a peça; depois monta o formulário. */
export function ProductFormPage(): React.JSX.Element {
  const params = useParams()
  const editId = params.id || undefined
  const [round, setRound] = useState(0)

  const data = useLoad(async () => {
    const [options, categories, product] = await Promise.all([
      api.products.formOptions(),
      api.categories.list(),
      editId ? api.products.get(editId) : Promise.resolve(null)
    ])
    let initial: FormState
    let draftRestored = false
    if (product) {
      initial = formFromProduct(product)
    } else {
      const draft = readDraft()
      if (draft && hasContent(draft)) {
        // Fotos de um rascunho antigo podem ter sido limpas; mantém só as que existem.
        const photos = await api.photos.existing(draft.photos ?? [])
        const sku = /^BC\d+$/i.test(draft.sku) ? options.nextSku : draft.sku
        initial = { ...emptyForm(options), ...draft, photos, sku }
        draftRestored = true
      } else {
        initial = emptyForm(options)
      }
    }
    return { options, categories, product, initial, draftRestored, token: Date.now() }
  }, [editId, round])

  const title = editId ? 'Editar peça' : 'Cadastrar peça'

  if (data.status === 'error' && !data.data) {
    return (
      <Page>
        <PageHeader title={title} />
        <LoadError title="Não foi possível abrir" message={data.error} onRetry={data.reload} />
      </Page>
    )
  }
  if (!data.data || data.status === 'loading') {
    return (
      <Page>
        <PageHeader title={title} subtitle="Carregando…" />
      </Page>
    )
  }
  return (
    <ProductForm
      key={data.data.token}
      editId={editId}
      {...data.data}
      onStartOver={() => {
        localStorage.removeItem(DRAFT_KEY)
        setRound((r) => r + 1)
      }}
    />
  )
}

function ProductForm({
  editId,
  options,
  categories: initialCategories,
  product,
  initial,
  draftRestored,
  onStartOver
}: {
  editId?: string
  options: ProductFormOptions
  categories: Category[]
  product: ProductDetail | null
  initial: FormState
  draftRestored: boolean
  onStartOver: () => void
}): React.JSX.Element {
  const navigate = useNavigate()
  const toast = useToast()
  const confirm = useConfirm()
  const [state, setState] = useState<FormState>(initial)
  const [categories, setCategories] = useState(initialCategories)
  const [errors, setErrors] = useState<Errors>({})
  const [saving, setSaving] = useState<null | 'open' | 'another'>(null)
  const [sendingPhotos, setSendingPhotos] = useState(false)
  const [newCategory, setNewCategory] = useState<string | null>(null)
  const savedRef = useRef(false)

  const editing = editId !== undefined
  const dirty = isDirty(state, initial)
  const t = totals(state)
  const lockedKeys = useMemo(
    () =>
      new Set(
        (product?.variants ?? []).filter((v) => v.hasSales).map((v) => cellKey(v.color, v.size))
      ),
    [product]
  )

  // Rascunho automático do cadastro novo: fechar a janela sem querer não perde nada.
  useEffect(() => {
    if (editing) return
    const timer = setTimeout(() => {
      // Depois de salvar, não guarda de novo um rascunho da peça que já existe.
      if (!savedRef.current && hasContent(state))
        localStorage.setItem(DRAFT_KEY, JSON.stringify(state))
    }, 400)
    return () => clearTimeout(timer)
  }, [state, editing])

  // Fechar a aba ou recarregar no meio da edição: o navegador pergunta antes.
  useEffect(() => {
    if (!editing || !dirty) return
    const warn = (e: BeforeUnloadEvent): void => e.preventDefault()
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [editing, dirty])

  // Na edição, avisa antes de sair com alterações não salvas.
  const blocker = useBlocker(
    ({ currentLocation, nextLocation }) =>
      editing && dirty && !savedRef.current && currentLocation.pathname !== nextLocation.pathname
  )
  useEffect(() => {
    if (blocker.state !== 'blocked') return
    confirm({
      title: 'Sair sem salvar?',
      message: 'As alterações feitas nesta peça serão perdidas.',
      confirmLabel: 'Sair sem salvar',
      cancelLabel: 'Continuar editando',
      danger: true
    }).then((ok) => (ok ? blocker.proceed() : blocker.reset()))
  }, [blocker, confirm])

  function update(patch: Partial<FormState>): void {
    setState((s) => ({ ...s, ...patch }))
    clearErrors()
  }

  function clearErrors(): void {
    setErrors((e) => (Object.keys(e).length ? {} : e))
  }

  function validate(): Errors | null {
    const r = productInputSchema.safeParse(toInput(state, editId))
    if (r.success) return null
    const out: Errors = {}
    for (const issue of r.error.issues) {
      const [first, , field] = issue.path
      const target: keyof Errors =
        first === 'name'
          ? 'name'
          : first === 'sku'
            ? 'sku'
            : first === 'photos'
              ? 'photos'
              : first === 'variants' && (field === 'priceCents' || field === 'costCents')
                ? 'price'
                : first === 'variants'
                  ? 'variants'
                  : 'form'
      out[target] ??= issue.message
    }
    return out
  }

  async function save(mode: 'open' | 'another'): Promise<void> {
    const found = validate()
    if (found) {
      setErrors(found)
      requestAnimationFrame(() =>
        document
          .querySelector('[aria-invalid="true"], .field__error')
          ?.scrollIntoView({ behavior: 'smooth', block: 'center' })
      )
      return
    }
    setSaving(mode)
    setErrors({})
    try {
      const { id } = await api.products.save(toInput(state, editId))
      savedRef.current = true
      if (!editing) localStorage.removeItem(DRAFT_KEY)
      if (mode === 'another') {
        toast(`“${state.name.trim()}” cadastrada. Pode cadastrar a próxima.`)
        onStartOver()
        document.querySelector('.content')?.scrollTo({ top: 0 })
      } else {
        toast(editing ? 'Alterações salvas.' : 'Peça cadastrada.')
        navigate(`/pecas/${id}`)
      }
    } catch (err) {
      setErrors({ form: (err as Error).message })
    } finally {
      setSaving(null)
    }
  }

  async function createCategory(): Promise<void> {
    if (!newCategory?.trim()) return
    try {
      const c = await api.categories.create(newCategory)
      setCategories((list) => [...list, c])
      update({ categoryId: c.id })
      setNewCategory(null)
    } catch (err) {
      toast((err as Error).message, 'error')
    }
  }

  const loss = state.priceCents > 0 && state.priceCents < state.costCents
  const profit = state.priceCents - state.costCents

  return (
    <Page>
      <PageHeader
        title={editing ? 'Editar peça' : 'Cadastrar peça'}
        subtitle={
          editing
            ? `${product?.name} · ${product?.sku}`
            : 'Preencha de cima para baixo e clique em “Salvar peça” no fim da página.'
        }
      />

      {draftRestored && (
        <div className="notice">
          <span>Recuperamos o cadastro que você não terminou.</span>
          <Button size="sm" variant="ghost" onClick={onStartOver}>
            Começar do zero
          </Button>
        </div>
      )}
      {product?.archived && (
        <div className="notice notice--warn">
          Esta peça está arquivada: não aparece no catálogo nem nas vendas.
        </div>
      )}

      <Section
        title="Fotos"
        text="Escolha fotos do computador ou do celular. A primeira é a principal."
      >
        <PhotoPicker
          photos={state.photos}
          onChange={(change) => {
            setState((s) => ({ ...s, photos: change(s.photos) }))
            clearErrors()
          }}
          onBusy={setSendingPhotos}
          error={errors.photos}
        />
      </Section>

      <Section title="Sobre a peça">
        <div className="form-grid">
          <div className="span-all">
            <TextField
              label="Nome da peça"
              placeholder="Ex.: Legging Aurora cintura alta"
              value={state.name}
              maxLength={120}
              autoFocus={!editing && !draftRestored}
              error={errors.name}
              onChange={(e) => update({ name: e.target.value })}
            />
          </div>
          {newCategory === null ? (
            <SelectField
              label="Categoria"
              value={state.categoryId ?? ''}
              onChange={(e) => {
                if (e.target.value === NEW_CATEGORY) setNewCategory('')
                else update({ categoryId: e.target.value || null })
              }}
            >
              <option value="">Sem categoria</option>
              {categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
              <option value={NEW_CATEGORY}>+ Criar nova categoria…</option>
            </SelectField>
          ) : (
            <div style={{ display: 'flex', gap: 'var(--s2)', alignItems: 'flex-end' }}>
              <div style={{ flex: 1 }}>
                <TextField
                  label="Nova categoria"
                  placeholder="Ex.: Saia"
                  autoFocus
                  maxLength={60}
                  value={newCategory}
                  onChange={(e) => setNewCategory(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault()
                      createCategory()
                    }
                    if (e.key === 'Escape') setNewCategory(null)
                  }}
                />
              </div>
              <Button variant="primary" onClick={createCategory} disabled={!newCategory.trim()}>
                Criar
              </Button>
              <Button variant="ghost" onClick={() => setNewCategory(null)}>
                Cancelar
              </Button>
            </div>
          )}
          <TextField
            label="Marca"
            value={state.brand}
            maxLength={60}
            onChange={(e) => update({ brand: e.target.value })}
          />
          <TextField
            label="Código (SKU)"
            hint="Criado automaticamente. Pode alterar se preferir."
            value={state.sku}
            maxLength={30}
            error={errors.sku}
            onChange={(e) => update({ sku: e.target.value.toUpperCase() })}
          />
          <div className="span-all">
            <TextAreaField
              label="Descrição"
              optional
              placeholder="Tecido, caimento, detalhes, cuidados de lavagem…"
              value={state.description}
              maxLength={2000}
              onChange={(e) => update({ description: e.target.value })}
            />
          </div>
        </div>
      </Section>

      <Section
        title="Preço"
        text="O lucro e a margem são calculados na hora, conforme você digita."
      >
        <div className="form-grid">
          <MoneyField
            label="Custo da peça"
            hint="Quanto você pagou por unidade."
            value={state.costCents}
            onChange={(costCents) => update({ costCents })}
          />
          <MoneyField
            label="Preço de venda"
            hint="Quanto a cliente paga, sem desconto."
            value={state.priceCents}
            error={errors.price}
            onChange={(priceCents) => update({ priceCents })}
          />
        </div>
        <div className="price-result" aria-live="polite">
          <div>
            <div className="figure__label">Lucro por peça</div>
            <div className={`figure__value${loss ? ' figure__value--loss' : ''}`}>
              {state.priceCents ? formatBRL(profit) : '—'}
            </div>
          </div>
          <div>
            <div className="figure__label">Margem sobre a venda</div>
            <div className={`figure__value${loss ? ' figure__value--loss' : ''}`}>
              {formatPercent(marginOnPrice(state.costCents, state.priceCents))}
            </div>
          </div>
          <div>
            <div className="figure__label">Lucro sobre o custo</div>
            <div className={`figure__value${loss ? ' figure__value--loss' : ''}`}>
              {state.priceCents
                ? formatPercent(markupOnCost(state.costCents, state.priceCents))
                : '—'}
            </div>
          </div>
        </div>
        {loss && (
          <p className="field__error" style={{ marginTop: 'var(--s3)' }}>
            <Icon name="alert" size={15} />O preço de venda está abaixo do custo: prejuízo de{' '}
            {formatBRL(-profit)} por peça.
          </p>
        )}
        <label className="check">
          <input
            type="checkbox"
            checked={state.perVariantPrice}
            onChange={(e) => update({ perVariantPrice: e.target.checked })}
          />
          Preços diferentes por cor ou tamanho
        </label>
      </Section>

      <Section
        title="Cores, tamanhos e quantidades"
        text="Cadastre todas as cores e tamanhos deste modelo de uma vez. Cada combinação tem o seu próprio estoque."
      >
        <VariantGrid
          state={state}
          onChange={(s) => {
            setState(s)
            setErrors({})
          }}
          colorOptions={options.colors}
          sizeOptions={options.sizes}
          lockedKeys={lockedKeys}
          editing={editing}
        />
        {errors.variants && (
          <p className="field__error" role="alert" style={{ marginTop: 'var(--s4)' }}>
            <Icon name="alert" size={15} />
            {errors.variants}
          </p>
        )}
      </Section>

      <div className="action-bar">
        <div className="action-bar__summary">
          {errors.form ? (
            <span className="field__error" role="alert" style={{ fontSize: 'var(--fs-sm)' }}>
              <Icon name="alert" size={15} />
              {errors.form}
            </span>
          ) : sendingPhotos ? (
            'Enviando fotos… dá para salvar assim que terminar.'
          ) : t.combos > 0 ? (
            <>
              <strong>{plural(t.pieces, 'peça', 'peças')}</strong> em{' '}
              {plural(t.combos, 'combinação', 'combinações')} de cor e tamanho
            </>
          ) : (
            'Informe as quantidades na grade de cores e tamanhos.'
          )}
        </div>
        <div className="action-bar__buttons">
          {editing ? (
            <>
              <Button onClick={() => navigate(`/pecas/${editId}`)}>Cancelar</Button>
              <Button
                variant="primary"
                icon="check"
                loading={saving === 'open'}
                disabled={!dirty || saving !== null || sendingPhotos}
                onClick={() => save('open')}
              >
                Salvar alterações
              </Button>
            </>
          ) : (
            <>
              <Button
                loading={saving === 'another'}
                disabled={saving !== null || sendingPhotos}
                onClick={() => save('another')}
              >
                Salvar e cadastrar outra
              </Button>
              <Button
                variant="primary"
                icon="check"
                loading={saving === 'open'}
                disabled={saving !== null || sendingPhotos}
                onClick={() => save('open')}
              >
                Salvar peça
              </Button>
            </>
          )}
        </div>
      </div>
    </Page>
  )
}
