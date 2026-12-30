import { once } from 'node:events'
import { writeFileSync } from 'node:fs'
import assert from 'node:assert/strict'
import { browser, wait, close } from './browser.mjs'
import { launch } from '../server.mjs'
const s = launch({ test: true })
await once(s, 'listening')
try {
  const a = await browser(s.address().port, 1440, 960)
  await a.js(
    "const setGrid=n=>{$('grid').value=n;$('grid').dispatchEvent(new Event('change'))};setGrid(32);for(const k of ['c','n'])Object.defineProperty(newLength,k,{get:quant,set(){}})",
  )
  for (const r of ['d0', 'c', 'n67']) await a.click('[data-row="' + r + '"] [data-t="3"]')
  await a.click('[data-row="d2"] [data-t="0"]')
  await a.click('[data-row="d3"] [data-t="8"]')
  await a.check('state.d0_3&&state.n67_3===1&&state.c_3===2049')
  await a.js('scrollTo(0,0);syncView(0)')
  await a.shot('fine1440')
  await a.js(
    `window.logged=[];const H=hit,V=voice;hit=(r,t)=>{logged.push(['d'+r,t]);return H(r,t)};voice=(code,t,n)=>{logged.push([n?'n'+n:'c',t]);return V(code,t,n)}`,
  )
  const ms = async (grid) => {
    await a.js('setGrid(' + grid + ');logged.length=0')
    await a.click('#play')
    await a.check('running&&logged.length>=5')
    const result = await a.js(
      'logged.slice(0,5).map(([k,t])=>[k,Math.round((t-logged[0][1])*10000)/10])',
    )
    await a.click('#play')
    await a.check('!running')
    return result
  }
  const base = await ms(32),
    coarse = await ms(8),
    restored = await ms(32)
  assert.deepEqual(base, [
    ['d2', 0],
    ['d0', 187.5],
    ['c', 187.5],
    ['n67', 187.5],
    ['d3', 500],
  ])
  assert.deepEqual(base, coarse)
  assert.deepEqual(base, restored)
  await a.js('tempo(180)')
  const fast = await ms(16)
  assert.deepEqual(fast, [
    ['d2', 0],
    ['d0', 125],
    ['c', 125],
    ['n67', 125],
    ['d3', 333.3],
  ])
  await a.js(
    "tempo(90);const tap=$('tap');tap.click();window.t0=performance.now();setTimeout(()=>{window.dt=performance.now()-t0;tap.click()},500)",
  )
  await a.check('window.dt>0&&state.bpm!==90')
  const tap = await a.js('({ms:dt,bpm:state.bpm})')
  assert(Math.abs(tap.bpm - Math.round(60000 / tap.ms)) <= 1)
  await a.js('setGrid(32);syncView(0)')
  const pos = await a.pos('[data-event="n67_3"]')
  const x = pos.x + 2 * (await a.js("unit(lineAt('n67').parentElement.parentElement)"))
  await a.mouse('mousePressed', pos)
  await a.mouse('mouseMoved', { x, y: pos.y })
  await a.mouse('mouseReleased', { x, y: pos.y })
  assert(await a.js('state.n67_5===1&&!state.n67_3'))
  await a.key('z', 2)
  assert(await a.js('state.n67_3===1&&!state.n67_5'))
  assert.deepEqual(a.errors, [])
  const results = {
    at120bpm: { base, coarse, restored },
    at180bpm: fast,
    tap,
    desktopFineMoveUndo: true,
  }
  writeFileSync('evidence/timing.json', JSON.stringify(results, null, 2))
  console.log(results)
} finally {
  await close()
  s.close()
}
