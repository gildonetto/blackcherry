/** Script que a dona cola em script.google.com: busca o backup todo dia e salva no Drive. */
export interface DriveScriptConfig {
  url: string
  /** Chave pública do Supabase. */
  key: string
  /** Chave secreta do backup: só existe dentro do script (o banco guarda o hash). */
  token: string
}

/** Quantos arquivos ficam na pasta; os mais antigos vão para a lixeira do Drive. */
export const DRIVE_KEEP = 90

export function driveScript({ url, key, token }: DriveScriptConfig): string {
  return `// Backup automático do Black Cherry Gestão. Não mostre este texto a ninguém:
// a chave abaixo dá acesso aos dados da loja.
const URL_BANCO = ${JSON.stringify(url)};
const CHAVE_PUBLICA = ${JSON.stringify(key)};
const CHAVE_BACKUP = ${JSON.stringify(token)};
const GUARDAR = ${DRIVE_KEEP};
const NOME = /^black-cherry-backup-\\d{4}-\\d{2}-\\d{2}-\\d{4}\\.json$/;

// Rode esta função uma vez: faz o primeiro backup e liga o horário diário.
function ligar() {
  fazerBackup();
  ScriptApp.getProjectTriggers()
    .filter((t) => t.getHandlerFunction() === 'fazerBackup')
    .forEach((t) => ScriptApp.deleteTrigger(t));
  ScriptApp.newTrigger('fazerBackup').timeBased().everyDays(1).atHour(3)
    .inTimezone('America/Sao_Paulo').create();
  console.log('Tudo certo! O backup vai rodar sozinho todo dia, de madrugada.');
}

function fazerBackup() {
  const texto = chamar('auto_backup_data');
  const dados = JSON.parse(texto);
  if (!dados || dados.programa !== 'black-cherry-gestao' || !dados.tabelas ||
      !Array.isArray(dados.tabelas.products)) {
    throw new Error('O backup veio incompleto e não foi salvo.');
  }
  const pasta = pastaDoBackup();
  const hora = Utilities.formatDate(new Date(), 'America/Sao_Paulo', 'yyyy-MM-dd-HHmm');
  pasta.createFile('black-cherry-backup-' + hora + '.json', texto, 'application/json');
  chamar('auto_backup_saved');
  limparAntigos(pasta);
  console.log('Backup salvo na pasta "' + pasta.getName() + '".');
}

function chamar(funcao) {
  const resposta = UrlFetchApp.fetch(URL_BANCO + '/rest/v1/rpc/' + funcao, {
    method: 'post',
    contentType: 'application/json',
    headers: { apikey: CHAVE_PUBLICA },
    payload: JSON.stringify({ p_token: CHAVE_BACKUP }),
    muteHttpExceptions: true
  });
  const codigo = resposta.getResponseCode();
  if (codigo < 200 || codigo > 299) {
    throw new Error('O banco respondeu ' + codigo + ': ' + resposta.getContentText().slice(0, 300));
  }
  return resposta.getContentText();
}

function pastaDoBackup() {
  const memoria = PropertiesService.getScriptProperties();
  const id = memoria.getProperty('pasta');
  if (id) {
    try {
      const pasta = DriveApp.getFolderById(id);
      if (!pasta.isTrashed()) return pasta;
    } catch (e) {
      console.log('A pasta antiga não existe mais: criando outra.');
    }
  }
  const nova = DriveApp.createFolder('Black Cherry - Backup');
  memoria.setProperty('pasta', nova.getId());
  return nova;
}

// Só mexe em arquivos com o nome do backup, dentro da pasta do backup.
function limparAntigos(pasta) {
  const lista = [];
  const arquivos = pasta.getFiles();
  while (arquivos.hasNext()) {
    const a = arquivos.next();
    if (NOME.test(a.getName())) lista.push(a);
  }
  lista.sort((a, b) => (a.getName() < b.getName() ? 1 : -1));
  lista.slice(GUARDAR).forEach((a) => a.setTrashed(true));
}
`
}
