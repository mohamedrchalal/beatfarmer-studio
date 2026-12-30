// Runs the built Worker on this PC, with SQLite standing in for D1.
import { createServer } from 'node:http'
import { DatabaseSync } from 'node:sqlite'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

export async function preview(port = 0, file = ':memory:') {
  await import('./build.mjs')
  const worker = (await import('../dist/server/index.js')).default
  const db = new DatabaseSync(file)
  if (!db.prepare("SELECT 1 FROM sqlite_master WHERE name = 'jams'").get())
    db.exec(readFileSync(new URL('migrations/0002_jams.sql', import.meta.url), 'utf8'))
  const first = (s, args) => async () => s.get(...args) ?? null
  const DB = { prepare: (sql) => ({ bind: (...args) => ({ first: first(db.prepare(sql), args) }) }) }
  const server = createServer(async (req, res) => {
    try {
      const r = await worker.fetch(
        new Request('http://' + req.headers.host + req.url, {
          method: req.method,
          headers: req.headers,
          body: req.method === 'POST' ? req : undefined,
          duplex: 'half',
        }),
        { DB },
      )
      res.writeHead(r.status, Object.fromEntries(r.headers))
      res.end(Buffer.from(await r.arrayBuffer()))
    } catch (e) {
      console.error(e)
      res.writeHead(500).end()
    }
  })
  server.on('close', () => db.close())
  await new Promise((ready) => server.listen(port, '127.0.0.1', ready))
  return { server, db, port: server.address().port }
}
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { port } = await preview(+process.env.PORT || 0, process.env.JAMS || ':memory:')
  console.log('Hosted version   http://127.0.0.1:' + port + '/')
}
