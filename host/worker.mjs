// The public site as a Cloudflare Worker with a D1 database. host/build.mjs puts the client,
// the pattern rules and session.mjs in front of this file.
const { merged, initial, restore } = globalThis.patternModel
const keep = 90 * 86400000
const headers = {
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'same-origin',
  'Content-Security-Policy':
    "default-src 'self'; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
}
const reply = (status, body = null, type = 'text/plain', cache = 'no-store') =>
  new Response(body, {
    status,
    headers: { ...headers, 'Cache-Control': cache, 'Content-Type': /^(font|image)/.test(type) ? type : type + '; charset=utf-8' },
  })
const bytes = (text) => Uint8Array.from(atob(text), (c) => c.charCodeAt(0))
async function text(req, limit) {
  const parts = []
  let size = 0
  for await (const part of req.body || []) {
    size += part.length
    if (size > limit) return
    parts.push(part)
  }
  return new TextDecoder().decode(await new Blob(parts).arrayBuffer())
}
async function load(db, id) {
  const row = await db.prepare('SELECT rev, data FROM jams WHERE id = ?').bind(id).first()
  if (!row) return { rev: 0, state: initial, stamps: {}, recent: [] }
  const saved = JSON.parse(row.data)
  return { ...restore({ ...saved, rev: row.rev }), recent: saved.recent }
}
async function store(db, id, was, next) {
  const now = Date.now(),
    { rev, ...rest } = next,
    data = JSON.stringify(rest)
  // A database row holds two megabytes.
  if (data.length > 1800000) return false
  if (was) {
    const done = await db
      .prepare('UPDATE jams SET rev = ?, data = ?, touched = ? WHERE id = ? AND rev = ? RETURNING rev')
      .bind(rev, data, now, id, was)
      .first()
    return !!done
  }
  // A new jam is also the moment to forget the ones nobody has changed for 90 days.
  await db.prepare('DELETE FROM jams WHERE touched < ? RETURNING id').bind(now - keep).first()
  const done = await db
    .prepare('INSERT INTO jams (id, rev, data, touched) VALUES (?, ?, ?, ?) ON CONFLICT (id) DO NOTHING RETURNING rev')
    .bind(id, rev, data, now)
    .first()
  return !!done
}
async function session(req, url, db) {
  const id = url.searchParams.get('jam')
  if (!/^[a-z0-9]{16}$/.test(id || '')) return reply(400)
  const answer = ({ rev, state, stamps }, status = 200) =>
    reply(status, JSON.stringify({ rev, state, stamps, version }), 'application/json')
  if (req.method === 'GET') {
    const jam = await load(db, id)
    // Nothing new: the state stays home.
    return url.searchParams.get('rev') === String(jam.rev) ? reply(200, JSON.stringify({ rev: jam.rev, version }), 'application/json') : answer(jam)
  }
  if (req.method !== 'POST') return reply(405)
  if (req.headers.get('content-type') !== 'application/json') return reply(403)
  const body = await text(req, 4000000)
  if (body === undefined) return reply(413)
  let edit
  try {
    edit = JSON.parse(body)
  } catch {
    return reply(400)
  }
  if (!wellFormed(edit || undefined)) return reply(400)
  // Two players can save in the same moment. The later one starts again from the newer jam.
  for (let tries = 0; tries < 6; tries++) {
    const jam = await load(db, id)
    if (edit.appVersion !== version) return answer(jam, 409)
    if (jam.recent.includes(edit.id)) return answer(jam)
    const next = applyEdit(jam, edit, merged)
    if (!next) return answer(jam, 409)
    if (await store(db, id, jam.rev, { ...next, recent: [edit.id, ...jam.recent].slice(0, 50) })) return answer(next)
  }
  return answer(await load(db, id), 409)
}
export default {
  async fetch(req, env) {
    const url = new URL(req.url),
      site = req.headers.get('sec-fetch-site')
    if (url.pathname === '/session')
      return site && site !== 'same-origin' ? reply(403) : session(req, url, env.DB)
    if (req.method !== 'GET' && req.method !== 'HEAD') return reply(405)
    if (!Object.hasOwn(files, url.pathname)) return reply(404)
    const [type, body] = files[url.pathname],
      binary = /^(font|image)/.test(type)
    return reply(200, req.method === 'HEAD' ? null : binary ? bytes(body) : body, type, type.startsWith('font/') ? 'public, max-age=31536000' : 'no-cache')
  },
}
