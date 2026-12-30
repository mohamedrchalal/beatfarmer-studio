// Play with the keyboard or the pads, and record it into the loop.
const held = new Map(),
  skipOnce = new Set()
let recording = false,
  take = 0
const drumKeys = ['KeyA', 'KeyS', 'KeyD', 'KeyF'],
  noteKeys = ['KeyZ', 'KeyX', 'KeyC', 'KeyV', 'KeyB', 'KeyN', 'KeyM', 'Comma', 'Period', 'Slash']

function setRecording(on) {
  const changed = on !== recording
  if (on && changed) take++
  recording = on
  if (!on) skipOnce.clear()
  if (changed) did(on ? 'record' : 'recorded')
}
function toggleRecord() {
  if (!ready) return
  if (recording) {
    letGoAll()
    setRecording(false)
    render()
    return
  }
  if (!mayEdit(toggleRecord)) return
  setRecording(true)
  if (running) render()
  else play(true)
}
// The nearest step on the grid to what is being heard now, inside the bars that are looping.
function nearestStep() {
  const now = playPosition()
  if (now === null) return null
  const [from, to] = loopBounds(),
    q = quant()
  const t = Math.round(now / q) * q
  if (t < from) return null
  return t >= to ? from : t
}
// Write over whatever the new event overlaps in its lane.
function overwrite(row, t, len, value) {
  const patch = {}
  for (const k in state) {
    if (!isEvent(k) || !state[k] || laneOf(k) !== row) continue
    const e = eventAt(k, state[k])
    if (e.start >= t && e.start < t + len) patch[k] = 0
    else if (e.start < t && e.start + e.len > t)
      patch[k] = row === 'c' ? packedChord(e.code, t - e.start) : t - e.start
  }
  patch[row + '_' + t] = value
  return patch
}
function record(row, t, len, value) {
  const key = row + '_' + t
  // You already heard it live. If playback has not reached this step yet, let it pass once.
  if (!alreadyScheduled(t)) skipOnce.add(key)
  if (!edit(overwrite(row, t, len, value), 'record')) skipOnce.delete(key)
}
function strike(r) {
  preview(r)
  did('strike')
  if (!recording) return
  const t = nearestStep()
  if (t !== null) record('d' + r, t, 1, 1)
}
// A chord or note sounds for as long as it is held.
function press(id, part, value) {
  if (!ready || held.has(id)) return
  const h = { part, value, at: performance.now(), step: recording ? nearestStep() : null }
  held.set(id, h)
  if (part === 'c') {
    choice = value
    seventh = value > 7
    palette()
  } else $('keyboard').querySelector('[data-pitch="' + value + '"]')?.classList.add('held')
  sound((t) => {
    const release = part === 'c' ? voice(value, t) : voice(null, t, value)
    if (h.done) release(t + 0.3)
    else h.release = release
  })
}
function letGo(id) {
  const h = held.get(id)
  if (!h) return
  held.delete(id)
  h.done = true
  h.release?.(ctx.currentTime)
  if (h.part === 'n')
    $('keyboard').querySelector('[data-pitch="' + h.value + '"]')?.classList.remove('held')
  if (!recording || h.step === null) return
  const q = quant(),
    ticks = (performance.now() - h.at) / 1000 / (7.5 / state.bpm)
  const len = clamp(Math.round(ticks / q) * q, q, loopBounds()[1] - h.step)
  record(h.part === 'c' ? 'c' : 'n' + h.value, h.step, len, h.part === 'c' ? packedChord(h.value, len) : len)
}
function letGoAll() {
  for (const id of [...held.keys()]) letGo(id)
}
// Ten keys walk up the scale from the key note nearest the bottom of the notes on screen.
function noteForKey(i) {
  const scale = ideas.scaleOf(state)
  let p = base
  while (p % 12 !== state.key) p++
  for (; i > 0; i--) do p++
    while (!scale.includes(p % 12))
  return p
}
function liveKey(e) {
  const drum = drumKeys.indexOf(e.code)
  if (drum >= 0) return strike(drum), true
  const degree = /^(?:Digit|Numpad)([1-7])$/.exec(e.code)
  if (degree) return press(e.code, 'c', +degree[1] + (seventh ? 7 : 0)), true
  const n = noteKeys.indexOf(e.code)
  if (n < 0) return false
  const p = noteForKey(n)
  if (p <= 84) press(e.code, 'n', p)
  return true
}
function initLive() {
  $('record').onclick = toggleRecord
  document.addEventListener('keyup', (e) => letGo(e.code))
  for (const type of ['pointerup', 'pointercancel']) window.addEventListener(type, () => letGo('pointer'))
  window.addEventListener('blur', letGoAll)
}
