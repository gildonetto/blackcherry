import { useState } from 'react'
import { formatBRL, formatPercent, marginOnPrice, markupOnCost } from '@shared/money'
import { Button } from '../components/Button'
import {
  IntegerField,
  MoneyField,
  SelectField,
  TextAreaField,
  TextField
} from '../components/Field'
import { useConfirm, useToast } from '../lib/feedback'
import { Lockup, Monogram } from '../components/Logo'
import { Money, Page, PageHeader, Section, StatusBadge } from '../components/Page'

/** Vitrine dos componentes — só aparece em desenvolvimento (/#/design). */
export function DesignSystemPage(): React.JSX.Element {
  const toast = useToast()
  const confirm = useConfirm()
  const [cost, setCost] = useState(4500)
  const [price, setPrice] = useState(12990)
  const [qty, setQty] = useState<number | null>(3)

  const swatches = [
    ['--ink', 'Preto'],
    ['--paper', 'Off-white'],
    ['--cherry', 'Cereja'],
    ['--wine', 'Vinho'],
    ['--cherry-tint', 'Cereja claro'],
    ['--line', 'Linha'],
    ['--text-2', 'Texto secundário']
  ]

  return (
    <Page>
      <PageHeader
        title="Design system"
        subtitle="Referência visual dos componentes da Black Cherry."
      />

      <Section title="Marca">
        <div style={{ display: 'flex', gap: 'var(--s7)', alignItems: 'center' }}>
          <Lockup size={56} />
          <span style={{ background: 'var(--ink)', color: 'var(--paper)', padding: 'var(--s5)' }}>
            <Lockup size={40} />
          </span>
          <Monogram size={64} />
          <Monogram size={16} />
        </div>
      </Section>

      <Section title="Cores">
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fill, minmax(140px, 1fr))',
            gap: 'var(--s4)'
          }}
        >
          {swatches.map(([v, name]) => (
            <div key={v}>
              <div
                style={{ height: 64, background: `var(${v})`, border: '1px solid var(--line)' }}
              />
              <div style={{ fontSize: 'var(--fs-sm)', fontWeight: 600, marginTop: 'var(--s2)' }}>
                {name}
              </div>
              <div className="row__meta">{v}</div>
            </div>
          ))}
        </div>
      </Section>

      <Section title="Tipografia" text="Plus Jakarta Sans, embutida no programa.">
        <div style={{ display: 'grid', gap: 'var(--s3)' }}>
          <div
            style={{ fontSize: 'var(--fs-3xl)', fontWeight: 700, letterSpacing: '-0.02em' }}
            className="num"
          >
            R$ 18.459,30
          </div>
          <h1 style={{ fontSize: 'var(--fs-2xl)' }}>Título de página</h1>
          <h2 style={{ fontSize: 'var(--fs-xl)' }}>Título de seção</h2>
          <p>Texto corrido em 16px, com boa leitura para uso prolongado.</p>
          <p className="row__meta">Texto secundário em 14px.</p>
          <table style={{ borderCollapse: 'collapse', width: 280 }}>
            <tbody>
              {[11111, 99999, 120050].map((c) => (
                <tr key={c}>
                  <td style={{ textAlign: 'right', padding: '2px 0' }}>{formatBRL(c)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Section>

      <Section title="Botões">
        <div style={{ display: 'flex', gap: 'var(--s3)', flexWrap: 'wrap', alignItems: 'center' }}>
          <Button variant="primary" icon="check">
            Salvar peça
          </Button>
          <Button>Cancelar</Button>
          <Button variant="ghost" icon="edit">
            Editar
          </Button>
          <Button variant="danger" icon="trash">
            Excluir
          </Button>
          <Button variant="primary" loading>
            Salvando
          </Button>
          <Button variant="primary" disabled>
            Desabilitado
          </Button>
          <Button size="sm">Pequeno</Button>
        </div>
      </Section>

      <Section title="Campos" text="Dinheiro: digite só números, como em app de banco.">
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(2, minmax(0, 320px))',
            gap: 'var(--s5)'
          }}
        >
          <TextField label="Nome da peça" placeholder="Ex.: Legging Aurora" />
          <SelectField label="Categoria" defaultValue="">
            <option value="" disabled>
              Escolha…
            </option>
            <option>Legging</option>
            <option>Top</option>
          </SelectField>
          <MoneyField label="Custo" value={cost} onChange={setCost} />
          <MoneyField
            label="Preço de venda"
            value={price}
            onChange={setPrice}
            hint={`Lucro ${formatBRL(price - cost)} · ${formatPercent(marginOnPrice(cost, price))} da venda · ${formatPercent(markupOnCost(cost, price))} sobre o custo`}
          />
          <IntegerField label="Quantidade" value={qty} onChange={setQty} />
          <TextField
            label="Cliente"
            optional
            error="Exemplo de mensagem de erro: diga o que fazer."
          />
          <div style={{ gridColumn: '1 / -1' }}>
            <TextAreaField label="Descrição" optional placeholder="Tecido, caimento, cuidados…" />
          </div>
        </div>
      </Section>

      <Section title="Status">
        <div style={{ display: 'flex', gap: 'var(--s3)' }}>
          <StatusBadge status="disponivel" />
          <StatusBadge status="baixo" />
          <StatusBadge status="esgotado" />
          <StatusBadge status="arquivado" />
          <Money cents={12990} />
        </div>
      </Section>

      <Section title="Retorno">
        <div style={{ display: 'flex', gap: 'var(--s3)' }}>
          <Button onClick={() => toast('Peça salva.')}>Aviso de sucesso</Button>
          <Button
            onClick={() => toast('Estoque insuficiente de Legging Aurora (Preto, M).', 'error')}
          >
            Aviso de erro
          </Button>
          <Button
            onClick={async () => {
              const ok = await confirm({
                title: 'Excluir “Legging Aurora”?',
                message: 'A peça e suas fotos serão apagadas. Esta ação não pode ser desfeita.',
                confirmLabel: 'Excluir peça',
                danger: true
              })
              toast(ok ? 'Confirmado.' : 'Cancelado.')
            }}
          >
            Confirmação
          </Button>
        </div>
      </Section>
    </Page>
  )
}
