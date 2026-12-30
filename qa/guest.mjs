// Opening somebody else's beat, making it your own, and two players changing the same thing.
import assert from 'node:assert/strict'
import { preview } from '../host/preview.mjs'
import { browser, close, wait } from './browser.mjs'

const { server, port } = await preview()
const beat = "JSON.stringify(Object.entries(state).filter(([,v])=>v).sort())"
const here = "new URLSearchParams(location.search).get('jam')"
const visit = async (page, path) => {
  await page.js('window.stale=true;location.href=' + JSON.stringify(path))
  await page.check("!window.stale&&typeof ready!=='undefined'&&ready")
}
const is = async (page, expr, expected = true) => assert.deepEqual(await page.js(expr), expected, expr)
const saved = (page) => page.check('!pending.length&&online&&!busy')
const tap = async (page, selector) => {
  const xy = await page.pos(selector)
  await page.touch('touchStart', xy)
  await wait(40)
  await page.touch('touchEnd', xy)
  await wait(110)
}
try {
  const a = await browser(port, 1000, 700)
  await a.js('newBeat();play()')
  await saved(a)
  const link = '/?jam=' + (await a.js(here)),
    theirs = await a.js(beat)

  // A newcomer on a phone hears it first. Nothing they touch reaches the sender before they choose.
  const b = await browser(port, 375, 812, '', { lessons: true })
  await visit(b, link)
  await is(b, "[guest,$('status').textContent,$('coachTitle').textContent]", [true, 'Shared with you', 'Tap Play'])
  await is(b, "$('coachText').textContent", 'Someone shared this beat with you.')
  await tap(b, '#play')
  await b.check("running&&$('coachTitle').textContent==='Add a hit'")
  const step = await b.js("(()=>{const c=emptyStep();return '[data-row=\"'+c.parentElement.dataset.row+'\"] [data-t=\"'+c.dataset.t+'\"]'})()")
  await is(b, `document.querySelector('${step}').getAttribute('aria-pressed')`, 'false')
  await tap(b, step)
  await b.check("$('ask').open")
  await is(b, '[running,pending.length,' + beat + '===' + JSON.stringify(theirs) + ']', [true, 0, true])
  await b.shot('guest-ask', false)
  // Not now leaves everything as it was.
  await wait(400)
  await tap(b, '#askNo')
  await is(b, "[$('ask').open,guest," + beat + '===' + JSON.stringify(theirs) + ']', [false, true, true])
  // A copy has the hit, its own link, and the music still playing.
  await tap(b, step)
  await wait(400)
  await tap(b, '#askCopy')
  await is(b, "[$('ask').open,guest,running]", [false, false, true])
  await saved(b)
  await is(b, "$('status').textContent", 'Connected')
  const copy = await b.js(here)
  assert.notEqual('/?jam=' + copy, link)
  assert.equal(await b.js('eventsIn(target()).length'), (await a.js('eventsIn(target()).length')) + 1)
  await b.check("$('coachTitle').textContent==='Tap Duplicate'")
  await is(a, beat, theirs)
  const mine = await b.js(beat)
  await b.reload()
  await is(b, '[' + beat + '===' + JSON.stringify(mine) + ',guest]', [true, false])
  // Back leads to the beat it came from, which still asks.
  await b.js('window.stale=true;history.back()')
  await b.check('!window.stale&&typeof ready!=="undefined"&&ready')
  await is(b, '[location.search,guest]', [link.slice(1), true])
  await visit(b, '/')
  await is(b, here, copy)
  console.log('a shared beat plays first, and a copy leaves it alone')

  // Editing together is asked once. Whole tools wait for the answer too.
  const c = await browser(port, 1000, 700)
  await visit(c, link)
  await c.click('#duplicate')
  await is(c, "[$('ask').open,state.bars]", [true, 4])
  await c.key('Escape')
  await is(c, "[$('ask').open,state.bars,guest]", [false, 4, true])
  await c.click('#record')
  await is(c, "[$('ask').open,recording]", [true, false])
  await c.click('#askJoin')
  await is(c, 'recording', false)
  await wait(400)
  await c.click('#askJoin')
  await c.check('recording&&!guest')
  await c.click('#record')
  await c.js('if(running)play()')
  await c.click('#duplicate')
  await is(c, '[state.bars,pick.from,pick.to]', [8, 4, 8])
  await a.check('state.bars===8')
  await visit(c, link)
  await is(c, 'guest', false)
  console.log('editing together is asked once')

  // Solo says it will not last, and can become a jam of its own.
  await c.click('#solo')
  await is(c, "[$('status').textContent,$('share').disabled,$('share').textContent]", ['Resets on reload', true, 'Save as new jam'])
  await c.js("edit({d1_8:1,bpm:101})")
  await c.click('#share')
  await is(c, '[solo,state.d1_8,state.bpm,local.bpm]', [false, 1, 101, 120])
  await saved(c)
  await c.reload()
  await is(c, '[state.d1_8,state.bpm,guest]', [1, 101, false])
  assert.notEqual('/?jam=' + (await c.js(here)), link)
  await is(a, 'state.bars', 8)
  console.log('solo becomes a jam')

  // Two players set the tempo. The one who lost keeps the choice, also after a trip to Solo.
  await visit(c, link)
  const race = async () => {
    await c.js("window.realFetch=fetch;fetch=()=>Promise.reject(Error('offline'));1")
    await wait(700)
    await c.js('edit({bpm:121})')
    await a.js('edit({bpm:118-stack().length})')
    await saved(a)
  }
  await race()
  await is(c, "$('status').textContent", 'Edits queued')
  await c.click('#solo')
  await c.js('fetch=realFetch;sync()')
  await c.check('!pending.length')
  await is(c, "$('toast').hidden", true)
  await c.click('#jam')
  await is(c, "[state.bpm,$('notice').textContent,$('toastKeep').hidden,stack().length]", [117, 'Tempo changed to 117 · You had 121', false, 0])
  await c.shot('rejected')
  await wait(3200)
  await is(c, "$('toast').hidden", false)
  await c.click('#toastKeep')
  await is(c, "[state.bpm,$('toast').hidden,rejected]", [117, true, null])
  await race()
  await c.js('fetch=realFetch;sync()')
  await c.check("!$('toastMine').hidden&&!$('toast').hidden")
  await c.click('#toastMine')
  await a.check('state.bpm===121')
  await is(c, "[$('toast').hidden,stack().length]", [true, 1])
  // Nothing is asked when both made the same change.
  await c.js("fetch=()=>Promise.reject(Error('offline'));1")
  await wait(700)
  await c.js('edit({swing:33})')
  await a.js('edit({swing:33})')
  await saved(a)
  await c.js('fetch=realFetch;sync()')
  await saved(c)
  await is(c, "[$('toast').hidden,rejected]", [true, null])
  console.log('a change that lost can be kept or put back')
  assert.deepEqual([a.errors, b.errors, c.errors], [[], [], []])
} finally {
  await close()
  server.close()
}
