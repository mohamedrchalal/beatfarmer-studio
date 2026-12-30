import { once } from 'node:events'
import { writeFileSync } from 'node:fs'
import assert from 'node:assert/strict'
import { launch } from '../server.mjs'
import { browser, close, wait } from './browser.mjs'

const report = {}
const done = (name, detail = true) => {
  report[name] = detail
  console.log(name, detail)
}
const servers = []
async function open(width, height, lessons = true, seed) {
  const server = launch({ test: true, seed })
  await once(server, 'listening')
  servers.push(server)
  const page = await browser(server.address().port, width, height, '', { lessons })
  page.is = async (expr, expected = true) => assert.deepEqual(await page.js(expr), expected, expr)
  page.tap = async (selector) => {
    // The card catches up with a scroll on the next frame, as it would before anyone could tap.
    await page.pos(selector)
    await wait(60)
    if (width >= 600) return page.click(selector)
    const xy = await page.pos(selector)
    await page.touch('touchStart', xy)
    await wait(40)
    await page.touch('touchEnd', xy)
    await wait(110)
  }
  page.title = (text) => page.check("!$('coach').hidden&&$('coachTitle').textContent===" + JSON.stringify(text))
  // The card stays on screen, and the ring sits on the control without the card covering it.
  page.placed = async (selector, cover = false) => {
    await wait(650)
    const at = await page.js(`(()=>{const box=e=>{const r=e.getBoundingClientRect();return [r.left,r.top,r.right,r.bottom]}
      return {card:box($('coach')),ring:box($('spot')),el:box(document.querySelector(${JSON.stringify(selector)})),w:document.documentElement.clientWidth,h:innerHeight}})()`)
    const { card, ring, el, w, h } = at,
      text = selector + ' ' + JSON.stringify(at)
    assert(card[0] >= 0 && card[1] >= 0 && card[2] <= w && card[3] <= h, 'Card off screen ' + text)
    el.forEach((v, i) => assert(Math.abs(Math.abs(ring[i] - v) - 5) < 1.5, 'Ring off ' + text))
    const apart = card[2] <= el[0] || card[0] >= el[2] || card[3] <= el[1] || card[1] >= el[3]
    assert(apart || cover, 'Card covers ' + text)
    assert(await page.js('document.documentElement.scrollWidth<=innerWidth'), 'Too wide')
  }
  return page
}
const saved = "JSON.parse(localStorage.getItem('beatfarmer.lessons'))"
const quick = 'Object.assign(pace,{changes:3,wait:0,settle:200,quiet:150,end:500})'

try {
  // A new player goes from nothing to a varied eight-bar loop in four taps.
  for (const [width, height] of [
    [1440, 900],
    [768, 1024],
    [375, 667],
    [320, 568],
  ]) {
    const a = await open(width, height)
    await a.title('Tap New beat')
    await a.placed('#newBeat')
    assert.equal(a.posts.length, 0)
    await a.tap('#newBeat')
    await a.title('Add a hit')
    await a.is("running&&state.bars===4&&$('toast').hidden")
    const free = await a.js("(()=>{const c=emptyStep();return '[data-row=\"'+c.parentElement.dataset.row+'\"] [data-t=\"'+c.dataset.t+'\"]'})()")
    await a.placed(free, height < 600)
    // The grid holds still for the tap while the beat plays.
    const view = await a.js('view')
    await wait(1300)
    await a.is('view', view)
    // Taking a hit out is not adding one.
    await a.js("remove(eventAt('d0_0',1))")
    await wait(300)
    await a.is('moving', 0)
    await a.tap(free)
    await a.title('Tap Duplicate')
    await a.placed('#duplicate')
    await a.tap('#duplicate')
    await a.title('Tap Vary')
    await a.placed('#vary')
    await a.tap('#vary')
    await a.title('That’s a beat')
    await a.is("[state.bars,$('spot').hidden,lesson]", [8, true, null])
    await a.is(saved + '.done', ['first'])
    await a.tap('#coachGo')
    await a.is("$('coach').hidden")
    await a.reload()
    await a.check('begun')
    await wait(300)
    await a.is("$('coach').hidden")
    assert.deepEqual(a.errors, [])
  }
  done('first beat at four sizes, once only')

  // Skipping is remembered too, and Escape skips. A loop that is already there is never replaced.
  const seed = { length: 32, p0: true, p8: true, c0: 1 }
  const b = await open(1440, 900, true, seed)
  await b.title('Tap Play')
  const before = await b.js('JSON.stringify(state)')
  await b.placed('#play')
  await b.key('Escape')
  await b.is("[$('coach').hidden,$('notice').textContent]", [true, 'Find it again under Lessons'])
  await b.is('JSON.stringify(state)', before)
  await b.is(saved + '.passed', ['first'])
  await b.reload()
  await b.check('begun')
  await b.is("$('coach').hidden")
  done('skip, and a loop that is already there')

  // Every other lesson, started from the list. Hidden parts are reached through their tab.
  await b.js(quick)
  const start = async (page, n) => {
    await page.tap('#learn')
    await page.is("[$('lessons').hidden,$('learn').getAttribute('aria-expanded')]", [false, 'true'])
    await page.tap('#lessonList button:nth-child(' + n + ')')
    await page.is("$('lessons').hidden")
  }
  const finish = async (page, title) => {
    await page.title(title)
    await page.tap('#coachGo')
  }
  for (const page of [b, await open(375, 812, true, seed)]) {
    const small = page !== b
    if (small) {
      await page.title('Tap Play')
      await page.tap('#coachSkip')
      await page.js(quick)
    }
    await page.js("edit({bars:4});openTab('drums')")
    await start(page, 2)
    await page.title('Open Chords')
    await page.placed('#tab-chords')
    await page.tap('#tab-chords')
    await page.title('Pick a progression')
    await page.placed('#progressions', small)
    await page.tap('#progressions button:nth-child(2)')
    await finish(page, 'New chords')

    await start(page, 3)
    await page.title('Tap a bar number')
    await page.placed('#strip')
    await page.tap('#strip .barHead[data-bar="1"]')
    await page.title('Tap Loop these')
    await page.placed('#loopThese')
    await page.tap('#loopThese')
    await finish(page, 'It’s looping')
    await page.is('[loopOn,pick.from]', [true, 1])
    await page.js('setPick(null)')

    await start(page, 4)
    await page.title('Tap bar 4')
    await page.placed('#strip .barHead[data-bar="3"]')
    // The wrong bar does not count.
    await page.tap('#strip .barHead[data-bar="0"]')
    await wait(500)
    await page.title('Tap bar 4')
    await page.tap('#strip .barHead[data-bar="3"]')
    await page.title(small ? 'Open Drums' : 'Open Drums')
    await page.tap('#tab-drums')
    await page.title('Tap Add a fill')
    await page.placed('#fill')
    await page.tap('#fill')
    await finish(page, 'Nice turn')
    await page.js('setPick(null);if(running)play()')

    await start(page, 5)
    await page.title(small ? 'Tap the drum names' : 'Press A, S, D and F')
    await page.placed('#pads')
    if (small) await page.tap('#pad0')
    else await page.key('s')
    await page.title('Tap Record')
    await page.placed('#record')
    await page.tap('#record')
    await page.title('Tap Stop')
    await page.placed('#play')
    await page.check('heardStep')
    await page.js('strike(1)')
    await page.tap('#play')
    await finish(page, 'That’s a take')
    await page.is('[running,recording]', [false, false])

    await start(page, 6)
    if (small) {
      await page.title('Open Melody')
      await page.tap('#tab-melody')
    }
    await page.title('Tap a square')
    await page.placed('#roll', true)
    await page.js("edit(arrange.clear(state,{from:0,to:4,parts:['n']}))")
    // Cells whose middle is really reachable, clear of the card and the bars that stay on screen.
    const cell = await page.js(`(()=>{for(const p of noteRows)for(const c of lineAt('n'+p).children){const r=c.getBoundingClientRect(),
      hit=document.elementFromPoint(r.x+r.width/2,r.y+r.height/2);if(hit===c&&c.dataset.t%8===0)return '[data-row="n'+p+'"] [data-t="'+c.dataset.t+'"]'}})()`)
    assert(cell, 'No square can be reached')
    await page.tap(cell)
    await page.title('Drag a note up or down')
    await page.tap(cell)
    await finish(page, 'That’s a tune')

    await start(page, 7)
    await page.title('Drag Swing to the right')
    await page.placed('label:has(#swing)')
    const from = await page.pos('#swing', 0.1),
      to = await page.pos('#swing', 0.6)
    if (small) {
      await page.touch('touchStart', from)
      await page.touch('touchMove', to)
      await page.touch('touchEnd', to)
    } else {
      await page.mouse('mousePressed', from)
      await page.mouse('mouseMoved', to)
      await page.mouse('mouseReleased', to)
    }
    await page.title('Pick another key')
    await page.placed('#key')
    await page.js("$('key').value=5;$('key').dispatchEvent(new Event('change'))")
    await finish(page, 'Feels different')

    await start(page, 8)
    await page.title('Open Synth')
    await page.tap('#tab-synth')
    await page.title('Pick a sound')
    await page.placed('#patches')
    await page.tap('#patches button:nth-child(4)')
    await page.title('Drag the wave up or down')
    await page.placed('#waveView')
    const [high, low] = [await page.pos('#surface', 0.5, 0.4), await page.pos('#surface', 0.5, 0.7)]
    if (small) {
      await page.touch('touchStart', high)
      await page.touch('touchMove', low)
      await page.touch('touchEnd', low)
    } else {
      await page.mouse('mousePressed', high)
      await page.mouse('mouseMoved', low)
      await page.mouse('mouseReleased', low)
    }
    await finish(page, 'Your own sound')
    await page.is("document.querySelectorAll('.lesson.done').length", 7)
    assert.deepEqual(page.errors, [])
  }
  done('all seven later lessons, by mouse and touch')

  // Suggestions wait for enough changes and a quiet moment, one at a time.
  const c = await open(1440, 900, true, seed)
  await c.title('Tap Play')
  await c.click('#coachSkip')
  await c.is('[pace.changes,pace.wait]', [12, 120000])
  await c.js(quick + ';edit({bars:4});edit({bpm:121})')
  await wait(500)
  await c.is("$('coach').hidden")
  await c.js("$('toast').hidden=true;gesture={conflict:()=>false};edit({bpm:122})")
  await wait(500)
  await c.is("$('coach').hidden")
  await c.js('gesture=null')
  await c.title('Change the chords')
  await c.is("[$('spot').hidden,$('coach').className,$('coachText').textContent]", [true, 'docked', 'Swap the progression under your beat.'])
  await c.click('#coachGo')
  await c.title('Open Chords')
  await c.key('Escape')
  await c.is("$('coach').hidden")
  // The next one fits the part being worked on, and leaves out what is already known.
  await c.js("$('toast').hidden=true;openTab('drums');did('fill');for(let i=0;i<3;i++)edit({bpm:130+i})")
  await c.title('Loop one bar')
  // Playing on is an answer too.
  await c.js('for(let i=0;i<5;i++)edit({bpm:140+i})')
  await c.is("$('coach').hidden")
  await c.is(saved + '.passed', ['first', 'chords', 'loop'])
  await c.js("openTab('melody');for(let i=0;i<3;i++)edit({bpm:150+i})")
  await c.title('Write a melody')
  // A message takes its place without using the suggestion up.
  await c.js("notice('Hello')")
  await c.is("[$('coach').hidden,$('toast').hidden]", [true, false])
  await c.js("$('toast').hidden=true;edit({bpm:160})")
  await c.title('Write a melody')
  await c.click('#coachSkip')
  await c.is('progress.off', false)
  await c.js("$('toast').hidden=true;for(let i=0;i<3;i++)edit({bpm:170+i})")
  await c.title('Play it live')
  await c.click('#coachSkip')
  await c.is("[progress.off,$('coach').hidden,$('notice').textContent]", [true, true, 'No more suggestions · Lessons has them all'])
  await c.js("$('toast').hidden=true;for(let i=0;i<9;i++)edit({bpm:180+i})")
  await wait(700)
  await c.is("$('coach').hidden")
  await c.click('#learn')
  await c.is("$('suggest').getAttribute('aria-checked')", 'false')
  await c.click('#suggest')
  await c.click('#learn')
  await c.js('for(let i=0;i<3;i++)edit({bpm:190+i})')
  await c.title('Set the feel')
  await c.click('#coachSkip')
  // Undo, redo and another player's edits are not signs of progress.
  await c.js('progress.changes=0;undo();redo()')
  await c.is('progress.changes', 0)
  done('suggestions: pace, order, quiet, two refusals, and turning them back on')

  // By keyboard: start from the list, land on the control, and never lose focus with the card.
  await c.js("$('learn').focus()")
  const enter = async (key = 'Enter') => {
    for (const type of ['keyDown', 'keyUp'])
      await c.send('Input.dispatchKeyEvent', { type, key, code: key, windowsVirtualKeyCode: 13, text: type === 'keyDown' ? '\r' : undefined })
  }
  await enter()
  await c.js("$('lessonList').children[2].focus()")
  await enter()
  await c.title('Tap a bar number')
  await c.is("document.activeElement.matches('#strip .barHead')")
  await enter()
  await c.title('Tap Loop these')
  // The keyboard is taken along to the next control.
  await c.check("document.activeElement.id==='loopThese'")
  // It is left alone when it has gone somewhere else in the meantime.
  await c.js('stepAt=0;setPick(null);showStep();focusTarget()')
  await c.title('Tap a bar number')
  await enter()
  await c.js("$('bpm').focus()")
  await c.title('Tap Loop these')
  await wait(100)
  await c.is('document.activeElement.id', 'bpm')
  await c.js("$('coachSkip').focus()")
  await enter()
  await c.is('document.activeElement.id', 'learn')
  await c.is("$('coachSay').textContent", 'Step 2 of 2. Tap Loop these. Playback stays on the bars you picked.')
  done('keyboard')

  // The ring keeps to its control while the page scrolls and when the window changes.
  await c.js("openTab('drums');startLesson('fill')")
  await c.js("setPick({from:3,to:4,parts:['d']})")
  await c.title('Tap Add a fill')
  await c.js('scrollTo(0,60)')
  await c.placed('#fill')
  await c.send('Emulation.setDeviceMetricsOverride', { width: 1000, height: 700, deviceScaleFactor: 1, mobile: false })
  await c.js('placeCard(true)')
  await c.placed('#fill')
  assert.deepEqual(c.errors, [])
  done('scroll and resize')

  // Without storage the app and its lessons still work.
  const d = await open(1440, 900, true)
  await d.send('Page.addScriptToEvaluateOnNewDocument', {
    source: "Object.defineProperty(window,'localStorage',{get(){throw Error('blocked')}})",
  })
  await d.reload()
  await d.title('Tap New beat')
  await d.click('#coachSkip')
  await d.is("$('coach').hidden")
  assert.deepEqual(d.errors, [])
  done('storage blocked')
  writeFileSync('evidence/lessons.json', JSON.stringify(report, null, 2))
} finally {
  await close()
  for (const s of servers) s.close()
}
