// npm run restaurar -- backup.json [--out restaurar.sql]
//
// Transforma o backup baixado em Configurações num arquivo .sql. Este script não acessa a
// nuvem: quem cuida do sistema cola o .sql no SQL Editor de um projeto Supabase com as
// migrações aplicadas e SEM dados da loja (o próprio .sql confere isso antes de gravar).
// As fotos não estão no backup: continuam no Storage do projeto original.
import { readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

/** Ordem de gravação: cada tabela vem depois das que ela referencia. */
export const TABLES = [
  'settings',
  'categories',
  'payment_fees',
  'customers',
  'products',
  'product_variants',
  'variant_costs',
  'product_photos',
  'sales',
  'sale_financials',
  'sale_items',
  'sale_item_costs',
  'sale_returns',
  'sale_return_items',
  'stock_movements',
  'stock_movement_costs',
  'expenses'
]
/** Com qualquer linha aqui, o banco já está em uso: restaurar apagaria o que existe. */
const NOT_EMPTY = ['products', 'sales', 'customers', 'expenses', 'stock_movements']
/** Colunas que apontam para logins: num projeto novo, os logins antigos não existem. */
const USER_COLUMNS = ['created_by', 'cancelled_by']

/** Texto → literal do Postgres, com um delimitador que não aparece no conteúdo. */
function literal(text) {
  let tag = '$bc$'
  for (let i = 0; text.includes(tag); i++) tag = `$bc${i}$`
  return `${tag}${text}${tag}`
}

export function restoreSql(backup) {
  if (backup?.programa !== 'black-cherry-gestao' || backup.formato !== 1 || !backup.tabelas)
    throw new Error('Este arquivo não é um backup do Black Cherry Gestão.')
  const unknown = Object.keys(backup.tabelas).filter((t) => t !== 'profiles' && !TABLES.includes(t))
  if (unknown.length) throw new Error(`Tabelas desconhecidas no backup: ${unknown.join(', ')}.`)

  const load = TABLES.map((t) => {
    const lines = backup.tabelas[t] ?? []
    if (lines.length === 0) return `delete from public.${t};`
    // Só as colunas que existem no backup: as criadas depois dele ficam com o valor padrão.
    const columns = Object.keys(lines[0]).map((c) => `"${c.replaceAll('"', '""')}"`)
    return `delete from public.${t};
insert into public.${t} (${columns.join(', ')}) overriding system value
select ${columns.join(', ')} from jsonb_populate_recordset(null::public.${t}, (
  select jsonb_agg(l || pg_temp.sem_login_antigo(l)) from jsonb_array_elements(${literal(JSON.stringify(lines))}::jsonb) l
));`
  })
  return `-- Restauração do backup de ${String(backup.gerado_em).replace(/[^\w:.+-]/g, '')}
begin;
do $$ begin
  if ${NOT_EMPTY.map((t) => `exists (select 1 from public.${t})`).join(' or ')} then
    raise exception 'Este banco já tem dados da loja. A restauração só roda num banco vazio.';
  end if;
end $$;
create function pg_temp.sem_login_antigo(l jsonb) returns jsonb language sql stable as $$
  select coalesce(jsonb_object_agg(k, null), '{}')
    from unnest(array[${USER_COLUMNS.map((c) => `'${c}'`).join(', ')}]) k
   where l ->> k is not null
     and not exists (select 1 from auth.users u where u.id = (l ->> k)::uuid)
$$;

${load.join('\n\n')}

-- Nome e papel das usuárias que já têm login neste projeto.
update public.profiles p set name = b.name, role = b.role, active = b.active, created_at = b.created_at
  from jsonb_populate_recordset(null::public.profiles, ${literal(JSON.stringify(backup.tabelas.profiles ?? []))}::jsonb) b
 where p.id = b.id;

-- Numeração continua de onde parou.
select setval(pg_get_serial_sequence('public.sales', 'number'), (select coalesce(max(number), 0) + 1 from public.sales), false);
select setval(pg_get_serial_sequence('public.sale_returns', 'number'), (select coalesce(max(number), 0) + 1 from public.sale_returns), false);
select setval('public.internal_barcode_seq', ${Math.max(1, Number(backup.codigo_de_barras) || 1)}, true);
commit;
`
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [file] = process.argv.slice(2)
  const i = process.argv.indexOf('--out')
  const out = resolve(i > 0 ? process.argv[i + 1] : 'restaurar.sql')
  if (!file || file.startsWith('--')) {
    console.error('Uso: npm run restaurar -- backup.json [--out restaurar.sql]')
    process.exit(1)
  }
  writeFileSync(out, restoreSql(JSON.parse(readFileSync(file, 'utf8'))))
  console.log(
    `Pronto: ${out}\nCole no SQL Editor de um projeto Supabase vazio, com as migrações aplicadas.`
  )
}
