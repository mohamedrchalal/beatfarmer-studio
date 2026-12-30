import { createRequire } from 'node:module'
import { once } from 'node:events'
import { mkdtempSync, copyFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import assert from 'node:assert/strict'
import { launch } from '../server.mjs'
import { browser, close } from './browser.mjs'

// The generator is a classic script. Under another name it loads as a module here.
const dir = mkdtempSync(join(tmpdir(), 'kits-')),
  file = join(dir, 'kits.cjs')
copyFileSync(new URL('../public/kits.js', import.meta.url), file)
const kits = createRequire(import.meta.url)(file)
rmSync(dir, { recursive: true })
const rms = (x) => Math.sqrt(x.reduce((t, v) => t + v * v, 0) / x.length)
for (const name of kits.names) {
  const [l, r] = kits.render(name),
    again = kits.render(name),
    peak = Math.max(...[l, r].map((c) => c.reduce((a, v) => Math.max(a, Math.abs(v)), 0)))
  assert([l, r].every((c) => c.every(Number.isFinite)), name)
  assert(peak > 0.7 && peak < 0.9, name + ' peak ' + peak)
  assert(Math.abs(l.at(-1)) < 1e-6 && rms(l.slice(-240)) < peak * 0.004, name + ' ends cleanly')
  assert.deepEqual(again, [l, r], name + ' is the same every time')
  const mono = l.map((v, i) => (v + r[i]) / 2)
  assert(rms(mono) > rms(l) * 0.6, name + ' survives mono')
}
console.log(kits.names.length + ' sounds: finite, below full scale, clean endings, repeatable, safe in mono')

const server = launch({ test: true })
await once(server, 'listening')
try {
  const b = await browser(server.address().port, 1440, 900)
  await b.check('Object.keys(ownBuffers).length===3')
  assert.deepEqual(await b.js('[5,6,7].map(k=>ownBuffers[k].map(x=>x.numberOfChannels))'), Array(3).fill([2, 2, 2, 2]))
  await b.click('#solo')
  for (const kind of [5, 6, 7]) {
    await b.js("$('kit').value=" + kind + ";$('kit').dispatchEvent(new Event('change'))")
    assert.deepEqual(await b.js("[0,1,2,3].map(i=>state['hit'+i])"), Array(4).fill(kind))
    await b.check('sources.size>0')
    await b.check('!sources.size')
  }
  assert.deepEqual(b.errors, [])
  console.log('three kits arrive from the worker and play')
} finally {
  await close()
  server.close()
}
