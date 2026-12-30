import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { preview } from '../host/preview.mjs'
import { browser, close, wait } from './browser.mjs'

const { server, db, port } = await preview()
const root = 'http://127.0.0.1:' + port
const jam = (n) => String(n).padStart(16, 'a')
const get = async (id, extra = '') => (await fetch(root + '/session?jam=' + id + extra)).json()
const { version } = await get(jam(1))
const post = (id, patch, expect, more = {}) =>
  fetch(root + '/session?jam=' + id, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...more.headers },
    body: more.body ?? JSON.stringify({ id: more.id || randomUUID(), patch, expect, appVersion: more.version || version }),
  })
try {
  // Looking does not store anything. The first edit does.
  assert.equal((await get(jam(1))).rev, 0)
  assert.equal(db.prepare('SELECT count(*) n FROM jams').get().n, 0)
  const id = randomUUID()
  assert.equal((await post(jam(1), { bpm: 99 }, { bpm: '' }, { id })).status, 200)
  assert.equal((await get(jam(1))).state.bpm, 99)
  assert.equal((await get(jam(2))).state.bpm, 120)
  // A resend counts once, a stale edit loses, and an unchanged jam answers briefly.
  assert.equal((await (await post(jam(1), { bpm: 99 }, { bpm: '' }, { id })).json()).rev, 1)
  assert.equal((await post(jam(1), { bpm: 70 }, { bpm: '' })).status, 409)
  assert.deepEqual(await get(jam(1), '&rev=1'), { rev: 1, version })
  assert.equal((await post(jam(1), { swing: 9 }, { swing: '' }, { version: 'old' })).status, 409)
  // Twelve players at once, each on a different step.
  const before = (await get(jam(1))).rev
  const all = await Promise.all(Array.from({ length: 12 }, (_, i) => post(jam(3), { ['d0_' + i]: 1 }, { ['d0_' + i]: '' })))
  const crowd = await get(jam(3)),
    saved = all.filter((r) => r.status === 200).length
  assert.equal(Object.keys(crowd.state).filter((k) => k.startsWith('d0_')).length, saved)
  assert.equal(crowd.rev, saved)
  assert.equal((await get(jam(1))).rev, before)
  // Nothing but beats can be stored.
  for (const [status, ...args] of [
    [409, { note: 1 }, { note: '' }],
    [409, { bpm: 'hello' }, { bpm: '' }],
    [400, {}, {}],
    [400, 0, 0, { body: 'not json' }],
    [400, 0, 0, { body: 'null' }],
    [400, { bpm: 80 }, { bpm: '' }, { id: 'x' }],
    [413, 0, 0, { body: ' '.repeat(4000001) }],
    [403, { bpm: 80 }, { bpm: '' }, { headers: { 'Content-Type': 'text/plain' } }],
    [403, { bpm: 80 }, { bpm: '' }, { headers: { 'Sec-Fetch-Site': 'cross-site' } }],
  ])
    assert.equal((await post(jam(4), ...args)).status, status, JSON.stringify(args).slice(0, 80))
  for (const bad of ['', 'short', 'A'.repeat(16), "a' OR '1'='1aaaa"]) assert.equal((await fetch(root + '/session?jam=' + encodeURIComponent(bad))).status, 400)
  // A shared link has a picture, at a full address.
  assert.match(await (await fetch(root + '/?jam=' + jam(1))).text(), /og:image" content="https:\/\/[^"]+\/preview\.jpg"/)
  for (const [path, type, start] of [['/preview.jpg', 'image/jpeg', 'ffd8'], ['/icon.png', 'image/png', '8950']]) {
    const r = await fetch(root + path)
    assert.deepEqual([r.status, r.headers.get('content-type'), Buffer.from(await r.arrayBuffer()).toString('hex', 0, 2)], [200, type, start])
  }
  for (const path of ['/server.mjs', '/constructor', '/local.sqlite', '/jam']) assert.equal((await fetch(root + path)).status, 404)
  assert.equal(db.prepare('SELECT count(*) n FROM jams WHERE id = ?').get(jam(4)).n, 0)
  // A jam nobody has changed for 90 days goes when a new one starts. A recent one stays.
  db.prepare('UPDATE jams SET touched = ? WHERE id = ?').run(Date.now() - 91 * 86400000, jam(1))
  await post(jam(5), { bpm: 90 }, { bpm: '' })
  assert.equal((await get(jam(1))).rev, 0)
  assert.equal((await get(jam(3))).rev, saved)
  console.log('jams are separate, edits are atomic, bad requests change nothing, old jams go')

  // A new visitor gets a jam of their own and the first lesson.
  const a = await browser(port, 1440, 900, '', { lessons: true })
  await a.check("!$('coach').hidden&&$('coachTitle').textContent==='Tap New beat'")
  const mine = await a.js("new URLSearchParams(location.search).get('jam')")
  assert.match(mine, /^[a-z0-9]{16}$/)
  assert.equal(await a.js("$('privacy').textContent"), 'Anyone with the link can edit')
  await a.click('#newBeat')
  await a.check("state.bars===4&&!pending.length&&$('status').textContent==='Connected'")
  const beat = await a.js('JSON.stringify(state)')
  await a.reload()
  await a.check('JSON.stringify(state)===' + JSON.stringify(beat))
  // Coming back to the bare address finds the same beat.
  await a.js("location.href='/'")
  await wait(500)
  await a.check("location.search==='?jam=" + mine + "'&&ready&&JSON.stringify(state)===" + JSON.stringify(beat))
  // A stranger does not see it. A friend with the link plays along, both ways.
  const stranger = await browser(port, 375, 812)
  await stranger.check('ready')
  assert.notEqual(await stranger.js("new URLSearchParams(location.search).get('jam')"), mine)
  assert.equal(await stranger.js('state.bars'), 1)
  await stranger.js("location.href='/?jam=" + mine + "'")
  await wait(500)
  await stranger.check('typeof ready!=="undefined"&&ready&&state.bars===4')
  await stranger.js('edit({bpm:133});asked=0;answer(false)')
  await a.check('state.bpm===133')
  await a.js('edit({swing:22})')
  await stranger.check('state.swing===22')
  // The friend keeps their own jam at the bare address.
  await stranger.js("location.href='/'")
  await wait(500)
  await stranger.check('typeof ready!=="undefined"&&ready&&state.bars===1')
  // The largest beat still saves: every bar full.
  await a.js("edit({bars:32,...Object.fromEntries(Array.from({length:1024},(_,t)=>[0,1,2,3].map(r=>['d'+r+'_'+t,1])).flat())})")
  await a.check('!pending.length&&online')
  assert.equal(Object.keys((await get(mine)).state).filter((k) => /^d\d_/.test(k)).length, 4096)
  assert.deepEqual(await a.js('pause()'), 500)
  await a.check('Object.keys(ownBuffers).length===3')
  await a.click('#play')
  await a.check('running&&sources.size>0')
  assert.deepEqual([a.errors, stranger.errors], [[], []])
  console.log('own jam, reload, return, strangers, shared link, full song, kits and playback')
} finally {
  await close()
  server.close()
}
