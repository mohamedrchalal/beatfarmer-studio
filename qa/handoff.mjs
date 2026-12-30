import { browser, close, wait } from './browser.mjs'
import { writeFileSync } from 'node:fs'
import assert from 'node:assert/strict'
import { launch } from '../server.mjs'
import { once } from 'node:events'
const server = launch({ test: true })
await once(server, 'listening')
try {
  const b = await browser(server.address().port, 1440, 960)
  const snapshot = await b.js(
    '({rev,running,ready,audio:!!ctx,events:Object.keys(state).filter(isEvent).length})',
  )
  assert.equal(snapshot.running, false)
  assert.equal(snapshot.ready, true)
  await b.shot('handoff')
  await b.click('#solo')
  await b.click('#tab-melody')
  await b.click('#hear-lead')
  await b.check("ctx?.state==='running'&&studioBuffers.length===4")
  await b.js(`stop()
  const meter=ctx.createAnalyser()
  meter.fftSize=8192
  finalNode.connect(meter)
  window.peak=()=>{
   const wave=new Float32Array(meter.fftSize)
   meter.getFloatTimeDomainData(wave)
   return Math.max(...wave.map(Math.abs))
  }`)
  const peaks = {}
  for (const row of ['d0', 'c', 'n64']) {
    const id = row + '_0'
    await b.click('[data-row="' + row + '"] [data-t="0"]')
    await b.check('Object.keys(state).filter(isEvent).length===1 && !!state.' + id)
    // Silence the edit preview before measuring the transport alone.
    await b.js('stop()')
    await wait(300)
    await b.check('peak()<0.0001')
    await b.click('#play')
    await b.check('running && (window.playbackPeak=peak())>0.001')
    peaks[row] = await b.js('window.playbackPeak')
    assert(peaks[row] > 0.001, row + ' produced no audio')
    await b.click('#play')
    await b.check('!running')
    await b.click(row === 'd0' ? '[data-row="d0"] [data-t="0"]' : '[data-event="' + id + '"]')
    await b.check('!Object.keys(state).some(isEvent)')
  }
  await b.click('#jam')
  await wait(500)
  assert.equal(b.posts.length, 0)
  assert.deepEqual(b.errors, [])
  assert.equal(snapshot.rev, await b.js('rev'))
  const check = {
    initial: snapshot,
    peaks,
    soloPlayback: true,
    posts: b.posts.length,
    errors: b.errors,
  }
  writeFileSync('evidence/handoff.json', JSON.stringify(check, null, 2))
  console.log(check)
} finally {
  await close()
  server.close()
}
