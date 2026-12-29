import { useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import {
  ageOn,
  birthdayLabel,
  formatWhatsapp,
  inputFromCustomer,
  type CustomerDetail
} from '@shared/customers'
import { formatBRL } from '@shared/money'
import { formatDate, plural, todaySP } from '@shared/format'
import { Button } from '../components/Button'
import { Page, PageHeader } from '../components/Page'
import { Stat } from '../components/Stat'
import { LoadError, Loading } from '../components/LoadStates'
import { CustomerEditor } from '../components/customers/CustomerEditor'
import { api } from '../lib/api'
import { useConfirm, useToast } from '../lib/feedback'
import { useLoad } from '../lib/useLoad'
import { WhatsButton } from './Customers'

function Data({
  d,
  onEdit,
  onErase,
  busy
}: {
  d: CustomerDetail
  onEdit: () => void
  onErase: () => void
  busy: boolean
}): React.JSX.Element {
  const c = d.customer
  const age = ageOn(todaySP(), c.birthDay, c.birthMonth, c.birthYear)
  return (
    <section className="fin-card" aria-labelledby="data-title">
      <h2 id="data-title" className="fin-card__title">
        Dados
      </h2>
      <dl className="cust-data">
        <dt>WhatsApp</dt>
        <dd>
          {formatWhatsapp(c.whatsapp)}
          {c.whatsapp && c.acceptsMarketing && <WhatsButton phone={c.whatsapp} />}
        </dd>
        <dt>Novidades</dt>
        <dd>{c.acceptsMarketing ? 'Aceita receber pelo WhatsApp' : 'Não aceita receber'}</dd>
        <dt>Aniversário</dt>
        <dd>
          {c.birthDay ? (
            <>
              {birthdayLabel(c.birthDay, c.birthMonth, c.birthYear)}
              {age !== null && <span className="cust-data__sub"> · {age} anos</span>}
            </>
          ) : (
            <span className="cust-data__none">não informado</span>
          )}
        </dd>
        <dt>Instagram</dt>
        <dd>
          {c.instagram ? (
            <a
              href={`https://instagram.com/${c.instagram}`}
              target="_blank"
              rel="noopener noreferrer"
            >
              @{c.instagram}
            </a>
          ) : (
            <span className="cust-data__none">não informado</span>
          )}
        </dd>
        {c.notes && (
          <>
            <dt>Observação</dt>
            <dd className="cust-data__notes">{c.notes}</dd>
          </>
        )}
      </dl>
      <div className="cust-data__actions">
        <Button icon="edit" onClick={onEdit}>
          Editar
        </Button>
        <Button variant="ghost" icon="trash" onClick={onErase} loading={busy}>
          Apagar cliente
        </Button>
      </div>
    </section>
  )
}

function Sizes({ d }: { d: CustomerDetail }): React.JSX.Element {
  return (
    <section className="fin-card" aria-labelledby="sizes-title">
      <h2 id="sizes-title" className="fin-card__title">
        Tamanhos que mais compra
      </h2>
      {d.sizes.length === 0 ? (
        <p className="fin-card__text">Aparece depois da primeira compra.</p>
      ) : (
        <ul className="cust-sizes">
          {d.sizes.map((s) => (
            <li key={s.size}>
              <strong>{s.size}</strong>
              <span>{plural(s.pieces, 'peça', 'peças')}</span>
            </li>
          ))}
        </ul>
      )}
      <p className="fin-card__note">Já descontadas as peças que voltaram em trocas.</p>
    </section>
  )
}

function History({ d }: { d: CustomerDetail }): React.JSX.Element {
  return (
    <section className="fin-card" aria-labelledby="hist-title">
      <h2 id="hist-title" className="fin-card__title">
        Compras
      </h2>
      {d.sales.length === 0 ? (
        <p className="fin-card__text">Nenhuma compra ainda.</p>
      ) : (
        <div className="table-scroll">
          <table className="table cust-sales">
            <thead>
              <tr>
                <th>Data</th>
                <th>Venda</th>
                <th>Peças</th>
                <th className="r">Valor</th>
              </tr>
            </thead>
            <tbody>
              {d.sales.map((s) => (
                <tr key={s.id} className={s.status === 'cancelada' ? 'is-cancelled' : undefined}>
                  <td className="num">{formatDate(s.day)}</td>
                  <td>
                    <Link to={`/vendas/${s.id}`}>nº {s.number}</Link>
                    {s.status === 'cancelada' && (
                      <span className="tag tag--cancelada">Cancelada</span>
                    )}
                    {s.fromExchange && <span className="tag tag--troca">Da troca</span>}
                  </td>
                  <td>
                    {s.items
                      .map((i) => `${i.quantity}× ${i.name} (${i.color}, ${i.size})`)
                      .join(' · ')}
                  </td>
                  <td className="r">{formatBRL(s.valueCents)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {d.returns.length > 0 && (
        <>
          <h3 className="cust-sub">Trocas e devoluções</h3>
          <ul className="cust-list">
            {d.returns.map((r) => (
              <li key={r.number}>
                <span className="cust-list__main">
                  <span>
                    {r.kind === 'troca' ? 'Troca' : 'Devolução'} nº {r.number} · venda nº{' '}
                    {r.saleNumber}
                  </span>
                  <small>
                    {formatDate(r.day)} · {plural(r.pieces, 'peça', 'peças')}
                    {r.creditCents > 0 && ` · crédito ${formatBRL(r.creditCents)}`}
                    {r.refundCents > 0 && ` · devolvido ${formatBRL(r.refundCents)}`}
                    {r.reason && ` · ${r.reason}`}
                  </small>
                </span>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  )
}

export function CustomerDetailPage(): React.JSX.Element {
  const { id = '' } = useParams()
  const navigate = useNavigate()
  const confirm = useConfirm()
  const toast = useToast()
  const detail = useLoad(() => api.customers.detail(id), [id], { keep: false })
  const [editing, setEditing] = useState(false)
  const [busy, setBusy] = useState(false)
  const d = detail.data

  if (detail.error && !d) {
    return (
      <Page>
        <LoadError
          title="Não foi possível abrir a ficha"
          message={detail.error}
          onRetry={detail.reload}
        >
          <Button onClick={() => navigate('/clientes')}>Voltar para Clientes</Button>
        </LoadError>
      </Page>
    )
  }
  if (!d) {
    return (
      <Page>
        <Loading />
      </Page>
    )
  }
  const c = d.customer
  const st = d.stats

  async function erase(): Promise<void> {
    const ok = await confirm({
      title: `Apagar ${c.name}?`,
      message: (
        <>
          Nome, WhatsApp, aniversário, Instagram e observação serão{' '}
          <strong>apagados para sempre</strong>, junto com as observações e os motivos escritos nas
          vendas e trocas dela. As vendas continuam no histórico e nos totais, sem o nome. Não dá
          para desfazer.
        </>
      ),
      confirmLabel: 'Apagar cliente',
      cancelLabel: 'Voltar',
      danger: true
    })
    if (!ok) return
    setBusy(true)
    try {
      await api.customers.anonymize(c.id)
      toast('Dados da cliente apagados.')
      detail.reload()
    } catch (e) {
      toast((e as Error).message, 'error')
    } finally {
      setBusy(false)
    }
  }

  return (
    <Page>
      <PageHeader
        title={c.anonymized ? 'Cliente apagada' : c.name}
        subtitle={
          c.anonymized
            ? 'Os dados pessoais foram apagados. As vendas continuam no histórico.'
            : `Cliente desde ${formatDate(c.createdAt)}${c.createdByName ? ` · cadastrada por ${c.createdByName}` : ''}`
        }
        actions={
          <Button variant="ghost" onClick={() => navigate(-1)}>
            Voltar
          </Button>
        }
      />
      <div className="fin" aria-busy={detail.status === 'loading'}>
        <div className="stats">
          <Stat label="Total gasto" value={formatBRL(st?.totalCents ?? 0)} hint="desde sempre" />
          <Stat label="Compras" value={String(st?.purchases ?? 0)} hint="sem contar trocas" />
          <Stat
            label="Ticket médio"
            value={st?.ticketCents != null ? formatBRL(st.ticketCents) : '—'}
            hint="por compra"
          />
          <Stat
            label="Última compra"
            value={st?.lastPurchase ? formatDate(st.lastPurchase) : '—'}
            hint={
              st?.idleDays != null
                ? st.idleDays === 0
                  ? 'hoje'
                  : `há ${plural(st.idleDays, 'dia', 'dias')}`
                : undefined
            }
          />
        </div>
        {!c.anonymized && (
          <div className="fin-grid">
            {editing ? (
              <CustomerEditor
                title="Editar cliente"
                initial={inputFromCustomer(c)}
                onCancel={() => setEditing(false)}
                onSave={async (value) => {
                  await api.customers.update(c.id, value)
                  toast('Cliente atualizada.')
                  setEditing(false)
                  detail.reload()
                }}
              />
            ) : (
              <Data
                d={d}
                onEdit={() => setEditing(true)}
                onErase={() => void erase()}
                busy={busy}
              />
            )}
            <Sizes d={d} />
          </div>
        )}
        <History d={d} />
      </div>
    </Page>
  )
}
