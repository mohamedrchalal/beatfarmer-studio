// Synthesize four stereo percussion voices at 48 kHz. Each call resets the seed.
function renderStudioKit() {
  const sr = 48000,
    tau = Math.PI * 2
  let seed = 153
  const noise = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2147483648 - 1
  const decay = (t, d) => Math.exp(-t / d),
    sin = Math.sin
  function noiseBand(lo, hi) {
    let a = 0,
      b = 0
    const x = 1 - decay(tau * lo, sr),
      y = 1 - decay(tau * hi, sr)
    return (n) => {
      a += x * (n - a)
      b += y * (n - b)
      return b - a
    }
  }
  const drums = []
  for (let r = 0; r < 4; r++) {
    const count = Math.round(sr * [0.72, 0.62, 0.24, 2.5][r]),
      data = new Float64Array(count * 2)
    const modes = Array.from({ length: 43 }, (_, j) => [
      tau * (2700 + j * 281 + noise() * 125),
      noise() * 3,
      noise() * 0.45,
    ])
    for (let ch = 0; ch < 2; ch++) {
      const band = noiseBand([1800, 1050, 6800, 4200][r], 16000),
        body = noiseBand(350, 3700)
      let dc = 0
      for (let i = 0; i < count; i++) {
        const t = i / sr,
          n = noise(),
          air = band(n),
          mid = body(n),
          side = ch ? 1 : -1
        let x
        if (!r) {
          const p = tau * (48 * t + 2.4 * (1 - decay(t, 0.026)) + 0.68 * (1 - decay(t, 0.004)))
          x =
            Math.tanh(1.8 * (sin(p) + 0.13 * sin(2 * p) * decay(t, 0.12))) * decay(t, 0.145) +
            0.38 * air * decay(t, 0.008)
        } else if (r === 1) {
          const p = tau * (185 * t + 0.92 * (1 - decay(t, 0.018)))
          x =
            (sin(p) * 0.76 + 0.26 * sin(p * 1.64)) * decay(t, 0.068) + air * 0.82 * decay(t, 0.081)
          for (const d of [0, 0.009, 0.018, 0.029 + side * 0.001])
            if (t >= d) x += mid * 1.24 * decay(t - d, d > 0.02 ? 0.065 : 0.009)
        } else {
          let metal = 0
          for (const [f, p, w] of modes)
            metal +=
              sin(f * t + p) * (0.7 + w * side) * decay(t, (r === 2 ? 0.035 : 0.42) * (1 + w))
          x =
            metal * 0.072 + air * (1.4 * decay(t, r === 2 ? 0.034 : 0.36) + 0.51 * decay(t, 0.012))
          if (r === 3) x += mid * 0.27 * decay(t, 0.46)
        }
        dc += 0.001 * (x - dc)
        data[i * 2 + ch] = Math.tanh(x - dc) * Math.min(1, t * 4000, (count - i - 1) / (0.026 * sr))
      }
    }
    const peak = data.reduce((a, x) => Math.max(a, Math.abs(x)), 0)
    const samples = new Int16Array(data.length)
    data.forEach((x, i) => (samples[i] = Math.round((x / peak) * [20100, 15200, 24400, 13700][r])))
    drums.push(samples)
  }
  return drums
}
