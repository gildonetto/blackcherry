// Função no servidor do Supabase (Deno): a dona cria o login de uma vendedora.
//
// Por que no servidor: criar usuário exige a chave secreta (service_role), que
// NUNCA vai para o app. Aqui ela vem do próprio Supabase (variável de ambiente
// automática) e só é usada depois de conferir que quem pediu é a dona.
//
// Publicar (o usuário roda):  npx supabase functions deploy criar-usuaria --no-verify-jwt
// (--no-verify-jwt: a conferência do login é feita aqui dentro, com getUser.)
import { createClient } from 'npm:@supabase/supabase-js@2'

const ALLOWED_ORIGINS = [
  /^https:\/\/([a-z0-9-]+\.)?seu-projeto\.pages\.dev$/, // troque pelo endereço do seu site
  /^http:\/\/localhost:\d+$/
]

function cors(origin: string | null): Record<string, string> {
  const ok = origin && ALLOWED_ORIGINS.some((re) => re.test(origin))
  return {
    // Site desconhecido fica sem o cabeçalho. ('null' liberaria páginas sem origem, como arquivos locais.)
    ...(ok ? { 'Access-Control-Allow-Origin': origin } : {}),
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    Vary: 'Origin'
  }
}

Deno.serve(async (req) => {
  const headers = { ...cors(req.headers.get('Origin')), 'Content-Type': 'application/json' }
  const reply = (status: number, body: object): Response =>
    new Response(JSON.stringify(body), { status, headers })

  if (req.method === 'OPTIONS') return new Response(null, { headers })
  if (req.method !== 'POST') return reply(405, { error: 'Método não permitido.' })

  const url = Deno.env.get('SUPABASE_URL')
  const anon = Deno.env.get('SUPABASE_ANON_KEY')
  const secret = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
  if (!url || !anon || !secret) return reply(500, { error: 'Função sem configuração do Supabase.' })

  // 1. Quem está pedindo? (o token do login vem no cabeçalho Authorization)
  const auth = req.headers.get('Authorization') ?? ''
  const asCaller = createClient(url, anon, {
    global: { headers: { Authorization: auth } },
    auth: { persistSession: false }
  })
  const { data: who, error: whoError } = await asCaller.auth.getUser()
  if (whoError || !who.user) return reply(401, { error: 'Entre de novo para continuar.' })
  const { data: isOwner } = await asCaller.rpc('is_owner')
  if (isOwner !== true) return reply(403, { error: 'Só a dona pode criar usuárias.' })

  // 2. Dados da nova usuária
  let body: { name?: unknown; email?: unknown; password?: unknown }
  try {
    body = await req.json()
  } catch {
    return reply(400, { error: 'Pedido inválido.' })
  }
  const name = typeof body.name === 'string' ? body.name.trim() : ''
  const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : ''
  const password = typeof body.password === 'string' ? body.password : ''
  if (name.length < 1 || name.length > 80) return reply(400, { error: 'Escreva o nome dela.' })
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return reply(400, { error: 'Esse e-mail não parece certo. Confira e tente de novo.' })
  }
  if (password.length < 8 || !/[a-zA-Z]/.test(password) || !/\d/.test(password)) {
    return reply(400, {
      error: 'A senha inicial precisa ter pelo menos 8 caracteres, com letras e números.'
    })
  }

  // 3. Cria o login. O gatilho do banco cria o perfil como VENDEDORA (já existe dona).
  const admin = createClient(url, secret, { auth: { persistSession: false } })
  const { error } = await admin.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
    user_metadata: { name }
  })
  if (error) {
    const exists = /already|registered|exists/i.test(error.message)
    return reply(exists ? 409 : 400, {
      error: exists
        ? 'Já existe um login com esse e-mail.'
        : 'Não foi possível criar o login. Tente de novo.'
    })
  }
  return reply(200, { ok: true })
})
