// Whole-bar edits. Each function returns one patch, so each edit is one undo step.
;(() => {
  const PARTS = ['d', 'c', 'n']
  const inParts = (key, parts) => isEvent(key) && parts.includes(key[0])
  const setLength = (key, value, len) =>
    key[0] === 'd' ? 1 : packedChord(Math.floor(value / UNIT), len)
  const events = (s) => Object.fromEntries(Object.entries(s).filter(([k, v]) => isEvent(k) && v))
  const moved = (key, start) => laneOf(key) + '_' + start

  function diff(s, next, extra = {}) {
    const patch = {}
    for (const k in s) if (isEvent(k) && s[k] && !next[k]) patch[k] = 0
    for (const k in next) if (s[k] !== next[k]) patch[k] = next[k]
    for (const k in extra) if (s[k] !== extra[k]) patch[k] = extra[k]
    return patch
  }
  // Events that start between two ticks, measured from the first. Held notes end with the range.
  function take(s, parts, from, to) {
    const clip = []
    for (const [key, value] of Object.entries(events(s))) {
      const start = timeOf(key)
      if (!inParts(key, parts) || start < from || start >= to) continue
      const len = Math.min(lengthOf(key, value), to - start)
      clip.push({ row: laneOf(key), at: start - from, value: setLength(key, value, len) })
    }
    return clip
  }
  // Empty a range. A note held into it stops at its edge.
  function clean(map, parts, from, to) {
    for (const key of Object.keys(map)) {
      if (!inParts(key, parts)) continue
      const start = timeOf(key),
        end = start + lengthOf(key, map[key])
      if (start >= from && start < to) delete map[key]
      else if (start < from && end > from) map[key] = setLength(key, map[key], from - start)
    }
  }
  function put(map, clip, at, end = MAX) {
    for (const { row, at: offset, value } of clip) {
      const start = at + offset
      if (start >= end) continue
      const key = row + '_' + start
      map[key] = setLength(key, value, Math.min(lengthOf(key, value), end - start))
    }
  }
  const all = (parts) => PARTS.every((p) => parts.includes(p))

  // Whole bars push the later ones along. One part is written over the bars that follow it.
  function duplicate(s, { from, to, parts }) {
    const n = to - from,
      size = n * BAR,
      end = to * BAR
    const bars = all(parts) ? s.bars + n : Math.max(s.bars, to + n)
    if (bars > 32) return null
    const map = events(s),
      clip = take(s, parts, from * BAR, end)
    if (all(parts)) {
      clean(map, PARTS, end, end)
      const later = Object.entries(map).filter(([k]) => timeOf(k) >= end)
      for (const [k] of later) delete map[k]
      put(map, later.map(([k, value]) => ({ row: laneOf(k), at: timeOf(k), value })), size)
    } else clean(map, parts, end, end + size)
    put(map, clip, end)
    return diff(s, map, { bars })
  }
  function repeatToEnd(s, { from, to, parts }) {
    if (to >= s.bars) return null
    const map = events(s),
      stop = s.bars * BAR
    const clip = take(s, parts, from * BAR, to * BAR)
    clean(map, parts, to * BAR, stop)
    for (let at = to * BAR; at < stop; at += (to - from) * BAR) put(map, clip, at, stop)
    return diff(s, map)
  }
  function paste(s, { clip, bars: n, parts }, at) {
    if (at + n > 32) return null
    const map = events(s)
    clean(map, parts, at * BAR, (at + n) * BAR)
    put(map, clip, at * BAR)
    return diff(s, map, { bars: Math.max(s.bars, at + n) })
  }
  function clear(s, { from, to, parts }) {
    const map = events(s)
    clean(map, parts, from * BAR, to * BAR)
    return diff(s, map)
  }
  function removeBars(s, { from, to }) {
    const n = to - from
    if (n >= s.bars) return null
    const map = events(s)
    clean(map, PARTS, from * BAR, to * BAR)
    const later = Object.entries(map).filter(([k]) => timeOf(k) >= to * BAR)
    for (const [k] of later) delete map[k]
    for (const [k, value] of later) map[moved(k, timeOf(k) - n * BAR)] = value
    return diff(s, map, { bars: s.bars - n })
  }
  // Replace one part of a range with freshly written events.
  function write(s, { from, to }, part, clip, extra) {
    const map = events(s)
    clean(map, [part], from * BAR, to * BAR)
    put(map, clip, from * BAR, to * BAR)
    return diff(s, map, extra)
  }
  globalThis.arrange = {
    PARTS, take, duplicate, repeatToEnd, paste, clear, removeBars, write, diff, events,
  }
})()
