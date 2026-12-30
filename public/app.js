const $ = (id) => document.getElementById(id)
const svg = (d) => '<svg aria-hidden="true" viewBox="0 0 24 24"><path d="' + d + '"/></svg>'
const drums = ['Kick', 'Snare', 'Hi-hat', 'Crash']
const icons = [
  'M12 3a9 9 0 1 0 .01 0M12 6a6 6 0 1 0 .01 0M5 18l-2 4m16-4 2 4',
  'M3 9q9 5 18 0v8q-9 6-18 0ZM3 9q9-5 18 0M7 11v8m10-8v8M6 2l8 7M20 2l-9 7',
  'M12 2v20M2 10q10-7 20 0ZM2 14q10 5 20 0Z',
  'M12 9v13M3 6q7 6 18 8Q16 5 3 6ZM14 7l1-4',
]
const symbols = {
  link: 'M9 15l6-6M10 7l2-2a4 4 0 0 1 6 6l-2 2M14 17l-2 2a4 4 0 0 1-6-6l2-2',
  learn: 'M3 6q5-1 9 2 4-3 9-2v12q-5-1-9 2-4-3-9-2zM12 8v12',
  ask: 'M9 9a3 3 0 1 1 4 3q-1 .6-1 2M12 17.6v.1M12 3a9 9 0 1 0 .01 0',
  undo: 'M8 5L4 9l4 4M4 9h10a5 5 0 0 1 0 10h-3',
  redo: 'M16 5l4 4-4 4M20 9H10a5 5 0 0 0 0 10h3',
  record: 'M12 6a6 6 0 1 0 .01 0',
  minus: 'M6 12h12',
  plus: 'M12 6v12M6 12h12',
  duplicate: 'M4 6h7v12H4zM13 6h7v12h-7zM16.5 9.5v5M14.5 12h4',
  repeat: 'M4 8h5v8H4zM11 12h9M17 9l3 3-3 3',
  vary: 'M4 7h3q3 0 5 5t5 5h3M4 17h3q2 0 3.5-2M13.5 9q1.5-2 3.5-2h3M18 5l2 2-2 2M18 15l2 2-2 2',
  loop: 'M7 7h10a3 3 0 0 1 3 3v2M17 17H7a3 3 0 0 1-3-3v-2M10 4L7 7l3 3M14 14l3 3-3 3',
  copy: 'M9 9h10v11H9zM15 9V4H5v11h4',
  paste: 'M8 5H5v15h14V5h-3M9 3h6v4H9zM12 10v6M9.5 13.5L12 16l2.5-2.5',
  x: 'M7 7l10 10M17 7L7 17',
  trash: 'M5 7h14M10 7V4h4v3M7 7l1 13h8l1-13',
  spark: 'M12 3l2 7 7 2-7 2-2 7-2-7-7-2 7-2z',
  drums: 'M4 9q8 4.5 16 0v7q-8 4.5-16 0zM4 9q8-4.5 16 0M7 4l5 5M17 4l-5 5',
  chords: 'M5 17h14M5 12h14M5 7h14',
  note: 'M9 18V6l10-2v11M9 18a2.5 2.5 0 1 1-2.5-2.5M19 15a2.5 2.5 0 1 1-2.5-2.5',
  wave: 'M3 12q2.2-9 4.5 0t4.5 0 4.5 0 4.5 0',
  follow: 'M12 4v16M4 12h5M6 9l3 3-3 3M15 12h5',
  down: 'M6 10l6 6 6-6',
  up: 'M6 14l6-6 6 6',
  fill: 'M4 17h2M8 17h2M12 17h1M14 14h1M16 11h1M18 8h1M20 5h.5',
  sound: 'M3 9h4l5-4v14l-5-4H3zM16 8q4 4 0 8m3-11q7 7 0 14',
  upload: 'M12 16V5M8 9l4-4 4 4M5 19h14',
}
function drawIcons() {
  for (const b of document.querySelectorAll('[data-icon]')) {
    const text = b.textContent.trim()
    b.innerHTML = svg(symbols[b.dataset.icon]) + (text ? '<span>' + text + '</span>' : '')
  }
}
function setLabel(id, text) {
  const el = $(id).querySelector('span') || $(id)
  if (el.textContent !== text) el.textContent = text
}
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
  futures = [[], []],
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
// On the public site every visitor gets a jam of their own, and its link lets others in.
const jam = hosted ? openJam() : ''
function openJam() {
  const good = (id) => /^[a-z0-9]{16}$/.test(id || '')
  let id = new URLSearchParams(location.search).get('jam')
  if (!good(id)) {
    try {
      id = localStorage.getItem('beatfarmer.jam')
    } catch {}
    if (!good(id)) id = Array.from(crypto.getRandomValues(new Uint8Array(16)), (n) => (n % 36).toString(36)).join('')
    try {
      localStorage.setItem('beatfarmer.jam', id)
    } catch {}
    history.replaceState(null, '', '/?jam=' + id + location.hash)
  }
  return id
}
let active = 0
// Ask often while the jam is moving and less once it is quiet.
function pause() {
  if (!online) return 900
  if (pending.length) return 8
  if (!hosted) return document.hidden ? 1400 : 320
  const quiet = performance.now() - active
  return document.hidden || quiet > 600000 ? 5000 : quiet > 60000 ? 1500 : 500
}
const stack = () => histories[+solo],
  future = () => futures[+solo]
const stamp = (k) => (solo ? localStamps : stamps)[k] || ''
// Changes happen at once. The message offers to take them back instead of asking first.
function notice(text, undoable = false) {
  clearTimeout(message)
  // A lesson says what comes next itself, and Undo is always in the bar above.
  if (undoable && lesson) return void ($('toast').hidden = true)
  makeRoom()
  $('notice').textContent = text
  $('toastUndo').hidden = !undoable
  $('toast').hidden = false
  message = setTimeout(() => ($('toast').hidden = true), undoable ? 8000 : 2900)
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
// `how` is 'undo', 'redo' or 'record'. A recording take is one undo step.
function edit(data, how) {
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
  if (how !== 'undo') {
    const h = stack(),
      last = h.at(-1)
    if (how !== 'redo') future().length = 0
    if (how === 'record' && last?.take === take && Object.keys(patch).every((k) => !(k in last.after) || last.after[k] === expect[k])) {
      last.patch = { ...last.patch, ...patch }
      last.before = { ...before, ...last.before }
      last.expect = { ...expect, ...last.expect }
    } else h.push({ patch, before, expect, after: {}, take: how === 'record' ? take : 0 })
    if (h.length > 100) h.shift()
    for (const k in patch) h.at(-1).after[k] = id
  }
  for (const k in patch) (solo ? localStamps : stamps)[k] = id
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
  if (how !== 'undo' && how !== 'redo') did('change')
  return id
}
function undo() {
  cancelWaveDrag()
  cancelGesture()
  const h = stack(),
    item = h.pop()
  if (!item) return
  if (Object.keys(item.patch).every((k) => item.after[k] === stamp(k))) {
    const id = edit(item.before, 'undo')
    if (id) {
      for (const prior of h)
        for (const k in item.patch) {
          if (prior.after[k] === item.expect[k]) prior.after[k] = id
        }
      future().push({ patch: item.patch, from: item.after, id })
      $('toast').hidden = true
    }
  } else notice('Changed by another player · Undo skipped')
  render()
}
function redo() {
  cancelWaveDrag()
  cancelGesture()
  const next = future().pop()
  if (!next) return
  const same = (k) => (next.stamps?.[k] || next.id) === stamp(k)
  if (Object.keys(next.patch).every(same)) {
    const id = edit(next.patch, 'redo')
    // The edits still waiting were undone from the values this one has just put back.
    if (id)
      for (const later of future())
        for (const k in next.patch)
          if (k in later.patch && later.from[k] !== undefined)
            later.stamps = { ...later.stamps, [k]: id }
  } else notice('Changed by another player · Redo skipped')
  render()
}
async function sync() {
  if (busy || (solo && !pending.length)) return
  clearTimeout(timer)
  busy = true
  const op = pending[0]
  try {
    const r = await fetch(hosted ? '/session?jam=' + jam + '&rev=' + rev : '/session', {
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
      active = performance.now()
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
    timer = setTimeout(sync, pause())
}
function showPrivacy() {
  $('privacy').textContent = solo ? 'Solo resets on reload' : hosted ? 'Anyone with the link can edit' : 'Shared on this PC'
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
  showPrivacy()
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
    } else if (edit({ [id]: +b.value })) did(id)
  }
  b.onpointerup = (e) => {
    if (slider?.pointer !== e.pointerId) return
    const v = slider.value
    slider = null
    if (v !== undefined && edit({ [id]: v })) did(id)
    render()
  }
  b.onpointercancel = cancelSlider
}
function render() {
  $('jam').setAttribute('aria-pressed', !solo)
  $('solo').setAttribute('aria-pressed', solo)
  for (const b of document.querySelectorAll(
    ':is(.deck,#song,main) :is(input,select,button:not(.step))',
  ))
    b.disabled = !ready
  for (const k in settings) {
    const input = $(k)
    if (k === slider?.id || (document.activeElement === input && input.type === 'number')) continue
    if (input.type === 'range') displayRange(k, state[k])
    else input.value = state[k]
  }
  $('kit').value = [1, 2, 3].every((i) => state['hit' + i] === state.hit0) ? state.hit0 : -1
  $('undo').disabled = !ready || !stack().length
  $('redo').disabled = !ready || !future().length
  $('private').hidden = !solo
  $('device').setAttribute('aria-pressed', personal)
  setLabel('device', personal ? 'Using your sample' : 'Use your own sample')
  Array.from($('key').options).forEach((o, i) => (o.text = (state.minor ? minorKeys : keys)[i]))
  setLabel('shapeChords', state.instrument === WT ? 'Shape this sound' : 'Use the synth')
  setLabel('shapeMelody', state.lead === WT ? 'Shape this sound' : 'Use the synth')
  renderEditor()
  renderSong()
  renderIdeas()
  renderWavetable()
  $('record').setAttribute('aria-pressed', recording)
  $('play').innerHTML = running ? svg('M5 5H19V19H5Z') + 'Stop' : svg('M6 3L21 12L6 21Z') + 'Play'
  tune()
  renderLessons()
}
function guidance() {
  if (recording) return 'Play the pads, A S D F, 1 to 7 or Z to /'
  if (!Object.keys(state).some((k) => isEvent(k) && timeOf(k) < total()))
    return 'Start with a groove or New beat'
  return {
    drums: 'Tap a step, or drag across several',
    chords: 'Tap to place, drag the edge to resize',
    melody: 'Tap to place, drag right for longer',
    synth: 'Drag the wave up or down to change the tone',
  }[tab]
}
// Beats left before recording starts, shown on the button.
function showCount() {
  const left = recording && !heardStep ? Math.ceil((startTime - ctx.currentTime) / beatTime()) : 0
  setLabel('record', left > 0 ? 'In ' + left : recording ? 'Recording' : 'Record')
}
function activeHits() {
  return Object.keys(state).filter((k) => /^d\d_/.test(k) && timeOf(k) < state.bars * BAR)
}
function tempo(n) {
  edit({ bpm: Math.min(240, Math.max(40, Math.round(n) || state.bpm)) })
  $('bpm').value = state.bpm
}
function initControls() {
  drawIcons()
  showPrivacy()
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
  $('grid').onchange = () => edit({ grid: +$('grid').value })
  // Chords are stored by scale degree and move with the key. The melody is moved to match.
  for (const id of ['key', 'minor'])
    $(id).onchange = () => {
      if (edit(ideas.changeKey(state, +$('key').value, +$('minor').value))) did('key')
    }
  for (const [id, key, hearId] of [
    ['shapeChords', 'instrument', 'hear-instrument'],
    ['shapeMelody', 'lead', 'hear-lead'],
  ])
    $(id).onclick = () => {
      if (state[key] !== WT) {
        if (key === 'instrument') personal = false
        edit({ [key]: WT })
        $(hearId).click()
      }
      openTab('synth')
    }
  $('bars').onchange = (e) => {
    edit({ bars: clamp(Math.round(+e.target.value) || state.bars, 1, 32) })
    e.target.value = state.bars
  }
  $('bars').onkeydown = $('bpm').onkeydown
  $('play').onclick = play
  $('solo').onclick = () => mode(true)
  $('jam').onclick = () => mode(false)
  $('share').onclick = async () => {
    try {
      await navigator.clipboard.writeText(location.href)
      notice(hosted ? 'Link copied · Anyone with it can play along' : 'Local link copied')
    } catch {
      notice('Could not copy · Use the address bar')
    }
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
  $('redo').onclick = redo
  $('toastUndo').onclick = undo
  setupLocal()
  document.onkeydown = (e) => {
    if (e.key === 'Escape') {
      if (!busyHands()) pick ? setPick(null) : leaveLesson()
      cancelWaveDrag()
      cancelGesture()
      cancelSlider()
      return
    }
    if (e.defaultPrevented || e.target.type === 'number' || e.target.tagName === 'SELECT' || !ready)
      return
    if (e.ctrlKey || e.metaKey) {
      const key = e.key.toLowerCase()
      if (key === 'c' && String(getSelection())) return
      const run = {
        z: e.shiftKey ? redo : undo,
        y: redo,
        d: () => useTool('duplicate'),
        c: () => useTool('copy'),
        v: () => useTool('paste'),
      }[key]
      if (!run || e.altKey) return
      e.preventDefault()
      if (!e.repeat) run()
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
    if (e.code === 'KeyR') toggleRecord()
    else liveKey(e)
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
