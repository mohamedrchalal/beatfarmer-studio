const clamp = (v, a, b) => Math.max(a, Math.min(b, v))
const pitchName = (p) => (state.minor ? minorKeys : keys)[p % 12] + (Math.floor(p / 12) - 1)
const labelFor = (row) =>
  row === 'c' ? 'Chords' : row[0] === 'd' ? drums[+row[1]] : pitchName(+row.slice(1))
const total = () => BAR * state.bars,
  quant = () => BAR / state.grid
const pct = (n) => (n * 100) / total() + '%'
const place = (node, x, len) => {
  node.style.left = pct(x)
  node.style.width = pct(len)
}
const rowData = new Map(),
  scrollers = []
let base = 60,
  choice = 1,
  seventh = false,
  gesture = null,
  layout = '',
  lastTick = -1
let view = 0,
  pan,
  zoom = 2,
  follow = true,
  inKey = true,
  noteRows = []
// A tap places the length last drawn or resized. It starts with a bar for chords, an eighth for notes.
const newLength = { c: BAR, n: 4 }

function initEditor() {
  for (let i = 1; i <= 7; i++) {
    const b = button('palette', 'Chord', '', 'degree')
    b.dataset.degree = i
    b.onclick = (e) => {
      if (!e.detail) selectChord(i)
    }
    b.onpointerdown = (e) => {
      if (!recording) return startGesture(e)
      if (!e.isPrimary || e.button) return
      b.setPointerCapture(e.pointerId)
      press('pointer', 'c', i + (seventh ? 7 : 0))
    }
  }
  $('seven').onclick = () => {
    seventh = !seventh
    selectChord(((choice - 1) % 7) + 1)
  }
  $('octDown').onclick = () => shiftNotes(-12)
  $('octUp').onclick = () => shiftNotes(12)
  $('inKey').onclick = () => {
    inKey = !inKey
    render()
  }
  drums.forEach((name, i) => {
    const row = document.createElement('div')
    row.className = 'padRow'
    row.id = 'padRow' + i
    $('pads').append(row)
    const b = button(row.id, 'Play ' + name, svg(icons[i]) + '<span>' + name + '</span>', 'pad')
    b.id = 'pad' + i
    b.onpointerdown = (e) => {
      if (e.isPrimary && !e.button) strike(i)
    }
    b.onclick = (e) => {
      if (!e.detail) strike(i)
    }
    muteButton(row, 'd' + i, name)

    const mix = document.createElement('div')
    mix.className = 'mixRow'
    mix.id = 'controls' + i
    mix.innerHTML =
      '<select id="hit' + i + '" aria-label="' + name + ' sound"></select>' +
      '<input type="range" id="gain' + i + '" aria-label="' + name + ' level" min="0" max="100">' +
      '<output></output>'
    $('mix').append(mix)
    const listen = button(mix.id, 'Hear ' + name, '<span>' + name + '</span>', 'hearDrum outline')
    mix.prepend(listen)
    listen.onclick = () => preview(i)
    const s = $('hit' + i)
    Object.entries(kits).forEach(([j, n]) => s.add(new Option(typeof n === 'string' ? n : n[i], j)))
    s.onchange = () => {
      edit({ ['hit' + i]: +s.value })
      preview(i)
    }
  })
  for (const [id, part] of [['drums', 'd'], ['chords', 'c'], ['melody', 'n']])
    muteButton($(id).querySelector('.head'), part, id)
  for (const id of ['topRuler', 'hits', 'lane', 'noteRuler', 'roll']) makeView(id)
  document.querySelectorAll('input[type=range]').forEach((b) => {
    if (Object.hasOwn(settings, b.id)) setupRange(b)
  })
  for (const b of $('zoom').children) b.onclick = () => setZoom(+b.dataset.zoom)
  $('follow').onclick = () => setFollow(!follow)
  $('earlier').onclick = () => turnPage(-1)
  $('later').onclick = () => turnPage(1)
  touchy.onchange = render
  // One stop for the Tab key here too.
  $('keyboard').onkeydown = (e) => {
    const to = { ArrowUp: 'previousElementSibling', ArrowDown: 'nextElementSibling' }[e.key],
      next = e.target[to]
    if (!to) return
    e.preventDefault()
    if (!next) return
    e.target.tabIndex = -1
    next.tabIndex = 0
    next.focus()
  }
  window.addEventListener('pointermove', moveGesture)
  window.addEventListener('pointerup', finishGesture)
  window.addEventListener('pointercancel', cancelGesture)
  window.addEventListener('lostpointercapture', (e) => {
    if (gesture?.id === e.pointerId || pan?.id === e.pointerId) cancelGesture()
  })
  window.addEventListener(
    'pointerdown',
    (e) => {
      if (!e.isPrimary) cancelGesture()
    },
    true,
  )
  window.addEventListener('resize', () => {
    cancelGesture()
    syncView(view)
  })
}
// Fingers get squares they can hit. The song strip above stays the overview.
const touchy = matchMedia('(pointer: coarse), (max-width: 760px)')
const span = () => (inKey && !touchy.matches ? 24 : 12)
const muted = new Set()
const speaker = 'M3 9h4l5-4v14l-5-4H3z'
function muteButton(parent, track, name) {
  const b = document.createElement('button')
  b.className = 'mute'
  b.dataset.track = track
  b.setAttribute('aria-label', 'Mute ' + name.toLowerCase())
  b.innerHTML = svg(speaker + 'M16 8q4 4 0 8') + svg(speaker + 'M16 9l5 6m0-6l-5 6')
  // Muting changes what you hear on this page. It is not part of the shared loop.
  b.onclick = () => {
    if (!muted.delete(track)) muted.add(track)
    render()
  }
  parent.append(b)
}
function setZoom(n) {
  zoom = n
  layout = ''
  render()
}
function setFollow(on) {
  follow = on
  $('follow').setAttribute('aria-pressed', on)
  if (on && running) followPlayhead(lastTick)
}
function shiftNotes(by) {
  base = clamp(base + by, 48, 84 - span())
  render()
}
// Move the note window to where new notes were written.
function showNotes(list) {
  const outside = (b) => list.filter((p) => p < b || p > b + span()).length
  // Two octaves start on a C. One octave starts wherever it shows the most, as near the middle as it can.
  const starts = span() > 12 ? [60, 48] : Array.from({ length: 25 }, (_, i) => 60 + (i % 2 ? -1 : 1) * Math.ceil(i / 2))
  for (const b of starts) if (outside(b) < outside(base)) base = b
}
function selectChord(i) {
  choice = i + (seventh ? 7 : 0)
  palette()
  audition()
}
function palette() {
  for (const b of $('palette').children) {
    const code = +b.dataset.degree + (seventh ? 7 : 0),
      name = chord(code).name
    b.textContent = name
    b.setAttribute('aria-pressed', code === choice)
    b.setAttribute('aria-label', 'Hear and use ' + name)
  }
  $('seven').setAttribute('aria-pressed', seventh)
  $('brush').value = 'Places ' + chord(choice).name
}
function makeView(id) {
  const scroll = document.createElement('div'),
    track = document.createElement('div')
  scroll.className = 'scroller'
  scroll.dataset.view = id
  scroll.tabIndex = -1
  scroll.targetX = 0
  track.className = 'sequence'
  scroll.append(track)
  $(id).append(scroll)
  scroll.addEventListener('scroll', () => {
    // Hiding a part resets its scroller. That is not somebody scrolling.
    if (!scroll.clientWidth || Math.abs(scroll.scrollLeft - scroll.targetX) < 1.2) return
    if (running) setFollow(false)
    syncView(scroll.scrollLeft / unit(scroll), scroll)
  })
  scroll.addEventListener(
    'wheel',
    (e) => {
      if (e.shiftKey && !e.deltaX && scroll.scrollWidth > scroll.clientWidth) {
        e.preventDefault()
        if (running) setFollow(false)
        syncView((scroll.scrollLeft + e.deltaY) / unit(scroll))
      }
    },
    { passive: false },
  )
  track.onpointerdown = startGesture
  track.onkeydown = keyEdit
  track.onclick = (e) => {
    const b = e.target.closest('.step')
    if (!e.detail && b) keyEdit({ target: b, key: 'Enter', preventDefault() {} })
  }
  track.oncontextmenu = (e) => e.preventDefault()
  scrollers.push({ scroll, track, id })
}
const unit = (s) => s.firstElementChild.getBoundingClientRect().width / total()
const shownScroller = () => scrollers.find(({ scroll }) => scroll.clientWidth)?.scroll
// How many ticks fit in the visible part of the timeline. A spare pixel makes up for rounding when counting whole steps.
const viewTicks = (spare = 0) => {
  const s = shownScroller()
  return s ? (s.clientWidth + spare) / unit(s) : total()
}
// The furthest the timeline scrolls.
const lastView = () => Math.max(0, total() - viewTicks())
function syncView(tick, except) {
  view = clamp(tick, 0, total() - 1)
  for (const { scroll: s } of scrollers) {
    if (!s.clientWidth) continue
    if (s !== except) s.scrollLeft = view * unit(s)
    s.targetX = s.scrollLeft
  }
  markView()
}
// A page is as many whole beats as fit, or whole steps where not even one beat does.
function pageTicks() {
  const width = viewTicks(1),
    size = width >= 8 ? 8 : quant()
  return Math.max(size, Math.floor(width / size) * size)
}
function turnPage(by) {
  if (running) setFollow(false)
  // The last page can start between two others, so go to the next start on either side.
  const page = pageTicks(),
    at = Math.min(view, lastView()) / page,
    next = by > 0 ? Math.floor(at + 0.01) + 1 : Math.ceil(at - 0.01) - 1
  syncView(clamp(next * page, 0, lastView()))
}
function followPlayhead(t) {
  // A lesson that asks for a tap on the grid needs the grid to stay put. So does a step held by the keyboard.
  if (lessonOnGrid() || document.activeElement?.matches('.step:focus-visible')) return
  if (!follow || t < 0 || gesture || pan) return
  const width = viewTicks()
  if (width >= total() - 0.5) return
  if (t >= view - 0.5 && t < view + width - 0.5) return
  const page = pageTicks()
  syncView(Math.floor(t / page) * page)
}
function ensureVisible(b) {
  const s = b.closest('.scroller'),
    r = b.getBoundingClientRect(),
    a = s.getBoundingClientRect()
  const dx = r.right > a.right ? r.right - a.right : r.left < a.left ? r.left - a.left : 0
  if (dx) syncView((s.scrollLeft + dx) / unit(s))
}
function rowNode(track, row) {
  const r = document.createElement('div')
  r.dataset.row = row
  r.className = 'line'
  r.setAttribute('role', 'group')
  r.setAttribute('aria-label', labelFor(row))
  const cells = []
  for (let t = 0; t < total(); t += quant()) {
    const b = document.createElement('button')
    b.type = 'button'
    b.className = 'step'
    b.dataset.t = t
    b.tabIndex = t || track.querySelector('.line') ? -1 : 0
    b.setAttribute(
      'aria-label',
      labelFor(row) + ', bar ' + (1 + Math.floor(t / BAR)) + ', step ' + (1 + (t % BAR) / quant()),
    )
    b.onfocus = () => {
      if (!gesture) ensureVisible(b)
    }
    if (t % 8 === 0) b.classList.add('beat')
    if (t % BAR === 0) b.classList.add('downbeat')
    if (t % 16 >= 8) b.classList.add('offbeat')
    cells.push(b)
    r.append(b)
  }
  track.append(r)
  rowData.set(row, { r, cells, items: [], sig: '' })
}
function rulerNode(track) {
  const line = document.createElement('div')
  line.className = 'ruler'
  for (let t = 0; t < total(); t += 8) {
    const a = document.createElement('span')
    const bar = 1 + Math.floor(t / BAR)
    a.textContent = t % BAR ? bar + '.' + (1 + (t % BAR) / 8) : bar
    if (!(t % BAR)) a.className = 'strong'
    place(a, t, 8)
    line.append(a)
  }
  track.append(line)
}
function build() {
  cancelGesture()
  const at = view,
    held = document.activeElement?.closest?.('.step:focus-visible')
  const spot = held && [held.parentElement.dataset.row, +held.dataset.t]
  rowData.clear()
  $('keyboard').replaceChildren()
  for (const { id, track } of scrollers) {
    track.replaceChildren()
    track.style.setProperty('--slots', state.grid * state.bars)
    track.style.setProperty('--wide', Math.max(1, state.bars / zoom))
    const band = document.createElement('i')
    band.className = 'band'
    track.append(band)
    if (['topRuler', 'lane', 'noteRuler'].includes(id)) rulerNode(track)
    if (id === 'hits') for (let r = 0; r < 4; r++) rowNode(track, 'd' + r)
    if (id === 'lane') rowNode(track, 'c')
    if (id === 'roll')
      for (const p of noteRows) {
        const n = pitchName(p)
        const k = button('keyboard', 'Play ' + n, n, /[♭♯]/.test(n) ? 'black' : 'white')
        k.tabIndex = p === noteRows[0] ? 0 : -1
        k.dataset.pitch = p
        k.onpointerdown = (e) => {
          if (!e.isPrimary || e.button) return
          k.setPointerCapture(e.pointerId)
          press('pointer', 'n', p)
        }
        k.onclick = (e) => {
          if (!e.detail) hear(p)
        }
        rowNode(track, 'n' + p)
      }
    const needle = document.createElement('i')
    needle.className = 'needle'
    track.append(needle)
  }
  syncView(at < total() ? at : 0)
  mark(lastTick)
  // Whoever was on a step stays on it, or on the nearest one that is left.
  if (!spot) return
  const [row, t] = spot,
    near = (a, b) => Math.abs(a - row.slice(1)) - Math.abs(b - row.slice(1))
  focusStep(row[0] === 'n' ? 'n' + [...noteRows].sort(near)[0] : row, t)
}
function mark(t) {
  lastTick = t
  for (const { track } of scrollers) {
    const needle = track.querySelector('.needle')
    if (!needle) continue
    needle.hidden = t < 0 || t >= total()
    needle.style.left = pct(t)
  }
  markSong(t)
  if (running) followPlayhead(t)
}
function eventText(row, code) {
  return row === 'c' ? chord(code).name : row[0] === 'n' ? labelFor(row) : ''
}
function addBlock(data, item) {
  const { row, start, len, key, code } = item
  const el = document.createElement('span')
  el.className = 'block'
  el.dataset.event = key
  el.textContent = eventText(row, code)
  el.setAttribute('aria-hidden', 'true')
  place(el, start, Math.min(len, total() - start))
  if (start + len <= total()) el.append(document.createElement('i'))
  else el.classList.add('continues')
  data.r.append(el)
}
// In-key view hides the other rows, except those already holding a note.
function chooseRows() {
  const scale = ideas.scaleOf(state),
    used = new Set()
  base = Math.min(base, 84 - span())
  for (const k in state)
    if (k[0] === 'n' && isEvent(k) && state[k] && timeOf(k) < total()) used.add(+laneOf(k).slice(1))
  const top = Math.min(84, base + span())
  noteRows = []
  for (let p = top; p >= base; p--)
    if (!inKey || used.has(p) || scale.includes(p % 12)) noteRows.push(p)
  for (const [id, name, count, limit] of [
    ['octDown', 'Lower notes', [...used].filter((p) => p < base).length, base <= 48],
    ['octUp', 'Higher notes', [...used].filter((p) => p > top).length, top >= 84],
  ]) {
    const b = $(id)
    b.disabled = !ready || limit
    b.classList.toggle('more', count > 0)
    b.setAttribute('aria-label', name + (count ? ', ' + count + ' in use' : ''))
  }
}
function renderEditor() {
  palette()
  chooseRows()
  const shape = [noteRows, state.grid, state.bars, zoom, state.minor].join()
  document.body.dataset.grid = state.grid
  document.body.dataset.muted = [...muted].join(' ')
  if (layout !== shape) {
    layout = shape
    build()
  }
  for (const b of $('zoom').children) b.setAttribute('aria-pressed', +b.dataset.zoom === zoom)
  for (const b of document.querySelectorAll('.mute'))
    b.setAttribute('aria-pressed', muted.has(b.dataset.track))
  $('inKey').setAttribute('aria-checked', inKey)
  const visible = new Map()
  for (const row of rowData.keys()) visible.set(row, [])
  for (const k in state)
    if (isEvent(k) && timeOf(k) < total()) visible.get(laneOf(k))?.push(eventAt(k, state[k]))
  const notes = visible.get('c').sort((a, b) => a.start - b.start)
  const harmony = JSON.stringify([state.key, state.minor, notes])
  const scale = ideas.scaleOf(state)
  for (const k of $('keyboard').children)
    k.classList.toggle('home', +k.dataset.pitch % 12 === state.key)
  const ruler = $('noteRuler').querySelector('.ruler')
  if (ruler.dataset.harmony !== harmony) {
    ruler.dataset.harmony = harmony
    for (const b of ruler.querySelectorAll('b')) b.remove()
    for (const item of notes) {
      const b = document.createElement('b')
      b.textContent = chord(item.code).name
      place(b, item.start, Math.min(item.len, total() - item.start))
      ruler.append(b)
    }
  }
  const tones = Array.from({ length: total() }, () => [])
  for (const n of notes)
    tones.fill(
      chord(n.code).notes.map((x) => x % 12),
      n.start,
      n.start + n.len,
    )
  for (const [row, data] of rowData) {
    const drum = row[0] === 'd',
      p = +row.slice(1)
    const items = visible.get(row),
      sig = JSON.stringify([items, ready, drum ? '' : harmony])
    if (sig === data.sig) continue
    data.sig = sig
    data.items = items
    data.r.querySelectorAll('.block,.subhit').forEach((el) => el.remove())
    if (row[0] === 'n') data.r.classList.toggle('scale', scale.includes(p % 12))
    for (const b of data.cells) {
      const x = +b.dataset.t
      b.disabled = !ready
      b.setAttribute('aria-pressed', 'false')
      b.classList.toggle('tone', row[0] === 'n' && tones[x].includes(p % 12))
      b.removeAttribute('aria-description')
    }
    for (const n of items) {
      const b = data.cells[Math.floor(n.start / quant())]
      if (!drum) addBlock(data, n)
      if (!drum || !(n.start % quant())) {
        b.setAttribute('aria-pressed', 'true')
        if (!drum)
          b.setAttribute('aria-description', eventText(row, n.code) + ' · ' + n.len + '/32')
      } else {
        const dot = document.createElement('span')
        dot.className = 'subhit'
        dot.dataset.event = n.key
        place(dot, n.start, 1)
        data.r.append(dot)
      }
    }
  }
  for (const { track, id } of scrollers) {
    const band = track.querySelector('.band')
    const part = { hits: 'd', lane: 'c', roll: 'n' }[id]
    band.hidden = !pick || (part && !pick.parts.includes(part))
    if (pick) place(band, pick.from * BAR, (pick.to - pick.from) * BAR)
  }
}
function lineAt(row) {
  return rowData.get(row).r
}
function at(row, x) {
  return rowData.get(row).items.find((n) => n.start <= x && n.start + n.len > x)
}
// The space from a tick to the next event in its lane, or to the end of the loop.
function room(row, t) {
  return Math.min(total(), ...rowData.get(row).items.filter((n) => n.start > t).map((n) => n.start)) - t
}
function eventPatch(old, row, x, len, code = 0) {
  if (x < 0 || len < 1 || x + len > MAX || x >= total()) return null
  if (x + len > total() && (!old || old.start + old.len <= total() || x !== old.start)) return null
  const patch = old ? { [old.key]: 0 } : {}
  patch[row + '_' + x] = row === 'c' ? packedChord(code, len) : len
  return patch
}
function remove(n) {
  if (n && edit({ [n.key]: 0 })) did({ d: 'unstep', c: 'chord', n: 'remove' }[n.key[0]])
}
function cancelGesture() {
  if (gesture) {
    const g = gesture
    cancelAnimationFrame(g.frame)
    g.ghost?.remove()
    g.snap?.remove()
    g.source?.classList.remove('moving')
    for (const b of g.painted || []) b.classList.remove('paintOn', 'paintOff')
  }
  gesture = pan = null
}
function ghostAt(g, rect, name) {
  g.ghost = document.createElement('div')
  g.ghost.className = 'ghost'
  g.ghost.dataset.part = g.row[0]
  g.ghost.textContent = name
  g.ghost.style.width = rect.width + 'px'
  g.ghost.style.height = rect.height + 'px'
  g.left = rect.left
  g.top = rect.top
  g.ghost.hidden = true
  g.snap = document.createElement('div')
  g.snap.className = 'snap'
  g.snap.hidden = true
  document.body.append(g.ghost)
}
function paint(g, x) {
  if (g.single) return
  const a = rowData.get(g.row)
  const start = Math.min(g.last, x),
    end = Math.max(g.last, x)
  for (let t = start; t <= end; t += quant()) {
    const key = g.row + '_' + t,
      b = a.cells[Math.floor(t / quant())]
    if (g.painted.has(b)) continue
    g.patch[key] = g.on ? 1 : 0
    b.classList.add(g.on ? 'paintOn' : 'paintOff')
    g.painted.add(b)
  }
  g.last = x
}
function startGesture(e) {
  if (!ready || gesture || pan || !e.isPrimary || e.button || slider) return
  const capture = e.currentTarget,
    button = e.target.closest('.degree'),
    line = e.target.closest('.line')
  if (e.target.closest('.ruler')) {
    const s = capture.parentElement
    pan = { s, id: e.pointerId, x: e.clientX, left: s.scrollLeft }
    capture.setPointerCapture(e.pointerId)
    return
  }
  if (!button && !line) return
  if (button) selectChord(+button.dataset.degree)
  const row = button ? 'c' : line.dataset.row,
    r = lineAt(row),
    scroll = r.parentElement.parentElement
  const w = unit(scroll),
    x = button
      ? 0
      : clamp(Math.floor((e.clientX - r.getBoundingClientRect().left) / w), 0, total() - 1)
  const item = e.target.closest('[data-event]')
  const drum = row.startsWith('d')
  const old = item
    ? eventAt(item.dataset.event, state[item.dataset.event])
    : button
      ? null
      : at(row, drum ? Math.floor(x / quant()) * quant() : x)
  const start = old?.start ?? Math.floor(x / quant()) * quant()
  const resize = !!item && e.target.tagName === 'I'
  const g = (gesture = {
    id: e.pointerId,
    ox: e.clientX,
    oy: e.clientY,
    x: e.clientX,
    y: e.clientY,
    w,
    row,
    old,
    start,
    scroll,
    drum,
    button,
    resize,
    source: item,
    scrollX: scroll.scrollLeft,
    sourceY: r.getBoundingClientRect().top,
    code: old?.code || choice,
    moved: false,
    conflict: (next) =>
      next.bars !== state.bars ||
      next.grid !== state.grid ||
      (old && next[old.key] !== state[old.key]) ||
      (row === 'c' && (next.key !== state.key || next.minor !== state.minor)),
  })
  capture.setPointerCapture(e.pointerId)
  if (drum) {
    g.patch = {}
    g.painted = new Set()
    g.last = start
    g.on = !old
    if (item) {
      g.single = true
      g.patch[old.key] = 0
      item.classList.add('moving')
    } else paint(g, start)
    if (g.on && !running) preview(+row[1])
  } else {
    const rect = (button || item || e.target.closest('.step')).getBoundingClientRect()
    ghostAt(g, rect, eventText(row, g.code))
    if (!button && !old && !running) {
      if (row === 'c') audition()
      else hear(+row.slice(1))
    }
    if (!button) updateGesture(g)
  }
}
function targetFor(g) {
  const { w, old, row, scroll } = g,
    rect = scroll.getBoundingClientRect()
  const r = lineAt(row),
    a = r.getBoundingClientRect(),
    q = quant()
  const x = g.x,
    y = g.y
  if (x < rect.left || x > rect.right) return null
  if (g.drum) {
    if (y < a.top - 6 || y > a.bottom + 6) return null
    return { x: clamp(Math.floor((x - a.left) / (q * w)) * q, 0, total() - q) }
  }
  const isChord = row === 'c',
    first = isChord ? r : lineAt('n' + noteRows[0]),
    last = isChord ? r : lineAt('n' + noteRows.at(-1))
  if (y < first.getBoundingClientRect().top - 4 || y > last.getBoundingClientRect().bottom + 4)
    return null
  let dest = row,
    t = g.start,
    len = old?.len ?? q,
    replace = old
  const shift = Math.round((x - g.ox + scroll.scrollLeft - g.scrollX) / (q * w)) * q
  if (g.button) {
    t = clamp(Math.floor((x - a.left) / (q * w)) * q, 0, total() - q)
    replace = at(row, t)
    if (replace) {
      if (replace.start !== t) return null
      len = replace.len
    } else len = Math.min(newLength.c, room(row, t))
  } else if (!old && !g.moved) len = Math.min(newLength[row[0]], room(row, t))
  // A swipe to the left is no note. Lengths are drawn to the right.
  else if (!old && shift < 0) return null
  else if (!old || g.resize) {
    if (old && old.start + old.len > total()) return null
    len = clamp(len + shift, Math.min(len, q), total() - t)
  } else {
    t = clamp(t + shift, 0, Math.max(0, total() - len))
    if (!isChord) {
      const down = Math.round((y - g.oy + g.sourceY - a.top) / a.height)
      const index = noteRows.indexOf(+row.slice(1)) + down
      dest = 'n' + noteRows[clamp(index, 0, noteRows.length - 1)]
    }
  }
  const patch = eventPatch(replace, dest, t, len, g.code)
  const occupied = rowData
    .get(dest)
    .items.some((n) => n.key !== replace?.key && t < n.start + n.len && t + len > n.start)
  return { row: dest, x: t, len, patch: occupied ? null : patch }
}
function updateGesture(g) {
  const target = (g.target = targetFor(g))
  if (g.drum) {
    if (target) paint(g, target.x)
    return
  }
  const { ghost, snap } = g
  ghost.hidden = !g.moved || (!target && !g.old && !g.button)
  let dx = g.x - g.ox,
    dy = g.y - g.oy
  if (!g.button && (g.resize || !g.old)) {
    ghost.style.width =
      Math.max(4, (g.old?.len || quant()) * g.w + dx + g.scroll.scrollLeft - g.scrollX) + 'px'
    dx = g.scrollX - g.scroll.scrollLeft
    dy = 0
  }
  ghost.style.transform = 'translate3d(' + (g.left + dx) + 'px,' + (g.top + dy) + 'px,0)'
  g.source?.classList.toggle('moving', g.moved)
  snap.hidden = !target || (!g.moved && !!g.old)
  if (!target) return
  const { row, x, len, patch } = target
  if (snap.parentElement !== lineAt(row)) lineAt(row).append(snap)
  snap.classList.toggle('invalid', !patch)
  place(snap, x, Math.min(len, total() - x))
  const name = eventText(row, g.code)
  snap.textContent = patch ? (g.moved ? '' : name) : 'Busy'
  ghost.textContent = name
  if (row[0] === 'n' && g.lastPitch !== row && row !== g.row && patch && !running)
    hear(+row.slice(1))
  g.lastPitch = row
}
function autoScroll(g) {
  if (g !== gesture || !g.moved) return
  const s = g.scroll,
    r = s.getBoundingClientRect(),
    dx = g.x > r.right - 24 ? 8 : g.x < r.left + 24 ? -8 : 0
  if (dx && g.target) {
    const pos = clamp(s.scrollLeft + dx, 0, s.scrollWidth - s.clientWidth)
    if (pos !== s.scrollLeft) {
      syncView(pos / g.w)
      updateGesture(g)
    }
  }
  g.frame = requestAnimationFrame(() => autoScroll(g))
}
function moveGesture(e) {
  if (pan && pan.id === e.pointerId) {
    const s = pan.s
    if (running && Math.abs(pan.x - e.clientX) > 4) setFollow(false)
    syncView(clamp(pan.left + pan.x - e.clientX, 0, s.scrollWidth - s.clientWidth) / unit(s))
    return
  }
  const g = gesture
  if (!g || g.id !== e.pointerId) return
  g.x = e.clientX
  g.y = e.clientY
  if (!g.moved) {
    if (Math.hypot(g.x - g.ox, g.y - g.oy) < 5) return
    g.moved = true
    g.frame = requestAnimationFrame(() => autoScroll(g))
  }
  updateGesture(g)
}
function finishGesture(e) {
  if (pan && pan.id === e.pointerId) {
    pan = null
    return
  }
  const g = gesture
  if (!g || e.pointerId !== g.id) return
  moveGesture(e)
  const dest = targetFor(g)
  cancelGesture()
  if (!dest) return
  if (g.drum) {
    if ((!g.single || !g.moved) && edit(g.patch)) did(g.on ? 'step' : 'unstep')
    return
  }
  if (!g.moved) {
    if (g.button) return
    if (g.old) return remove(g.old)
  }
  if (!dest.patch) return notice('Occupied · Choose a free step')
  const done = edit(dest.patch)
  if (done) did(dest.row === 'c' ? 'chord' : g.old && !g.resize ? 'move' : 'note')
  if (done && g.moved && !g.button && (g.resize || !g.old)) newLength[g.row[0]] = dest.len
  if (done && g.old && !running) {
    if (dest.row === 'c')
      sound((t) => {
        listen?.(t)
        listen = voice(g.code, t)
        listen(t + 0.65)
      })
    else hear(+dest.row.slice(1))
  }
}
function focusStep(row, t) {
  const a = rowData.get(row)
  if (!a) return
  const b = a.cells[Math.floor(clamp(t, 0, total() - 1) / quant())]
  for (const other of a.r.parentElement.querySelectorAll('.step[tabindex="0"]')) other.tabIndex = -1
  b.tabIndex = 0
  b.focus({ preventScroll: true })
  ensureVisible(b)
}
function keyEdit(e) {
  const b = e.target.closest('.step')
  if (!b || !ready || gesture || e.ctrlKey || e.metaKey) return
  const row = b.parentElement.dataset.row,
    x = +b.dataset.t,
    old = at(row, x),
    q = quant()
  const drum = row[0] === 'd',
    vertical = e.key === 'ArrowUp' ? 1 : e.key === 'ArrowDown' ? -1 : 0
  const dx = (e.key === 'ArrowLeft' ? -1 : e.key === 'ArrowRight' ? 1 : 0) * q
  if (['Enter', ' ', 'Delete', 'Backspace'].includes(e.key)) {
    e.preventDefault()
    if (e.repeat) return
    if (old) return remove(old)
    if (!['Enter', ' '].includes(e.key)) return
    if (drum) {
      if (edit({ [row + '_' + x]: 1 })) did('step')
      if (!running) preview(+row[1])
    } else {
      const len = Math.min(newLength[row[0]], room(row, x))
      if (!edit(eventPatch(null, row, x, len, choice))) return
      if (!running) row === 'c' ? audition() : hear(+row.slice(1))
      did(row === 'c' ? 'chord' : 'note')
    }
    return
  }
  if (!(dx || vertical) && !['Home', 'End'].includes(e.key)) return
  e.preventDefault()
  const dest =
    row === 'c'
      ? row
      : drum
        ? 'd' + clamp(+row[1] - vertical, 0, 3)
        : 'n' + noteRows[clamp(noteRows.indexOf(+row.slice(1)) - vertical, 0, noteRows.length - 1)]
  if (e.shiftKey && old && dx && !drum) {
    const len = clamp(old.len + dx, Math.min(old.len, q), total() - old.start)
    if (old.start + old.len <= total() && edit(eventPatch(old, row, old.start, len, old.code)))
      newLength[row[0]] = len
    focusStep(row, old.start)
    return
  }
  if (e.altKey && old) {
    const t = old.start + dx
    if (drum && at(dest, t)) return
    const patch = eventPatch(old, dest, t, old.len, old.code)
    if (patch && edit(patch)) {
      focusStep(dest, t)
      if (row[0] === 'n') did('move')
      if (row[0] === 'n' && !running) hear(+dest.slice(1))
    }
    return
  }
  focusStep(dest, e.key === 'Home' ? 0 : e.key === 'End' ? total() - 1 : x + dx)
}
