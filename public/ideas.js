// Starting points and small changes. Everything here is written by rule, with no recordings.
;(() => {
  const line = (text) => [...text].flatMap((c, i) => (c === 'x' ? [i * 2] : []))
  // Kick, snare, hi-hat, crash. Two bars of sixteenths; ticks after "+" are 32nds.
  const groove = (name, bpm, swing, bars) => ({
    name, bpm, swing,
    bars: bars.map((rows) => rows.map((r) => (typeof r === 'string' ? line(r) : r))),
  })
  const eighths = 'x.x.x.x.x.x.x.x.'
  const grooves = [
    groove('House', 124, 0, [
      ['x...x...x...x...', '....x.......x...', '..x...x...x...x.', ''],
      ['x...x...x...x...', '....x.......x...', '..x...x...x..xx.', ''],
    ]),
    groove('2-step', 132, 24, [
      ['x.........x.....', '....x.......x...', '..x...x...x...x.', ''],
      ['x......x..x.....', '....x.......x...', '..x..xx...x...x.', ''],
    ]),
    groove('Boom bap', 90, 24, [
      ['x......x..x.....', '....x.......x...', eighths, ''],
      ['x.x....x..x.....', '....x.......x..x', eighths, ''],
    ]),
    groove('Lo-fi', 78, 30, [
      ['x.......x.x.....', '....x.......x...', eighths, ''],
      ['x..x....x.......', '....x.......x...', 'x.x.x.x.x.x.xxx.', ''],
    ]),
    groove('Trap', 140, 0, [
      ['x.....x...x.....', '........x.......', [...line(eighths), 25, 26, 27], ''],
      ['x.....x..x......', '........x.....x.', [...line(eighths), 13, 14, 15, 29, 30, 31], ''],
    ]),
    groove('Drill', 142, 0, [
      ['x.....x.......x.', '........x.......', 'x..x..x.x..x..x.', ''],
      ['..x...x...x.....', '............x...', [...line('x..x..x.x..x..x.'), 21, 22, 23], ''],
    ]),
    groove('Dembow', 94, 0, [
      ['x...x...x...x...', '...x..x....x..x.', eighths, ''],
      ['x...x...x...x...', '...x..x....x..xx', eighths, ''],
    ]),
    groove('Funk', 104, 10, [
      ['x.....x..x......', '....x.......x..x', 'xxxxxxxxxxxxxxxx', ''],
      ['x..x......x.....', '....x..x....x...', 'xxxxxx.xxxxxxx.x', ''],
    ]),
  ]
  for (const g of grooves) for (const bar of g.bars) for (let r = 0; r < 4; r++) bar[r] ||= []
  function drums(g, bars) {
    const clip = []
    for (let b = 0; b < bars; b++)
      g.bars[b % 2].forEach((ticks, r) => {
        for (const t of new Set(ticks)) clip.push({ row: 'd' + r, at: b * BAR + t, value: 1 })
      })
    if (bars > 3) clip.push({ row: 'd3', at: 0, value: 1 })
    return clip
  }

  // Scale degrees, so each works in every key.
  const progressions = [
    [[1, 5, 6, 4], [6, 4, 1, 5], [1, 6, 4, 5], [4, 5, 3, 6], [2, 5, 1, 6], [1, 3, 4, 4]],
    [[1, 6, 3, 7], [1, 4, 6, 5], [6, 7, 1, 1], [1, 3, 7, 4], [1, 7, 6, 5], [4, 1, 6, 7]],
  ]
  // Four chords fill four bars, two bars or one. Longer ranges repeat them.
  function chords(degrees, bars, seventh) {
    const len = bars > 3 ? BAR : bars > 1 ? BAR / 2 : BAR / 4
    const clip = []
    for (let at = 0, i = 0; at < bars * BAR; at += len, i++) {
      const code = degrees[i % 4] + (seventh ? 7 : 0),
        last = clip.at(-1)
      // One held chord reads better than the same chord struck twice.
      if (last && i % 4 && Math.floor(last.value / UNIT) === code) last.value += len
      else clip.push({ row: 'c', at, value: packedChord(code, len) })
    }
    return clip
  }

  const scaleOf = (s) =>
    (s.minor ? [0, 2, 3, 5, 7, 8, 10] : [0, 2, 4, 5, 7, 9, 11]).map((n) => (n + s.key) % 12)
  const pick = (list, rng) => list[Math.floor(rng() * list.length)]
  // The three notes under a tick: the chord there, the last one before it, or the home chord.
  function tonesAt(s, tick) {
    let degree = 1,
      best = -1
    for (const k in s)
      if (k[0] === 'c' && isEvent(k) && s[k] && timeOf(k) <= tick && timeOf(k) > best) {
        best = timeOf(k)
        degree = ((Math.floor(s[k] / UNIT) - 1) % 7) + 1
      }
    const scale = scaleOf(s)
    return [0, 2, 4].map((i) => scale[(degree - 1 + i) % 7])
  }
  const near = (classes, target, low, high) => {
    let best = null
    for (let p = low; p <= high; p++)
      if (classes.includes(p % 12) && (best === null || Math.abs(p - target) < Math.abs(best - target)))
        best = p
    return best
  }
  const note = (p, at, len) => ({ row: 'n' + p, at, value: len })
  const rhythms = [
    [[0, 6], [6, 6], [12, 4], [20, 4], [24, 8]],
    [[0, 4], [4, 4], [12, 8], [22, 6]],
    [[4, 4], [8, 4], [12, 8], [24, 4], [28, 4]],
    [[0, 8], [10, 4], [16, 4], [20, 8]],
    [[0, 3], [4, 3], [8, 6], [18, 4], [24, 6]],
  ]
  // One bar of rhythm and contour, repeated over the chords with a new ending each second bar.
  function hook(s, { from, to }, rng) {
    const rhythm = pick(rhythms, rng),
      scale = scaleOf(s)
    const contour = rhythm.map(() => Math.floor(rng() * 5) - 2)
    const clip = []
    let p = 67
    for (let b = 0; b < to - from; b++) {
      const bar = b % 4 === 3 ? pick(rhythms, rng) : rhythm
      bar.forEach(([t, len], i) => {
        const at = b * BAR + t,
          ending = b % 2 && i === bar.length - 1
        const target = near(scale, clamped(p + (contour[i % contour.length] || 1) * 2 + (ending ? 3 : 0), 60, 79), 60, 79)
        p = t % 8 === 0 ? near(tonesAt(s, from * BAR + at), target, 60, 79) : target
        clip.push(note(p, at, len))
      })
    }
    return clip
  }
  const clamped = (v, a, b) => Math.max(a, Math.min(b, v))
  function arp(s, { from, to }, rng) {
    const shape = pick([[0, 1, 2, 3], [0, 2, 1, 3], [3, 2, 1, 0], [0, 1, 3, 2]], rng),
      size = pick([2, 4], rng),
      clip = []
    for (let at = 0, i = 0; at < (to - from) * BAR; at += size, i++) {
      const tones = tonesAt(s, from * BAR + at)
      const root = near([tones[0]], 62, 57, 70)
      const ladder = [root, ...[1, 2].map((n) => root + ((tones[n] - tones[0] + 12) % 12)), root + 12]
      clip.push(note(ladder[shape[i % 4]], at, size))
    }
    return clip
  }
  // Roots under the kicks, so the low end moves with the drums.
  function bass(s, { from, to }, rng) {
    const clip = [],
      size = (to - from) * BAR
    let starts = Object.keys(s)
      .filter((k) => s[k] && laneOf(k) === 'd0' && isEvent(k))
      .map((k) => timeOf(k) - from * BAR)
      .filter((t) => t >= 0 && t < size)
      .sort((a, b) => a - b)
    if (!starts.length)
      for (let b = 0; b < size; b += BAR) starts.push(b, b + 12, b + 20)
    starts.forEach((at, i) => {
      const next = starts[i + 1] ?? size,
        tones = tonesAt(s, from * BAR + at)
      const root = near([tones[0]], 53, 48, 59)
      const fifth = near([tones[2]], root + 5, 48, 64)
      const p = i % 4 === 3 && rng() < 0.6 ? fifth : root
      clip.push(note(p, at, clamped(next - at, 1, 6)))
    })
    return clip
  }
  const melodies = { Hook: hook, Arp: arp, 'Bass line': bass }

  const fills = [
    ['........', '..x.xxxx', '........', '........'],
    ['x.....x.', '..xx..xx', '........', '........'],
    ['x..x..x.', '......xx', 'x.x.x...', '........'],
    ['........', 'x..x..xx', '..x..x..', '........'],
  ]
  // Rewrite the last two beats of a range.
  function fill(s, { to }, rng) {
    const map = arrange.events(s),
      from = to * BAR - 16
    for (const k in map) if (k[0] === 'd' && timeOf(k) >= from && timeOf(k) < to * BAR) delete map[k]
    pick(fills, rng).forEach((text, r) => {
      for (const t of line(text)) map['d' + r + '_' + (from + t)] = 1
    })
    return arrange.diff(s, map)
  }

  function varyDrums(s, map, from, to, rng) {
    const free = (r, t) => !map['d' + r + '_' + t]
    const hits = (r) =>
      Object.keys(map).filter((k) => laneOf(k) === 'd' + r && timeOf(k) >= from && timeOf(k) < to)
    if (![0, 1, 2, 3].some((r) => hits(r).length)) return
    for (let b = from; b < to; b += BAR) {
      // Kicks move on offbeats only, and the backbeat stays where it is.
      const spots = [6, 14, 20, 22, 30].filter((t) => free(0, b + t) && free(1, b + t))
      const loose = hits(0).filter((k) => timeOf(k) >= b && timeOf(k) < b + BAR && timeOf(k) % 8)
      if (loose.length && rng() < 0.5) delete map[pick(loose, rng)]
      if (spots.length) map['d0_' + (b + pick(spots, rng))] = 1
      const gaps = [2, 6, 10, 18, 26, 30].filter((t) => free(2, b + t))
      if (gaps.length && rng() < 0.8) map['d2_' + (b + pick(gaps, rng))] = 1
      if (rng() < 0.4 && free(1, b + 30)) map['d1_' + (b + 30)] = 1
    }
  }
  function varyChords(s, map, from, to, rng) {
    const list = Object.keys(map)
      .filter((k) => k[0] === 'c' && timeOf(k) >= from && timeOf(k) < to)
      .sort((a, b) => timeOf(a) - timeOf(b))
    if (!list.length) return
    // A chord two steps away shares two of its three notes.
    const relative = (code) => {
      const seventh = code > 7 ? 7 : 0
      return ((code - 1 - seventh + pick([2, 5], rng)) % 7) + 1 + seventh
    }
    const key = list.length > 1 ? pick(list.slice(1), rng) : list[0]
    const { start, len, code } = eventAt(key, map[key])
    if (list.length === 1 && len > 7) {
      const half = Math.floor(len / 8) * 4
      map[key] = packedChord(code, half)
      map['c_' + (start + half)] = packedChord(relative(code), len - half)
    } else map[key] = packedChord(relative(code), len)
  }
  function varyMelody(s, map, from, to, rng) {
    const scale = scaleOf(s)
    const list = Object.keys(map).filter((k) => k[0] === 'n' && timeOf(k) >= from && timeOf(k) < to)
    const count = Math.max(1, Math.round(list.length * 0.3))
    for (let i = 0; i < count && list.length; i++) {
      const key = list.splice(Math.floor(rng() * list.length), 1)[0]
      const p = +laneOf(key).slice(1),
        t = timeOf(key),
        len = map[key]
      const options = []
      for (let q = Math.max(48, p - 5); q <= Math.min(84, p + 5); q++) {
        const clash = Object.keys(map).some(
          (k) => laneOf(k) === 'n' + q && timeOf(k) < t + len && timeOf(k) + map[k] > t,
        )
        if (q !== p && scale.includes(q % 12) && !clash) options.push(q)
      }
      if (!options.length) continue
      delete map[key]
      map['n' + pick(options, rng) + '_' + t] = len
    }
  }
  function vary(s, { from, to, parts }, rng) {
    const map = arrange.events(s),
      a = from * BAR,
      b = to * BAR
    if (parts.includes('d')) varyDrums(s, map, a, b, rng)
    if (parts.includes('c')) varyChords(s, map, a, b, rng)
    if (parts.includes('n')) varyMelody(s, map, a, b, rng)
    return arrange.diff(s, map)
  }

  // A new key carries the melody along, note by note, on the same scale degree.
  function changeKey(s, key, minor) {
    const from = scaleOf(s),
      to = scaleOf({ key, minor })
    let shift = (key - s.key + 12) % 12
    if (shift > 6) shift -= 12
    const map = {}
    for (const [k, v] of Object.entries(arrange.events(s))) {
      if (k[0] !== 'n') {
        map[k] = v
        continue
      }
      const p = +laneOf(k).slice(1),
        degree = from.indexOf(p % 12)
      let q = p + shift
      if (degree >= 0) q = near([to[degree]], q, 36, 96)
      while (q > 84) q -= 12
      while (q < 48) q += 12
      const target = 'n' + q + '_' + timeOf(k)
      if (map[target]) return { key, minor }
      map[target] = v
    }
    const patch = arrange.diff(s, map, { key, minor })
    return merged(s, patch) ? patch : { key, minor }
  }
  function beat(s, rng) {
    const g = pick(grooves, rng),
      range = { from: 0, to: 4 }
    const degrees = pick(progressions[s.minor], rng)
    // A new beat starts clean, including bars kept beyond the end of the loop.
    let next = { ...s, bars: 4, bpm: g.bpm, swing: g.swing }
    for (const k in next) if (isEvent(k)) delete next[k]
    next = merged(next, arrange.write(next, range, 'd', drums(g, 4)))
    next = merged(next, arrange.write(next, range, 'c', chords(degrees, 4, false)))
    next = merged(next, arrange.write(next, range, 'n', hook(next, range, rng)))
    const { bars, bpm, swing } = next
    return { name: g.name, patch: arrange.diff(s, arrange.events(next), { bars, bpm, swing }) }
  }
  globalThis.ideas = { grooves, progressions, melodies, drums, chords, fill, vary, changeKey, beat, scaleOf }
})()
