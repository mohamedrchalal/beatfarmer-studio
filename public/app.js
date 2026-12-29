const $ = (id) => document.getElementById(id)
const svg = (d) => '<svg aria-hidden="true" viewBox="0 0 24 24"><path d="' + d + '"/></svg>'
const drums = ['Kick', 'Snare', 'Hi-hat', 'Crash']
const icons = [
  'M12 3a9 9 0 1 0 .01 0M12 6a6 6 0 1 0 .01 0M5 18l-2 4m16-4 2 4',
  'M3 9q9 5 18 0v8q-9 6-18 0ZM3 9q9-5 18 0M7 11v8m10-8v8M6 2l8 7M20 2l-9 7',
  'M12 2v20M2 10q10-7 20 0ZM2 14q10 5 20 0Z',
  'M12 9v13M3 6q7 6 18 8Q16 5 3 6ZM14 7l1-4',
]
function button(parent, name, html, cls) {
  const b = document.createElement('button')
  b.className = cls
  b.innerHTML = html
  b.setAttribute('aria-label', name)
  $(parent).append(b)
  return b
}
let taps = []
const histories = [[], []],
  pending = []
let solo = false,
  ready = false,
  local = { ...initial },
  shared = { ...initial },
  state = shared,
  stamps = {},
  localStamps = {},
  rev = -1,
  online = false
let busy = false,
  timer,
  message,
  slider
const stack = () => histories[+solo]
const stamp = (k) => (solo ? localStamps : stamps)[k] || ''
function notice(text) {
  clearTimeout(message)
  $('notice').textContent = text
  $('notice').hidden = false
  message = setTimeout(() => ($('notice').hidden = true), 2900)
}
function status() {
  $('status').textContent = solo
    ? 'Only you'
    : !online
      ? pending.length
        ? 'Edits queued'
        : 'Connecting…'
      : pending.length
        ? 'Saving…'
        : 'Connected'
}
function edit(data, undo = false) {
  if (!ready) return false
  const patch = {},
    before = {},
    expect = {},
    id = crypto.randomUUID()
  for (const [k, v] of Object.entries(data))
    if ((state[k] ?? 0) !== v) {
      before[k] = state[k] ?? 0
      patch[k] = v
      expect[k] = stamp(k)
    }
  if (!Object.keys(patch).length) return false
  const next = merged(state, patch)
  if (!next) {
    notice('Occupied · Choose a free step')
    return false
  }
  if (!undo) {
    const h = stack()
    h.push({ patch, before, expect, after: { ...expect } })
    if (h.length > 100) h.shift()
  }
  for (const k in patch) {
    ;(solo ? localStamps : stamps)[k] = id
    if (!undo) stack().at(-1).after[k] = id
  }
  if (solo) local = next
  else {
    shared = next
    pending.push({ patch, expect, id, appVersion })
    if (!busy) {
      clearTimeout(timer)
      timer = setTimeout(sync, 12)
    }
  }
  state = next
  render()
  status()
  return id
}
function undo() {
  cancelWaveDrag()
  cancelGesture()
  const h = stack(),
    item = h.pop()
  if (!item) return
  if (Object.keys(item.patch).every((k) => item.after[k] === stamp(k))) {
    const id = edit(item.before, true)
    if (id)
      for (const prior of h)
        for (const k in item.patch) {
          if (prior.after[k] === item.expect[k]) prior.after[k] = id
        }
  } else notice('Changed by another player · Undo skipped')
  $('undo').disabled = !h.length
}
async function sync() {
  if (busy || (solo && !pending.length)) return
  clearTimeout(timer)
  busy = true
  const op = pending[0]
  try {
    const r = await fetch('/session', {
      signal: AbortSignal.timeout(3500),
      cache: 'no-store',
      ...(op
        ? {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(op),
          }
        : {}),
    })
    if (!r.ok && r.status !== 409) throw Error()
    const data = await r.json()
    if (data.version !== appVersion) {
      ready = false
      stop()
      $('status').textContent = 'App changed · Reload'
      return
    }
    if (op) pending.shift()
    online = true
    if (op || data.rev !== rev || !ready) {
      let next = data.state
      stamps = data.stamps
      rev = data.rev
      for (const p of pending) {
        next = merged(next, p.patch) || next
        for (const k in p.patch) stamps[k] = p.id
      }
      shared = next
      if (!solo) {
        if (gesture && gesture.conflict(next)) cancelGesture()
        if (slider && stamp(slider.id) !== slider.start) cancelSlider()
        ready = true
        state = next
        render()
        if (!r.ok) notice('Edit conflicted · Kept shared changes')
      }
    }
  } catch (e) {
    online = false
  }
  busy = false
  status()
  if (!solo || pending.length)
    timer = setTimeout(sync, !online ? 900 : pending.length ? 8 : document.hidden ? 1400 : 320)
}
function mode(next) {
  if (next === solo) return
  cancelGesture()
  cancelSlider()
  cancelWaveDrag()
  stop()
  personal = false
  solo = next
  ready = solo || rev >= 0
  state = solo ? local : shared
  $('privacy').textContent = solo ? 'Solo resets on reload' : 'Shared on this PC'
  $('share').disabled = solo
  render()
  status()
  if (!solo) sync()
}
function displayRange(k, val) {
  const input = $(k),
    out = input.nextElementSibling
  input.value = val
  input.style.setProperty('--v', ((input.value - input.min) / (input.max - input.min)) * 100 + '%')
  out.value = val + '%'
}
function cancelSlider() {
  if (!slider) return
  slider = null
  render()
}
function setupRange(b) {
  const id = b.id
  b.onpointerdown = (e) => {
    if (ready && e.isPrimary && !e.button) slider = { id, start: stamp(id), pointer: e.pointerId }
  }
  b.oninput = () => {
    if (slider?.id === id) {
      slider.value = +b.value
      displayRange(id, slider.value)
      const saved = state
      state = { ...state, [id]: slider.value }
      tune()
      state = saved
    } else edit({ [id]: +b.value })
  }
  b.onpointerup = (e) => {
    if (slider?.pointer !== e.pointerId) return
    const v = slider.value
    slider = null
    if (v !== undefined) edit({ [id]: v })
    render()
  }
  b.onpointercancel = cancelSlider
}
function render() {
  $('jam').setAttribute('aria-pressed', !solo)
  $('solo').setAttribute('aria-pressed', solo)
  for (const b of document.querySelectorAll('main input,main select,main button:not(.step)'))
    b.disabled = !ready
  for (const k in settings) {
    const input = $(k)
    if (k === slider?.id || (document.activeElement === input && input.type === 'number')) continue
    if (input.type === 'range') displayRange(k, state[k])
    else input.value = state[k]
  }
  $('kit').value = [1, 2, 3].every((i) => state['hit' + i] === state.hit0) ? state.hit0 : -1
  $('quick').options[0].text = $('unit').textContent = state.bars === 1 ? 'bar' : 'bars'
  for (const b of $('presets').children)
    b.setAttribute('aria-pressed', state.bars === +b.textContent)
  $('undo').disabled = !ready || !stack().length
  $('private').hidden = !solo
  $('device').setAttribute('aria-pressed', personal)
  $('device').textContent = personal ? 'Local on' : 'Local sample'
  $('instrument').disabled = !ready
  Array.from($('key').options).forEach((o, i) => (o.text = (state.minor ? minorKeys : keys)[i]))
  const scale = (state.minor ? minorKeys : keys)[state.key] + (state.minor ? ' minor' : ' major')
  $('legend').textContent = scale
  renderEditor()
  renderWavetable()
  $('play').innerHTML = running ? svg('M5 5H19V19H5Z') + 'Stop' : svg('M6 3L21 12L6 21Z') + 'Play'
  const hits = activeHits()
  $('clear').disabled = !ready || !hits.length
  $('guide').textContent =
    running &&
    !Object.keys(state).some((k) => isEvent(k) && timeOf(k) < state.bars * BAR)
      ? 'Looping empty · Tap a pad to add a hit'
      : 'Tap a pad or drag to paint'
  tune()
}
function activeHits() {
  return Object.keys(state).filter((k) => /^d\d_/.test(k) && timeOf(k) < state.bars * BAR)
}
function tempo(n) {
  edit({ bpm: Math.min(240, Math.max(40, Math.round(n) || state.bpm)) })
  $('bpm').value = state.bpm
}
function initControls() {
  $('seven').title = 'Switch between triads and sevenths'
  $('tap').title = 'Tap a quarter-note pulse'

  $('up').onclick = () => tempo(state.bpm + 1)
  $('down').onclick = () => tempo(state.bpm - 1)
  $('bpm').onchange = (e) => tempo(+e.target.value)
  $('bpm').onkeydown = (e) => {
    if (e.key === 'Enter') e.target.blur()
  }
  $('tap').onclick = () => {
    const now = performance.now()
    if (now - taps.at(-1) > 1600) taps = []
    taps.push(now)
    taps = taps.slice(-6)
    if (taps.length > 1) tempo((60000 * (taps.length - 1)) / (now - taps[0]))
    $('tap').textContent = taps.length === 1 ? 'Again' : 'Tap'
  }
  keys.forEach((n, i) => $('key').add(new Option(n, i)))
  for (const id of ['instrument', 'lead']) {
    Object.entries(pitched).forEach(([i, n]) => $(id).add(new Option(n, i)))
    const listen = $('hear-' + id)
    listen.innerHTML = svg('M3 9h4l5-4v14l-5-4H3zM16 8q4 4 0 8m3-11q7 7 0 14')
    listen.onclick = () => (id === 'instrument' ? audition() : hear(base + state.key))
    $(id).onchange = () => {
      if (id === 'instrument') personal = false
      edit({ [id]: +$(id).value })
      listen.click()
    }
  }
  $('kit').onchange = () => {
    const kind = +$('kit').value
    edit(Object.fromEntries(drums.map((_, i) => ['hit' + i, kind])))
    sound((t) => drums.forEach((_, i) => hit(i, t + i * 0.15)))
  }
  for (const id of ['key', 'minor', 'grid']) $(id).onchange = () => edit({ [id]: +$(id).value })
  $('bars').onchange = (e) => {
    edit({ bars: clamp(Math.round(+e.target.value) || state.bars, 1, 32) })
    e.target.value = state.bars
  }
  $('bars').onkeydown = $('bpm').onkeydown
  for (const n of [1, 2, 4, 8])
    button('presets', n + ' bar' + (n > 1 ? 's' : ''), n, 'preset').onclick = () =>
      edit({ bars: n })
  $('quick').onchange = (e) => {
    if (+e.target.value) edit({ bars: +e.target.value })
    e.target.value = ''
  }
  $('play').onclick = play
  $('solo').onclick = () => mode(true)
  $('jam').onclick = () => mode(false)
  $('share').onclick = async () => {
    try {
      await navigator.clipboard.writeText(location.href)
      notice('Local link copied')
    } catch {
      prompt('Copy link for this PC', location.href)
    }
  }
  $('help').onclick = () => {
    $('shortcuts').hidden = !$('shortcuts').hidden
    $('help').setAttribute('aria-expanded', !$('shortcuts').hidden)
  }
  const undoButton = $('undo')
  let undoTouch
  undoButton.onpointerdown = (e) => {
    if (e.pointerType === 'touch' && e.isPrimary)
      undoTouch = { id: e.pointerId, x: e.clientX, y: e.clientY }
  }
  undoButton.onpointercancel = () => (undoTouch = null)
  undoButton.onpointerup = (e) => {
    const t = undoTouch
    undoTouch = null
    if (t?.id === e.pointerId && Math.hypot(e.clientX - t.x, e.clientY - t.y) < 10) undo()
  }
  undoButton.onclick = (e) => {
    if (!e.detail || (e.pointerType !== 'touch' && !e.sourceCapabilities?.firesTouchEvents)) undo()
  }
  $('clear').onclick = () => {
    if (!solo && !confirm('Clear drums in the current loop for everyone on this PC?')) return
    edit(Object.fromEntries(activeHits().map((k) => [k, 0])))
  }
  setupLocal()
  document.onkeydown = (e) => {
    if (e.key === 'Escape') {
      cancelWaveDrag()
      cancelGesture()
      cancelSlider()
      return
    }
    if (e.defaultPrevented || e.target.type === 'number' || e.target.tagName === 'SELECT' || !ready)
      return
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
      e.preventDefault()
      if (!e.repeat) undo()
      return
    }
    if (e.metaKey || e.ctrlKey || e.altKey || e.repeat) return
    if (
      e.code === 'Space' &&
      (e.target.tagName !== 'BUTTON' || !e.target.matches(':focus-visible'))
    ) {
      e.preventDefault()
      $('play').click()
    }
    const r = ['KeyA', 'KeyS', 'KeyD', 'KeyF'].indexOf(e.code)
    if (r >= 0) preview(r)
  }
  window.addEventListener('blur', () => {
    cancelGesture()
    cancelSlider()
    cancelWaveDrag()
  })
  window.addEventListener('beforeunload', (e) => {
    if (pending.length) {
      e.preventDefault()
      e.returnValue = true
    }
  })
}
boot()
