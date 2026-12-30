import { once } from 'node:events'
import assert from 'node:assert/strict'
import { writeFileSync } from 'node:fs'
import { launch } from '../server.mjs'
import { browser, close, wait } from './browser.mjs'
const { upgrade, merged, initial } = globalThis.patternModel
const legacy = {
  kit: 2,
  level: 43,
  bpm: 111,
  length: 8,
  velocity: 48,
  minor: 1,
  lead: 5,
  instrument: 2,
  swing: 12,
  p0: true,
  p39: true,
  p63: true,
  c6: 9,
  c7: -1,
  c8: -1,
  c9: 5,
  n48_14: 6,
  n84_31: 1,
}
const expected = {
  ...initial,
  bpm: 111,
  velocity: 48,
  minor: 1,
  lead: 1,
  instrument: 2,
  swing: 12,
  level: 43,
  hit0: 1,
  hit1: 1,
  hit2: 1,
  hit3: 1,
  d0_0: 1,
  d0_60: 1,
  d3_60: 1,
  c_24: 9 * 2048 + 12,
  c_36: 5 * 2048 + 4,
  n48_28: 12,
  n84_62: 2,
}
assert.deepEqual(upgrade(legacy), expected)
for (const id of [4, 5, 6, 7]) {
  assert.deepEqual(upgrade({ instrument: id, lead: id }), initial)
  for (const field of ['instrument', 'lead']) assert.equal(merged(initial, { [field]: id }), null)
}
for (let i = 0; i < 4; i++) assert.equal(merged(initial, { ['hit' + i]: 2 }), null)
assert.deepEqual(upgrade({ kit: 3 }), { ...initial, hit0: 3, hit1: 3, hit2: 3, hit3: 3 })
assert.deepEqual(upgrade({ length: 16 }).bars, 2)
assert.deepEqual(upgrade({}).leadLevel, 65)
assert.equal(merged(expected, { n48_38: 4 }), null)
assert.equal(merged(expected, { c_32: 2049 }), null)
for (let i = 0; i < 64; i++) {
  const event = 'd' + ((i % 32) >> 3) + '_' + ((i >> 5) * 32 + (i % 8) * 4)
  assert.equal(upgrade({ ['p' + i]: true })[event], 1)
}
const s = launch({ test: true, seed: legacy })
await once(s, 'listening')
const port = s.address().port,
  root = 'http://127.0.0.1:' + port
const result = {
  legacy:
    '64 pads, two pages, held chord over boundary, C3 to C6, missing melody defaults, mix, collision rejection',
}
try {
  const b = await browser(port, 375, 812)
  const js = b.js,
    check = b.check
  // Startup should load only the client source and the local session.
  const resources = await js("performance.getEntriesByType('resource').map(r=>r.name)")
  const assets = [
    ...['app', 'arrange', 'audio', 'editor', 'ideas', 'kits', 'lessons', 'live', 'model', 'song', 'studio', 'synth', 'wavetable'].map((f) => f + '.js'),
    ...['tokens', 'ui', 'editor', 'lessons', 'wavetable'].map((f) => f + '.css'),
  ]
  for (const asset of assets) assert(resources.includes(root + '/' + asset), asset)
  for (const url of resources) {
    if (url === 'data:,') continue
    assert.equal(new URL(url).origin, root)
    const file = new URL(url).pathname.slice(1)
    assert([...assets, 'session'].includes(file) || /^fonts\/[\w-]+\.woff2$/.test(file), file)
  }
  for (const name of ['kit', 'hit0', 'hit1', 'hit2', 'hit3', 'instrument', 'lead']) {
    const ids = await js(
      `Array.from($('${name}').options).filter(o=>!o.disabled).map(o=>+o.value).sort((a,b)=>a-b)`,
    )
    assert.deepEqual(
      ids,
      ['instrument', 'lead'].includes(name) ? [0, 1, 2, 3, 8, 9, 10, 11, 12] : [0, 1, 3, 4, 5, 6, 7],
    )
  }
  assert.deepEqual(await js('state'), expected)
  const tap = async (selector, fx = 0.5, scroll = true) => {
    const p = await b.pos(selector, fx, 0.5, scroll)
    await wait(100)
    await b.touch('touchStart', p)
    await wait(64)
    await b.touch('touchEnd', p)
    await wait(120)
  }
  await tap('#play', 0.5, false)
  await check('running')
  await tap('#play', 0.5, false)
  await check('!running')
  await tap('[data-row="d0"] [data-t="0"]', 0.86)
  assert(await js('!state.d0_0'))
  await tap('#undo', 0.5, false)
  assert.deepEqual(await js('state'), expected)
  await js("$('bars').value=2;$('bars').dispatchEvent(new Event('change'));$('tab-melody').click();$('octDown').click()")
  assert(await js("state.bars===2&&at('c',33).len===12&&at('n48',39).len===12"))
  await js("$('bars').value=1;$('bars').dispatchEvent(new Event('change'))")
  assert.deepEqual(await js('state'), expected)
  result.touch =
    'play, stop, coarse drum toggle, undo, quick length, octave and straddling durations'
  const t = Date.now()
  await js("edit({bars:32,grid:32});syncView(31*32);focusStep('n48',1023)")
  await b.key('Enter')
  await check('state.n48_1023===1')
  await js('edit({bars:1,grid:8});edit({bars:32,grid:32})')
  await check('state.n48_1023===1&&!pending.length')
  result.maxLoopMs = Date.now() - t
  await js('edit({bars:1,grid:16});syncView(0)')
  await check('!pending.length')
  const verdicts = await js(
    `Promise.all(['/bank.js','/sounds/0.pcm','/kit.js','/jam','/audio/0.pcm','/local.sqlite'].map(async url=>(await fetch(url)).status))`,
  )
  assert(verdicts.every((x) => x === 404))
  result.noRawRoutes = verdicts
  const r = await js(`(async()=>{
 const post=(patch,expect)=>fetch('/session',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({id:crypto.randomUUID(),appVersion,patch,expect})}).then(r=>r.status)
 const stale=stamp('swing'),one=await post({swing:22},{swing:stale})
 const two=await post({swing:5,n55_5:1},{swing:stale,n55_5:''})
 const three=await post({n48_35:3},{n48_35:''})
 const s=await(await fetch('/session')).json()
 return [one,two,three,s.state.swing,!!s.state.n55_5]
 })()`)
  assert.deepEqual(r, [200, 409, 409, 22, false])
  result.staleAtomic = r
  assert.equal((await fetch(root + '/studio.js')).status, 403)
  assert.equal(
    (
      await fetch(root + '/session', {
        method: 'POST',
        headers: { origin: 'http://localhost:9999' },
      })
    ).status,
    403,
  )
  assert.deepEqual(
    b.errors.filter((e) => !Array.isArray(e) || e[1] !== 404),
    [],
  )
  result.restricted = true
  writeFileSync('evidence/edge.json', JSON.stringify(result, null, 2))
  console.log(result)
} finally {
  await close()
  s.close()
}
