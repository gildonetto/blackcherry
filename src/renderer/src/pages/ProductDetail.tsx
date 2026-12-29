import { useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import type { ProductDetail } from '@shared/domain'
import { formatDate, plural } from '@shared/format'
import { formatBRL, formatPercent, marginOnPrice, markupOnCost } from '@shared/money'
import { Button } from '../components/Button'
import { Icon } from '../components/Icon'
import { Monogram } from '../components/Logo'
import { LoadError, Loading } from '../components/LoadStates'
import { Page, StatusBadge } from '../components/Page'
import { useIsOwner } from '../lib/auth'
import { useConfirm, useToast } from '../lib/feedback'
import { inventoryPath } from '../lib/inventoryNav'
import { useLoad } from '../lib/useLoad'
import { usePageTitle } from '../lib/usePageTitle'
import { api, photoUrl } from '../lib/api'

export function ProductDetailPage(): React.JSX.Element {
  const id = useParams().id ?? ''
  const product = useLoad(() => api.products.get(id), [id], { keep: false })

  if (product.status === 'error' && !product.data) {
    return (
      <Page>
        <BackLink />
        <LoadError
          title="Não foi possível abrir a peça"
          message={product.error}
          onRetry={product.reload}
        />
      </Page>
    )
  }
  if (!product.data) {
    return (
      <Page>
        <BackLink />
        <Loading />
      </Page>
    )
  }
  return <Detail key={product.data.id} p={product.data} reload={product.reload} />
}

function BackLink(): React.JSX.Element {
  return (
    <Link to={inventoryPath()} className="back-link">
      <Icon name="arrowRight" size={16} />
      Peças
    </Link>
  )
}

/** Preço em faixa quando as variações têm preços diferentes. Cada valor nunca quebra no meio. */
function range(values: number[]): React.JSX.Element {
  const min = Math.min(...values)
  const max = Math.max(...values)
  if (min === max) return <span className="nowrap">{formatBRL(min)}</span>
  return (
    <>
      <span className="nowrap">{formatBRL(min)}</span> <span className="figure__sep">a</span>{' '}
      <span className="nowrap">{formatBRL(max)}</span>
    </>
  )
}

function Detail({ p, reload }: { p: ProductDetail; reload: () => void }): React.JSX.Element {
  usePageTitle(p.name)
  const navigate = useNavigate()
  const toast = useToast()
  const confirm = useConfirm()
  const [current, setCurrent] = useState(0)
  const [busy, setBusy] = useState<string | null>(null)
  const isOwner = useIsOwner()

  const prices = p.variants.map((v) => v.priceCents)
  // Custo só existe para a dona: para a vendedora o banco nem envia (vem null).
  const costs = p.variants.flatMap((v) => (v.costCents === null ? [] : [v.costCents]))
  const showCost = isOwner && p.variants.length > 0 && costs.length === p.variants.length
  const uniform = new Set(prices).size <= 1 && new Set(costs).size <= 1
  const stockCost = p.variants.reduce((a, v) => a + v.quantity * (v.costCents ?? 0), 0)
  const stockValue = p.variants.reduce((a, v) => a + v.quantity * v.priceCents, 0)

  async function act(name: string, fn: () => Promise<void>): Promise<void> {
    setBusy(name)
    try {
      await fn()
    } catch (err) {
      toast((err as Error).message, 'error')
    } finally {
      setBusy(null)
    }
  }

  const duplicate = (): Promise<void> =>
    act('duplicar', async () => {
      const ok = await confirm({
        title: 'Criar uma cópia desta peça?',
        message:
          'A cópia terá as mesmas fotos, cores, tamanhos e preços, com estoque zerado. ' +
          'Use para cadastrar um modelo parecido.',
        confirmLabel: 'Criar cópia'
      })
      if (!ok) return
      const { id } = await api.products.duplicate(p.id)
      toast('Cópia criada. Ajuste o que for diferente e salve.')
      navigate(`/pecas/${id}/editar`)
    })

  const toggleArchive = (): Promise<void> =>
    act('arquivar', async () => {
      if (!p.archived) {
        const ok = await confirm({
          title: `Arquivar “${p.name}”?`,
          message:
            'Ela sai do catálogo e da tela de vendas, mas o histórico e os relatórios continuam. ' +
            'Você pode desarquivar quando quiser.',
          confirmLabel: 'Arquivar peça'
        })
        if (!ok) return
      }
      await api.products.setArchived(p.id, !p.archived)
      toast(p.archived ? 'Peça desarquivada.' : 'Peça arquivada.')
      reload()
    })

  const remove = (): Promise<void> =>
    act('excluir', async () => {
      if (p.hasSales) {
        await confirm({
          title: 'Esta peça não pode ser excluída',
          message:
            'Ela já tem vendas registradas, e excluir apagaria parte do histórico financeiro. ' +
            'Use “Arquivar”: ela some do catálogo e das vendas, mas o histórico fica guardado.',
          confirmLabel: 'Entendi',
          cancelLabel: 'Fechar'
        })
        return
      }
      const ok = await confirm({
        title: `Excluir “${p.name}”?`,
        message: (
          <>
            A peça, suas {plural(p.photos.length, 'foto', 'fotos')} e o histórico de estoque dela
            serão apagados. <strong>Esta ação não pode ser desfeita.</strong>
          </>
        ),
        confirmLabel: 'Excluir peça',
        danger: true
      })
      if (!ok) return
      await api.products.remove(p.id)
      toast(`“${p.name}” excluída.`)
      navigate(inventoryPath())
    })

  const photo = p.photos[current] ?? p.photos[0]

  return (
    <Page>
      <BackLink />
      <header className="page-header page-header--wrap">
        <div>
          <h1 className="page-header__title">{p.name}</h1>
          <div className="meta-line">
            <StatusBadge status={p.status} />
            <span className="num">{p.sku}</span>
            <span>{p.categoryName ?? 'Sem categoria'}</span>
            <span>{p.brand}</span>
            <span>Cadastrada em {formatDate(p.createdAt)}</span>
          </div>
        </div>
        {isOwner && (
          <div className="page-header__actions">
            <Button variant="ghost" icon="trash" onClick={remove} loading={busy === 'excluir'}>
              Excluir
            </Button>
            <Button onClick={toggleArchive} loading={busy === 'arquivar'}>
              {p.archived ? 'Desarquivar' : 'Arquivar'}
            </Button>
            <Button onClick={duplicate} loading={busy === 'duplicar'}>
              Duplicar
            </Button>
            <Button variant="primary" icon="edit" onClick={() => navigate(`/pecas/${p.id}/editar`)}>
              Editar
            </Button>
          </div>
        )}
      </header>

      {p.archived && (
        <div className="notice notice--warn">
          Peça arquivada: não aparece no catálogo nem na tela de vendas.
        </div>
      )}

      <div className="detail">
        <div className="gallery">
          {photo ? (
            <div className="gallery__main">
              <img src={photoUrl(photo.file)} alt={p.name} />
            </div>
          ) : (
            <div className="gallery__main gallery__main--empty">
              <Monogram size={72} />
            </div>
          )}
          {p.photos.length > 1 && (
            <div className="gallery__thumbs">
              {p.photos.map((ph, i) => (
                <button
                  key={ph.file}
                  type="button"
                  className="gallery__thumb"
                  aria-current={i === current}
                  aria-label={`Ver foto ${i + 1}`}
                  onClick={() => setCurrent(i)}
                >
                  <img src={photoUrl(ph.thumb)} alt="" />
                </button>
              ))}
            </div>
          )}
        </div>

        <div>
          <div className="price-block">
            <div className="price-block__main">
              <div className="figure__label">Preço de venda</div>
              <div
                className={`figure__value${new Set(prices).size > 1 ? ' figure__value--range' : ''}`}
              >
                {range(prices)}
              </div>
            </div>
            {showCost && (
              <div>
                <div className="figure__label">Custo</div>
                <div className="figure__value">{range(costs)}</div>
              </div>
            )}
            {showCost && uniform && (
              <>
                <div>
                  <div className="figure__label">Lucro por peça</div>
                  <div className="figure__value">{formatBRL(prices[0] - costs[0])}</div>
                </div>
                <div>
                  <div className="figure__label">Margem</div>
                  <div className="figure__value">
                    {formatPercent(marginOnPrice(costs[0], prices[0]))}
                    <span className="row__meta" style={{ fontWeight: 500, marginLeft: 8 }}>
                      {formatPercent(markupOnCost(costs[0], prices[0]))} sobre o custo
                    </span>
                  </div>
                </div>
              </>
            )}
            <div>
              <div className="figure__label">Em estoque</div>
              <div className="figure__value">{plural(p.totalQuantity, 'peça', 'peças')}</div>
            </div>
            <div>
              <div className="figure__label">Valor do estoque desta peça</div>
              <div className="figure__lines">
                {showCost && (
                  <>
                    <span className="nowrap">{formatBRL(stockCost)}</span> de custo
                    <br />
                  </>
                )}
                <span className="nowrap">{formatBRL(stockValue)}</span> de venda
              </div>
            </div>
          </div>
          <p className={`prose${p.description ? '' : ' prose--empty'}`}>
            {p.description || 'Sem descrição.'}
          </p>
        </div>
      </div>

      <div className="detail-head">
        <h2 className="section__title">Cores e tamanhos</h2>
        <Link to={`/movimentacoes?p=30dias&q=${encodeURIComponent(p.sku)}`}>
          Ver entradas e saídas desta peça
        </Link>
      </div>
      <div className="table-scroll">
        <table className="table detail-variants">
          <thead>
            <tr>
              <th>Cor e tamanho</th>
              <th>Situação</th>
              <th className="r">Estoque</th>
              {showCost && <th className="r">Custo</th>}
              <th className="r">Preço</th>
              {showCost && <th className="r">Lucro</th>}
              {showCost && <th className="r">Margem</th>}
            </tr>
          </thead>
          <tbody>
            {p.variants.map((v) => (
              <tr key={v.id}>
                <td>
                  <div style={{ fontWeight: 600 }}>
                    {v.color} · {v.size}
                  </div>
                  <div className="row__meta nowrap">{v.sku}</div>
                </td>
                <td>
                  <StatusBadge status={v.status} />
                </td>
                <td className="r" style={{ fontWeight: 700 }}>
                  {v.quantity}
                </td>
                {showCost && <td className="r">{formatBRL(v.costCents ?? 0)}</td>}
                <td className="r">{formatBRL(v.priceCents)}</td>
                {showCost && <td className="r">{formatBRL(v.priceCents - (v.costCents ?? 0))}</td>}
                {showCost && (
                  <td className="r">
                    {formatPercent(marginOnPrice(v.costCents ?? 0, v.priceCents))}
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Page>
  )
}
