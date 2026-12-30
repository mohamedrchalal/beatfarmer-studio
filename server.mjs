import { createServer } from 'node:http'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import { fileURLToPath } from 'node:url'
import './public/model.js'
const { initial, merged, upgrade, restore } = globalThis.patternModel
const path = (f) => fileURLToPath(new URL(f, import.meta.url))
const read = (f) => readFileSync(path(f), f.endsWith('.woff2') ? undefined : 'utf8')
const hash = (b) => createHash('sha256').update(b).digest('hex')
const mimes = { js: 'text/javascript', css: 'text/css', woff2: 'font/woff2' }
function assets() {
  const files = new Map()
  for (const f of [
    'index.html',
    'tokens.css',
    'ui.css',
    'editor.css',
    'model.js',
    'arrange.js',
    'ideas.js',
    'studio.js',
    'kits.js',
    'synth.js',
    'wavetable.js',
    'wavetable.css',
    'audio.js',
    'editor.js',
    'song.js',
    'live.js',
    'lessons.js',
    'lessons.css',
    'app.js',
    'fonts/barlow-condensed-latin-700-normal.woff2',
    'fonts/barlow-condensed-latin-800-normal.woff2',
    'fonts/instrument-sans-latin-400-normal.woff2',
    'fonts/instrument-sans-latin-600-normal.woff2',
    'fonts/azeret-mono-latin-600-normal.woff2',
    'fonts/azeret-mono-latin-700-normal.woff2',
  ])
    files.set(f === 'index.html' ? '/' : '/' + f, read('public/' + f))
  // Reject edits from tabs still running a previous version of the client.
  const version = hash(JSON.stringify([...files].map(([name, body]) => [name, hash(body)])))
  files.set('/app.js', 'const appVersion=' + JSON.stringify(version) + ';\n' + files.get('/app.js'))
  return { files, version }
}
export function launch({ test = false, seed, port = 0 } = {}) {
  const { files, version } = assets()
  const db = new DatabaseSync(test ? ':memory:' : path('local.sqlite'))
  db.exec('CREATE TABLE IF NOT EXISTS jam (id INTEGER PRIMARY KEY, data TEXT NOT NULL)')
  const saved = db.prepare('SELECT data FROM jam WHERE id=1').get()
  let snapshot = saved
    ? restore(JSON.parse(saved.data))
    : { rev: 0, state: seed ? upgrade(seed) : initial, stamps: {} }
  const save = db.prepare('INSERT OR REPLACE INTO jam VALUES (1,?)')
  if (saved && JSON.stringify(snapshot) !== saved.data) save.run(JSON.stringify(snapshot))
  const recent = new Set()
  const server = createServer(async (req, res) => {
    const { url, headers, method } = req
    const host = '127.0.0.1:' + server.address().port
    const reply = (status, body = '', mime = 'text/plain') => {
      res.writeHead(status, {
        'Content-Type': mime.startsWith('font/') ? mime : mime + '; charset=utf-8',
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff',
        'Cross-Origin-Resource-Policy': 'same-origin',
        'Content-Security-Policy':
          "default-src 'self'; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
      })
      res.end(body)
    }
    try {
      if (
        headers.host !== host ||
        (headers.origin && headers.origin !== 'http://' + host) ||
        (url !== '/' && headers['sec-fetch-site'] !== 'same-origin')
      )
        return reply(403)
      if (url !== '/session') {
        if (method !== 'GET' || !files.has(url)) return reply(404)
        return reply(
          200,
          files.get(url),
          mimes[url.split('.').at(-1)] || 'text/html',
        )
      }
      const result = (status = 200) =>
        reply(status, JSON.stringify({ ...snapshot, version }), 'application/json')
      if (method === 'GET') return result()
      if (
        method !== 'POST' ||
        headers['content-type'] !== 'application/json' ||
        headers.origin !== 'http://' + host
      )
        return reply(403)
      let body = ''
      for await (const bytes of req) {
        body += bytes
        // Doubling a full 16-bar loop is the largest edit: about 21,000 events with their stamps.
        if (body.length > 4000000) return reply(413)
      }
      let edit
      try {
        edit = JSON.parse(body)
      } catch {
        return reply(400)
      }
      const { id, patch, expect, appVersion } = edit || {}
      if (
        !patch ||
        !expect ||
        !Object.keys(patch).length ||
        typeof id !== 'string' ||
        !/^[0-9a-f-]{36}$/.test(id)
      )
        return reply(400)
      if (version !== appVersion) return result(409)
      if (recent.has(id)) return result()
      // All keys of one gesture change together. Tombstones protect deleted and re-created events.
      if (Object.keys(patch).some((k) => (snapshot.stamps[k] || '') !== expect[k]))
        return result(409)
      const state = merged(snapshot.state, patch)
      if (!state) return result(409)
      const stamps = { ...snapshot.stamps }
      for (const k in patch) stamps[k] = id
      const next = { state, stamps, rev: snapshot.rev + 1 }
      save.run(JSON.stringify(next))
      snapshot = next
      recent.add(id)
      if (recent.size > 1000) recent.delete(recent.values().next().value)
      result()
    } catch {
      reply(500)
    }
  })
  server.on('close', () => db.close())
  return server.listen(port, '127.0.0.1')
}
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const server = launch()
  server.on('listening', () =>
    console.log('BeatFarmer Studio   http://127.0.0.1:' + server.address().port + '/'),
  )
}
