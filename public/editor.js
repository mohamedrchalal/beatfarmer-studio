const clamp = (v, a, b) => Math.max(a, Math.min(b, v))
const pitchName = (p) => keys[p % 12] + (Math.floor(p / 12) - 1)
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
  pan
function initEditor() {
  for (let i = 1; i <= 7; i++) {
    const b = button('palette', 'Chord', '', 'degree')
    b.dataset.degree = i
    b.onclick = (e) => {
      if (!e.detail) selectChord(i)
    }
    b.onpointerdown = startGesture
  }
  $('seven').onclick = () => {
    seventh = !seventh
    selectChord(((choice - 1) % 7) + 1)
  }
  $('oct').onchange = (e) => {
    base = +e.target.value
    renderEditor()
  }
  drums.forEach((name, i) => {
    const id = 'controls' + i,
      r = document.createElement('div')
    r.className = 'track'
    r.id = 'track' + i
    r.innerHTML =
      '<div class="strip" id="' +
      id +
      '"><select id="hit' +
      i +
      '" aria-label="' +
      name +
      ' sound"></select><label><input type="range" id="gain' +
      i +
      '" aria-label="' +
      name +
      ' level" min="0" max="100"><output></output></label></div>'
    $('drumRack').append(r)
    const b = button(id, 'Audition ' + name, svg(icons[i]) + name, 'drum')
    $(id).prepend(b)
    b.onclick = () => preview(i)
    const s = $('hit' + i)
    Object.entries(kits).forEach(([j, n]) => s.add(new Option(typeof n === 'string' ? n : n[i], j)))
    s.onchange = () => {
      edit({ ['hit' + i]: +s.value })
      preview(i)
    }
    makeView(r.id, i === 0)
  })
  makeView('lane', true)
  makeView('roll', true)
  document.querySelectorAll('input[type=range]').forEach(setupRange)
  for (const tip of document.querySelectorAll('.tip')) {
    const nav = document.createElement('select')
    nav.className = 'jump'
    nav.setAttribute('aria-label', 'Jump to bar in ' + tip.closest('article').id)
    nav.onchange = () => syncView(+nav.value * BAR)
    tip.prepend(nav)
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
  if (['#melody', '#chords', '#oscillator', '#drums'].includes(location.hash))
    requestAnimationFrame(() => $(location.hash.slice(1)).scrollIntoView())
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
    b.setAttribute('aria-label', 'Audition ' + name)
  }
  $('seven').setAttribute('aria-pressed', seventh)
  $('hint').textContent =
    'Drag ' + chord(choice).name + ' to a step or tap a space · Tap a chord to remove'
}
function makeView(id, ruler) {
  const scroll = document.createElement('div'),
    track = document.createElement('div')
  scroll.className = 'scroller'
  scroll.dataset.view = id
  scroll.tabIndex = -1
  track.className = 'sequence'
  scroll.append(track)
  $(id).append(scroll)
  scroll.addEventListener('scroll', () => {
    if (Math.abs(scroll.scrollLeft - scroll.targetX) < 1.2) return
    syncView(scroll.scrollLeft / unit(scroll), scroll)
  })
  scroll.addEventListener(
    'wheel',
    (e) => {
      if (e.shiftKey && !e.deltaX && scroll.scrollWidth > scroll.clientWidth) {
        e.preventDefault()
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
  scrollers.push({ scroll, track, ruler, id })
}
const unit = (s) => s.firstElementChild.getBoundingClientRect().width / total()
function syncView(tick, except) {
  view = clamp(tick, 0, total() - 1)
  for (const menu of document.querySelectorAll('.jump'))
    menu.value = Math.floor((view + 0.01) / BAR)
  for (const { scroll: s } of scrollers) {
    if (s !== except) s.scrollLeft = view * unit(s)
    s.targetX = s.scrollLeft
  }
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
    b.tabIndex = t ? -1 : 0
    b.setAttribute(
      'aria-label',
      labelFor(row) + ', bar ' + (1 + Math.floor(t / BAR)) + ', step ' + (1 + (t % BAR) / quant()),
    )
    b.onfocus = () => {
      if (!gesture) ensureVisible(b)
    }
    if (t % 8 === 0) b.classList.add('beat')
    if (t % BAR === 0) b.classList.add('downbeat')
    cells.push(b)
    r.append(b)
  }
  track.append(r)
  rowData.set(row, { r, cells, items: [], sig: '' })
}
function build() {
  cancelGesture()
  rowData.clear()
  for (const menu of document.querySelectorAll('.jump')) {
    menu.hidden = state.bars === 1
    menu.replaceChildren()
    for (let i = 0; i < state.bars; i++) menu.add(new Option('Bar ' + (i + 1), i))
  }
  $('keyboard').replaceChildren()
  for (const { id, track, ruler } of scrollers) {
    track.replaceChildren()
    track.style.setProperty('--slots', state.grid * state.bars)
    track.style.setProperty('--bars', state.bars)
    if (ruler) {
      const line = document.createElement('div')
      line.className = 'ruler'
      line.title = 'Drag to scroll in time'
      for (let t = 0; t < total(); t += quant()) {
        const a = document.createElement('span')
        a.textContent =
          (t % BAR === 0 ? 1 + Math.floor(t / BAR) + '.' : '') + (1 + (t % BAR) / quant())
        if (!(t % 8)) a.className = 'strong'
        line.append(a)
      }
      track.append(line)
    }
    if (id === 'roll') {
      for (let p = base + 12; p >= base; p--) {
        const n = pitchName(p),
          k = button(
            'keyboard',
            'Play ' + n,
            n,
            n.includes('♭') || n.includes('♯') ? 'black' : 'white',
          )
        k.onclick = () => hear(p)
        rowNode(track, 'n' + p)
      }
    } else rowNode(track, id === 'lane' ? 'c' : 'd' + id.at(-1))
    const needle = document.createElement('i')
    needle.className = 'needle'
    track.append(needle)
  }
  if (view >= total()) view = 0
  syncView(view)
  mark(lastTick)
}
function mark(t) {
  lastTick = t
  for (const { track } of scrollers) {
    const needle = track.querySelector('.needle')
    if (!needle) continue
    needle.hidden = t < 0 || t >= total()
    needle.style.left = pct(t)
  }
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
  el.title =
    el.textContent + ' · ' + len + '/32' + (start + len > total() ? ' (continues beyond loop)' : '')
  el.setAttribute('aria-hidden', 'true')
  place(el, start, Math.min(len, total() - start))
  if (start + len <= total()) el.append(document.createElement('i'))
  else el.classList.add('continues')
  data.r.append(el)
}
function renderEditor() {
  palette()
  const shape = [base, state.grid, state.bars].join()
  document.body.dataset.grid = state.grid
  if (layout !== shape) {
    layout = shape
    build()
  }
  const visible = new Map()
  for (const row of rowData.keys()) visible.set(row, [])
  for (const k in state)
    if (isEvent(k) && timeOf(k) < total()) visible.get(laneOf(k))?.push(eventAt(k, state[k]))
  const notes = visible.get('c').sort((a, b) => a.start - b.start)
  const harmony = JSON.stringify([state.key, state.minor, notes])
  const scale = (state.minor ? [0, 2, 3, 5, 7, 8, 10] : [0, 2, 4, 5, 7, 9, 11]).map(
    (i) => (i + state.key) % 12,
  )
  $('keyboard').dataset.scale =
    (state.minor ? minorKeys : keys)[state.key] + (state.minor ? 'm' : '')
  const ruler = $('roll').querySelector('.ruler')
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
        dot.title = 'Off grid · 1/32'
        data.r.append(dot)
      }
    }
  }
}
function lineAt(row) {
  return rowData.get(row).r
}
function at(row, x) {
  return rowData.get(row).items.find((n) => n.start <= x && n.start + n.len > x)
}
function eventPatch(old, row, x, len, code = 0) {
  if (x < 0 || len < 1 || x + len > MAX || x >= total()) return null
  if (x + len > total() && (!old || old.start + old.len <= total() || x !== old.start)) return null
  const patch = old ? { [old.key]: 0 } : {}
  patch[row + '_' + x] = row === 'c' ? packedChord(code, len) : len
  return patch
}
function remove(n) {
  if (n) edit({ [n.key]: 0 })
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
    first = isChord ? r : lineAt('n' + (base + 12)),
    last = isChord ? r : lineAt('n' + base)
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
    }
  } else if (!old || g.resize) {
    if (old && old.start + old.len > total()) return null
    len = clamp(len + shift, Math.min(len, q), total() - t)
  } else {
    t = clamp(t + shift, 0, Math.max(0, total() - len))
    if (!isChord) {
      const pitch = clamp(
        +row.slice(1) - Math.round((y - g.oy + g.sourceY - a.top) / a.height),
        base,
        base + 12,
      )
      dest = 'n' + pitch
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
  ghost.hidden = !g.moved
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
    if (!g.single || !g.moved) edit(g.patch)
    return
  }
  if (!g.moved) {
    if (g.button) return
    if (g.old) return remove(g.old)
  }
  if (!dest.patch) return notice('Occupied · Choose a free step')
  if (edit(dest.patch) && g.old && !running) {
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
  for (const other of a.cells) if (other.tabIndex === 0) other.tabIndex = -1
  b.tabIndex = 0
  b.focus({ preventScroll: true })
  ensureVisible(b)
}
function keyEdit(e) {
  const b = e.target.closest('.step')
  if (!b || !ready || gesture) return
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
      edit({ [row + '_' + x]: 1 })
      if (!running) preview(+row[1])
    } else if (edit(eventPatch(null, row, x, q, choice)) && !running)
      row === 'c' ? audition() : hear(+row.slice(1))
    return
  }
  if (!(dx || vertical) && !['Home', 'End'].includes(e.key)) return
  e.preventDefault()
  const dest =
    row === 'c'
      ? row
      : drum
        ? 'd' + clamp(+row[1] - vertical, 0, 3)
        : 'n' + clamp(+row.slice(1) + vertical, base, base + 12)
  if (e.shiftKey && old && dx && !drum) {
    const len = clamp(old.len + dx, Math.min(old.len, q), total() - old.start)
    if (old.start + old.len <= total()) edit(eventPatch(old, row, old.start, len, old.code))
    focusStep(row, old.start)
    return
  }
  if (e.altKey && old) {
    const t = old.start + dx
    if (drum && at(dest, t)) return
    const patch = eventPatch(old, dest, t, old.len, old.code)
    if (patch && edit(patch)) {
      focusStep(dest, t)
      if (row[0] === 'n' && !running) hear(+dest.slice(1))
    }
    return
  }
  focusStep(dest, e.key === 'Home' ? 0 : e.key === 'End' ? total() - 1 : x + dx)
}
