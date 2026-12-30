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
  12: 'Wavetable',
}
const WT = 12
// Times in ms, modulation depths in percent, cutoff in Hz, LFO rate in tenths of Hz.
const patchSpec = {
  wtTable: [0, 5], wtPosition: [0, 100], wtMotion: [-100, 100],
  wtRate: [1, 120], wtDepth: [0, 50],
  wtVoices: [1, 5], wtDetune: [0, 30], wtWidth: [0, 100],
  wtCut: [80, 16000], wtRes: [0, 100], wtSweep: [-48, 48],
}
for (const name of ['amp', 'scan', 'tone']) {
  for (const stage of ['A','D','S','R'])
    patchSpec[name + stage] = stage === 'S' ? [0, 100] : stage === 'R' ? [8, 1800] : [3, 1500]
}
const preset = (core, amp, scan, tone) => {
  const values = [...core, ...amp, ...scan, ...tone]
  return Object.fromEntries(Object.keys(patchSpec).map((key, i) => [key, values[i]]))
}
const patches = {
  Keys: preset([0, 29, 38, 17, 4, 1, 4, 52, 4100, 12, 10],
    [7, 490, 30, 300], [6, 420, 8, 250], [5, 300, 15, 220]),
  Bass: preset([1, 22, 32, 12, 0, 1, 0, 0, 380, 30, 21],
    [5, 165, 77, 82], [5, 160, 0, 90], [4, 125, 0, 80]),
  Pluck: preset([2, 39, 53, 29, 2, 1, 0, 0, 2200, 37, 27],
    [4, 245, 0, 110], [4, 150, 0, 100], [5, 145, 0, 110]),
  Pad: preset([3, 38, 31, 4, 22, 5, 15, 95, 1900, 18, 14],
    [420, 770, 80, 1250], [840, 730, 52, 800], [660, 900, 65, 950]),
  Lead: preset([4, 64, -40, 53, 13, 3, 9, 58, 6500, 24, 8],
    [19, 105, 88, 160], [20, 210, 14, 180], [24, 145, 52, 150]),
}
const kits = {
  0: 'Original',
  1: 'Studio',
  3: ['Sub', 'Room', 'Open', 'Ride'],
  4: ['Punch', 'Rim', 'Tick', 'Splash'],
  5: 'Knock',
  6: 'Dust',
  7: 'Heavy',
}
const settings = {
  bars: [1, 32, 1],
  grid: [8, 32, 16],
  bpm: [40, 240, 120],
  swing: [0, 60, 0],
  key: [0, 11, 0],
  minor: [0, 1, 0],
  instrument: [0, WT, 0],
  lead: [0, WT, 1],
  level: [0, 100, 55],
  leadLevel: [0, 100, 65],
  velocity: [1, 100, 75],
  drumLevel: [0, 100, 100],
}
for (let i = 0; i < 4; i++) {
  settings['gain' + i] = [0, 100, 100]
  settings['hit' + i] = [0, 4, 1]
}
const initial = {
  ...Object.fromEntries(Object.entries(settings).map(([k, x]) => [k, x[2]])),
  ...patches.Keys,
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
  if (!Number.isInteger(v)) return false
  if (Object.hasOwn(patchSpec, k)) return v >= patchSpec[k][0] && v <= patchSpec[k][1]
  if (k === 'lead' || k === 'instrument') return Object.hasOwn(pitched, v)
  if (/^hit[0-3]$/.test(k)) return Object.hasOwn(kits, v)
  if (k === 'grid') return [8, 16, 32].includes(v)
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
// SQLite already stores 32nd-note events. Never apply the old 16-step conversion here.
function restore(snapshot) {
  const state = { ...initial }
  const stamps = {}
  for (const [key, value] of Object.entries(snapshot.state))
    if (valid(key, value)) state[key] = value
  for (const [key, value] of Object.entries(snapshot.stamps))
    if (Object.hasOwn(initial, key) || isEvent(key)) stamps[key] = value
  return {rev: snapshot.rev, state, stamps}
}
globalThis.patternModel = { upgrade, merged, initial, valid, restore, patches, patchSpec }
