let seed = 731
const legacyNoise = Float32Array.from(
  { length: 96000 },
  () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2147483648 - 1,
)
const events = [],
  studioBuffers = [],
  keys = ['C', 'D♭', 'D', 'E♭', 'E', 'F', 'F♯', 'G', 'A♭', 'A', 'B♭', 'B'],
  minorKeys = ['C', 'C♯', 'D', 'E♭', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'B♭', 'B']
function chord(code, s = state) {
  const d = (code - 1) % 7,
    base = (s.minor ? minorKeys : keys)[s.key]
  const scale = s.minor ? [0, 2, 3, 5, 7, 8, 10] : [0, 2, 4, 5, 7, 9, 11]
  const letter = ('CDEFGAB'.indexOf(base[0]) + d) % 7
  const root = s.key + scale[d],
    alter = ((root - [0, 2, 4, 5, 7, 9, 11][letter] + 18) % 12) - 6
  const name = 'CDEFGAB'[letter] + (alter === 1 ? '♯' : alter === -1 ? '♭' : '')
  const suffix = (
    s.minor ? ['m', 'dim', '', 'm', 'm', '', ''] : ['', 'm', 'm', '', '', 'm', 'dim']
  )[d]
  const ext = (
    s.minor
      ? ['m7', 'ø7', 'maj7', 'm7', 'm7', 'maj7', '7']
      : ['maj7', 'm7', 'm7', 'maj7', '7', 'm7', 'ø7']
  )[d]
  const notes = [48 + (root % 12)]
  for (let i = 0; i < (code > 7 ? 4 : 3); i++)
    notes.push(60 + ((s.key + scale[(d + i * 2) % 7]) % 12))
  notes.sort((a, b) => a - b)
  return { name: name + (code > 7 ? ext : suffix), notes }
}
let ctx,
  out,
  synth,
  synthReady,
  noise,
  running = false,
  clock,
  nextTime,
  step,
  frame,
  playbackGeneration = 0
const sources = new Set()
let loaded = false
async function unlock() {
  if (!loaded) throw Error()
  if (!ctx) {
    ctx = new AudioContext({ sampleRate: 48000, latencyHint: 'interactive' })
    out = ctx.createDynamicsCompressor()
    setupMix()
    synthReady = loadSynth()
    noise = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate)
    const a = noise.getChannelData(0)
    for (let i = 0; i < a.length; i++) a[i] = legacyNoise[i]
    ctx.onstatechange = () => {
      if (running && ctx.state !== 'running') {
        stop()
        notice('Audio interrupted · Press Play to resume')
      }
    }
  }
  await Promise.all([ctx.resume(), synthReady])
  if (ctx.state !== 'running') throw Error()
}
function tune() {
  if (!ctx) return
  const now = ctx.currentTime
  // An idle, disconnected input may not evaluate automation until its next source.
  function level(bus, value, idle) {
    const param = bus.gain
    if (idle && !running) {
      param.cancelScheduledValues(0)
      param.value = value / 100
    } else param.setTargetAtTime(value / 100, now, 0.008)
  }
  const heard = (track, value) => (muted.has(track) ? 0 : value)
  level(drumBus, heard('d', state.drumLevel), !sources.size)
  buses.forEach((b, r) => level(b, heard('d' + r, state['gain' + r]), !sources.size))
  level(leadBus, heard('n', state.leadLevel), !groups.size && !synthActive)
  level(chordBus, heard('c', state.level), !groups.size && !synthActive)
  sendPatch()
}

let synthActive = false, synthId = 0, lastPatch
function sendPatch() {
  if (!synth) return
  const patch = currentPatch()
  const signature = JSON.stringify(patch)
  if (signature !== lastPatch) {
    synth.port.postMessage({patch})
    lastPatch = signature
  }
}
async function loadSynth() {
  await ctx.audioWorklet.addModule('/synth.js')
  synth = new AudioWorkletNode(ctx, 'beatfarmer-wavetable', {
    numberOfInputs: 0, numberOfOutputs: 2, outputChannelCount: [2, 2],
    processorOptions: {bank: waveBank, patch: currentPatch()}
  })
  synth.connect(chordBus, 0)
  synth.connect(leadBus, 1)
  synth.port.onmessage = ({data}) => {
    synthActive = !!data
    showPosition(data)
  }
  synth.onprocessorerror = () => notice('Synth interrupted · Reload')
}
function synthNote(notes, lane, time, level) {
  const id = ++synthId
  sendPatch()
  synth.port.postMessage({id, notes, lane, level, at: Math.round(time * ctx.sampleRate)})
  return end => synth.port.postMessage({id, at: Math.round(end * ctx.sampleRate)})
}
const buses = [],
  playing = new Map()
let drumBus,
  leadBus,
  listen,
  previewEnd,
  personal = false,
  buffer,
  root = 60,
  chordBus,
  master,
  finalNode
function setupMix() {
  drumBus = ctx.createGain()
  drumBus.gain.value = state.drumLevel / 100
  drumBus.connect(out)
  for (let r = 0; r < 4; r++) {
    const b = ctx.createGain()
    b.gain.value = state['gain' + r] / 100
    b.connect(drumBus)
    buses.push(b)
  }
  leadBus = ctx.createGain()
  leadBus.gain.value = state.leadLevel / 100
  leadBus.connect(out)
  chordBus = ctx.createGain()
  chordBus.gain.value = state.level / 100
  chordBus.connect(out)
  master = ctx.createGain()
  master.gain.value = 0.69
  out.threshold.value = -11
  out.knee.value = 8
  out.ratio.value = 15
  out.attack.value = 0.001
  out.release.value = 0.14
  const limit = (finalNode = ctx.createWaveShaper())
  limit.curve = Float32Array.from({ length: 4097 }, (_, i) => 0.91 * Math.tanh((i - 2048) / 1800))
  out.connect(master).connect(limit).connect(ctx.destination)
  for (const raw of studioKit) {
    const buf = ctx.createBuffer(2, raw.length / 2, 48000)
    for (let ch = 0; ch < 2; ch++) {
      const a = buf.getChannelData(ch)
      for (let i = 0; i < a.length; i++) a[i] = raw[i * 2 + ch] / 32768
    }
    studioBuffers.push(buf)
  }
  studioKit = null
}
// Knock, Dust and Heavy arrive from a worker shortly after the page opens.
const ownBuffers = {}
function loadKits() {
  const used = drums.map((_, i) => state['hit' + i]),
    order = [5, 6, 7].sort((a, b) => used.includes(b) - used.includes(a))
  try {
    const worker = new Worker('/kits.js')
    worker.onmessage = ({ data }) => {
      ownBuffers[data.id] = data.drums.map((channels) => {
        const b = new AudioBuffer({ length: channels[0].length, numberOfChannels: 2, sampleRate: 48000 })
        channels.forEach((ch, i) => b.copyToChannel(ch, i))
        return b
      })
      if (Object.keys(ownBuffers).length === 3) worker.terminate()
    }
    worker.postMessage(order)
  } catch (e) {
    console.warn(e)
  }
}
// Matched to the loudness of the Studio kit, drum by drum.
const hitLevels = {
  1: [1, 0.98, 0.44, 0.78],
  5: [0.84, 0.72, 0.36, 0.47],
  6: [0.74, 0.59, 0.25, 0.47],
  7: [0.79, 0.56, 0.39, 0.44],
}
const ringing = []
function sampleHit(row, t, kind) {
  // The Studio kit stands in until a kit is ready.
  if (!ownBuffers[kind]) kind = 1
  const src = ctx.createBufferSource(),
    g = ctx.createGain()
  src.buffer = kind === 1 ? studioBuffers[row] : ownBuffers[kind][row]
  g.gain.value = hitLevels[kind][row]
  // A new kick or hat cuts off the last one, so long low kicks do not pile up.
  if (kind > 1 && row % 2 === 0) {
    ringing[row]?.gain.setTargetAtTime(0, t, 0.004)
    ringing[row] = g
  }
  src.connect(g).connect(buses[row])
  src.start(t)
  sources.add(src)
  src.onended = () => sources.delete(src)
}
function hit(row, t) {
  const kind = state['hit' + row]
  if (hitLevels[kind]) return sampleHit(row, t, kind)
  function layer(freq, end, level, len, delay = 0) {
    const src = freq ? ctx.createOscillator() : ctx.createBufferSource(),
      env = ctx.createGain(),
      start = t + delay
    if (freq) {
      src.frequency.setValueAtTime(freq, start)
      src.frequency.exponentialRampToValueAtTime(end, start + Math.min(0.085, len))
      src.connect(env)
    } else {
      src.buffer = noise
      const hp = ctx.createBiquadFilter()
      hp.type = 'highpass'
      hp.frequency.value = end
      src.connect(hp).connect(env)
    }
    env.gain.setValueAtTime(0, start)
    env.gain.linearRampToValueAtTime(level, start + 0.002)
    env.gain.exponentialRampToValueAtTime(0.0001, start + len)
    env.connect(buses[row])
    src.start(start)
    src.stop(start + len + 0.01)
    sources.add(src)
    src.onended = () => sources.delete(src)
  }
  if (kind === 3) {
    if (row === 0) {
      layer(228, 38, 0.72, 0.83)
      layer(0, 1500, 0.19, 0.021)
    }
    if (row === 1) {
      layer(147, 117, 0.37, 0.34)
      layer(0, 1850, 0.58, 0.44)
    }
    if (row === 2) {
      layer(0, 6100, 0.32, 0.48)
      layer(9280, 9090, 0.055, 0.19)
    }
    if (row === 3) {
      for (const f of [870, 1280, 2150, 3690, 4560]) layer(f, f * 0.992, 0.094, 1.36)
      layer(0, 5500, 0.24, 0.41)
    }
    return
  }
  if (kind === 4) {
    if (row === 0) {
      layer(295, 82, 0.91, 0.26)
      layer(0, 2500, 0.28, 0.035)
    }
    if (row === 1) {
      layer(458, 395, 0.39, 0.12)
      layer(0, 3300, 0.39, 0.11)
    }
    if (row === 2) {
      for (const f of [4248, 5893, 7617, 9948]) layer(f, f * 0.91, 0.128, 0.074)
      layer(0, 4200, 0.26, 0.063)
    }
    if (row === 3) {
      layer(0, 2800, 0.42, 0.49)
      layer(0, 6200, 0.33, 0.38, 0.018)
    }
    return
  }
  if (!row) {
    layer(170, 46, 0.94, 0.54)
    layer(0, 3000, 0.18, 0.027)
  }
  if (row === 1) {
    layer(210, 154, 0.32, 0.22)
    for (const d of [0, 0.012, 0.024]) layer(0, 950, 0.53, d ? 0.25 : 0.06, d)
  }
  if (row === 2) layer(0, 7200, 0.42, 0.135)
  if (row === 3) {
    layer(0, 4100, 0.43, 1.65)
    for (const f of [3983, 5123, 6731, 8119]) layer(f, f * 0.986, 0.032, 0.78)
  }
}
function setupLocal() {
  for (let i = 24; i <= 96; i++)
    $('root').add(new Option(keys[i % 12] + (Math.floor(i / 12) - 1), i))
  $('root').value = root
  $('root').onchange = (e) => {
    root = +e.target.value
    if (personal) audition()
  }
  $('device').onclick = () => {
    if (!buffer) return $('file').click()
    personal = solo && !personal
    render()
    audition()
  }
  $('replace').onclick = () => $('file').click()
  $('file').onchange = async (e) => {
    const f = e.target.files[0]
    e.target.value = ''
    if (!f || !solo) return
    try {
      if (f.size > 16000000) throw Error()
      await unlock()
      const decoded = await ctx.decodeAudioData(await f.arrayBuffer())
      if (decoded.duration > 15) throw Error()
      if (!solo) return
      buffer = decoded
      personal = true
      $('sampleError').hidden = true
      $('sampleControls').hidden = false
      render()
      audition()
    } catch {
      $('sampleError').textContent = 'Choose a short audio note under 15 seconds'
      $('sampleError').hidden = false
    }
  }
}
function voice(code, t, note) {
  const v = note ? 0.82 : state.velocity / 100,
    type = note ? state.lead : state.instrument,
    localSample = !note && solo && personal && buffer
  if (type === WT && !localSample)
    return synthNote(note ? [note] : chord(code).notes, note ? 1 : 0, t, 0.18 + 0.82 * v)
  const group = ctx.createGain(), nodes = []
  group.connect(note ? leadBus : chordBus)
  groups.add(group)
  group.gain.setValueAtTime(0, t)
  group.gain.linearRampToValueAtTime(
    0.18 + 0.82 * v,
    t + (type === 2 && !localSample ? 0.11 : 0.003),
  )
  for (const [index, midi] of (note ? [note] : chord(code).notes).entries()) {
    const f = 440 * 2 ** ((midi - 69) / 12),
      start = t + index * 0.004
    if (localSample) {
      const src = ctx.createBufferSource(),
        g = ctx.createGain()
      src.buffer = buffer
      src.playbackRate.value = 2 ** ((midi - root) / 12)
      g.gain.value = 0.21
      src.connect(g).connect(group)
      src.start(start)
      nodes.push(src)
      continue
    }
    function part(ratio, amplitude, tau, detune = 0, shape = 'sine') {
      const o = ctx.createOscillator(),
        g = ctx.createGain()
      o.type = shape
      o.frequency.value = f * ratio
      o.detune.value = detune
      g.gain.setValueAtTime(amplitude, start)
      if (tau) g.gain.setTargetAtTime(0, start, tau)
      o.connect(g).connect(group)
      o.start(start)
      nodes.push(o)
    }
    if (type === 0) {
      // Stretched strings, detuned unisons, fast hammer modes and a longer soundboard tail.
      const hammer = ctx.createBufferSource(),
        felt = ctx.createBiquadFilter(),
        thump = ctx.createGain()
      hammer.buffer = noise
      felt.type = 'bandpass'
      felt.frequency.value = 3 * f + 650 * v
      felt.Q.value = 1.25
      thump.gain.setValueAtTime(0.045 * v, start)
      thump.gain.exponentialRampToValueAtTime(0.00001, start + 0.055)
      hammer.connect(felt).connect(thump).connect(group)
      hammer.start(start, 0.16 * index, 0.06)
      const stretch = 0.00019 * (f / 220) ** 0.75
      ;[1, 0.61, 0.38, 0.21, 0.17, 0.08, 0.055, 0.041, 0.03, 0.016].forEach((amp, j) => {
        const h = j + 1
        part(
          h * Math.sqrt(1 + stretch * h * h),
          0.082 * amp * (j ? 0.28 + 0.96 * v : 1),
          (2.6 * (220 / f) ** 0.35) / (1 + j * 0.9),
          -1.4,
        )
      })
      part(1, 0.042, 3.4, 2.8)
      part(2.001, 0.023, 1.7, 3)
      part(5.34, 0.036 * v, 0.024)
      part(11.71, 0.018 * v, 0.012)
    } else if (type === 1) {
      part(1, 0.124, 2.6)
      part(1, 0.035, 1.9, 4)
      part(2, 0.035 * v, 0.6)
      part(3.99, 0.06 * v, 0.32)
      part(7.03, 0.033 * v, 0.12)
    } else if (type === 2) {
      for (const cents of [-6, 0, 6]) part(1, 0.043, 0, cents, 'triangle')
      part(2, 0.028, 0, -4)
      part(3, 0.012 * v, 0, 5)
    } else if (type === 8) {
      part(1, 0.132, 0.61)
      part(3.98, 0.065 * v, 0.19)
      part(9.3, 0.028, 0.052)
    } else if (type === 9) {
      part(1, 0.105, 0)
      part(2, 0.058, 0)
      part(3, 0.041, 0)
      part(4, 0.023, 0)
      part(6, 0.018, 0)
      part(8, 0.018, 0.045)
    } else if (type === 10) {
      part(1, 0.094, 2)
      part(2.71, 0.052, 1.24)
      part(5.18, 0.035 * v, 0.63)
      part(7.8, 0.014, 0.3)
    } else if (type === 11) {
      part(0.5, 0.1, 0, 0, 'triangle')
      part(1, 0.069, 0, 4, 'triangle')
      part(2, 0.04, 0.27, -3)
      part(3, 0.021, 0.15)
    } else {
      part(1, 0.15, 0.31, 0, 'triangle')
      part(2, 0.071 * v, 0.14)
      part(3, 0.042, 0.09)
      part(5, 0.034 * v, 0.055)
      part(8, 0.02, 0.04)
    }
  }
  return (time) => {
    const end = Math.max(t + 0.004, time),
      tail = type === 2 ? 0.14 : 0.055
    if (group.gain.cancelAndHoldAtTime) group.gain.cancelAndHoldAtTime(end)
    else group.gain.cancelScheduledValues(end)
    group.gain.setTargetAtTime(0, end, tail)
    nodes.forEach((n) => n.stop(end + tail * 7))
    // Disconnect at the end of the envelope, including decaying sample voices.
    clearTimeout(group.cleanup)
    function cleanup() {
      if (ctx.currentTime >= end + tail * 7) {
        groups.delete(group)
        group.disconnect()
      } else if (groups.has(group)) group.cleanup = setTimeout(cleanup, 200)
    }
    group.cleanup = setTimeout(cleanup, (end + tail * 7 - ctx.currentTime) * 1000 + 150)
  }
}

const groups = new Set()
async function sound(fn) {
  const ticket = playbackGeneration
  try {
    await unlock()
    if (ticket === playbackGeneration) fn(ctx.currentTime)
  } catch {
    notice('Audio unavailable · Check browser sound')
  }
}
function preview(r) {
  const b = $('pad' + r)
  b.classList.add('held')
  clearTimeout(b.release)
  b.release = setTimeout(() => b.classList.remove('held'), 120)
  sound((t) => hit(r, t))
}
function audition() {
  sound((t) => {
    listen?.(t)
    listen = voice(choice, t)
    listen(t + 1.25)
  })
}
function hear(p) {
  sound((t) => {
    previewEnd?.(t)
    previewEnd = voice(null, t, p)
    previewEnd(t + 0.62)
  })
}
let interval = 0,
  shuffle = 0,
  startTime = 0,
  heardStep = null
const beatTime = () => 60 / state.bpm
function schedule() {
  const now = ctx.currentTime
  while (nextTime < now + 0.09) {
    const [from, to] = loopBounds()
    if (step < from || step >= to) step = from
    if (step % 8 === 0) {
      interval = 7.5 / state.bpm
      shuffle = state.swing / 200
    }
    const t = nextTime
    for (const [row, item] of playing) {
      if (
        step === from ||
        !state[item.key] ||
        step >= item.start + lengthOf(item.key, state[item.key]) ||
        state[row + '_' + step]
      ) {
        item.release(t)
        playing.delete(row)
      }
    }
    const length = interval * (step % 8 < 4 ? 1 + shuffle : 1 - shuffle)
    if (t >= now - 0.015) {
      // A click keeps time while recording, until there are drums to play to.
      if (recording && step % 8 === 0 && !eventsIn({ from: 0, to: state.bars, parts: ['d'] }).length)
        click(t, step % BAR === 0)
      for (let r = 0; r < 4; r++) {
        const key = 'd' + r + '_' + step
        if (state[key] && !skipOnce.delete(key)) hit(r, t)
      }
      for (let p = 47; p <= 84; p++) {
        const row = p === 47 ? 'c' : 'n' + p,
          key = row + '_' + step,
          value = state[key]
        if (value && !skipOnce.delete(key))
          playing.set(row, {
            start: step,
            key,
            release: p === 47 ? voice(Math.floor(value / UNIT), t) : voice(null, t, p),
          })
      }
      events.push({ step, t, length })
    }
    nextTime += length
    step++
  }
}
function draw() {
  let at
  while (events.length && events[0].t <= ctx.currentTime) at = events.shift()
  if (at) {
    heardStep = at
    mark(at.step)
  }
  showCount()
  frame = requestAnimationFrame(draw)
}
function click(t, first) {
  const src = ctx.createOscillator(),
    env = ctx.createGain()
  src.frequency.value = first ? 1760 : 1180
  env.gain.setValueAtTime(0.16, t)
  env.gain.exponentialRampToValueAtTime(0.0001, t + 0.05)
  src.connect(env).connect(out)
  src.start(t)
  src.stop(t + 0.06)
  sources.add(src)
  src.onended = () => sources.delete(src)
}
// Where the loop is now, in ticks, as heard through the speakers.
function playPosition() {
  if (!running || !ctx) return null
  const now = ctx.currentTime - (ctx.outputLatency || 0)
  if (heardStep) return heardStep.step + Math.min(2, (now - heardStep.t) / heardStep.length)
  return loopStart() + (now - startTime) / (beatTime() / 8)
}
// Steps from here on have not been sent to the speakers yet.
function alreadyScheduled(t) {
  if (!running || !heardStep) return false
  const [from, to] = loopBounds(),
    size = to - from
  const ahead = (step - heardStep.step + size) % size
  return (t - heardStep.step + size) % size < ahead || (heardStep.step - t + size) % size < size / 2
}
const loopStart = () => (pick ? pick.from * BAR : 0)
function stop() {
  running = false
  setRecording(false)
  heardStep = null
  playbackGeneration++
  clearInterval(clock)
  cancelAnimationFrame(frame)
  const t = ctx?.currentTime
  synth?.port.postMessage({stop:true, at: Math.round(t * ctx.sampleRate)})
  for (const a of playing.values()) a.release(t)
  for (const g of groups) {
    clearTimeout(g.cleanup)
    g.disconnect()
  }
  groups.clear()
  playing.clear()
  listen = previewEnd = null
  for (const s of sources) s.stop()
  sources.clear()
  events.length = 0
  mark(-1)
  render()
}
function play(countIn) {
  if (running) return stop()
  playbackGeneration++
  const counted = countIn === true ? 4 : 0
  sound((t) => {
    running = true
    step = loopStart()
    nextTime = startTime = t + 0.04 + counted * beatTime()
    for (let i = 0; i < counted; i++) click(t + 0.04 + i * beatTime(), !i)
    render()
    schedule()
    clock = setInterval(schedule, 20)
    draw()
    if (!counted) did('play')
  })
}
let studioKit
function boot() {
  document.querySelectorAll('button,input,select').forEach((b) => (b.disabled = true))
  try {
    studioKit = renderStudioKit()
    initControls()
    initEditor()
    initWavetable()
    initSong()
    initLive()
    initLessons()
    loadKits()
    loaded = true
    document.querySelectorAll('button,input,select').forEach((b) => (b.disabled = false))
    render()
    sync()
  } catch (e) {
    console.error(e)
    $('status').textContent = 'Could not start · Reload'
    document.querySelectorAll('button,input,select').forEach((b) => (b.disabled = true))
  }
}
