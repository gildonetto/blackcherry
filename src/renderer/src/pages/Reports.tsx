import { useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router'
import { formatDate, todaySP } from '@shared/format'
import type { Period } from '@shared/history'
import { fileBase, toCSV, toXLSX, type Sheet } from '@shared/export'
import {
  customersSheets,
  financeSheets,
  movementsSheet,
  performanceSheets,
  salesSheets,
  stockSheet
} from '@shared/reports'
import { Page, PageHeader } from '../components/Page'
import { Button } from '../components/Button'
import { Icon } from '../components/Icon'
import { PeriodPicker } from '../components/PeriodPicker'
import { api } from '../lib/api'
import { CSV_TYPE, XLSX_TYPE, saveFile } from '../lib/download'
import { useToast } from '../lib/feedback'
import { usePeriod } from '../lib/usePeriod'

const PERIOD_OPTIONS: Period[] = ['mes', 'mesPassado', '30dias', '7dias', 'hoje']

type Format = 'xlsx' | 'csv' | 'pdf'

interface Report {
  id: string
  title: string
  text: string
  /** O que vem no Excel (abas) e no CSV. */
  contents: string[]
  usesPeriod: boolean
  formats: Format[]
  /** Nome do arquivo (sem período nem extensão). */
  file: string
  /** Mensagem quando não há nada para exportar. */
  empty: string
  /** Aviso de cuidado (ex.: o arquivo tem dados pessoais). */
  warning?: string
  build?: (from: string, to: string) => Promise<Sheet[]>
  /** Versão para imprimir / salvar PDF. */
  print?: 'financeiro' | 'estoque' | 'contagem'
}

const REPORTS: Report[] = [
  {
    id: 'vendas',
    title: 'Vendas do período',
    text: 'Cada peça vendida, com canal, pagamento, vendedora, desconto, custo e lucro. Trocas e devoluções entram em negativo.',
    contents: [
      'Excel: abas Peças vendidas, Vendas e Trocas e devoluções',
      'CSV: as peças vendidas'
    ],
    usesPeriod: true,
    formats: ['xlsx', 'csv'],
    file: 'vendas',
    empty: 'Nenhuma venda, troca ou devolução neste período.',
    build: async (from, to) => salesSheets(await api.reports.sales(from, to))
  },
  {
    id: 'financeiro',
    title: 'Financeiro do período',
    text: 'O resultado da tela Financeiro (do faturamento ao lucro), o quadro Lucro × caixa e as despesas.',
    contents: [
      'Excel: abas Resultado, Lucro x caixa e Despesas',
      'PDF: o resultado pronto para imprimir'
    ],
    usesPeriod: true,
    formats: ['xlsx', 'pdf'],
    print: 'financeiro',
    file: 'financeiro',
    empty: '',
    build: async (from, to) => {
      const [s, expenses] = await Promise.all([
        api.finance.summary(from, to),
        api.expenses.list(from, to)
      ])
      return financeSheets(s, expenses)
    }
  },
  {
    id: 'desempenho',
    title: 'Desempenho das peças',
    text: 'Mais vendidas primeiro, com valor vendido, lucro e margem. Mostra também as paradas (com estoque e sem vender há muito tempo).',
    contents: ['Excel: abas Desempenho e Paradas', 'CSV: todas as peças'],
    usesPeriod: true,
    formats: ['xlsx', 'csv'],
    file: 'desempenho',
    empty: 'Nenhuma peça cadastrada.',
    build: async (from, to) => performanceSheets(await api.reports.performance(from, to))
  },
  {
    id: 'movimentacoes',
    title: 'Movimentações do período',
    text: 'Entradas, reposições, perdas, contagens e as baixas das vendas, com quem fez, o motivo e o valor a custo.',
    contents: ['Excel e CSV: uma linha por movimentação'],
    usesPeriod: true,
    formats: ['xlsx', 'csv'],
    file: 'movimentacoes',
    empty: 'Nenhuma movimentação neste período.',
    build: async (from, to) => [movementsSheet(await api.reports.movements(from, to))]
  },
  {
    id: 'clientes',
    title: 'Clientes',
    text: 'Uma linha por cliente: contato, aniversário, idade, quanto comprou no período (com a curva ABC) e desde sempre, última compra e dias sem comprar.',
    contents: [
      'Excel: abas Clientes (quem mais comprou primeiro) e Aniversários (em ordem de data)',
      'CSV: todas as clientes'
    ],
    usesPeriod: true,
    formats: ['xlsx', 'csv'],
    file: 'clientes',
    empty: 'Nenhuma cliente cadastrada.',
    warning:
      'O arquivo tem nome, WhatsApp e aniversário das clientes. Guarde com cuidado, não envie para outras pessoas e apague quando não precisar mais.',
    build: async (from, to) => customersSheets(await api.reports.customers(from, to), todaySP())
  },
  {
    id: 'estoque',
    title: 'Estoque atual',
    text: 'Cada cor e tamanho das peças ativas: quantidade, código de barras, custo, preço e valores totais.',
    contents: ['Excel e CSV: uma linha por cor e tamanho', 'PDF: agrupado por peça, com totais'],
    usesPeriod: false,
    formats: ['xlsx', 'csv', 'pdf'],
    print: 'estoque',
    file: 'estoque',
    empty: 'Nenhuma peça cadastrada.',
    build: async () => [stockSheet(await api.reports.stock())]
  },
  {
    id: 'contagem',
    title: 'Lista de contagem',
    text: 'Todas as cores e tamanhos, sem custo nem preço, com a coluna “Contei” em branco para conferir a loja no papel.',
    contents: ['PDF: para imprimir; dá para esconder a quantidade do sistema'],
    usesPeriod: false,
    formats: ['pdf'],
    print: 'contagem',
    file: 'contagem',
    empty: ''
  }
]

function ReportCard({
  report,
  from,
  to
}: {
  report: Report
  from: string
  to: string
}): React.JSX.Element {
  const toast = useToast()
  const navigate = useNavigate()
  const [params] = useSearchParams()
  const [busy, setBusy] = useState<Format | null>(null)

  async function download(format: Format): Promise<void> {
    if (format === 'pdf') {
      // Leva o período junto (e de volta, no Voltar da página de impressão).
      const q = new URLSearchParams(params)
      q.set('de', from)
      q.set('ate', to)
      navigate(`/imprimir/${report.print}?${q.toString()}`)
      return
    }
    if (!report.build) return
    setBusy(format)
    try {
      const sheets = await report.build(from, to)
      if (report.empty && sheets.every((s) => s.rows.length === 0)) {
        toast(report.empty, 'error')
        return
      }
      const base = report.usesPeriod
        ? fileBase(report.file, from, to)
        : fileBase(report.file, todaySP(), todaySP())
      const name = `${base}.${format}`
      if (format === 'xlsx') saveFile(name, await toXLSX(sheets), XLSX_TYPE)
      else saveFile(name, toCSV(sheets[0]), CSV_TYPE)
      toast(`Arquivo baixado: ${name}`)
    } catch (err) {
      toast(`Não foi possível gerar o arquivo. ${(err as Error).message}`, 'error')
    } finally {
      setBusy(null)
    }
  }

  return (
    <section className="rep" aria-labelledby={`rep-${report.id}`}>
      <div className="rep__head">
        <h2 id={`rep-${report.id}`} className="rep__title">
          {report.title}
        </h2>
        <span className={`rep__when${report.usesPeriod ? '' : ' rep__when--now'}`}>
          {report.usesPeriod ? 'Período escolhido' : 'Hoje'}
        </span>
      </div>
      <p className="rep__text">{report.text}</p>
      {report.warning && (
        <p className="rep__warning">
          <Icon name="alert" size={16} />
          <span>{report.warning}</span>
        </p>
      )}
      <ul className="rep__contents">
        {report.contents.map((c) => (
          <li key={c}>{c}</li>
        ))}
      </ul>
      <div className="rep__actions">
        {report.formats.includes('xlsx') && (
          <Button
            variant="primary"
            icon="download"
            loading={busy === 'xlsx'}
            disabled={busy !== null}
            aria-label={`Baixar ${report.title} em Excel`}
            onClick={() => void download('xlsx')}
          >
            Excel
          </Button>
        )}
        {report.formats.includes('csv') && (
          <Button
            icon="download"
            loading={busy === 'csv'}
            disabled={busy !== null}
            aria-label={`Baixar ${report.title} em CSV`}
            onClick={() => void download('csv')}
          >
            CSV
          </Button>
        )}
        {report.formats.includes('pdf') && (
          <Button
            variant={report.formats.length === 1 ? 'primary' : 'secondary'}
            icon="reports"
            disabled={busy !== null}
            aria-label={`Abrir ${report.title} para imprimir ou salvar em PDF`}
            onClick={() => void download('pdf')}
          >
            PDF
          </Button>
        )}
      </div>
    </section>
  )
}

/** Relatórios (só a dona): planilhas para abrir no Excel. */
export function ReportsPage(): React.JSX.Element {
  const [period, setPeriod] = usePeriod('mes')
  const range =
    period.from === period.to
      ? formatDate(period.from)
      : `${formatDate(period.from)} a ${formatDate(period.to)}`

  return (
    <Page>
      <PageHeader
        title="Relatórios"
        subtitle="Baixe planilhas para abrir no Excel ou no Google Planilhas. Só você vê."
      />
      <PeriodPicker value={period} onChange={setPeriod} options={PERIOD_OPTIONS} custom />
      <p className="rep-range">
        Período: <strong>{range}</strong>, no horário de Brasília. Vendas canceladas ficam de fora,
        como no Financeiro.
      </p>
      <div className="rep-grid">
        {REPORTS.map((r) => (
          <ReportCard key={r.id} report={r} from={period.from} to={period.to} />
        ))}
      </div>
      <p className="rep-help">
        <strong>Qual escolher?</strong> O Excel já vem com abas, valores em R$ e linha de total. O
        CSV é um arquivo simples, para importar em outro programa. O PDF abre uma folha pronta:
        clique em “Imprimir ou salvar PDF”.
      </p>
    </Page>
  )
}
