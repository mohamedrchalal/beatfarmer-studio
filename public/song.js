// The song strip: pick bars, or one part of them, then expand on what is there.
const partNames = { d: 'drums', c: 'chords', n: 'melody' }
const everyPart = arrange.PARTS
const phone = matchMedia('(max-width: 760px)')
let pick = null,
  loopOn = false,
  clipboard = null,
  tab = 'drums',
  stripBars = 0,
  sweep = null
const target = () => pick || { from: 0, to: state.bars, parts: everyPart }
const loopBounds = () => (loopOn && pick ? [pick.from * BAR, pick.to * BAR] : [0, total()])
const whole = (p) => p.parts.length === everyPart.length
const barsText = ({ from, to }) =>
  to - from === 1 ? 'bar ' + to : 'bars ' + (from + 1) + ' to ' + to
const partText = (p) => (whole(p) ? '' : ' ' + p.parts.map((k) => partNames[k]).join(' and '))
const capital = (s) => s[0].toUpperCase() + s.slice(1)
const eventsIn = ({ from, to, parts }, s = state) =>
  Object.keys(s).filter(
    (k) => isEvent(k) && s[k] && parts.includes(k[0]) && timeOf(k) >= from * BAR && timeOf(k) < to * BAR,
  )

function setPick(next) {
  pick = next && { from: next.from, to: next.to, parts: everyPart.filter((p) => next.parts.includes(p)) }
  if (!pick) loopOn = false
  if (pick) {
    const width = viewTicks(),
      from = pick.from * BAR,
      to = Math.min(pick.to * BAR, from + width)
    if (from < view - 0.5 || to > view + width + 0.5) {
      // Picking bars elsewhere means working there, so the view stops chasing the playhead.
      if (running && !loopOn) setFollow(false)
      syncView(from)
    }
    if (pick.parts.length === 1 && tab !== 'synth') openTab(partNames[pick.parts[0]])
  }
  render()
  if (pick) did('pick')
}
function pickCell(bar, part, extend) {
  const parts = part ? [part] : everyPart
  if (extend && pick) {
    const both = [...new Set([...pick.parts, ...parts])]
    return setPick({ from: Math.min(pick.from, bar), to: Math.max(pick.to, bar + 1), parts: both })
  }
  const same =
    pick && pick.from === bar && pick.to === bar + 1 && String(pick.parts) === String(parts)
  setPick(same ? null : { from: bar, to: bar + 1, parts })
}
const cellAt = (el) => {
  const b = el?.closest?.('#strip [data-bar]')
  return b && { bar: +b.dataset.bar, part: b.dataset.part || null }
}
function sweepTo(a, b) {
  const order = (p) => (p ? everyPart.indexOf(p) : -1)
  const rows = [order(a.part), order(b.part)].sort((x, y) => x - y)
  return {
    from: Math.min(a.bar, b.bar),
    to: Math.max(a.bar, b.bar) + 1,
    parts: rows[0] < 0 ? everyPart : everyPart.slice(rows[0], rows[1] + 1),
  }
}
function openTab(name) {
  if (name === tab) return
  tab = name
  if (hint) quiet()
  showTab()
  // A part that was hidden has lost its scroll position.
  syncView(view)
}
function showTab() {
  document.body.dataset.part = tab
  for (const b of $('tabs').children) {
    const on = b.dataset.part === tab
    b.setAttribute('aria-selected', on)
    b.tabIndex = on ? 0 : -1
    $('panel-' + b.dataset.part).hidden = !on
  }
  if (tab === 'synth') renderWavetable()
  describe()
  placeCard()
}

function buildStrip() {
  stripBars = state.bars
  const focus = cellAt(document.activeElement)
  $('strip').replaceChildren()
  $('strip').style.setProperty('--bars', stripBars)
  for (let i = 0; i < stripBars; i++) {
    const bar = document.createElement('div')
    bar.className = 'bar'
    const head = document.createElement('button')
    head.className = 'barHead'
    head.dataset.bar = i
    head.textContent = i + 1
    // One stop for the Tab key. The arrow keys do the rest.
    head.tabIndex = i ? -1 : 0
    bar.append(head)
    for (const part of everyPart) {
      const b = document.createElement('button')
      b.className = 'clip'
      b.dataset.bar = i
      b.dataset.part = part
      b.tabIndex = -1
      b.innerHTML = '<svg viewBox="0 0 32 12" preserveAspectRatio="none" aria-hidden="true"><path/></svg>'
      bar.append(b)
    }
    $('strip').append(bar)
  }
  const add = button('strip', 'Add an empty bar', svg('M12 5v14M5 12h14'), 'addBar')
  add.onclick = () => {
    const bars = state.bars
    if (bars < 32 && edit({ bars: bars + 1 })) setPick({ from: bars, to: bars + 1, parts: everyPart })
  }
  const needle = document.createElement('i')
  needle.className = 'needle'
  needle.hidden = true
  const window = document.createElement('i')
  window.className = 'inView'
  $('strip').append(window, needle)
  if (focus) focusCell(Math.min(focus.bar, stripBars - 1), focus.part)
}
function focusCell(bar, part) {
  const b = $('strip').querySelector(
    '[data-bar="' + bar + '"]' + (part ? '[data-part="' + part + '"]' : '.barHead'),
  )
  for (const other of $('strip').querySelectorAll('[data-bar]')) other.tabIndex = -1
  b.tabIndex = 0
  b.focus({ preventScroll: true })
  b.scrollIntoView({ block: 'nearest', inline: 'nearest' })
}
// One small drawing per part and bar: hits by drum, chords by degree, notes by pitch.
function drawClips() {
  const shapes = {}
  const pitches = eventsIn({ from: 0, to: state.bars, parts: ['n'] }).map((k) => +laneOf(k).slice(1))
  const low = Math.min(...pitches),
    span = Math.max(6, Math.max(...pitches) - low)
  for (const k of eventsIn({ from: 0, to: state.bars, parts: everyPart })) {
    const { row, start, len, code } = eventAt(k, state[k]),
      part = k[0]
    const y =
      part === 'd' ? 9 - 2.8 * +row[1] : part === 'c' ? 8 - ((code - 1) % 7) : 10 - (9 * (+row.slice(1) - low)) / span
    const h = part === 'd' ? 2.2 : part === 'c' ? 3 : 1.6
    for (let t = start; t < Math.min(start + len, total()); ) {
      const bar = Math.floor(t / BAR),
        end = Math.min(start + len, (bar + 1) * BAR)
      const w = part === 'd' ? 1.5 : Math.max(0.8, end - t - (end === start + len ? 0.5 : 0))
      const id = bar + part
      ;(shapes[id] ||= { d: '', n: 0 }).d += 'M' + (t % BAR) + ' ' + y.toFixed(1) + 'h' + w + 'v' + h + 'h-' + w + 'z'
      shapes[id].n++
      t = end
    }
  }
  for (const b of $('strip').querySelectorAll('.clip')) {
    const { d = '', n = 0 } = shapes[b.dataset.bar + b.dataset.part] || {}
    const path = b.querySelector('path')
    if (path.getAttribute('d') !== d) path.setAttribute('d', d)
    const label =
      'Bar ' + (+b.dataset.bar + 1) + ' ' + partNames[b.dataset.part] + (n ? ', ' + n + (n > 1 ? ' events' : ' event') : ', empty')
    if (b.getAttribute('aria-label') !== label) b.setAttribute('aria-label', label)
  }
}
function renderSong() {
  // Another player can shorten the loop under a pick.
  if (pick && pick.to > state.bars)
    pick = pick.from < state.bars ? { ...pick, to: state.bars } : null
  if (!pick) loopOn = false
  if (stripBars !== state.bars) buildStrip()
  drawClips()
  let stop = false
  for (const b of $('strip').querySelectorAll('[data-bar]')) {
    const bar = +b.dataset.bar,
      part = b.dataset.part
    const on = !!pick && bar >= pick.from && bar < pick.to && (part ? pick.parts.includes(part) : whole(pick))
    b.setAttribute('aria-pressed', on)
    if (!part) {
      b.setAttribute('aria-label', 'Bar ' + (bar + 1))
      b.parentElement.classList.toggle('looping', loopOn && bar >= pick.from && bar < pick.to)
    }
    if (b.tabIndex === 0) stop = true
    if (document.activeElement !== b && !stop) b.tabIndex = -1
  }
  if (!stop) $('strip').querySelector('[data-bar]').tabIndex = 0
  $('strip').querySelector('.addBar').disabled = !ready || state.bars >= 32
  $('unit').textContent = state.bars === 1 ? 'bar' : 'bars'
  const t = target(),
    any = eventsIn(t).length
  const full = pick && pick.to - pick.from === state.bars
  available('less', !pick ? 'Pick some bars first' : pick.to - pick.from < 2 && 'That is one bar already')
  available('extend', !pick ? 'Pick some bars first' : pick.to >= state.bars && 'That is the last bar')
  available('duplicate', (whole(t) ? state.bars : t.to) + t.to - t.from > 32 && '32 bars is the limit')
  available('repeat', !pick ? 'Pick the bars to repeat first' : pick.to >= state.bars && 'No bars after these to fill')
  available('vary', !any && 'Nothing here to vary yet')
  available('loopThese', !pick && 'Pick some bars first')
  available('copy', !any && 'Nothing here to copy yet')
  available('paste', !clipboard && 'Copy some bars first')
  available('clear', !any && 'Already empty')
  available('remove', !pick ? 'Pick the bars to delete first'
    : !whole(pick) ? 'Pick whole bars by their number to delete them'
    : full && 'Keep at least one bar')
  $('loopThese').setAttribute('aria-pressed', loopOn)
  // Another roll of New beat costs nothing until something has been done with the last one.
  const empty = ready && !Object.keys(state).some((k) => isEvent(k) && state[k])
  const fresh = empty || (!!rolled && stack().at(-1) === rolled)
  $('song').classList.toggle('empty', empty)
  $('song').classList.toggle('fresh', fresh)
  // With bars picked, the name has to say that they are not all it changes.
  setLabel('newBeat', !ready || empty || (fresh && !pick) ? 'New beat' : 'Replace whole beat')
  describe()
  markView()
}
function describe() {
  $('guide').textContent = guidance()
  const t = target()
  const text = pick
    ? capital(barsText(pick)) + (whole(pick) ? '' : ' ·' + partText(pick))
    : 'Whole loop'
  if ($('targetText').textContent !== text) $('targetText').textContent = text
  for (const el of document.querySelectorAll('.into')) el.textContent = 'into ' + barsText(t)
  const part = { drums: 'd', chords: 'c', melody: 'n' }[tab]
  $('only').hidden = !part
  if (part) {
    setLabel('only', 'Only ' + partNames[part])
    $('only').setAttribute('aria-pressed', !!pick && String(pick.parts) === part)
  }
}
// An unavailable tool stays reachable and says why when used.
const reasons = {}
const changing = ['duplicate', 'repeat', 'vary', 'paste', 'clear', 'remove']
let copied = -1000,
  rolled = null
function available(id, reason) {
  reasons[id] = reason || ''
  $(id).setAttribute('aria-disabled', !!reason)
  if (reason) $(id).setAttribute('aria-description', reason)
  else $(id).removeAttribute('aria-description')
}
function markSong(t) {
  const strip = $('strip'),
    needle = strip.querySelector('.needle')
  if (!needle || stripBars !== state.bars) return
  const was = needle.hidden ? null : needle.offsetLeft
  needle.hidden = t < 0 || t >= total()
  if (needle.hidden) return
  const bar = strip.children[Math.floor(t / BAR)],
    now = bar.offsetLeft + (bar.offsetWidth * (t % BAR)) / BAR
  needle.style.left = now + 'px'
  // A long song turns with the playhead, also while the grid is held still. Once scrolled away from it, it stays put.
  const seen = (x) => x >= strip.scrollLeft && x <= strip.scrollLeft + strip.clientWidth
  if (follow && !sweep && (was === null || seen(was)) && !seen(now) && !strip.querySelector(':focus-visible')) strip.scrollLeft = bar.offsetLeft - 2
}
function markView() {
  // Counted like the ruler. Where not even one beat fits, a third number tells the steps apart.
  const steps = viewTicks(1) < 8,
    from = Math.min(view, lastView()),
    t = steps ? Math.ceil(from / quant() - 0.05) * quant() : from + 0.5
  $('where').textContent = [1 + Math.floor(t / BAR), 1 + Math.floor((t % BAR) / 8), ...(steps ? [1 + (t % 8) / quant()] : [])].join('.')
  available('earlier', view < 0.5 && 'This is the start')
  available('later', view + viewTicks() > total() - 0.5 && 'This is the end')
  const el = $('strip').querySelector('.inView')
  if (!el || stripBars !== state.bars) return
  const width = Math.min(viewTicks(), total() - view)
  el.hidden = viewTicks() >= total() - 0.5
  const spot = (t) => {
    const bar = $('strip').children[Math.min(state.bars - 1, Math.floor(t / BAR))]
    return bar.offsetLeft + bar.offsetWidth * clamp((t - +bar.firstChild.dataset.bar * BAR) / BAR, 0, 1)
  }
  if (el.hidden) return
  const left = spot(view)
  el.style.left = left + 'px'
  el.style.width = Math.max(4, spot(view + width - 0.01) - left) + 'px'
}

// Apply a prepared edit as one undo step, and offer to take it back.
function apply(patch, text, next) {
  if (!patch) {
    notice('32 bars is the limit')
    return false
  }
  if (!Object.keys(patch).length) {
    notice('That is already there')
    return false
  }
  if (!edit(patch)) return false
  if (next !== undefined) setPick(next)
  notice(text, true)
  return true
}
const tools = {
  less: () => setPick({ ...pick, to: pick.to - 1 }),
  extend: () => setPick({ ...pick, to: pick.to + 1 }),
  only() {
    const part = { drums: 'd', chords: 'c', melody: 'n' }[tab],
      t = target()
    if (!whole(t)) setPick(t.to - t.from === state.bars ? null : { ...t, parts: everyPart })
    else setPick({ ...t, parts: [part] })
  },
  // The copy is picked afterwards, so Vary changes the copy and leaves the original alone.
  duplicate() {
    const t = target(),
      n = t.to - t.from,
      copy = { from: t.to, to: t.to + n, parts: t.parts }
    apply(
      arrange.duplicate(state, t),
      pick ? 'Copied ' + barsText(t) + partText(t) + ' into ' + barsText(copy) : 'Doubled to ' + state.bars * 2 + ' bars',
      copy,
    )
  },
  repeat() {
    const t = target()
    apply(arrange.repeatToEnd(state, t), 'Repeated ' + barsText(t) + partText(t) + ' to the end')
  },
  vary() {
    const t = target()
    apply(ideas.vary(state, t, Math.random), 'Varied ' + (pick ? barsText(t) + partText(t) : 'the whole loop'))
  },
  loopThese() {
    loopOn = !loopOn
    if (loopOn) setFollow(true)
    render()
  },
  copy() {
    const t = target()
    clipboard = { clip: arrange.take(state, t.parts, t.from * BAR, t.to * BAR), bars: t.to - t.from, parts: t.parts }
    notice('Copied ' + (pick ? barsText(t) + partText(t) : 'the whole loop'))
    render()
  },
  // With no bars picked, a paste goes on the end.
  paste() {
    const from = pick ? pick.from : state.bars,
      next = { from, to: from + clipboard.bars, parts: clipboard.parts }
    apply(arrange.paste(state, clipboard, from), 'Pasted into ' + barsText(next), next)
  },
  clear() {
    const t = target()
    apply(arrange.clear(state, t), 'Cleared ' + (pick ? barsText(t) + partText(t) : 'the whole loop'))
  },
  remove() {
    const t = pick
    apply(arrange.removeBars(state, t), 'Deleted ' + barsText(t), null)
  },
}
function useTool(id) {
  if (!ready) return
  if (reasons[id]) return notice(reasons[id])
  if (changing.includes(id) && !mayEdit(() => useTool(id))) return
  // The copy is picked now, so the second half of a double click would copy the copy.
  if (id === 'duplicate' && performance.now() - copied < 500) return
  const before = [state, pick, loopOn]
  tools[id]()
  if (id === 'duplicate') copied = performance.now()
  if (state !== before[0] || pick !== before[1] || loopOn !== before[2]) did(id)
}
function writeIdea(part, clip, name, extra) {
  if (!mayEdit(() => writeIdea(part, clip, name, extra))) return
  const t = target()
  if (part === 'n') showNotes(clip.map((n) => +n.row.slice(1)))
  if (!apply(arrange.write(state, t, part, clip, extra), name + ' in ' + barsText(t))) return
  if (!running) play()
  did({ d: 'groove', c: 'progression', n: 'idea' }[part])
}

function addFill() {
  if (!mayEdit(addFill)) return
  const t = target()
  if (!apply(ideas.fill(state, t, Math.random), 'Fill at the end of ' + barsText({ from: t.to - 1, to: t.to }))) return
  if (!running) play()
  did('fill')
}
function newBeat() {
  if (!mayEdit(newBeat)) return
  const { name, patch } = ideas.beat(state, Math.random)
  base = 60
  showNotes(Object.keys(patch).filter((k) => k[0] === 'n' && patch[k]).map((k) => +laneOf(k).slice(1)))
  if (!apply(patch, name + ' beat at ' + (patch.bpm ?? state.bpm) + ' BPM', null)) return
  rolled = stack().at(-1)
  render()
  if (!running) play()
  did('beat')
}
function showMore(on) {
  $('song').classList.toggle('more', on)
  $('moreTools').setAttribute('aria-expanded', on)
}

function initSong() {
  for (const id in tools) $(id).onclick = () => useTool(id)
  $('moreTools').onclick = () => showMore(!$('song').classList.contains('more'))
  const strip = $('strip')
  strip.addEventListener('pointerdown', (e) => {
    const cell = cellAt(e.target)
    if (!cell || !ready || e.button || !e.isPrimary || e.pointerType === 'touch') return
    sweep = { cell, id: e.pointerId, moved: false }
    strip.setPointerCapture(e.pointerId)
  })
  strip.addEventListener('pointermove', (e) => {
    if (sweep?.id !== e.pointerId) return
    const cell = cellAt(document.elementFromPoint(e.clientX, e.clientY))
    if (!cell || (!sweep.moved && cell.bar === sweep.cell.bar && cell.part === sweep.cell.part)) return
    sweep.moved = true
    const next = sweepTo(sweep.cell, cell)
    if (JSON.stringify(next) !== sweep.last) {
      sweep.last = JSON.stringify(next)
      setPick(next)
    }
  })
  strip.addEventListener('pointerup', (e) => {
    if (sweep?.id !== e.pointerId) return
    const { cell, moved } = sweep
    sweep = null
    if (!moved) pickCell(cell.bar, cell.part, e.shiftKey)
    focusCell(cell.bar, cell.part)
  })
  strip.addEventListener('pointercancel', () => (sweep = null))
  // Touch scrolls the strip with a drag, so it picks with a tap. Keyboard clicks arrive here too.
  strip.addEventListener('click', (e) => {
    const cell = cellAt(e.target)
    if (cell && ready && (!e.detail || e.pointerType === 'touch')) pickCell(cell.bar, cell.part, e.shiftKey)
  })
  strip.addEventListener('keydown', (e) => {
    const cell = cellAt(e.target)
    if (!cell || e.ctrlKey || e.metaKey || e.altKey) return
    const dx = { ArrowLeft: -1, ArrowRight: 1, Home: -32, End: 32 }[e.key] || 0,
      dy = { ArrowUp: -1, ArrowDown: 1 }[e.key] || 0
    if (e.key === 'Delete' || e.key === 'Backspace') {
      e.preventDefault()
      if (pick) useTool('clear')
      return
    }
    if (!dx && !dy) return
    e.preventDefault()
    const rows = [null, ...everyPart]
    const next = {
      bar: clamp(cell.bar + dx, 0, state.bars - 1),
      part: rows[clamp(rows.indexOf(cell.part) + dy, 0, 3)],
    }
    if (e.shiftKey) {
      strip.anchor ||= cell
      setPick(sweepTo(strip.anchor, next))
    } else strip.anchor = null
    focusCell(next.bar, next.part)
  })

  const tabs = [...$('tabs').children]
  tabs.forEach((b, i) => {
    b.onclick = () => openTab(b.dataset.part)
    b.onkeydown = (e) => {
      const to = { ArrowLeft: i - 1, ArrowRight: i + 1, Home: 0, End: 3 }[e.key]
      if (to === undefined) return
      e.preventDefault()
      const next = tabs[(to + 4) % 4]
      openTab(next.dataset.part)
      next.focus()
    }
  })
  // Working in a part brings up its ideas and sound. The synth panel stays until it is left.
  // It waits for the tap to finish, so nothing changes while a finger is down.
  for (const id of ['drums', 'chords', 'melody'])
    $(id).addEventListener('pointerup', () => setTimeout(() => tab !== 'synth' && openTab(id)))
  if (['#drums', '#chords', '#melody', '#synth'].includes(location.hash)) tab = location.hash.slice(1)
  showTab()

  for (const g of ideas.grooves) {
    const b = button('grooves', g.name + ' groove', '', 'card')
    const d = g.bars[0]
      .slice(0, 3)
      .map((ticks, r) => [...new Set(ticks)].map((t) => 'M' + t + ' ' + (8 - 3.5 * r) + 'h1.5v2.6h-1.5z').join(''))
      .join('')
    b.innerHTML =
      '<svg viewBox="0 0 32 11" preserveAspectRatio="none" aria-hidden="true"><path d="' + d + '"/></svg><span>' +
      g.name + '</span>'
    b.onclick = () => {
      const t = target()
      // The groove's own tempo comes along only when there is nothing else to keep in time.
      const fresh = !Object.keys(state).some((k) => isEvent(k) && state[k])
      writeIdea('d', ideas.drums(g, t.to - t.from), g.name, fresh ? { bpm: g.bpm, swing: g.swing } : {})
    }
  }
  for (let i = 0; i < 6; i++)
    button('progressions', 'Progression ' + (i + 1), '', 'row').onclick = () => {
      const t = target()
      writeIdea('c', ideas.chords(ideas.progressions[state.minor][i], t.to - t.from, seventh), 'Chords')
    }
  const about = { Hook: 'A tune that repeats', Arp: 'Chord notes in a pattern', 'Bass line': 'Low notes under the kicks' }
  for (const [name, make] of Object.entries(ideas.melodies)) {
    const b = button('melodies', name, '<span>' + name + '</span><small>' + about[name] + '</small>', 'row')
    b.onclick = () => writeIdea('n', make(state, target(), Math.random), name)
  }
  $('fill').onclick = addFill
  $('newBeat').onclick = newBeat
}
function renderIdeas() {
  const lists = ideas.progressions[state.minor]
  ;[...$('progressions').children].forEach((b, i) => {
    const names = lists[i].map((d) => chord(d + (seventh ? 7 : 0)).name)
    const html = names.map((n) => '<span>' + n + '</span>').join('')
    if (b.innerHTML !== html) b.innerHTML = html
    b.setAttribute('aria-label', 'Progression ' + names.join(', '))
  })
}
