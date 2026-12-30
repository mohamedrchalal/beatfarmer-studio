// Writes dist/server/index.js, one file with the client and the Worker, and the database migration.
import { mkdirSync, readFileSync, writeFileSync, copyFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { assets, mimes } from '../server.mjs'

const at = (p) => fileURLToPath(new URL('../' + p, import.meta.url))
// Link previews need the full address of the picture.
const site = 'https://beatfarmer.mohamedrchalal.com'
const { files, version } = assets(true)
files.set('/', files.get('/').replace('content="/preview.jpg"', 'content="' + site + '/preview.jpg"'))
const packed = Object.fromEntries(
  [...files].map(([name, body]) => {
    const type = mimes[name.split('.').at(-1)] || 'text/html'
    return [name, [type, Buffer.isBuffer(body) ? body.toString('base64') : body]]
  }),
)
mkdirSync(at('dist/server'), { recursive: true })
mkdirSync(at('dist/migrations'), { recursive: true })
writeFileSync(
  at('dist/server/index.js'),
  [
    'const version = ' + JSON.stringify(version) + ', files = ' + JSON.stringify(packed),
    '{\n' + readFileSync(at('public/model.js'), 'utf8') + '\n}',
    readFileSync(at('session.mjs'), 'utf8').replaceAll('export ', ''),
    readFileSync(at('host/worker.mjs'), 'utf8'),
  ].join('\n'),
)
copyFileSync(at('host/migrations/0002_jams.sql'), at('dist/migrations/0002_jams.sql'))
console.log('dist/server/index.js', version.slice(0, 12))
