// Times and durations are always in 32nds. Grid and loop are view/playback limits.
const BAR = 32,
  MAX = 32 * BAR,
  UNIT = 2048
// Keep voice IDs stable when reading older patterns. Missing voices use the defaults.
const pitched = {
  0: 'Felt piano',
  1: 'Electric piano',
  2: 'Silk pad',
  3: 'Pluck',
  8: 'Marimba',
  9: 'Drawbar organ',
  10: 'Glass bells',
  11: 'Sub triangle',
}
const kits = {
  0: 'Original',
  1: 'Studio',
  3: ['Sub', 'Room', 'Open', 'Ride'],
  4: ['Punch', 'Rim', 'Tick', 'Splash'],
}
const settings = {
  bars: [1, 32, 1],
  grid: [8, 32, 16],
  bpm: [40, 240, 120],
  swing: [0, 60, 0],
  key: [0, 11, 0],
  minor: [0, 1, 0],
  instrument: [0, 11, 0],
  lead: [0, 11, 1],
  level: [0, 100, 55],
  leadLevel: [0, 100, 65],
  velocity: [1, 100, 75],
  drumLevel: [0, 100, 100],
  volume: [0, 1000, 0],
  pitch: [0, 2000, 0],
  filter: [50, 2000, 2000],
}
for (let i = 0; i < 4; i++) {
  settings['gain' + i] = [0, 100, 100]
  settings['hit' + i] = [0, 4, 1]
}
const initial = {
  ...Object.fromEntries(Object.entries(settings).map(([k, x]) => [k, x[2]])),
  wave: 'sawtooth',
}
const isEvent = (k) => /^(c|d[0-3]|n(?:4[89]|[5-7]\d|8[0-4]))_(0|[1-9]\d{0,3})$/.test(k)
const laneOf = (k) => k.split('_')[0],
  timeOf = (k) => +k.split('_')[1]
const lengthOf = (k, v) => (k[0] === 'd' ? 1 : v % UNIT)
const packedChord = (code, len) => code * UNIT + len
const eventAt = (k, v) => ({
  key: k,
  row: laneOf(k),
  start: timeOf(k),
  len: lengthOf(k, v),
  code: Math.floor(v / UNIT),
})
function valid(k, v) {
  if (k === 'wave') return ['triangle', 'square', 'sawtooth', 'sine'].includes(v)
  if (!Number.isInteger(v)) return false
  if (k === 'lead' || k === 'instrument') return Object.hasOwn(pitched, v)
  if (/^hit[0-3]$/.test(k)) return Object.hasOwn(kits, v)
  if (k === 'grid') return [8, 16, 32].includes(v)
  if (k === 'pitch' && v > 0 && v < 20) return false
  if (Object.hasOwn(settings, k)) return v >= settings[k][0] && v <= settings[k][1]
  if (!isEvent(k) || timeOf(k) >= MAX) return false
  if (!v) return true
  if (k[0] === 'd') return v === 1
  const { start, len, code } = eventAt(k, v)
  return len > 0 && start + len <= MAX && (k[0] === 'n' ? code === 0 : code >= 1 && code <= 14)
}
function merged(s, patch) {
  const next = { ...s }
  for (const [k, v] of Object.entries(patch)) {
    if (!valid(k, v)) return null
    if (!v && isEvent(k)) delete next[k]
    else next[k] = v
  }
  const ends = {}
  for (const k of Object.keys(next)
    .filter((k) => /^[nc].*_/.test(k))
    .sort((a, b) => timeOf(a) - timeOf(b))) {
    const { row, start, len } = eventAt(k, next[k])
    if (ends[row] > start) return null
    ends[row] = start + len
  }
  return next
}
function upgrade(old) {
  const s = { ...initial }
  for (const k in initial) if (Object.hasOwn(old, k) && valid(k, old[k])) s[k] = old[k]
  if (old.length === 8 || old.length === 16) s.bars = old.length / 8
  if (valid('hit0', old.kit)) for (let r = 0; r < 4; r++) s['hit' + r] = old.kit
  for (let x = 0; x < 16; x++) {
    for (let r = 0; r < 4; r++)
      if (old['p' + (32 * (x >> 3) + 8 * r + (x % 8))]) s['d' + r + '_' + 4 * x] = 1
    const c = old['c' + x]
    if (c > 0 && c <= 14) {
      let n = 1
      while (x + n < 16 && old['c' + (x + n)] === -1) n++
      s['c_' + 4 * x] = packedChord(c, n * 4)
    }
  }
  for (let p = 48; p <= 84; p++) {
    let end = 32
    for (let x = 31; x >= 0; x--) {
      const len = old['n' + p + '_' + x]
      if (len > 0) {
        s['n' + p + '_' + x * 2] = Math.min(len, end - x) * 2
        end = x
      }
    }
  }
  return s
}
globalThis.patternModel = { upgrade, merged, initial, valid }
