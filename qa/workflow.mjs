import { once } from 'node:events'
import { writeFileSync } from 'node:fs'
import assert from 'node:assert/strict'
import { launch } from '../server.mjs'
import { browser, close, wait } from './browser.mjs'

const server = launch({ test: true })
await once(server, 'listening')
const port = server.address().port
const report = {}
const done = (name, detail = true) => {
  report[name] = detail
  console.log(name, detail)
}
const events = "Object.fromEntries(Object.entries(state).filter(([k,v])=>isEvent(k)&&v))"
const inBars = (from, to, parts = 'dcn') =>
  `JSON.stringify(eventsIn({from:${from},to:${to},parts:${JSON.stringify([...parts])}}).sort().map(k=>[k,state[k]]))`
const picked = 'pick&&[pick.from,pick.to,pick.parts.join("")]'
const clip = (bar, part) => `#strip [data-bar="${bar}"]` + (part ? `[data-part="${part}"]` : '.barHead')

try {
  const a = await browser(port, 1440, 900)
  const b = await browser(port, 375, 812)
  const is = async (page, expr, expected = true) => assert.deepEqual(await page.js(expr), expected, expr)
  const settle = async () => {
    await a.check('!pending.length&&online')
    await b.check('!pending.length&&online&&rev===' + (await a.js('rev')))
    assert.deepEqual(await a.js('state'), await b.js('state'))
  }
  const tap = async (page, selector) => {
    const xy = await page.pos(selector)
    await page.touch('touchStart', xy)
    await wait(40)
    await page.touch('touchEnd', xy)
    await wait(110)
  }
  const press = (page, type, code, key = '') => page.send('Input.dispatchKeyEvent', { type, code, key })

  // A whole beat is one step to undo, and one to put back.
  await is(a, "$('song').classList.contains('empty')")
  await a.click('#newBeat')
  await a.check('running&&state.bars===4')
  await a.click('#play')
  for (const part of 'dcn') assert(await a.js(`eventsIn({from:0,to:4,parts:['${part}']}).length>0`))
  const beat = await a.js(events)
  await a.click('#toastUndo')
  await is(a, `state.bars===1&&!Object.keys(${events}).length&&state.bpm===120`)
  await a.click('#redo')
  await is(a, events, beat)
  await settle()
  done('new beat, undo and redo')

  // Pick by click, drag, Shift and keyboard. A second click or Escape lets go.
  await a.click(clip(1, 'c'))
  await is(a, picked, [1, 2, 'c'])
  await is(a, 'tab', 'chords')
  await a.click(clip(1, 'c'))
  await is(a, picked, null)
  const from = await a.pos(clip(0, 'd')),
    to = await a.pos(clip(2, 'c'))
  await a.mouse('mousePressed', from)
  for (const f of [0.3, 0.7, 1])
    await a.mouse('mouseMoved', { x: from.x + (to.x - from.x) * f, y: from.y + (to.y - from.y) * f })
  await a.mouse('mouseReleased', to)
  await is(a, picked, [0, 3, 'dc'])
  await a.key('Escape')
  await is(a, picked, null)
  await a.click(clip(0))
  await is(a, picked, [0, 1, 'dcn'])
  await a.click('#extend')
  await is(a, picked, [0, 2, 'dcn'])
  await a.js(`$('strip').querySelector('.barHead').focus()`)
  await a.key('ArrowRight')
  await a.key('ArrowDown')
  // A real Enter carries its text, which is what presses a focused button.
  for (const type of ['keyDown', 'keyUp'])
    await a.send('Input.dispatchKeyEvent', { type, code: 'Enter', key: 'Enter', windowsVirtualKeyCode: 13, text: type === 'keyDown' ? '\r' : undefined })
  await is(a, picked, [1, 2, 'd'])
  await a.key('ArrowRight', 8)
  await is(a, picked, [1, 3, 'd'])
  await a.key('Escape')
  await a.key('End')
  await is(a, 'cellAt(document.activeElement)', { bar: 3, part: 'd' })
  await a.key('Home')
  await is(a, 'cellAt(document.activeElement)', { bar: 0, part: 'd' })
  done('pick bars by click, drag, keyboard and buttons')

  // Duplicate leaves the copy picked, so Vary changes the copy and never the original.
  const original = await a.js(inBars(0, 4))
  await a.click('#duplicate')
  await is(a, picked, [4, 8, 'dcn'])
  await is(a, 'state.bars', 8)
  await is(a, inBars(0, 4), original)
  const before = await a.js(inBars(4, 8))
  await a.click('#vary')
  await is(a, inBars(0, 4), original)
  assert.notEqual(await a.js(inBars(4, 8)), before)
  await a.key('z', 2)
  await is(a, inBars(4, 8), before)
  await settle()
  done('duplicate, then vary the copy')

  // One part of one bar.
  await a.click(clip(5, 'd'))
  const others = await a.js(inBars(0, 8, 'cn'))
  const drums = await a.js(inBars(0, 5, 'd'))
  await a.click('#grooves button:nth-child(5)')
  await a.check('running')
  // Playback began at the picked bar.
  assert((await a.js('heardStep?.step ?? 160')) >= 160)
  await a.click('#play')
  await is(a, inBars(0, 8, 'cn'), others)
  await is(a, inBars(0, 5, 'd'), drums)
  await is(a, "state.bpm", await b.js('state.bpm'))
  await a.click(clip(6, 'n'))
  await a.click('#melodies button:nth-child(3)')
  await a.check('running')
  await a.click('#play')
  await is(a, "eventsIn({from:6,to:7,parts:['n']}).every(k=>+k.slice(1,3)<65)&&base===48")
  done('ideas write only into what is picked')

  // Looping stays inside the picked bars.
  await a.js("tempo(240);window.seen=new Set();{const m=mark;mark=t=>{if(t>=0)seen.add(Math.floor(t/BAR));m(t)}}")
  await a.click(clip(2))
  await a.click('#loopThese')
  await a.click('#play')
  await wait(2600)
  await is(a, '[...seen]', [2])
  await a.click('#loopThese')
  await wait(1700)
  assert((await a.js('[...seen]')).includes(3))
  // Follow keeps the playhead on screen in a loop wider than the view.
  await a.check('lastTick>=5*BAR')
  assert(await a.js('lastTick>=view-1&&lastTick<=view+viewTicks()+1'))
  await a.click('#play')
  await a.key('Escape')
  done('loop the picked bars, and follow the playhead')

  // The offer to undo belongs to one edit. Another edit or a change of mode withdraws it.
  await a.click('#vary')
  await is(a, "[$('toast').hidden,$('toastUndo').hidden]", [false, false])
  await a.click('#down')
  await is(a, "$('toast').hidden")
  await a.click('#undo')
  await a.click('#vary')
  await a.click('#solo')
  await is(a, "$('toast').hidden")
  await a.js('edit({d0_0:1})')
  await a.click('#jam')
  await is(a, "[$('toast').hidden,local.d0_0]", [true, 1])
  await a.click('#undo')
  await is(a, 'local.d0_0', 1)
  // The message names the tempo, also when it stays the same.
  await a.js("window.roll=Math.random;let n=0,m=0;Math.random=()=>n++%99?(n*.137+m*.31)%1:.4;newBeat();n=0;m=1;newBeat();Math.random=roll")
  await a.check('running')
  await a.js('stop()')
  assert.match(await a.js("$('notice').textContent"), /beat at \d+ BPM$/)
  await is(a, "$('newBeat').textContent", 'New beat')
  // It replaces everything, so it says so while only some bars are picked.
  await a.js('setPick({from:0,to:1,parts:everyPart})')
  await is(a, "$('newBeat').textContent", 'Replace whole beat')
  await a.js('setPick(null)')
  await a.click('#down')
  await is(a, "$('newBeat').textContent", 'Replace whole beat')
  await a.js('undo();undo();undo()')
  // A double click or a held key makes one copy.
  const bars = await a.js('state.bars')
  await a.js('setPick({from:0,to:1,parts:everyPart});copied=-1000')
  await a.click('#duplicate')
  await a.click('#duplicate')
  await is(a, 'state.bars', bars + 1)
  await wait(520)
  await a.js("$('duplicate').focus()")
  for (const autoRepeat of [false, true, true, true])
    await a.send('Input.dispatchKeyEvent', { type: 'keyDown', code: 'Enter', key: 'Enter', windowsVirtualKeyCode: 13, text: '\r', autoRepeat })
  await a.send('Input.dispatchKeyEvent', { type: 'keyUp', code: 'Enter', key: 'Enter', windowsVirtualKeyCode: 13 })
  await is(a, 'state.bars', bars + 2)
  await a.js('undo();undo();setPick(null)')
  done('one undo for one edit, one copy for one press')

  // Tab stops once in the strip and once in each grid. Following waits for a step held by the keyboard.
  await is(a, `['#strip [data-bar]','#hits .step','#lane .step','#roll .step','#keyboard button'].map(s=>[...document.querySelectorAll(s)].filter(b=>b.tabIndex===0).length)`, [1, 1, 1, 1, 1])
  await a.js('edit({bars:8});stripBars=0;render()')
  await is(a, "[...document.querySelectorAll('#strip [data-bar]')].filter(b=>b.tabIndex===0).length", 1)
  await a.js('undo();syncView(0);setFollow(true)')
  await a.js("$('hits').querySelector('.step[tabindex=\"0\"]').focus()")
  await a.key('ArrowRight')
  await a.key('ArrowRight')
  await is(a, "document.activeElement.matches('.step:focus-visible')&&document.activeElement.dataset.t", '4')
  await a.js('tempo(240);play()')
  await a.check('lastTick>=2*BAR+8')
  await is(a, 'view', 0)
  // The same step keeps the focus when somebody else changes the grid.
  await b.js('edit({grid:8})')
  await a.check('state.grid===8')
  await is(a, "[document.activeElement.dataset.t,document.activeElement.parentElement.dataset.row]", ['4', 'd0'])
  await b.js('undo()')
  await a.js('document.activeElement.blur()')
  await a.check('view>0')
  await a.js('play()')
  done('keyboard focus stays put')

  // Bar tools, with an explanation when one cannot be used.
  await a.click('#repeat')
  await is(a, "$('notice').textContent", 'Pick the bars to repeat first')
  await is(a, "$('repeat').getAttribute('aria-disabled')", 'true')
  await a.click(clip(0, 'd'))
  await a.click('#repeat')
  const shape = (bar) => a.js(`JSON.stringify(eventsIn({from:${bar},to:${bar + 1},parts:['d']}).map(k=>laneOf(k)+(timeOf(k)-${bar * 32})).sort())`)
  for (const bar of [1, 4, 7]) assert.equal(await shape(bar), await shape(0))
  await a.click('#remove')
  assert(/by their number/.test(await a.js("$('notice').textContent")))
  await a.click(clip(7))
  await a.click('#remove')
  await is(a, '[state.bars,pick]', [7, null])
  await a.click(clip(0, 'c'))
  await a.key('c', 2)
  await a.click(clip(3, 'c'))
  await a.key('v', 2)
  await is(a, `JSON.stringify(eventsIn({from:3,to:4,parts:['c']}).map(k=>[timeOf(k)-96,state[k]]))===JSON.stringify(eventsIn({from:0,to:1,parts:['c']}).map(k=>[timeOf(k),state[k]]))`)
  await a.key('Escape')
  await a.click('#clear')
  await is(a, `Object.keys(${events}).length`, 0)
  assert(await a.js("$('toast').hidden===false&&!$('toastUndo').hidden"))
  await a.click('#toastUndo')
  assert(await a.js(`Object.keys(${events}).length>0`))
  await settle()
  done('repeat, delete, copy, paste, clear and take back')

  // Muting is personal: no message is sent, and the other page keeps its sound.
  const posts = a.posts.length
  await a.js("unlock().then(()=>1)")
  await b.js("unlock().then(()=>1)")
  await a.click('[data-track="c"]')
  await wait(120)
  assert.equal(await a.js('Math.round(chordBus.gain.value*100)'), 0)
  assert.equal(await b.js('Math.round(chordBus.gain.value*100)'), await b.js('state.level'))
  // It turns grey but stays as easy to read.
  await is(a, "['#lane','#lane .line','#lane .block'].map(s=>getComputedStyle(document.querySelector(s)||document.body).opacity)", ['1', '1', '1'])
  await a.click('[data-track="c"]')
  await wait(120)
  assert.equal(await a.js('Math.round(chordBus.gain.value*100)'), await a.js('state.level'))
  assert.equal(a.posts.length, posts)
  done('mute')

  // The key change keeps every note on its scale degree.
  await a.js("setPick(null);edit({...arrange.clear(state,target()),bars:2,key:0,minor:0});edit({n60_0:4,n64_8:4,n67_16:4,c_0:packedChord(1,32)})")
  await a.js("$('key').value=2;$('key').dispatchEvent(new Event('change'))")
  await is(a, 'Object.keys(' + events + ').sort()', ['c_0', 'n62_0', 'n66_8', 'n69_16'])
  await a.js("$('minor').value=1;$('minor').dispatchEvent(new Event('change'))")
  await is(a, 'Object.keys(' + events + ').sort()', ['c_0', 'n62_0', 'n65_8', 'n69_16'])
  done('melody follows a key change')

  // Record two drum hits and a held note after a count-in. The take is one step to undo.
  await a.js("edit({...arrange.clear(state,target()),bars:1,key:0,minor:0,bpm:120,swing:0,grid:16});inKey=true;base=60;render()")
  await a.js(`window.strikes=[];{const H=hit;hit=(r,t)=>{strikes.push([r,t]);return H(r,t)}}
    window.reach=step=>new Promise(r=>{const go=()=>{const p=playPosition();p!==null&&heardStep&&p>=step&&p<step+6?r(p):setTimeout(go,1)};go()})`)
  const depth = await a.js('stack().length')
  await a.click('#record')
  await a.check("/^In [1-4]$/.test($('record').textContent)")
  await a.js('reach(0)')
  await press(a, 'keyDown', 'KeyA', 'a')
  await press(a, 'keyUp', 'KeyA', 'a')
  await a.js('reach(8)')
  await press(a, 'keyDown', 'KeyS', 's')
  await press(a, 'keyUp', 'KeyS', 's')
  await a.js('reach(16)')
  await press(a, 'keyDown', 'KeyB', 'b')
  await wait(460)
  await press(a, 'keyUp', 'KeyB', 'b')
  await a.check('Object.keys(' + events + ').length===3')
  const taken = await a.js(events)
  const near = (row, tick) => Object.keys(taken).find((k) => k.startsWith(row + '_') && Math.abs(+k.split('_')[1] - tick) <= 2)
  assert(near('d0', 0) && near('d1', 8) && near('n67', 16), JSON.stringify(taken))
  const heldFor = taken[near('n67', 16)]
  assert(heldFor >= 6 && heldFor <= 10, 'Held note is ' + heldFor)
  // Each strike sounds once when played and once more when the loop comes round.
  await a.js('reach(4)')
  const kicks = await a.js('strikes.filter(s=>s[0]===0).map(s=>s[1])')
  assert.equal(kicks.length, 2, JSON.stringify(kicks))
  assert(kicks[1] - kicks[0] > 1.6)
  await a.click('#play')
  await is(a, '[running,recording]', [false, false])
  await is(a, 'stack().length', depth + 1)
  await a.click('#undo')
  await is(a, 'Object.keys(' + events + ').length', 0)
  await a.click('#redo')
  await is(a, events, taken)
  done('record with a count-in', taken)

  // Live keys play without writing when not recording.
  await press(a, 'keyDown', 'Digit4', '4')
  await a.check('choice===4&&held.size===1')
  await press(a, 'keyUp', 'Digit4', '4')
  await is(a, events, taken)
  // A tap places a chord a bar long, and a resize is remembered for the next one.
  await a.js("edit({bars:2});newLength.c=BAR")
  await a.click('[data-row="c"] [data-t="0"]')
  await is(a, 'state.c_0', 4 * 2048 + 32)
  const width = await a.js("unit(lineAt('c').parentElement.parentElement)*8")
  const edge = await a.pos('[data-event="c_0"] i')
  await a.mouse('mousePressed', edge)
  await a.mouse('mouseMoved', { x: edge.x - width, y: edge.y })
  await a.mouse('mouseMoved', { x: edge.x - 2 * width, y: edge.y })
  await a.mouse('mouseReleased', { x: edge.x - 2 * width, y: edge.y })
  await is(a, 'state.c_0%UNIT', 16)
  await a.click('[data-row="c"] [data-t="16"]')
  await is(a, 'state.c_16%UNIT', 16)
  await settle()
  done('new events take the length you last used')

  // The grid must not move when the part, its hint or its panel changes.
  const spot = () => a.js("$('hits').getBoundingClientRect().y+scrollY")
  await a.js("scrollTo(0,1e6);openTab('drums')")
  const y = await spot(),
    scrolled = await a.js('scrollY')
  for (const t of ['chords', 'melody', 'synth', 'drums']) {
    await a.js("openTab('" + t + "')")
    assert.deepEqual([await spot(), await a.js('scrollY')], [y, scrolled], t + ' moved the grid')
  }
  // Nor when New beat changes its name, or while the page is still loading.
  for (const width of [1360, 1100, 800, 768]) {
    await a.send('Emulation.setDeviceMetricsOverride', { width, height: 900, deviceScaleFactor: 1, mobile: true })
    const heights = await a.js("['New beat','Replace whole beat'].map(s=>{setLabel('newBeat',s);return $('hits').getBoundingClientRect().y+scrollY})")
    assert.equal(heights[0], heights[1], 'The name moved the grid at ' + width)
  }
  await a.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false })
  await a.js('render()')
  done('steady layout')

  // Phone: tap a bar, narrow it to one part, and reach every part without sideways scrolling.
  await tap(b, '#tab-chords')
  await tap(b, clip(0))
  await is(b, picked, [0, 1, 'dcn'])
  await tap(b, '#only')
  await is(b, picked, [0, 1, 'c'])
  await tap(b, '#duplicate')
  await is(b, picked, [1, 2, 'c'])
  await tap(b, '#only')
  await is(b, picked, [1, 2, 'dcn'])
  await tap(b, clip(1))
  await is(b, picked, null)
  for (const t of ['drums', 'chords', 'melody', 'synth']) {
    await tap(b, '#tab-' + t)
    assert(await b.js('document.documentElement.scrollWidth<=innerWidth'), t + ' is too wide')
    const small = await b.js(`[...document.querySelectorAll('button:not(.step,.clip,.mute,[data-pitch]),select,input')]
      .filter(el=>el.offsetWidth&&!el.closest('#toast'))
      .map(el=>[el.id||el.className||el.textContent,el.offsetWidth,el.offsetHeight])
      .filter(([,w,h])=>w<44||h<36)`)
    assert.deepEqual(small.filter(([id]) => !['barHead', 'bpm', 'bars'].includes(id)), [], t)
  }
  // Fingers get whole squares. The arrows turn the page, the result shows in the hint line, and More has the rest.
  await tap(b, '#tab-drums')
  await b.js('edit({bars:4,grid:32});syncView(0)')
  for (const [t, row] of [['drums', 'd0'], ['chords', 'c'], ['melody', 'n72']]) {
    await b.js("openTab('" + t + "')")
    const [w, h] = await b.js(`(()=>{const r=(document.querySelector('[data-row="${row}"] .step')||document.querySelector('#roll .step')).getBoundingClientRect();return [r.width,r.height]})()`)
    assert(w >= 44 && h >= 44, t + ' step is ' + w + ' by ' + h)
  }
  await tap(b, '#later')
  await is(b, "[view,$('where').textContent]", [5, '1.1.6'])
  await tap(b, '#earlier')
  await is(b, 'view', 0)
  // Every step is whole on one of the pages, in both directions.
  const inFull = `(()=>{const s=shownScroller().getBoundingClientRect();return [...rowData.get(noteRows.length&&tab==='melody'?'n'+noteRows[0]:'d0').cells]
    .filter(c=>{const r=c.getBoundingClientRect();return r.left>=s.left-1&&r.right<=s.right+1}).map(c=>+c.dataset.t)})()`
  for (const width of [375, 320]) {
    await b.send('Emulation.setDeviceMetricsOverride', { width, height: 812, deviceScaleFactor: 1, mobile: true })
    await wait(100)
    for (const id of ['later', 'earlier']) {
      const seen = new Set(),
        names = new Set()
      for (let pages = 1; ; pages++) {
        for (const t of await b.js(inFull)) seen.add(t)
        names.add(await b.js("$('where').textContent"))
        assert.equal(names.size, pages, 'Two pages have one name')
        assert(await b.js("document.documentElement.scrollWidth<=innerWidth&&$('where').getClientRects().length===1&&$('follow').getBoundingClientRect().top<$('earlier').getBoundingClientRect().bottom"), 'The page controls do not fit ' + width)
        if (await b.js(`$('${id}').getAttribute('aria-disabled')==='true'`)) break
        await b.js(`$('${id}').click()`)
      }
      assert.equal(seen.size, 128, id + ' skips steps at ' + width)
    }
  }
  await b.send('Emulation.setDeviceMetricsOverride', { width: 375, height: 812, deviceScaleFactor: 1, mobile: true })
  // Every empty square has its mark, and the name of a drum can be muted along its whole height.
  await is(b, "[...rowData.get('n'+noteRows[0]).cells].slice(0,8).map(c=>getComputedStyle(c,'::after').display).join()", Array(8).fill('block').join())
  await b.js("openTab('drums')")
  await is(b, `(()=>{const m=document.querySelectorAll('.padRow .mute')[1],r=m.getBoundingClientRect(),x=r.x+r.width/2;let n=0
    for(let y=r.y-10;y<r.bottom+10;y++)if(document.elementFromPoint(x,y)?.closest('button')===m)n++
    return n>=44})()`)
  // A swipe to the left is no note, and one to the right draws its length.
  await b.js("openTab('melody');edit({grid:16,...arrange.clear(state,{from:0,to:4,parts:['n']})})")
  const row = await b.js("'n'+noteRows[2]")
  for (const [way, notes] of [[-1, 0], [1, 1]]) {
    const xy = await b.pos(`[data-row="${row}"] [data-t="4"]`)
    await b.touch('touchStart', xy)
    for (let i = 1; i < 6; i++) await b.touch('touchMove', { x: xy.x + way * i * 16, y: xy.y })
    await b.touch('touchEnd', xy)
    await wait(110)
    await is(b, "eventsIn({from:0,to:4,parts:['n']}).length", notes)
  }
  await b.js('undo()')
  await tap(b, '#tab-drums')
  await tap(b, '#duplicate')
  await is(b, "[$('toast').hidden,$('guide').textContent]", [true, 'Doubled to 8 bars'])
  // The result makes way for the next thing that is done.
  await b.js("openTab('chords')")
  await is(b, "$('guide').textContent", 'Tap to place, drag the edge to resize')
  await b.js("openTab('drums')")
  await tap(b, '#undo')
  await wait(520)
  await tap(b, '#duplicate')
  await is(b, "$('guide').textContent", 'Doubled to 8 bars')
  await b.js('tempo(state.bpm-1)')
  await is(b, "$('guide').textContent", 'Tap a step, or drag across several')
  await b.js('undo()')
  await is(b, "$('shareMore').offsetWidth", 0)
  await tap(b, '#moreTools')
  await is(b, "$('shareMore').offsetWidth>44&&$('newBeat').textContent", 'Replace whole beat')
  await tap(b, '#moreTools')
  await tap(b, '#undo')
  await is(b, 'state.bars', 4)
  // While a held step keeps the grid still, the strip still shows where the playhead is. A strip scrolled away stays put.
  await b.js("edit({bars:16,bpm:240});setFollow(true);focusStep('d0',0)")
  await b.key('ArrowRight')
  await b.js('play()')
  const inStrip = "(x=>x>=$('strip').scrollLeft&&x<=$('strip').scrollLeft+$('strip').clientWidth)($('strip').querySelector('.needle').offsetLeft)"
  await b.check('lastTick>=9*BAR')
  await is(b, '[view,' + inStrip + ']', [0, true])
  await b.js("$('strip').scrollLeft=0")
  await b.check('lastTick>=11*BAR')
  await is(b, "$('strip').scrollLeft", 0)
  await b.js('play();document.activeElement.blur();undo()')
  // Tap a pad on the phone while recording.
  await tap(b, '#tab-drums')
  await b.js("edit(arrange.clear(state,target()))")
  await tap(b, '#record')
  await b.check('heardStep')
  await tap(b, '#pad2')
  await b.check("eventsIn({from:0,to:state.bars,parts:['d']}).length===1")
  await tap(b, '#play')
  await b.check('!running')
  done('phone')

  for (const page of [a, b]) assert.deepEqual(page.errors, [])
  writeFileSync('evidence/workflow.json', JSON.stringify(report, null, 2))
} finally {
  await close()
  server.close()
}
