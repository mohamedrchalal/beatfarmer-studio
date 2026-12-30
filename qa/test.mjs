import assert from 'node:assert/strict'
import { once } from 'node:events'
import { writeFileSync } from 'node:fs'
import { launch } from '../server.mjs'
import { browser, close, wait } from './browser.mjs'
const server = launch({ test: true })
await once(server, 'listening')
const port = server.address().port
const results = {}
const block = (k) => '[data-event="' + k + '"]'
const cell = (r, t) => '[data-row="' + r + '"] [data-t="' + t + '"]'
const log = (k, v = true) => {
  console.log(k, v)
  results[k] = v
}
const set = (b, id, value) =>
  b.js(
    `(()=>{const el=$('${id}');el.value='${value}';el.dispatchEvent(new Event(el.type==='range'?'input':'change',{bubbles:true}))})()`,
  )
async function eq(b, expr, expected = true) {
  const got = await b.js(expr)
  assert.deepEqual(
    got,
    expected,
    expr + ' got ' + JSON.stringify(got) + ' expected ' + JSON.stringify(expected) + ' ' + b.errors,
  )
}
async function drag(
  b,
  selector,
  {
    dx = 0,
    dy = 0,
    fx = 0.5,
    to,
    touch = false,
    cancel = false,
    action,
    fy = 0.5,
    scroll = true,
  } = {},
) {
  const p = await b.pos(selector, fx, fy, scroll)
  await wait(65)
  const q = to ? await b.pos(to, 0.5, 0.5, false) : { x: p.x + dx, y: p.y + dy }
  const start = touch ? 'touchStart' : 'mousePressed',
    move = touch ? 'touchMove' : 'mouseMoved',
    end = touch ? 'touchEnd' : 'mouseReleased'
  const input = touch ? b.touch : b.mouse
  await input(start, p)
  if (dx || dy || to) {
    for (let i = 1; i <= 4; i++)
      await input(move, { x: p.x + ((q.x - p.x) * i) / 4, y: p.y + ((q.y - p.y) * i) / 4 })
  }
  if (action) await action(p, q)
  if (cancel && touch) await b.touch('touchCancel', q)
  else {
    if (cancel) await b.key('Escape')
    await input(end, q)
  }
  await wait(touch ? 120 : 30)
}
const rowHeight = (b) => b.js('lineAt("n64").offsetHeight')
const settled = (b) => b.check('!pending.length&&online')
const read = (b) => b.js('state')
const equal = async (a, b) => {
  await settled(a)
  await settled(b)
  const rev = await a.js('rev')
  await b.check('rev===' + rev)
  assert.deepEqual(await read(a), await read(b))
}
const stepSize = async (b, r) =>
  b.js('unit(lineAt("' + r + '").parentElement.parentElement)*quant()')
// These checks measure exact moves, so they show every pitch and start each event at one step.
const exact = (b) =>
  b.js("$('inKey').click();for(const k of ['c','n'])Object.defineProperty(newLength,k,{get:quant,set(){}})")
const go = async (b, id) => {
  await b.js("openTab('" + id + "');document.getElementById('" + id + "').scrollIntoView({block:'center'})")
  await wait(120)
}
const checkUndo = async (b, expr, touch = false) => {
  await drag(b, '#undo', { touch, scroll: false })
  if (touch) {
    await wait(270)
    if (!(await b.js(expr))) {
      await b.shot('undo-failure', false)
      console.log(
        await b.js(
          '({hist:stack().length,dim:$("undo").getBoundingClientRect().toJSON(),disabled:$("undo").disabled,gest:!!gesture,events:window.inputs?.slice(-8)})',
        ),
      )
    }
  }
  await eq(b, expr)
}
let a, b
try {
  a = await browser(port, 1440, 960)
  b = await browser(port, 375, 812, '#melody')
  for (const c of [a, b]) await exact(c)
  for (const c of [a, b])
    await eq(
      c,
      '!running&&!ctx&&!Object.keys(state).some(isEvent)&&document.documentElement.scrollWidth<=innerWidth',
    )
  await eq(b, 'matchMedia("(prefers-reduced-motion: reduce)").matches')
  log('empty, opt-in, mobile reduced motion')
  await drag(a, cell('d0', 0), { to: cell('d0', 6) })
  await eq(a, '[state.d0_0,state.d0_2,state.d0_4,state.d0_6,stack().length]', [1, 1, 1, 1, 1])
  await checkUndo(a, 'activeHits().length===0')
  await drag(a, cell('d2', 2), { to: cell('d2', 8), cancel: true })
  await eq(a, '!activeHits().length')
  await drag(a, cell('d1', 6))
  await eq(a, 'state.d1_6===1')
  await equal(a, b)
  log('drum paint, cancel, single undo, sync')
  await go(a, 'chords')
  await drag(a, '.degree:nth-child(3)', {
    to: cell('c', 4),
    scroll: false,
    action: async (p, q) => {
      await eq(a, '!!listen&&!!gesture&&!!document.querySelector(".snap")&&!state.c_4')
      const [x, y] = await a.js(
        '(()=>{const r=gesture.ghost.getBoundingClientRect();return [r.x+r.width/2,r.y+r.height/2]})()',
      )
      assert(Math.abs(x - q.x) < 1 && Math.abs(y - q.y) < 1, JSON.stringify({ x, y, p, q }))
      await a.shot('snap', false)
    },
  })
  await eq(a, 'state.c_4===3*UNIT+2')
  const cw = await stepSize(a, 'c')
  await drag(a, block('c_4') + ' i', { dx: 2 * cw })
  await eq(a, 'state.c_4%UNIT===6')
  await drag(a, block('c_4') + ' i', { dx: -cw })
  await eq(a, 'state.c_4%UNIT===4')
  await drag(a, block('c_4'), { dx: cw * 3 })
  await eq(a, '!state.c_4&&state.c_10===3*UNIT+4')
  await checkUndo(a, 'state.c_4%UNIT===4&&!state.c_10')
  await drag(a, block('c_4'), { dx: 2 * cw, cancel: true })
  await eq(a, '!!state.c_4&&!state.c_8')
  await drag(a, block('c_4'))
  await eq(a, '!state.c_4')
  await checkUndo(a, '!!state.c_4')
  log('palette audition, 1:1 ghost, snap, chord move, resize, remove, undo')
  const mw = await stepSize(a, 'n64')
  await drag(a, cell('n64', 2), { dx: 2 * mw })
  await eq(a, 'state.n64_2===6')
  await drag(a, block('n64_2'), { dx: mw, dy: -2 * (await rowHeight(a)) })
  await eq(a, 'state.n66_4===6&&!state.n64_2')
  await drag(a, block('n66_4') + ' i', { dx: -mw })
  await eq(a, 'state.n66_4===4')
  await drag(a, block('n66_4') + ' i', { dx: 2 * mw })
  await eq(a, 'state.n66_4===8')
  await drag(a, block('n66_4'))
  await checkUndo(a, 'state.n66_4===8')
  await drag(a, block('n66_4'), { dx: mw, cancel: true })
  await eq(a, 'state.n66_4===8')
  await equal(a, b)
  log('melody draw, pitch move, shrink, extend, cancel, undo')
  for (const row of ['d3', 'c', 'n62']) {
    await a.js("focusStep('" + row + "',16)")
    await a.key('Enter')
    await eq(a, '!!state.' + row + '_16')
    await a.key('ArrowRight', 1)
    await eq(a, '!!state.' + row + '_18&&!state.' + row + '_16')
    if (row !== 'd3') {
      await a.key('ArrowRight', 8)
      await eq(a, 'state.' + row + '_18%UNIT===4')
    }
    await a.key('Delete')
    await eq(a, '!state.' + row + '_18')
    await a.key('z', 2)
    await eq(a, '!!state.' + row + '_18')
    await a.key(' ')
    await eq(a, '!state.' + row + '_18')
  }
  log('keyboard enter, alt move, shift resize, delete, ctrl z, space across lanes')
  await set(a, 'bars', 3)
  await set(a, 'grid', 32)
  await equal(a, b)
  await b.js(
    `window.inputs=[];for(const k of ['pointerdown','pointerup','click'])document.addEventListener(k,e=>inputs.push([e.type,e.target.tagName,e.target.id,e.detail]));syncView(32)`,
  )
  await go(b, 'drums')
  await drag(b, cell('d2', 33), { touch: true, to: cell('d2', 35), cancel: true })
  await eq(b, '!state.d2_33&&!state.d2_34&&!state.d2_35')
  await drag(b, cell('d2', 33), { touch: true, to: cell('d2', 35) })
  await eq(b, '!!state.d2_33&&!!state.d2_34&&!!state.d2_35')
  await checkUndo(b, '!state.d2_33&&!state.d2_35', true)
  await drag(b, cell('d2', 33), { touch: true })
  await eq(b, '!!state.d2_33')
  await go(b, 'chords')
  await drag(b, '.degree:nth-child(5)', { touch: true, to: cell('c', 33), scroll: false })
  await eq(b, 'state.c_33===5*UNIT+1')
  const tcw = await stepSize(b, 'c')
  await b.js('syncView(33)')
  await drag(b, block('c_33') + ' i', { touch: true, dx: tcw })
  await eq(b, 'state.c_33===5*UNIT+2')
  await drag(b, block('c_33'), { touch: true, dx: tcw })
  await eq(b, '!state.c_33&&state.c_34===5*UNIT+2')
  await drag(b, block('c_34'), { touch: true })
  await checkUndo(b, '!!state.c_34', true)
  await go(b, 'melody')
  await b.js('syncView(32)')
  const tmw = await stepSize(b, 'n67')
  await drag(b, cell('n67', 33), { touch: true })
  await eq(b, 'state.n67_33===1')
  await drag(b, block('n67_33'), { touch: true, dx: tmw, dy: await rowHeight(b), cancel: true })
  await eq(b, 'state.n67_33===1')
  await drag(b, block('n67_33'), { touch: true, dx: tmw, dy: await rowHeight(b) })
  await eq(b, 'state.n66_34===1&&!state.n67_33')
  await b.js('syncView(33)')
  await drag(b, block('n66_34') + ' i', { touch: true, dx: tmw })
  await eq(b, 'state.n66_34===2')
  await drag(b, block('n66_34') + ' i', { touch: true, dx: -tmw })
  await eq(b, 'state.n66_34===1')
  await drag(b, block('n66_34'), { touch: true })
  await checkUndo(b, 'state.n66_34===1', true)
  await drag(b, '#noteRuler .ruler', { touch: true, dx: -120, fx: 0.36, scroll: false })
  await eq(b, 'view>32&&!!state.n66_34')
  await equal(b, a)
  log('touch 1/32 draw, move, resize, cancel, remove, undo, ruler scroll', {
    chordWidth: tcw,
    noteWidth: tmw,
  })
  const before = await read(a)
  for (const [k, v] of [
    ['bars', 1],
    ['grid', 8],
    ['grid', 16],
    ['grid', 32],
    ['bars', 3],
  ])
    await set(a, k, v)
  assert.deepEqual(await read(a), before)
  await equal(a, b)
  await b.send('Page.reload')
  await wait(400)
  await b.check("typeof ready!=='undefined'&&ready&&online")
  await exact(b)
  await go(b, 'drums')
  await eq(b, '!ctx&&!running')
  await equal(a, b)
  log('hidden odd ticks, grid round trips, 3 bars, reload')
  const h = await a.js('stack().length')
  await go(a, 'drums')
  const across = (b, id, part) => b.js("$('" + id + "').offsetWidth*" + part)
  await drag(a, '#drumLevel', { fx: 0.95, dx: await across(a, 'drumLevel', -0.5) })
  const masterGain = await a.js('state.drumLevel')
  assert(masterGain < 65 && masterGain > 20)
  await eq(a, 'stack().length', h + 1)
  await checkUndo(a, 'state.drumLevel===100')
  await go(b, 'drums')
  await drag(b, '#gain2', { touch: true, fx: 0.88, dx: await across(b, 'gain2', -0.4) })
  const hh = await b.js('state.gain2')
  assert(hh < 90 && hh > 5)
  await equal(b, a)
  log('live slider, single undo, independent hat', { masterGain, hh })
  await set(a, 'bars', 1)
  await set(a, 'grid', 16)
  await set(a, 'bpm', 120)
  await set(a, 'swing', 40)
  await set(a, 'key', 3)
  await set(a, 'minor', 1)
  await set(a, 'instrument', 8)
  await set(a, 'lead', 10)
  await set(a, 'drumLevel', 75)
  await set(a, 'gain0', 81)
  await set(a, 'gain1', 63)
  await set(a, 'gain3', 49)
  await set(a, 'hit0', 1)
  await set(a, 'hit1', 3)
  await set(a, 'hit2', 4)
  await set(a, 'hit3', 0)
  await set(a, 'wtCut', 950)
  await equal(a, b)
  log('mixed kits, gain, wavetable cutoff, tempo and swing matched')
  await set(a, 'bpm', 144)
  await equal(a, b)
  await set(b, 'bpm', 130)
  await settled(b)
  await set(b, 'bpm', 144)
  await equal(b, a)
  await a.key('z', 2)
  await eq(a, "state.bpm===144&&$('notice').textContent.includes('skipped')")
  await a.js('edit({swing:35});edit({swing:20});undo();undo()')
  await eq(a, 'state.swing===40')
  await equal(a, b)
  log('peer ABA undo guard and chained local undo')
  const connectivity = (offline) =>
    a.send('Network.emulateNetworkConditions', {
      offline,
      latency: 0,
      downloadThroughput: -1,
      uploadThroughput: -1,
    })
  await settled(a)
  await connectitySafe()
  async function connectitySafe() {
    await connectivity(true)
    await set(a, 'level', 56)
    await a.check('pending.length===1&&!online')
    await set(b, 'leadLevel', 71)
    await settled(b)
    await connectivity(false)
    await settled(a)
    await equal(a, b)
  }
  await eq(a, 'state.level===56&&state.leadLevel===71')
  log('offline retry, independent edits merged')
  const probe = `(async()=>{
  await unlock()
  window.meter=ctx.createAnalyser();meter.fftSize=4096;finalNode.connect(meter)
  window.peak=()=>{const v=new Float32Array(4096);meter.getFloatTimeDomainData(v);return Math.max(...v.map(Math.abs))}
  window.hitlog=[];window.starts=[]
  const H=hit,V=voice
  hit=(r,t)=>{hitlog.push(['d',r,t]);return H(r,t)}
  voice=(code,t,n)=>{hitlog.push([n?'n':'c',n||code,t]);return V(code,t,n)}
  const S=AudioBufferSourceNode.prototype.start
  AudioBufferSourceNode.prototype.start=function(...args){starts.push([studioBuffers.indexOf(this.buffer),this.playbackRate.value]);return S.apply(this,args)}
  const checks=[]
  for(const buf of [...studioBuffers,noise])for(let c=0;c<buf.numberOfChannels;c++){
   const d=await crypto.subtle.digest('SHA-256',buf.getChannelData(c))
   checks.push([...new Uint8Array(d)].join('-'))
  }
  return checks
 })()`
  const digests = [await a.js(probe), await b.js(probe)]
  assert.deepEqual(digests[0], digests[1])
  assert.equal(digests[0].length, 9)
  await wait(350)
  const mixes = await Promise.all(
    [a, b].map((c) =>
      c.js('[drumBus,...buses,chordBus,leadBus].map(b=>Math.round(b.gain.value*100))'),
    ),
  )
  assert.deepEqual(mixes[0], mixes[1])
  assert.deepEqual(mixes[0], [75, 81, 63, hh, 49, 56, 71])
  log('identical synthesized channels and actual gain nodes', {
    channels: digests[0].length,
    gains: mixes[0],
  })
  await set(a, 'bpm', 120)
  await a.js('edit({d0_0:1,d1_4:1,d2_8:1,d3_12:1})')
  await equal(a, b)
  await a.js('hitlog.length=0;starts.length=0')
  await b.js('hitlog.length=0;starts.length=0')
  await a.click('#play')
  await a.check('running')
  await eq(b, '!running')
  await b.click('#play')
  await b.check('running')
  await wait(2250)
  const traces = []
  for (const c of [a, b]) {
    const trace = await c.js(
      'hitlog.map(([kind,id,t])=>[kind,id,Math.round((t-hitlog[0][2])*1000)]).filter(x=>x[2]<=2000)',
    )
    traces.push(trace)
    await eq(c, 'starts.some(x=>x[0]===0)&&starts.every(x=>x[0]===0||x[0]===-1)')
  }
  assert.deepEqual(traces[0], traces[1])
  assert(
    traces[0].some((x) => x[0] === 'd' && x[2] === 300) &&
      traces[0].some((x) => x[0] === 'd' && x[2] === 500) &&
      traces[0].some((x) => x[2] === 2000),
  )
  log('shared swing timing, chord and note, loop wrap ms', traces[0])
  await a.click('#play')
  await eq(b, 'running')
  await b.click('#play')
  await wait(500)
  for (const c of [a, b]) await eq(c, '!running&&peak()<.0001')
  const postsBefore = b.posts.length,
    sharedBefore = await read(a)
  await b.click('#solo')
  await eq(b, 'solo&&!running&&state.swing===0&&!state.c_4')
  await drag(b, cell('d0', 0), { touch: true })
  await set(b, 'lead', 11)
  await set(b, 'grid', 32)
  await b.js('stop()')
  await wait(250)
  await b.click('#play')
  await b.check('running')
  await eq(a, '!running')
  await wait(150)
  await eq(b, 'peak()>.001')
  await b.click('#play')
  await b.click('#jam')
  await equal(a, b)
  assert.equal(b.posts.length, postsBefore)
  assert.deepEqual(await read(a), sharedBefore)
  log('local play and stop, silence, Solo isolation and rejoin')
  const checkAudio = `(async()=>{
  const wait=ms=>new Promise(r=>setTimeout(r,ms)),peaks=[]
  async function listenOnce(fn){
   stop();await wait(135);fn()
   let max=0
   for(let i=0;i<6;i++){await wait(26);max=Math.max(max,peak())}
   peaks.push(+max.toFixed(5))
  }
  for(const k of ['instrument','lead'])for(const n of Object.keys(pitched)){
   $(k).value=n;$(k).dispatchEvent(new Event('change'));await listenOnce(()=>$('hear-'+k).click())
  }
  for(let i=0;i<4;i++)for(const n of Object.keys(kits)){
   const s=$('hit'+i);s.value=n;s.dispatchEvent(new Event('change'));await listenOnce(()=>$('controls'+i).querySelector('button').click())
  }
  stop();edit({d0_0:0})
  await wait(250);edit({drumLevel:0});await listenOnce(()=>preview(0))
  edit({drumLevel:100,gain0:0});await listenOnce(()=>preview(0))
  stop()
  return {peaks,indices:[...new Set(starts.map(x=>x[0]))].filter(x=>x>=0).sort((x,y)=>x-y)}
 })()`
  await Promise.all([a, b].map((c) => c.click('#solo')))
  const measurements = [await a.js(checkAudio), await b.js(checkAudio)]
  for (const m of measurements) {
    assert.equal(m.peaks.length, 36)
    assert(
      m.peaks.slice(0, -2).every((x) => x > 0.0005 && x < 1),
      JSON.stringify(m),
    )
    assert(
      m.peaks.slice(-2).every((x) => x < 0.0001),
      JSON.stringify(m),
    )
    assert.deepEqual(m.indices, [0, 1, 2, 3])
  }
  log(
    'sound checks on both clients, chord and melody 9 each, drums 16, master mute, kick mute',
    measurements,
  )
  for (const c of [a, b]) {
    assert(c.posts.every((u) => u === 'http://127.0.0.1:' + port + '/session'))
    assert.deepEqual(
      c.errors.filter((x) => x !== 'net::ERR_INTERNET_DISCONNECTED'),
      [],
    )
  }
  log('local writes only, no unexpected page errors')
  writeFileSync('evidence/test.json', JSON.stringify(results, null, 2))
} catch (e) {
  for (const c of [a, b])
    if (c)
      console.log(
        await c
          .js(
            '({view,rev,errors:document.querySelector("#notice").textContent,ready,scrollY,events:Object.keys(state).filter(isEvent)})',
          )
          .catch(() => null),
        c.errors,
      )
  throw e
} finally {
  await close()
  server.close()
}
