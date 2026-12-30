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
  left: 'M14 6l-6 6 6 6',
  right: 'M10 6l6 6-6 6',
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
  pending = unsent()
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
  failed = false,
  timer,
  message,
  slider,
  // The edit a message offers to undo, a result shown in the hint line, and edits another player beat.
  offered = null,
  hint = '',
  rejected = null,
  // What to say about a new jam once the server has it.
  promised = '',
  outdated = false
// On the public site every visitor gets a jam of their own, and its link lets others in.
// Somebody else's beat is a guest's to play, also while it is empty. The first change asks whose beat it is for.
let guest = false,
  mine = false,
  jam = hosted ? openJam() : ''
function openJam() {
  const good = (id) => /^[a-z0-9]{16}$/.test(id || '')
  const linked = new URLSearchParams(location.search).get('jam'),
    { own, joined } = myJams()
  if (good(linked)) {
    // A jam that started in this tab stays its own after a reload, before anything has been saved.
    mine = history.state === 'mine'
    guest = !mine && linked !== own && !joined.includes(linked)
    return linked
  }
  mine = true
  const id = good(own) ? own : newId()
  history.replaceState('mine', '', '/?jam=' + id + location.hash)
  return id
}
function newId() {
  return Array.from(crypto.getRandomValues(new Uint8Array(16)), (n) => (n % 36).toString(36)).join('')
}
// The jams this browser edits without asking. The bare address opens the first of its own that has been used.
function myJams() {
  try {
    return { own: localStorage.getItem('beatfarmer.jam'), joined: JSON.parse(localStorage.getItem('beatfarmer.joined')) || [] }
  } catch {
    return { joined: [] }
  }
}
function remember(id, mine) {
  const { own, joined } = myJams()
  try {
    if (mine && !own) localStorage.setItem('beatfarmer.jam', id)
    else if (id !== own)
      localStorage.setItem('beatfarmer.joined', JSON.stringify([id, ...joined.filter((x) => x !== id)].slice(0, 50)))
  } catch {}
}
// Give a beat a jam and a link of its own. The one it came from stays as it was, and still gets the edits
// that were waiting for it. A jam nobody has used is empty and at revision 0.
function newJam(beat, text) {
  jam = newId()
  mine = true
  guest = false
  remember(jam, true)
  history.pushState('mine', '', '/?jam=' + jam + location.hash)
  histories[0] = []
  futures[0] = []
  rejected = null
  promised = text
  rev = 0
  stamps = {}
  shared = { ...beat }
  const patch = arrange.diff(initial, beat),
    id = crypto.randomUUID()
  if (Object.keys(patch).length)
    pending.push({ patch, expect: Object.fromEntries(Object.keys(patch).map((k) => [k, ''])), id, appVersion, jam })
  for (const k in patch) stamps[k] = id
  if (!solo) state = shared
  render()
  status()
  sync()
}
// Hold on to what was about to happen until the guest has chosen.
let afterAsk = null,
  asked = 0
function mayEdit(run) {
  if (!guest || solo) return true
  afterAsk = run
  asked = performance.now()
  if (!$('ask').open) $('ask').showModal()
  return false
}
function answer(copy) {
  // The tap that brought the question up is not an answer to it.
  if (performance.now() - asked < 350) return
  const run = afterAsk
  $('ask').close()
  if (copy) newJam(shared, 'This copy is yours · It has its own link')
  else {
    guest = false
    remember(jam, false)
    status()
  }
  run?.()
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
  if (undoable && lesson) return quiet()
  // A phone has no room for a message over the grid, so the result goes in the hint line.
  if (undoable && phone.matches) {
    quiet()
    hint = text
    say(text)
    message = setTimeout(quiet, 8000)
    return describe()
  }
  makeRoom()
  hint = ''
  offered = undoable ? stack().at(-1) : null
  tell(text, undoable ? ['toastUndo'] : [])
  message = setTimeout(quiet, undoable ? 8000 : Math.max(2900, text.length * 70))
}
function tell(text, actions) {
  if ($('notice').textContent !== text) $('notice').textContent = text
  for (const id of ['toastUndo', 'toastKeep', 'toastMine', 'toastReload']) $(id).hidden = !actions.includes(id)
  $('toast').hidden = false
}
function quiet() {
  clearTimeout(message)
  offered = null
  $('toast').hidden = true
  if (hint) {
    hint = ''
    describe()
  }
  if (outdated && !solo) tell('BeatFarmer has been updated', ['toastReload'])
  else showRejected()
}
// Another player got there first. Say what they chose until this player has picked one of the two.
function showRejected() {
  if (!rejected || solo) return
  for (const k in rejected) if ((shared[k] ?? 0) === rejected[k]) delete rejected[k]
  const free = $('toast').hidden || !$('toastKeep').hidden
  if (!Object.keys(rejected).length) {
    rejected = null
    if (free) $('toast').hidden = true
  } else if (free) tell(rejectedText(), ['toastKeep', 'toastMine'])
}
function rejectedText() {
  const keys = Object.keys(rejected),
    k = keys.find(isEvent) || keys[0],
    control = !isEvent(k) && $(k)
  if (isEvent(k)) {
    // Tempo and length tell two whole beats apart.
    const about = (s) =>
      [s.bpm + ' BPM', s.bars + (s.bars === 1 ? ' bar' : ' bars')].filter((_, i) => ['bpm', 'bars'][i] in rejected).join(' and ')
    if (about(rejected)) return 'Beat changed to ' + about(state) + ' · You had ' + about(rejected)
    return 'Someone else changed bar ' + (1 + Math.floor(timeOf(k) / BAR)) + ' first'
  }
  if (keys.length > 1 || !control) return 'Someone else changed the sound first'
  const words = (v) => (control.options ? [...control.options].find((o) => +o.value === v)?.text : v)
  return control.getAttribute('aria-label') + ' changed to ' + words(state[k]) + ' · You had ' + words(rejected[k])
}
function dropRejected() {
  rejected = null
  $('toast').hidden = true
}
function status() {
  $('status').textContent = solo
    ? 'Resets on reload'
    : !ready
      ? outdated
        ? 'Updated'
        : failed
          ? 'Retrying…'
          : 'Loading beat'
      : !online
        ? pending.length
          ? 'Edits queued'
          : 'Reconnecting…'
        : pending.length
          ? 'Saving…'
          : guest
            ? 'Shared with you'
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
  const [key] = Object.keys(patch)
  const again = () => edit(data, how) && isEvent(key) && patch[key] && did({ d: 'step', c: 'chord', n: 'note' }[key[0]])
  if (!mayEdit(again)) return false
  const next = merged(state, patch)
  if (!next) {
    notice('Occupied · Choose a free step')
    return false
  }
  if (mine && !solo) remember(jam, true)
  if (hint) quiet()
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
  // A newer choice settles an older one that was turned down.
  if (rejected && !solo && Object.keys(patch).some((k) => k in rejected)) dropRejected()
  if (solo) local = next
  else {
    shared = next
    pending.push({ patch, expect, id, appVersion, jam })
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
// An edit can be undone until another player changes the same thing.
const untouched = (item) => Object.keys(item.patch).every((k) => item.after[k] === stamp(k))
function undo() {
  cancelWaveDrag()
  cancelGesture()
  const h = stack(),
    item = h.pop()
  if (!item) return
  if (untouched(item)) {
    const id = edit(item.before, 'undo')
    if (id) {
      for (const prior of h)
        for (const k in item.patch) {
          if (prior.after[k] === item.expect[k]) prior.after[k] = id
        }
      future().push({ patch: item.patch, from: item.after, id })
      quiet()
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
  if (outdated) return replaced()
  if (busy || (solo && !pending.length)) return
  clearTimeout(timer)
  busy = true
  const op = pending[0],
    to = op ? op.jam : jam
  try {
    const r = await fetch(hosted ? '/session?jam=' + to + '&rev=' + rev : '/session', {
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
      return replaced()
    }
    if (op) pending.shift()
    online = true
    failed = false
    // The answer is about the jam this player has moved on from.
    if (to !== jam) {
      if (!r.ok && Object.entries(op.patch).some(([k, v]) => (data.state[k] ?? 0) !== v)) {
        promised = ''
        notice('Someone else changed the jam you left first · Your last edit there was not saved')
      }
      busy = false
      return sync()
    }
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
      if (!r.ok) turnDown(op)
      if (!solo) {
        if (gesture && gesture.conflict(next)) cancelGesture()
        if (slider && stamp(slider.id) !== slider.start) cancelSlider()
        ready = true
        state = next
        render()
      }
    }
    if (promised && !solo && !pending.length) {
      if (r.ok) notice(promised)
      promised = ''
    }
  } catch (e) {
    online = false
    failed = true
  }
  busy = false
  status()
  if (!solo || pending.length)
    timer = setTimeout(sync, pause())
}
// The site was updated while this tab was open. What it has not sent waits in the tab for the page after a reload.
function replaced() {
  outdated = true
  busy = false
  try {
    const kept = JSON.parse(sessionStorage.getItem('beatfarmer.unsent')) || []
    sessionStorage.setItem('beatfarmer.unsent', JSON.stringify([...kept, ...pending]))
    pending.length = 0
  } catch {}
  // Solo needs no server. Its beat would not outlast a reload.
  if (solo) return
  ready = false
  cancelGesture()
  cancelSlider()
  cancelWaveDrag()
  stop()
  render()
  status()
  quiet()
}
// They keep the stamps they expect, so they can still lose to another player.
function unsent() {
  try {
    const kept = JSON.parse(sessionStorage.getItem('beatfarmer.unsent')) || []
    sessionStorage.removeItem('beatfarmer.unsent')
    return kept.map((op) => ({ ...op, appVersion }))
  } catch {
    return []
  }
}
// An edit that lost leaves the history, and is kept until its player has chosen. The same change is no loss.
function turnDown({ patch, id }) {
  if (hint) quiet()
  const lost = Object.entries(patch).filter(([k, v]) => (shared[k] ?? 0) !== v)
  if (lost.length) rejected = { ...rejected, ...Object.fromEntries(lost) }
  for (const list of [histories, futures])
    list[0] = list[0].filter((item) => {
      if (item.id === id) return false
      for (const k in item.after)
        if (item.after[k] === id) for (const part of ['patch', 'before', 'expect', 'after']) delete item[part][k]
      return !item.after || Object.keys(item.after).length > 0
    })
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
  quiet()
  render()
  status()
  if (!solo) sync()
}
async function share() {
  if (solo) {
    const draft = local
    local = { ...initial }
    localStamps = {}
    histories[1] = []
    futures[1] = []
    newJam(draft, 'Saved · This jam has its own link')
    return mode(false)
  }
  if (mine) remember(jam, true)
  try {
    await navigator.clipboard.writeText(location.href)
    notice(hosted ? 'Link copied · Anyone with it can play along' : 'Local link copied')
  } catch {
    notice('Could not copy · Use the address bar')
  }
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
  // An offer to undo is only good while that edit is the last one and nobody has changed it.
  if (offered && (stack().at(-1) !== offered || !untouched(offered))) quiet()
  showRejected()
  for (const id of ['share', 'shareMore']) {
    setLabel(id, solo && hosted ? 'Save as new jam' : 'Copy link')
    $(id).disabled = !ready || (solo && (!hosted || !eventsIn({ from: 0, to: 32, parts: everyPart }).length))
  }
  $('record').setAttribute('aria-pressed', recording)
  $('play').innerHTML = running ? svg('M5 5H19V19H5Z') + 'Stop' : svg('M6 3L21 12L6 21Z') + 'Play'
  tune()
  renderLessons()
}
function guidance() {
  if (!ready) return ''
  if (hint) return hint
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
  $('share').onclick = $('shareMore').onclick = share
  $('askCopy').onclick = () => answer(true)
  $('askJoin').onclick = () => answer(false)
  $('askNo').onclick = () => $('ask').close()
  // The dialog reports closing a moment later. By then it can be open again for the next request.
  $('ask').onclose = () => {
    if (!$('ask').open) afterAsk = null
  }
  // Back leads from a copy to the beat it came from.
  if (hosted) addEventListener('popstate', () => new URLSearchParams(location.search).get('jam') !== jam && location.reload())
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
  $('toastUndo').onclick = () => offered && stack().at(-1) === offered && undo()
  $('toastReload').onclick = () => location.reload()
  $('toastKeep').onclick = dropRejected
  $('toastMine').onclick = () => {
    const mine = rejected
    dropRejected()
    edit(mine)
  }
  setupLocal()
  // Holding Enter presses a button once. Only the tempo keeps counting.
  addEventListener(
    'keydown',
    (e) => {
      if (e.repeat && e.key === 'Enter' && e.target.matches?.('button:not(#up,#down)')) e.preventDefault()
    },
    true,
  )
  document.onkeydown = (e) => {
    if ($('ask').open) return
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
