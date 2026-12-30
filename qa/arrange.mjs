import assert from 'node:assert/strict'
import '../public/model.js'
// The browser loads these as scripts that share one scope. Node needs that scope spelled out.
import { readFileSync } from 'node:fs'
import vm from 'node:vm'
const context = vm.createContext({})
for (const f of ['model', 'arrange', 'ideas'])
  vm.runInContext(readFileSync(new URL('../public/' + f + '.js', import.meta.url), 'utf8'), context)
const get = (code) => vm.runInContext(code, context)
const { arrange, ideas, patternModel } = context
const { initial, merged, valid } = patternModel
const plain = (x) => JSON.parse(JSON.stringify(x))
const make = (events) => {
  const s = merged(initial, events)
  assert(s, 'Bad fixture ' + JSON.stringify(events))
  return s
}
const apply = (s, patch) => {
  assert(patch, 'No patch')
  const next = merged(s, patch)
  assert(next, 'Rejected patch ' + JSON.stringify(patch).slice(0, 300))
  return next
}
const events = (s) => plain(arrange.events(s))
const chord = (code, len) => code * 2048 + len
const all = ['d', 'c', 'n']

// Duplicate doubles the loop, and one undo step restores it.
let s = make({ bars: 1, d0_0: 1, d1_8: 1, c_0: chord(2, 32), n60_28: 4 })
let next = apply(s, arrange.duplicate(s, { from: 0, to: 1, parts: all }))
assert.equal(next.bars, 2)
assert.deepEqual(events(next), {
  d0_0: 1, d1_8: 1, c_0: chord(2, 32), n60_28: 4,
  d0_32: 1, d1_40: 1, c_32: chord(2, 32), n60_60: 4,
})
// Whole bars push later bars along, including a bar kept beyond the end of the loop.
s = make({ bars: 2, d0_0: 1, d1_32: 1, d2_64: 1 })
next = apply(s, arrange.duplicate(s, { from: 0, to: 1, parts: all }))
assert.deepEqual([next.bars, events(next)], [3, { d0_0: 1, d0_32: 1, d1_64: 1, d2_96: 1 }])
// One part is written over what follows. The other parts stay.
s = make({ bars: 2, d0_0: 1, d0_40: 1, n60_32: 4 })
next = apply(s, arrange.duplicate(s, { from: 0, to: 1, parts: ['d'] }))
assert.deepEqual([next.bars, events(next)], [2, { d0_0: 1, d0_32: 1, n60_32: 4 }])
// A chord held over the edge stops there instead of colliding with the copy.
s = make({ bars: 2, c_0: chord(1, 48), c_48: chord(4, 16) })
next = apply(s, arrange.duplicate(s, { from: 0, to: 1, parts: all }))
assert.deepEqual(events(next), {
  c_0: chord(1, 32), c_32: chord(1, 32), c_80: chord(4, 16),
})
// Repeat to end fills whole and partial repeats, and stops at the loop.
s = make({ bars: 5, d0_0: 1, d1_32: 1, n60_60: 4, d3_150: 1 })
next = apply(s, arrange.repeatToEnd(s, { from: 0, to: 2, parts: ['d'] }))
assert.deepEqual(events(next), {
  d0_0: 1, d1_32: 1, n60_60: 4, d0_64: 1, d1_96: 1, d0_128: 1,
})
assert.equal(arrange.repeatToEnd(s, { from: 3, to: 5, parts: all }), null)
// Delete closes the gap.
s = make({ bars: 3, d0_0: 1, c_16: chord(1, 40), d1_32: 1, d2_64: 1 })
next = apply(s, arrange.removeBars(s, { from: 1, to: 2 }))
assert.deepEqual([next.bars, events(next)], [2, { d0_0: 1, c_16: chord(1, 16), d2_32: 1 }])
assert.equal(arrange.removeBars(s, { from: 0, to: 3 }), null)
// Paste grows the loop when it has to, up to 32 bars.
s = make({ bars: 1, d0_0: 1, n60_4: 4 })
const copy = { clip: arrange.take(s, ['n'], 0, 32), bars: 1, parts: ['n'] }
next = apply(s, arrange.paste(s, copy, 1))
assert.deepEqual([next.bars, events(next)], [2, { d0_0: 1, n60_4: 4, n60_36: 4 }])
assert.equal(arrange.paste(s, copy, 32), null)
s = make({ bars: 17 })
assert.equal(arrange.duplicate(s, { from: 0, to: 17, parts: all }), null)
s = make({ bars: 16, d0_0: 1, d0_1000: 1 })
next = apply(s, arrange.duplicate(s, { from: 0, to: 16, parts: all }))
assert.deepEqual([next.bars, events(next)], [32, { d0_0: 1, d0_512: 1 }])
console.log('bars: duplicate, push along, one part, held notes, repeat, delete, paste, 32-bar limit')

// Every idea in every key must be a valid edit in the range it was asked for.
let seed = 1
const rng = () => (seed = (Math.imul(seed, 48271) >>> 0) % 2147483647) / 2147483647
let tried = 0
for (let key = 0; key < 12; key++)
  for (const minor of [0, 1])
    for (const bars of [1, 2, 3, 4, 8]) {
      const range = { from: 1, to: 1 + bars }
      let s = make({ bars: bars + 2, key, minor, d0_0: 1, n60_0: 40, c_0: chord(3, 50) })
      const g = ideas.grooves[tried % 8]
      s = apply(s, arrange.write(s, range, 'd', ideas.drums(g, bars)))
      s = apply(s, arrange.write(s, range, 'c', ideas.chords(ideas.progressions[minor][tried % 6], bars, tried % 2)))
      const scale = plain(ideas.scaleOf(s))
      for (const make of Object.values(ideas.melodies)) {
        const patch = arrange.write(s, range, 'n', make(s, range, rng))
        const after = apply(s, patch)
        const notes = Object.keys(events(after)).filter((k) => k[0] === 'n' && k !== 'n60_0')
        assert(notes.length >= bars, 'Too few notes')
        for (const k of notes) {
          const [p, t] = k.slice(1).split('_').map(Number)
          assert(t >= 32 && t + after[k] <= 32 * (1 + bars), 'Outside the range ' + k)
          assert(scale.includes(p % 12), 'Out of key ' + k)
        }
        for (const parts of [['d'], ['c'], ['n'], all]) {
          const varied = apply(after, ideas.vary(after, { ...range, parts }, rng))
          assert.notDeepEqual(events(varied), events(after), 'Vary changed nothing ' + parts)
          for (const k of Object.keys(events(varied)))
            if (!parts.includes(k[0])) assert.equal(varied[k], after[k])
          tried++
        }
        const moved = apply(after, ideas.changeKey(after, (key + 5) % 12, 1 - minor))
        const next = plain(ideas.scaleOf(moved))
        const strays = Object.keys(events(moved)).filter(
          (k) => k[0] === 'n' && !k.endsWith('_0') && !next.includes(+k.slice(1).split('_')[0] % 12),
        )
        assert.deepEqual(strays, [])
        assert.equal(
          Object.keys(events(moved)).length,
          Object.keys(events(after)).length,
        )
      }
      s = apply(s, ideas.fill(s, range, rng))
      assert(Object.keys(events(s)).some((k) => k.startsWith('d1_') && +k.split('_')[1] >= 32 * (1 + bars) - 16))
    }
for (let i = 0; i < 40; i++) {
  const { patch } = ideas.beat({ ...initial, minor: i % 2, key: i % 12 }, rng)
  const s = apply({ ...initial, minor: i % 2, key: i % 12 }, patch)
  assert.equal(s.bars, 4)
  for (const p of all) assert(Object.keys(events(s)).some((k) => k[0] === p))
}
assert.equal(get('typeof valid'), 'function')
assert(valid('bars', 4))
console.log('ideas: ' + tried + ' variations valid in 24 keys, and 40 whole beats')
