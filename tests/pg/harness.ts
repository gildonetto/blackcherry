/**
 * Postgres de verdade (PGlite, embutido) com o mínimo do ambiente Supabase:
 * papéis anon/authenticated, tabela auth.users, auth.uid() e as permissões
 * padrão que o Supabase dá às tabelas novas. Sobre isso aplicamos as migrações
 * reais de supabase/migrations — o mesmo SQL que vai para a nuvem.
 */
import { createHash } from 'crypto'
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'fs'
import { join } from 'path'
import { PGlite, type Transaction } from '@electric-sql/pglite'

const SUPABASE_STUB = `
  create role anon nologin;
  create role authenticated nologin;
  create role service_role nologin bypassrls;
  create schema auth;
  create table auth.users (
    id uuid primary key default gen_random_uuid(),
    email text,
    raw_user_meta_data jsonb not null default '{}',
    created_at timestamptz not null default clock_timestamp()
  );
  create function auth.uid() returns uuid language sql stable as $$
    select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
  $$;
  grant usage on schema public, auth to anon, authenticated, service_role;
  grant execute on function auth.uid() to anon, authenticated;
  -- Como no projeto real: "Grant API access to new tables automatically" DESLIGADO
  -- (tabelas nascem sem acesso; a migração concede explicitamente). Funções
  -- continuam liberadas por padrão no Postgres — a migração fecha e abre só as do app.
  alter default privileges in schema public grant execute on functions to anon, authenticated, service_role;

  -- Storage: o essencial das tabelas do Supabase (RLS ligada, acesso como no projeto real).
  create schema storage;
  create table storage.buckets (
    id text primary key,
    name text not null,
    public boolean default false,
    file_size_limit bigint,
    allowed_mime_types text[]
  );
  create table storage.objects (
    id uuid primary key default gen_random_uuid(),
    bucket_id text references storage.buckets (id),
    name text not null,
    owner uuid default auth.uid(),
    created_at timestamptz not null default now(),
    unique (bucket_id, name)
  );
  alter table storage.objects enable row level security;
  grant usage on schema storage to anon, authenticated, service_role;
  grant select, insert, update, delete on storage.objects to anon, authenticated, service_role;
  grant select on storage.buckets to anon, authenticated, service_role;
`

const MIGRATIONS_DIR = join(import.meta.dirname, '..', '..', 'supabase', 'migrations')

async function migrated(beforeMigrations?: string): Promise<PGlite> {
  const db = new PGlite()
  await db.exec(SUPABASE_STUB)
  if (beforeMigrations) await db.exec(beforeMigrations)
  for (const file of readdirSync(MIGRATIONS_DIR).sort()) {
    await db.exec(readFileSync(join(MIGRATIONS_DIR, file), 'utf8'))
  }
  return db
}

const CACHE_DIR = join(import.meta.dirname, '..', '..', 'node_modules', '.cache', 'bc-testes')

/** Muda quando muda qualquer migração, o ambiente simulado ou a versão do PGlite. */
function templateKey(): string {
  const hash = createHash('sha256').update(SUPABASE_STUB)
  const pkg = join(import.meta.dirname, '..', '..', 'node_modules', '@electric-sql', 'pglite')
  hash.update(readFileSync(join(pkg, 'package.json')))
  for (const file of readdirSync(MIGRATIONS_DIR).sort()) {
    hash.update(file).update(readFileSync(join(MIGRATIONS_DIR, file)))
  }
  return hash.digest('hex').slice(0, 16)
}

const templateFile = (): string => join(CACHE_DIR, `${templateKey()}.tar`)

/** Roda uma vez antes de todos os testes (globalSetup): cria o banco migrado, se as migrações mudaram. */
export async function prepareTemplate(): Promise<void> {
  const file = templateFile()
  if (existsSync(file)) return
  const db = await migrated()
  const copy = await db.dumpDataDir('none')
  await db.close()
  rmSync(CACHE_DIR, { recursive: true, force: true }) // só guarda o das migrações atuais
  mkdirSync(CACHE_DIR, { recursive: true })
  writeFileSync(file, new Uint8Array(await copy.arrayBuffer()))
}

let template: Blob | null = null

/**
 * Banco novo com todas as migrações. Migrar demora; por isso o banco vazio já migrado
 * fica guardado (node_modules/.cache/bc-testes) e cada teste abre uma cópia dele.
 */
export async function createDb(opts: { beforeMigrations?: string } = {}): Promise<PGlite> {
  if (opts.beforeMigrations) return migrated(opts.beforeMigrations)
  template ??= new Blob([readFileSync(templateFile())])
  return PGlite.create({ loadDataDir: template })
}

/** Cria um usuário como faria o painel do Supabase (dispara o gatilho de perfil). */
export async function createUser(db: PGlite, email: string): Promise<string> {
  const r = await db.query<{ id: string }>(
    'insert into auth.users (email) values ($1) returning id',
    [email]
  )
  return r.rows[0].id
}

type Tx = Transaction

/** Executa como um usuário logado (ou visitante, com null), com RLS valendo. */
export async function as<T>(
  db: PGlite,
  userId: string | null,
  fn: (tx: Tx) => Promise<T>
): Promise<T> {
  return db.transaction(async (tx) => {
    await tx.exec(`set local role ${userId ? 'authenticated' : 'anon'}`)
    if (userId) await tx.query(`select set_config('request.jwt.claim.sub', $1, true)`, [userId])
    return fn(tx)
  })
}

/** Chama uma função do banco (como supabase.rpc) e devolve o resultado. */
export async function rpc<T = unknown>(tx: Tx, fn: string, ...args: unknown[]): Promise<T> {
  const params = args.map((_, i) => `$${i + 1}`).join(', ')
  const r = await tx.query<{ r: T }>(
    `select public.${fn}(${params}) as r`,
    args.map((a) => (a !== null && typeof a === 'object' ? JSON.stringify(a) : a))
  )
  return r.rows[0].r
}

export async function rows<T>(tx: Tx | PGlite, sql: string, params: unknown[] = []): Promise<T[]> {
  return (await tx.query<T>(sql, params)).rows
}

/** Captura o erro do banco (código SQLSTATE + mensagem) sem estourar o teste. */
export async function failure(p: Promise<unknown>): Promise<{ code: string; message: string }> {
  try {
    await p
  } catch (e) {
    const err = e as { code?: string; message: string }
    return { code: err.code ?? '', message: err.message }
  }
  throw new Error('Era para ter dado erro, mas deu certo.')
}
