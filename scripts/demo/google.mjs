// Um "Google" de mentira para o teste: executa o script do backup automático como o
// Apps Script faria, com a pasta do Drive na memória. Uso: node google.mjs <script em base64>
import { spawnSync } from 'node:child_process'
import { runInNewContext } from 'node:vm'

const triggers = []
const file = (name, content) => ({
  name,
  content,
  trashed: false,
  getName: () => name,
  setTrashed(v) {
    this.trashed = v
  }
})
// Pasta que já tem 95 dias de backup e um arquivo da própria usuária.
const files = [file('fotos-da-loja.json', 'x')]
for (let i = 0; i < 95; i++) {
  const day = new Date(Date.UTC(2026, 0, 1 + i)).toISOString().slice(0, 10)
  files.push(file(`black-cherry-backup-${day}-0300.json`, '{}'))
}
const folder = {
  getName: () => 'Black Cherry - Backup',
  getId: () => 'pasta1',
  isTrashed: () => false,
  createFile: (name, content) => files.push(file(name, content)),
  getFiles() {
    const list = files.filter((f) => !f.trashed)
    return { hasNext: () => list.length > 0, next: () => list.shift() }
  }
}
const props = new Map()
const google = {
  console: { log: () => undefined },
  UrlFetchApp: {
    fetch(url, o) {
      const headers = { 'Content-Type': o.contentType, ...o.headers }
      const args = [
        '-s',
        '-X',
        o.method.toUpperCase(),
        '-w',
        '\n%{http_code}',
        '--data-binary',
        '@-'
      ]
      for (const [k, v] of Object.entries(headers)) args.push('-H', `${k}: ${v}`)
      const r = spawnSync('curl', [...args, url], {
        input: o.payload,
        encoding: 'utf8',
        maxBuffer: 50 * 1024 * 1024
      })
      const cut = r.stdout.lastIndexOf('\n')
      return {
        getResponseCode: () => Number(r.stdout.slice(cut + 1)),
        getContentText: () => r.stdout.slice(0, cut)
      }
    }
  },
  Utilities: {
    formatDate: (d) => d.toISOString().slice(0, 16).replace('T', '-').replace(':', '')
  },
  PropertiesService: {
    getScriptProperties: () => ({
      getProperty: (k) => props.get(k) ?? null,
      setProperty: (k, v) => props.set(k, v)
    })
  },
  DriveApp: { createFolder: () => folder, getFolderById: () => folder },
  ScriptApp: {
    getProjectTriggers: () => triggers.map((name) => ({ getHandlerFunction: () => name })),
    deleteTrigger: (t) => triggers.splice(triggers.indexOf(t.getHandlerFunction()), 1),
    newTrigger(name) {
      const t = { create: () => triggers.push(name) }
      for (const step of ['timeBased', 'everyDays', 'atHour', 'inTimezone']) t[step] = () => t
      return t
    }
  }
}
runInNewContext(
  `${Buffer.from(process.argv[2], 'base64').toString('utf8')}\nligar(); ligar();`,
  google
)
const backups = files.filter((f) => !f.trashed && f.name.startsWith('black-cherry-backup-'))
console.log(
  JSON.stringify({
    triggers,
    kept: backups.length,
    stranger: !files[0].trashed,
    newest: backups.at(-1).content
  })
)
