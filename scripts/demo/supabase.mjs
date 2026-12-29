// Um "Supabase" de mentira, na memória, para abrir o app sem internet e sem risco.
// Roda as migrações de verdade num Postgres embutido (o mesmo dos testes) e responde
// aos endereços que o app usa: login, tabelas, funções do banco, fotos e criar-usuaria.
// Só para demonstração e teste de tela: aqui não existe segurança de senha.
import { randomUUID } from 'node:crypto'
import { as, createUser } from '../../tests/pg/harness.ts'

const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url')
const ident = (s) => {
  if (!/^\w+$/.test(s)) throw new Error(`Nome inválido: ${s}`)
  return `"${s}"`
}
/** Mesmo teto de linhas por resposta do projeto real (supabase/config.jsonc). */
const MAX_ROWS = 1000

/** "id, categories(name), itens:sale_items!fk(id)" → árvore de colunas. */
function parseSelect(text) {
  const parts = []
  let depth = 0
  let cur = ''
  for (const ch of text.replace(/\s+/g, '')) {
    if (ch === ',' && depth === 0) {
      parts.push(cur)
      cur = ''
      continue
    }
    if (ch === '(') depth++
    if (ch === ')') depth--
    cur += ch
  }
  if (cur) parts.push(cur)
  return parts.map((p) => {
    const m = /^(?:(\w+):)?(\w+|\*)(?:!(\w+))?(?:\((.*)\))?$/.exec(p)
    if (!m) throw new Error(`select não entendido: ${p}`)
    return { key: m[1] ?? m[2], name: m[2], hint: m[3], children: m[4] && parseSelect(m[4]) }
  })
}

/** Ligações entre tabelas (chaves estrangeiras), para buscar "peça com fotos e variações". */
async function loadLinks(db) {
  const { rows } = await db.query(`
    select c.conname as name, child.relname as child, parent.relname as parent,
           a.attname as child_col, pa.attname as parent_col,
           exists (select 1 from pg_index i where i.indrelid = c.conrelid and i.indisunique and i.indpred is null
                   and i.indkey::text = a.attnum::text) as one
      from pg_constraint c
      join pg_class child on child.oid = c.conrelid
      join pg_class parent on parent.oid = c.confrelid
      join pg_attribute a on a.attrelid = c.conrelid and a.attnum = c.conkey[1]
      join pg_attribute pa on pa.attrelid = c.confrelid and pa.attnum = c.confkey[1]
     where c.contype = 'f' and child.relnamespace = 'public'::regnamespace`)
  return rows
}

function buildSelect(links, table, alias, nodes, level = 0) {
  if (nodes.some((n) => n.name === '*')) return `to_jsonb(${alias})`
  const fields = nodes.map((n) => {
    if (!n.children) return `'${n.key}', ${alias}.${ident(n.name)}`
    const link = links.find(
      (l) =>
        ((l.child === n.name && l.parent === table) ||
          (l.child === table && l.parent === n.name)) &&
        (!n.hint || l.name === n.hint)
    )
    if (!link) throw new Error(`Sem ligação entre ${table} e ${n.name}`)
    const sub = `t${level + 1}`
    const down = link.parent === table
    const where = down
      ? `${sub}.${ident(link.child_col)} = ${alias}.${ident(link.parent_col)}`
      : `${sub}.${ident(link.parent_col)} = ${alias}.${ident(link.child_col)}`
    const from = `from public.${ident(n.name)} ${sub} where ${where}`
    if (n.children.length === 1 && n.children[0].name === 'count') {
      return `'${n.key}', (select jsonb_build_array(jsonb_build_object('count', count(*))) ${from})`
    }
    const body = buildSelect(links, n.name, sub, n.children, level + 1)
    return down && !link.one
      ? `'${n.key}', (select coalesce(jsonb_agg(${body}), '[]') ${from})`
      : `'${n.key}', (select ${body} ${from})`
  })
  return `jsonb_build_object(${fields.join(', ')})`
}

const OPS = { eq: '=', gte: '>=', lte: '<=', gt: '>', lt: '<', neq: '<>' }
const RESERVED = ['select', 'order', 'limit', 'offset', 'columns', 'on_conflict']

function buildWhere(params, args) {
  const out = []
  for (const [col, value] of params) {
    if (RESERVED.includes(col)) continue
    const dot = value.indexOf('.')
    const op = OPS[value.slice(0, dot)]
    if (!op) throw new Error(`Filtro não entendido: ${col}=${value}`)
    args.push(value.slice(dot + 1))
    out.push(`t0.${ident(col)} ${op} $${args.length}`)
  }
  return out.length ? ` where ${out.join(' and ')}` : ''
}

function buildOrder(order) {
  if (!order) return ''
  const by = order.split(',').map((o) => {
    const [col, ...mods] = o.split('.')
    return `t0.${ident(col)} ${mods.includes('desc') ? 'desc' : 'asc'}`
  })
  return ` order by ${by.join(', ')}`
}

async function readBody(req) {
  const chunks = []
  for await (const c of req) chunks.push(c)
  return Buffer.concat(chunks)
}

export async function createFakeSupabase(db) {
  const links = await loadLinks(db)
  const { rows: setFns } = await db.query(
    `select proname from pg_proc where pronamespace = 'public'::regnamespace and proretset`
  )
  const returnsSet = new Set(setFns.map((f) => f.proname))
  const users = new Map()
  const files = new Map()

  async function addUser({ email, password, name }) {
    const id = await createUser(db, email)
    await db.query('update public.profiles set name = $1 where id = $2', [name, id])
    users.set(email, { id, email, password, name })
    return id
  }

  const userJson = (u) => ({
    id: u.id,
    aud: 'authenticated',
    role: 'authenticated',
    email: u.email,
    app_metadata: {},
    user_metadata: { name: u.name },
    created_at: new Date().toISOString()
  })
  const session = (u) => {
    const exp = Math.floor(Date.now() / 1000) + 3600
    return {
      access_token: `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub: u.id, role: 'authenticated', exp })}.demo`,
      token_type: 'bearer',
      expires_in: 3600,
      expires_at: exp,
      refresh_token: `demo-${u.id}`,
      user: userJson(u)
    }
  }
  const whoIs = (req) => {
    try {
      const token = (req.headers.authorization ?? '').split(' ')[1]
      return JSON.parse(Buffer.from(token.split('.')[1], 'base64url')).sub ?? null
    } catch {
      return null
    }
  }

  async function authRoute(req, url) {
    const path = url.pathname.slice('/auth/v1'.length)
    if (path === '/token') {
      const body = JSON.parse(await readBody(req))
      const byRefresh = url.searchParams.get('grant_type') === 'refresh_token'
      const u = byRefresh
        ? [...users.values()].find((x) => `demo-${x.id}` === body.refresh_token)
        : users.get(String(body.email).toLowerCase())
      if (!u || (!byRefresh && u.password !== body.password)) {
        const code = byRefresh ? 'refresh_token_not_found' : 'invalid_credentials'
        return [400, { code, error_code: code, msg: 'Invalid login credentials' }]
      }
      return [200, session(u)]
    }
    if (path === '/logout') return [204]
    if (path === '/user') {
      const u = [...users.values()].find((x) => x.id === whoIs(req))
      if (!u) return [401, { msg: 'sem login' }]
      if (req.method === 'PUT') Object.assign(u, JSON.parse(await readBody(req)))
      return [200, userJson(u)]
    }
    return [404, { msg: 'rota de login desconhecida' }]
  }

  async function restRoute(req, url) {
    const [, name, fn] = /^\/rest\/v1\/(\w+)(?:\/(\w+))?$/.exec(url.pathname) ?? []
    const raw = req.method === 'GET' ? null : await readBody(req)
    const body = raw?.length ? JSON.parse(raw) : {}
    const me = whoIs(req)

    if (name === 'rpc') {
      const keys = Object.keys(body)
      const args = keys.map((k) =>
        body[k] !== null && typeof body[k] === 'object' ? JSON.stringify(body[k]) : body[k]
      )
      const call = `public.${ident(fn)}(${keys.map((k, i) => `${ident(k)} => $${i + 1}`).join(', ')})`
      const sql = returnsSet.has(fn)
        ? `select coalesce(jsonb_agg(to_jsonb(t)), '[]') as r from ${call} t`
        : `select to_jsonb(${call}) as r`
      const r = await as(db, me, (tx) => tx.query(sql, args))
      return [200, r.rows[0].r]
    }

    const args = []
    const table = `public.${ident(name)}`
    const select = url.searchParams.get('select')
    const columns = buildSelect(links, name, 't0', parseSelect(select ?? '*'))
    const list = await as(db, me, async (tx) => {
      if (req.method === 'GET') {
        const limit = Math.min(Number(url.searchParams.get('limit') ?? MAX_ROWS), MAX_ROWS)
        const offset = Number(url.searchParams.get('offset') ?? 0)
        const sql =
          `select ${columns} as r from ${table} t0${buildWhere(url.searchParams, args)}` +
          `${buildOrder(url.searchParams.get('order'))} limit ${limit} offset ${offset}`
        return (await tx.query(sql, args)).rows.map((x) => x.r)
      }
      let change
      if (req.method === 'POST') {
        const items = Array.isArray(body) ? body : [body]
        const cols = Object.keys(items[0])
        const values = items.map((it) => `(${cols.map((c) => `$${args.push(it[c])}`).join(', ')})`)
        change = `insert into ${table} as t0 (${cols.map(ident).join(', ')}) values ${values.join(', ')}`
      } else if (req.method === 'PATCH') {
        const sets = Object.entries(body).map(([k, v]) => `${ident(k)} = $${args.push(v)}`)
        change = `update ${table} as t0 set ${sets.join(', ')}${buildWhere(url.searchParams, args)}`
      } else {
        change = `delete from ${table} as t0${buildWhere(url.searchParams, args)}`
      }
      return (
        await tx.query(`${change}${select ? ` returning ${columns} as r` : ''}`, args)
      ).rows.map((x) => x.r)
    })
    if ((req.headers.accept ?? '').includes('pgrst.object')) {
      if (list.length === 1) return [200, list[0]]
      return [406, { code: 'PGRST116', message: 'nenhuma linha', details: `${list.length} rows` }]
    }
    return req.method === 'GET' || select ? [200, list] : [204]
  }

  async function storageRoute(req, url, res) {
    const path = decodeURIComponent(url.pathname.slice('/storage/v1/object/'.length))
    if (path.startsWith('public/fotos/')) {
      const f = files.get(path.slice('public/fotos/'.length))
      if (!f) return [404, { message: 'foto não encontrada' }]
      res.setHeader('Content-Type', f.type)
      res.end(req.method === 'HEAD' ? undefined : f.data)
      return null
    }
    const me = whoIs(req)
    const insert = (name) =>
      as(db, me, (tx) =>
        tx.query("insert into storage.objects (bucket_id, name) values ('fotos', $1)", [name])
      )
    const raw = await readBody(req)
    if (path === 'copy') {
      const { sourceKey, destinationKey } = JSON.parse(raw)
      await insert(destinationKey)
      files.set(destinationKey, files.get(sourceKey))
      return [200, { Key: `fotos/${destinationKey}` }]
    }
    if (req.method === 'DELETE') {
      const { prefixes } = JSON.parse(raw)
      await as(db, me, (tx) =>
        tx.query("delete from storage.objects where bucket_id = 'fotos' and name = any($1)", [
          prefixes
        ])
      )
      for (const p of prefixes) files.delete(p)
      return [200, prefixes.map((name) => ({ name }))]
    }
    const name = path.slice('fotos/'.length)
    const form = await new Response(raw, {
      headers: { 'Content-Type': req.headers['content-type'] }
    }).formData()
    const blob = [...form.values()].find((v) => v instanceof Blob)
    await insert(name)
    files.set(name, { type: blob.type, data: Buffer.from(await blob.arrayBuffer()) })
    return [200, { Id: randomUUID(), Key: `fotos/${name}` }]
  }

  async function functionRoute(req) {
    const owner = await as(db, whoIs(req), (tx) => tx.query('select public.is_owner() as ok'))
    if (!owner.rows[0].ok) return [403, { error: 'Só a dona pode criar usuárias.' }]
    const body = JSON.parse(await readBody(req))
    if (users.has(body.email)) return [409, { error: 'Já existe um login com esse e-mail.' }]
    await addUser(body)
    return [200, { ok: true }]
  }

  async function handle(req, res, next) {
    const url = new URL(req.url, 'http://demo')
    const route = url.pathname.split('/')[1]
    if (!['auth', 'rest', 'storage', 'functions'].includes(route)) return next()
    let answer
    try {
      if (route === 'auth') answer = await authRoute(req, url)
      else if (route === 'rest') answer = await restRoute(req, url)
      else if (route === 'storage') answer = await storageRoute(req, url, res)
      else answer = await functionRoute(req)
    } catch (e) {
      const status = e.code === '42501' || e.code === 'BC403' ? 403 : 400
      answer = [status, { code: e.code ?? 'DEMO', message: e.message, details: e.detail ?? null }]
      if (!e.code) console.error('demonstração:', e)
    }
    if (!answer) return
    res.statusCode = answer[0]
    if (answer[0] === 204) return res.end()
    res.setHeader('Content-Type', 'application/json')
    res.end(JSON.stringify(answer[1] ?? null))
  }

  return { handle, addUser, files }
}
