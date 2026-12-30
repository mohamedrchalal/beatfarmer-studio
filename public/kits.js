// Knock, Dust and Heavy: drums built from equations and noise, then shaped like a mix.
// Every sound runs through EQ, saturation, three-band compression and a limiter. No recordings.
const ownKits = (() => {
  const sr = 48000,
    tau = Math.PI * 2,
    dB = (v) => 10 ** (v / 20)
  const random = (seed) => () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2147483648 - 1
  const fall = (t, d, shape = 1) => Math.exp(-((t / d) ** shape))
  const make = (seconds, fn) => {
    const n = Math.round(seconds * sr)
    return [0, 1].map((ch) => Float64Array.from({ length: n }, (_, i) => fn(i / sr, ch, i)))
  }
  const mix = (...parts) =>
    [0, 1].map((ch) => {
      const n = Math.max(...parts.map(([x]) => x[ch].length)),
        y = new Float64Array(n)
      for (const [x, level = 1, delay = 0] of parts) {
        const d = Math.round(delay * sr)
        for (let i = 0; i < x[ch].length && i + d < n; i++) y[i + d] += x[ch][i] * level
      }
      return y
    })
  const hiss = (seconds, seed, width = 1) => {
    const a = random(seed),
      n = Math.round(seconds * sr),
      out = [new Float64Array(n), new Float64Array(n)]
    for (let i = 0; i < n; i++) {
      const mid = a(),
        side = a() * width
      out[0][i] = (mid + side) / (1 + width)
      out[1][i] = (mid - side) / (1 + width)
    }
    return out
  }
  const shape = (x, fn) => x.map((c) => c.map((v, i) => v * fn(i / sr)))

  // Second-order filters
  function filter(x, type, freq, q = Math.SQRT1_2, gain = 0) {
    const w = (tau * Math.min(freq, sr * 0.49)) / sr,
      c = Math.cos(w),
      a = Math.sin(w) / (2 * q),
      A = 10 ** (gain / 40),
      s = 2 * Math.sqrt(A) * a
    const [b0, b1, b2, a0, a1, a2] = {
      low: [(1 - c) / 2, 1 - c, (1 - c) / 2, 1 + a, -2 * c, 1 - a],
      high: [(1 + c) / 2, -1 - c, (1 + c) / 2, 1 + a, -2 * c, 1 - a],
      bell: [1 + a * A, -2 * c, 1 - a * A, 1 + a / A, -2 * c, 1 - a / A],
      lowShelf: [
        A * (A + 1 - (A - 1) * c + s),
        2 * A * (A - 1 - (A + 1) * c),
        A * (A + 1 - (A - 1) * c - s),
        A + 1 + (A - 1) * c + s,
        -2 * (A - 1 + (A + 1) * c),
        A + 1 + (A - 1) * c - s,
      ],
      highShelf: [
        A * (A + 1 + (A - 1) * c + s),
        -2 * A * (A - 1 + (A + 1) * c),
        A * (A + 1 + (A - 1) * c - s),
        A + 1 - (A - 1) * c + s,
        2 * (A - 1 - (A + 1) * c),
        A + 1 - (A - 1) * c - s,
      ],
    }[type]
    return x.map((ch) => {
      const y = new Float64Array(ch.length)
      let x1 = 0,
        x2 = 0,
        y1 = 0,
        y2 = 0
      for (let i = 0; i < ch.length; i++) {
        const v = (b0 * ch[i] + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2) / a0
        x2 = x1
        x1 = ch[i]
        y2 = y1
        y1 = v
        y[i] = v
      }
      return y
    })
  }
  const twice = (x, type, f) => filter(filter(x, type, f), type, f)
  const eq = (x, ...steps) => steps.reduce((y, s) => filter(y, ...s), x)

  // Four times oversampled soft clipping, so the added harmonics do not fold back.
  const taps = 95,
    kernel = Float64Array.from({ length: taps }, (_, i) => {
      const n = i - (taps - 1) / 2,
        s = n ? Math.sin((Math.PI * n) / 4.4) / (Math.PI * n) : 1 / 4.4
      return s * (0.42 - 0.5 * Math.cos((tau * i) / (taps - 1)) + 0.08 * Math.cos((2 * tau * i) / (taps - 1)))
    })
  function saturate(x, drive, blend = 1, lean = 0) {
    const g = dB(drive),
      rest = Math.tanh(lean),
      half = (taps - 1) / 2
    return x.map((ch) => {
      const n = ch.length,
        up = new Float64Array(n * 4),
        y = new Float64Array(n)
      for (let i = 0; i < n * 4; i++) {
        let v = 0
        for (let k = (((i + half) % 4) + 4) % 4; k < taps; k += 4) {
          const j = (i + half - k) / 4
          if (j >= 0 && j < n) v += ch[j] * kernel[k]
        }
        up[i] = Math.tanh(v * 4 * g + lean) - rest
      }
      for (let i = 0; i < n; i++) {
        let v = 0
        for (let k = 0; k < taps; k++) {
          const j = i * 4 + half - k
          if (j >= 0 && j < n * 4) v += up[j] * kernel[k]
        }
        y[i] = ch[i] * (1 - blend) + (v / Math.tanh(g)) * blend
      }
      return y
    })
  }

  // One compressor: turns down what is over `over`, and lifts what is under `under`.
  function squeeze(x, { over = -18, ratio = 3, under = -40, lift = 0, attack = 5, release = 80, gain = 0 }) {
    const [l, r] = x,
      n = l.length,
      out = [new Float64Array(n), new Float64Array(n)],
      a = 1 - Math.exp(-1 / (attack * 0.001 * sr)),
      b = 1 - Math.exp(-1 / (release * 0.001 * sr))
    let env = 0
    for (let i = 0; i < n; i++) {
      const v = Math.max(Math.abs(l[i]), Math.abs(r[i]))
      env += (v > env ? a : b) * (v - env)
      const level = 20 * Math.log10(env + 1e-9)
      let g = gain
      if (level > over) g -= (level - over) * (1 - 1 / ratio)
      // The lift fades out again near silence, so tails still end.
      if (level < under) g += Math.min(lift, (under - level) * 0.6) * Math.max(0, Math.min(1, (level + 72) / 18))
      const k = dB(g)
      out[0][i] = l[i] * k
      out[1][i] = r[i] * k
    }
    return out
  }
  function multiband(x, [f1, f2], low, mid, high, amount = 1) {
    // Fourth-order crossovers. The low band takes the same phase turn as the upper split.
    const l = twice(x, 'low', f1),
      rest = twice(x, 'high', f1),
      lows = mix([twice(l, 'low', f2)], [twice(l, 'high', f2)]),
      wet = mix(
        [squeeze(lows, low)],
        [squeeze(twice(rest, 'low', f2), mid)],
        [squeeze(twice(rest, 'high', f2), high)],
      ),
      dry = mix([lows], [twice(rest, 'low', f2)], [twice(rest, 'high', f2)])
    return mix([wet, amount], [dry, 1 - amount])
  }
  function snap(x, amount) {
    // A fast follower minus a slow one marks the hit.
    const [l, r] = x,
      out = [l.slice(), r.slice()]
    let fast = 0,
      slow = 0
    for (let i = 0; i < l.length; i++) {
      const v = Math.max(Math.abs(l[i]), Math.abs(r[i]))
      fast += (v > fast ? 0.04 : 0.0012) * (v - fast)
      slow += (v > slow ? 0.0014 : 0.0012) * (v - slow)
      const g = dB(Math.min(9, 20 * Math.log10((fast + 1e-4) / (slow + 1e-4))) * amount)
      out[0][i] *= g
      out[1][i] *= g
    }
    return out
  }
  function crush(x, bits, rate) {
    const q = 2 ** (bits - 1)
    return x.map((ch) => {
      let hold = 0,
        next = 0
      return ch.map((v, i) => {
        if (i >= next) {
          hold = Math.round(v * q) / q
          next += sr / rate
        }
        return hold
      })
    })
  }
  function room(x, { time = 0.4, tone = 5000, level = 0.15, tail = 0.4, size = 1 }) {
    const lines = [557, 701, 839, 1009, 1187, 1361, 1559, 1753].map((n) => new Float64Array(Math.round(n * size))),
      gains = lines.map((d) => 0.001 ** (d.length / sr / time)),
      damp = 1 - Math.exp((-tau * tone) / sr),
      memory = new Float64Array(8),
      at = new Int32Array(8),
      n = x[0].length + Math.round(tail * sr),
      wet = [new Float64Array(n), new Float64Array(n)],
      source = filter(x, 'high', 260)
    for (let i = 0; i < n; i++) {
      let sum = 0
      for (let k = 0; k < 8; k++) {
        const v = lines[k][at[k]]
        memory[k] += damp * (v - memory[k])
        sum += memory[k] * gains[k]
        wet[k % 2][i] += (k % 4 < 2 ? 1 : -1) * v
      }
      for (let k = 0; k < 8; k++) {
        lines[k][at[k]] = (source[k % 2][i] || 0) + memory[k] * gains[k] - sum / 4
        at[k] = (at[k] + 1) % lines[k].length
      }
    }
    return mix([wet, level], [x])
  }
  const peak = (z) => z.reduce((m, ch) => ch.reduce((a, v) => Math.max(a, Math.abs(v)), m), 1e-9)
  const louder = (x, level) => x.map((ch) => ch.map((v) => v * level))
  // Let a source die away before it ends, so a room never outlives a hard stop.
  const taper = (x) =>
    x.map((ch) => ch.map((v, i) => v * Math.min(1, (1 - Math.cos((Math.PI * (ch.length - i)) / (ch.length * 0.35))) / 2 + (i < ch.length * 0.65))))
  function finish(x, { clip = 0, drive = 0, ceiling = -1 }) {
    // Round off the short peaks, look ahead 1.5 ms and turn down the rest, then trim, fade and set the peak.
    let y = filter(x, 'high', 22)
    if (clip) y = saturate(louder(y, 1 / peak(y)), clip)
    const g = dB(drive) / peak(y),
      n = y[0].length,
      ahead = 72,
      need = new Float64Array(n + ahead).fill(1)
    for (let i = 0; i < n; i++) need[i] = Math.min(1, 1 / (Math.max(Math.abs(y[0][i]), Math.abs(y[1][i])) * g + 1e-9))
    let now = 1
    const gain = new Float64Array(n)
    for (let i = 0; i < n; i++) {
      let low = 1
      for (let k = 0; k <= ahead; k++) if (need[i + k] < low) low = need[i + k]
      now += (low < now ? 0.06 : 0.0006) * (low - now)
      gain[i] = Math.min(now, need[i]) * g
    }
    y = y.map((ch) => ch.map((v, i) => v * gain[i]))
    const top = peak(y)
    let end = n
    while (end > 480 && Math.max(Math.abs(y[0][end - 1]), Math.abs(y[1][end - 1])) < top * 0.0008) end--
    const fade = Math.min(Math.round(end * 0.22), 24000),
      k = dB(ceiling) / top
    return y.map((ch) => ch.slice(0, end).map((v, i) => v * k * Math.min(1, (end - 1 - i) / fade, (i + 1) / 12)))
  }

  // Sources
  const sweep = (f0, drops) => (t) =>
    tau * drops.reduce((p, [a, d]) => p + a * d * (1 - Math.exp(-t / d)), f0 * t)
  function ring(seconds, modes) {
    // Each mode is one damped resonator per side.
    const n = Math.round(seconds * sr),
      out = [new Float64Array(n), new Float64Array(n)]
    for (const [f, d, level, phase = 0, side = 0] of modes)
      for (let ch = 0; ch < 2; ch++) {
        const w = (tau * f) / sr,
          r = Math.exp(-1 / (d * sr)),
          k = 2 * r * Math.cos(w),
          p = phase + side * (ch ? 1 : -1),
          y = out[ch]
        let y1 = Math.sin(p - w) / r,
          y2 = Math.sin(p - 2 * w) / (r * r)
        for (let i = 0; i < n; i++) {
          const v = k * y1 - r * r * y2
          y2 = y1
          y1 = v
          y[i] += v * level
        }
      }
    return out
  }
  const metal = (seconds, roots, seed) => {
    // Square-like stacks on unrelated roots, stopped below the top of the range.
    const rnd = random(seed),
      modes = []
    for (const f of roots)
      for (let h = 1; h * f < 19500; h += 2)
        if (h * f > 1500) modes.push([h * f, 40, 1 / h ** 0.55, rnd() * 3, rnd() * 0.6])
    return ring(seconds, modes)
  }
  const cymbal = (seconds, count, lo, hi, long, seed) => {
    const rnd = random(seed)
    return ring(
      seconds,
      Array.from({ length: count }, (_, i) => {
        const f = lo * (hi / lo) ** ((i + 0.5 + rnd() * 0.5) / count)
        return [f, long * (lo / f) ** 0.45 * (1 + rnd() * 0.45), 0.5 + 0.5 * Math.abs(rnd()), rnd() * 3, rnd() * 1.4]
      }),
    )
  }

  const sources = {
    knockKick() {
      const p = sweep(49, [[118, 0.034], [950, 0.0034]])
      return mix(
        [make(0.62, (t) => (Math.sin(p(t)) + 0.1 * Math.sin(2 * p(t))) * fall(t, 0.2, 1.7))],
        [filter(shape(hiss(0.03, 11, 0.3), (t) => fall(t, 0.0028)), 'high', 2600), 0.5],
      )
    },
    knockSnare() {
      const drop = (f) => sweep(f, [[f * 0.42, 0.011]]),
        a = drop(194),
        b = drop(322),
        c = drop(467)
      return mix(
        [make(0.4, (t) => Math.sin(a(t)) * fall(t, 0.085, 1.3) + 0.55 * Math.sin(b(t)) * fall(t, 0.05) + 0.25 * Math.sin(c(t)) * fall(t, 0.03)), 0.8],
        [eq(shape(hiss(0.42, 23, 0.7), (t) => 0.9 * fall(t, 0.016) + 0.62 * fall(t, 0.105, 1.25)), ['high', 1300], ['low', 13500], ['bell', 4200, 0.8, 4]), 3],
      )
    },
    knockHat() {
      return mix(
        [filter(shape(metal(0.22, [341, 453, 571, 618, 797, 911], 5), (t) => fall(t, 0.034, 0.85)), 'high', 7200), 0.32],
        [filter(shape(hiss(0.22, 31), (t) => fall(t, 0.004) + 0.45 * fall(t, 0.04)), 'high', 8600), 1.1],
      )
    },
    knockCrash() {
      return mix(
        [cymbal(2.6, 230, 1450, 15500, 0.95, 7), 0.07],
        [filter(shape(hiss(2.6, 43), (t) => (1 - fall(t, 0.004)) * (0.7 * fall(t, 0.05) + 0.42 * fall(t, 0.55))), 'high', 4300), 1.3],
      )
    },
    dustKick() {
      const p = sweep(61, [[74, 0.024], [420, 0.003]])
      return mix(
        [make(0.42, (t) => (Math.sin(p(t)) + 0.22 * Math.sin(2 * p(t)) * fall(t, 0.06) + 0.1 * Math.sin(3 * p(t)) * fall(t, 0.03)) * fall(t, 0.135, 1.35))],
        [eq(shape(hiss(0.09, 13, 0.4), (t) => fall(t, 0.013)), ['high', 260], ['low', 1500]), 1.4],
      )
    },
    dustSnare() {
      // The first modes of an ideal drum skin, with wires that follow the skin.
      const skin = [1, 1.593, 2.136, 2.296, 2.653, 2.918].map((r, i) => [173 * r, 0.105 / (1 + i * 0.45), 0.85 / (1 + i * 0.55), 1.2 + i, 0.1 * i])
      return mix(
        [ring(0.42, skin), 0.75],
        [eq(shape(hiss(0.42, 29, 0.5), (t) => 0.7 * fall(t, 0.02) + 0.5 * fall(t, 0.1)), ['high', 700], ['low', 6800], ['bell', 2300, 1, 5]), 3.2],
      )
    },
    dustHat() {
      return mix(
        [eq(shape(metal(0.3, [268, 359, 447, 503, 641, 727], 9), (t) => fall(t, 0.055, 0.9)), ['high', 4200], ['low', 9800]), 0.3],
        [eq(shape(hiss(0.3, 37), (t) => 0.8 * fall(t, 0.007) + 0.5 * fall(t, 0.06)), ['high', 5200], ['low', 10500]), 1.2],
      )
    },
    dustCrash() {
      const bells = [[742, 0.9, 1], [1187, 0.7, 0.8], [1861, 0.55, 0.7], [2693, 0.42, 0.5]].map(([f, d, a], i) => [f, d, a * 0.8, i, 0.4])
      return mix(
        [cymbal(2.4, 170, 900, 10500, 1.05, 19), 0.075],
        [ring(2.4, bells), 0.07],
        [eq(shape(hiss(2.4, 47), (t) => 0.5 * fall(t, 0.03) + 0.2 * fall(t, 0.5)), ['high', 2600], ['low', 9000]), 1],
      )
    },
    heavyKick() {
      const p = sweep(49, [[128, 0.03], [1300, 0.0022]])
      return mix(
        [make(1.7, (t) => Math.sin(p(t)) * (0.35 * fall(t, 0.07) + 0.8 * fall(t, 0.72, 1.35)))],
        [filter(shape(hiss(0.02, 17, 0.2), (t) => fall(t, 0.0018)), 'high', 3200), 0.55],
      )
    },
    heavySnare() {
      const p = sweep(228, [[150, 0.009]])
      const burst = (seed, d) => eq(shape(hiss(0.5, seed, 0.9), (t) => fall(t, d)), ['high', 950], ['low', 9500], ['bell', 1500, 1.1, 5])
      return mix(
        [make(0.5, (t) => Math.sin(p(t)) * fall(t, 0.06, 1.2)), 0.5],
        [burst(53, 0.006), 0.9],
        [burst(59, 0.006), 0.8, 0.0105],
        [burst(61, 0.007), 0.85, 0.0205],
        [burst(67, 0.1), 1, 0.031],
        [filter(shape(hiss(0.5, 71, 1), (t) => fall(t, 0.07)), 'high', 5200), 0.8],
      )
    },
    heavyHat() {
      return mix(
        [filter(shape(metal(0.13, [389, 509, 647, 733, 877, 1021], 15), (t) => fall(t, 0.019, 0.85)), 'high', 8800), 0.4],
        [filter(shape(hiss(0.13, 41), (t) => fall(t, 0.0025) + 0.4 * fall(t, 0.022)), 'high', 9800), 1.3],
      )
    },
    heavyCrash() {
      return mix(
        [cymbal(3.2, 260, 1900, 17000, 1.25, 25), 0.065],
        [filter(shape(hiss(3.2, 73), (t) => (1 - fall(t, 0.006)) * (0.55 * fall(t, 0.08) + 0.5 * fall(t, 0.8))), 'high', 5600), 1.5],
      )
    },
    bass() {
      // C2. High harmonics die first, like a filter closing.
      const f = 65.406
      return make(1.7, (t, ch) => {
        let v = 0
        for (let h = 1; h <= 40; h++)
          for (const cents of [-6, 5])
            v += (Math.sin(tau * f * h * 2 ** (cents / 1200) * t + (ch ? 0.5 : -0.5) * (h > 2) * Math.sign(cents)) / h) * fall(t, 1.1 / h ** 0.72)
        return (0.4 * v + 0.7 * Math.sin(tau * f * t) * fall(t, 0.9, 1.5)) * (1 - fall(t, 0.0015)) * Math.min(1, (1.7 - t) / 0.2)
      })
    },
    keys() {
      // C4, one sine bending another, with a short bright strike on top.
      const f = 261.626
      return make(2.8, (t, ch) => {
        const wide = 2 ** ((ch ? 3 : -3) / 1200),
          body = Math.sin(tau * f * t + (0.25 + 1.5 * fall(t, 0.35)) * Math.sin(tau * f * t) * fall(t, 1.6)),
          tine = Math.sin(tau * f * wide * t + 0.9 * fall(t, 0.07) * Math.sin(tau * f * 14 * t))
        return (0.72 * body * fall(t, 1.05) + 0.4 * tine * fall(t, 0.6)) * (1 - fall(t, 0.0012)) * Math.min(1, (2.8 - t) / 0.4)
      })
    },
  }

  // The mix: what each sound goes through.
  const tight = { over: -22, ratio: 4, under: -34, attack: 8, release: 70 },
    bright = { over: -26, ratio: 3.5, under: -36, attack: 1.5, release: 45 }
  const chains = {
    knockKick: (x) => {
      let y = eq(snap(x, 0.45), ['bell', 54, 1.1, 3], ['bell', 310, 1, -5], ['bell', 3600, 0.9, 5])
      y = saturate(y, 5, 0.55, 0.12)
      return multiband(y, [110, 2200], { ...tight, attack: 14, lift: 4, gain: 7 }, { ...tight, lift: 5, gain: 5 }, { ...bright, lift: 5, gain: 8 }, 0.7)
    },
    knockSnare: (x) => {
      let y = eq(snap(x, 0.5), ['high', 120], ['bell', 205, 1.2, 3], ['bell', 640, 1, -4], ['highShelf', 7000, 0.7, 4])
      y = saturate(y, 6, 0.5)
      y = multiband(y, [260, 3200], { ...tight, gain: 7 }, { ...tight, lift: 6, gain: 7 }, { ...bright, lift: 6, gain: 9 }, 0.75)
      return room(y, { time: 0.32, tone: 7000, level: 0.09, tail: 0.25, size: 0.7 })
    },
    knockHat: (x) => multiband(saturate(eq(x, ['bell', 9500, 0.9, 3]), 4, 0.4), [900, 9000], tight, { ...bright, lift: 5, gain: 7 }, { ...bright, lift: 6, gain: 8 }, 0.6),
    knockCrash: (x) => multiband(saturate(eq(x, ['high', 700], ['bell', 3300, 1, -3], ['highShelf', 9000, 0.7, 3]), 3, 0.4), [1200, 7000], tight, { ...tight, lift: 6, gain: 7 }, { ...bright, release: 140, lift: 7, gain: 8 }, 0.6),
    dustKick: (x) => {
      let y = crush(saturate(eq(x, ['bell', 82, 1, 4], ['bell', 420, 1, -3]), 8, 0.7, 0.2), 12, 26040)
      y = multiband(twice(y, 'low', 6200), [130, 1500], { ...tight, attack: 12, lift: 4, gain: 7 }, { ...tight, lift: 7, gain: 8 }, { ...bright, lift: 4, gain: 7 }, 0.7)
      return room(y, { time: 0.25, tone: 2600, level: 0.05, tail: 0.15, size: 0.6 })
    },
    dustSnare: (x) => {
      let y = crush(saturate(eq(x, ['high', 110], ['bell', 185, 1.2, 4], ['bell', 900, 1, -3]), 8, 0.65, 0.15), 12, 26040)
      y = multiband(filter(y, 'low', 8200), [240, 2400], { ...tight, gain: 7 }, { ...tight, lift: 8, gain: 8 }, { ...bright, lift: 6, gain: 8 }, 0.75)
      return room(y, { time: 0.4, tone: 3200, level: 0.12, tail: 0.3 })
    },
    dustHat: (x) => multiband(filter(crush(saturate(x, 7, 0.6), 11, 24000), 'low', 11000), [900, 6500], tight, { ...bright, lift: 6, gain: 7 }, { ...bright, lift: 5, gain: 7 }, 0.65),
    dustCrash: (x) => multiband(filter(crush(saturate(eq(x, ['high', 480]), 6, 0.55), 12, 26040), 'low', 10500), [900, 5000], tight, { ...tight, lift: 6, gain: 7 }, { ...bright, release: 140, lift: 6, gain: 7 }, 0.65),
    heavyKick: (x) => {
      let y = eq(snap(x, 0.35), ['bell', 49, 1, 2], ['bell', 230, 0.9, -2])
      y = saturate(y, 9, 0.6, 0.18)
      return multiband(y, [90, 1400], { ...tight, over: -16, ratio: 3, attack: 25, release: 160, lift: 3, gain: 5 }, { ...tight, lift: 8, gain: 8 }, { ...bright, lift: 5, gain: 8 }, 0.7)
    },
    heavySnare: (x) => {
      let y = eq(snap(x, 0.35), ['high', 150], ['bell', 235, 1.2, 3], ['bell', 720, 1, -3], ['highShelf', 8000, 0.7, 3])
      y = multiband(saturate(y, 7, 0.55), [300, 3500], { ...tight, gain: 7 }, { ...tight, lift: 8, gain: 8 }, { ...bright, lift: 7, gain: 9 }, 0.8)
      return room(y, { time: 0.7, tone: 8000, level: 0.13, tail: 0.55, size: 1.2 })
    },
    heavyHat: (x) => multiband(saturate(eq(snap(x, 0.3), ['highShelf', 10000, 0.7, 2]), 5, 0.4), [1500, 10000], tight, { ...bright, lift: 5, gain: 7 }, { ...bright, lift: 5, gain: 8 }, 0.6),
    heavyCrash: (x) => room(multiband(saturate(eq(x, ['high', 900], ['bell', 4000, 1, -3]), 4, 0.4), [1500, 8000], tight, { ...tight, lift: 7, gain: 7 }, { ...bright, release: 160, lift: 7, gain: 8 }, 0.65), { time: 1.4, tone: 9000, level: 0.08, tail: 0.5, size: 1.4 }),
    bass: (x) => multiband(saturate(eq(snap(x, 0.3), ['bell', 65, 1, 2], ['bell', 300, 1, -3], ['bell', 1100, 0.8, 3]), 9, 0.6, 0.15), [130, 1800], { ...tight, attack: 20, release: 140, lift: 3, gain: 6 }, { ...tight, release: 110, lift: 8, gain: 8 }, { ...bright, lift: 7, gain: 8 }, 0.75),
    keys: (x) => room(multiband(saturate(eq(x, ['bell', 420, 0.9, -2], ['highShelf', 5000, 0.7, 4]), 5, 0.5, 0.1), [220, 2600], tight, { ...tight, release: 160, lift: 5, gain: 6 }, { ...bright, release: 110, lift: 7, gain: 8 }, 0.65), { time: 0.9, tone: 5000, level: 0.07, tail: 0.3, size: 1.3 }),
  }
  // How hard each one hits the clipper and the limiter, in dB.
  const push = { knockKick: [7, 2], knockSnare: [9, 3], knockHat: [10, 3], knockCrash: [7, 2], dustKick: [7, 2], dustSnare: [9, 3], dustHat: [8, 3], dustCrash: [7, 2], heavyKick: [6, 2], heavySnare: [8, 3], heavyHat: [10, 3], heavyCrash: [6, 2], bass: [5, 2], keys: [5, 1] }
  const render = (name) => finish(chains[name](taper(sources[name]())), { clip: push[name][0], drive: push[name][1] }),
    dry = (name) => finish(taper(sources[name]()), {}),
    kit = (name) => ['Kick', 'Snare', 'Hat', 'Crash'].map((part) => render(name + part))
  return { names: Object.keys(sources), kits: ['knock', 'dust', 'heavy'], render, dry, kit }
})()
if (typeof module === 'object') module.exports = ownKits
// In the browser this file runs as a worker, so rendering never holds up the page.
else if (typeof document === 'undefined')
  onmessage = ({ data }) => {
    for (const id of data) {
      const drums = ownKits.kit(ownKits.kits[id - 5]).map((x) => x.map((ch) => Float32Array.from(ch)))
      postMessage({ id, drums }, drums.flat().map((ch) => ch.buffer))
    }
  }
