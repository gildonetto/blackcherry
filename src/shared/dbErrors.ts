/**
 * Erros do Supabase → mensagem simples, em português, que diz o que fazer.
 * As funções do banco já mandam a mensagem pronta (códigos BC400, BC403 e BC409);
 * o resto (rede, sessão, código repetido…) é traduzido aqui.
 */

export const GENERIC_ERROR = 'Algo não deu certo. Tente de novo; se continuar, feche e abra o app.'
export const OFFLINE_ERROR =
  'Sem conexão com a internet. Confira o Wi-Fi ou o cabo e tente de novo.'

export const OUTDATED_DB_ERROR =
  'O banco de dados ainda não foi atualizado para esta versão do app. Avise quem cuida do sistema.'

export interface DbErrorLike {
  code?: string
  message?: string
  details?: string | null
  status?: number
  name?: string
}

const UNIQUE_MESSAGES: [RegExp, string][] = [
  [
    /products_sku_unique|product_variants_sku_unique/,
    'Esse código (SKU) já está sendo usado por outra peça.'
  ],
  [/barcode/, 'Esse código de barras já está cadastrado em outra peça.'],
  [/categories_name/, 'Já existe uma categoria com esse nome.'],
  [/product_variants_combo/, 'Essa combinação de cor e tamanho aparece duas vezes.']
]

export function friendlyDbError(err: DbErrorLike | null | undefined): string {
  if (!err) return GENERIC_ERROR
  const code = err.code ?? ''
  const text = `${err.message ?? ''} ${err.details ?? ''}`

  // Regras do negócio e permissões: a mensagem já vem pronta do banco.
  if (code === 'BC400' || code === 'BC403' || code === 'BC409') return err.message ?? GENERIC_ERROR

  if (/Failed to fetch|fetch failed|NetworkError|ERR_INTERNET|ENOTFOUND|Load failed/i.test(text)) {
    return OFFLINE_ERROR
  }
  if (code === 'invalid_credentials' || /Invalid login credentials/i.test(text)) {
    return 'E-mail ou senha incorretos.'
  }
  if (code === 'PGRST301' || code === 'PGRST303' || /JWT expired|jwt expired/i.test(text)) {
    return 'Sua sessão expirou. Entre de novo com seu e-mail e senha.'
  }
  if (code === '23505') {
    for (const [re, msg] of UNIQUE_MESSAGES) if (re.test(text)) return msg
    return 'Esse registro já existe.'
  }
  if (code === '42501') return 'Você não tem permissão para fazer isso.'
  // Função que este app já usa e o banco ainda não tem: falta aplicar as migrações.
  if (code === 'PGRST202') return OUTDATED_DB_ERROR
  if (code === 'PGRST116') return 'Não encontrado. Ele pode ter sido excluído.'
  if (err.status === 429) return 'Muitas tentativas seguidas. Espere um minuto e tente de novo.'
  return GENERIC_ERROR
}
