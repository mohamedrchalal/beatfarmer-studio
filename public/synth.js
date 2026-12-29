// Shared by the canvas, the audio thread and the offline measurements.
;(() => {
  const size = 2048, stride = size + 1, frames = 33
  const names = ['Tines', 'Reed', 'Prism', 'Veil', 'Pulse', 'Hollow']
  const limits = [64, 32, 16, 8]
  const tau = Math.PI * 2
  const clamp01 = x => Math.max(0, Math.min(1, x))
  const hz = midi => 440 * 2 ** ((midi - 69) / 12)
  const octave = midi => Math.max(0, Math.min(3, Math.floor((midi - 48) / 12)))

  // Six families of Fourier coefficients. All retain the fundamental.
  function weight(table, n, x) {
    if (n === 1) return 1
    const bell = (center, width) => Math.exp(-(((n - center) / width) ** 2))
    switch (table) {
      case 0: return (0.6 * bell(2 + x * 4, 1.2) + 0.35 * bell(6 + x * 9, 1.4)) / Math.sqrt(n)
      case 1: return (n % 2 ? 1 : x) * 1.65 / n ** (2.2 - 1.3 * x)
      case 2: return (0.25 + 2.6 * bell(3 + x * 24, 2.2)) / n ** 0.81
      case 3: return Math.cos(0.45 * n + 5 * x) * (0.8 + x) / n ** 1.14
      case 4: return 1.65 * Math.sin(Math.PI * n * (0.08 + 0.42 * x)) / n ** 0.87
      case 5: return n % 2 ? Math.cos(n * x * 1.7) / Math.sqrt(n) : 0
    }
  }

  function build() {
    const basis = Array.from({length:65}, (_, n) =>
      Float32Array.from({length:size}, (_, i) => Math.sin(tau * n * i / size)))
    return names.map((_, table) => {
      const levels = limits.map(() => new Float32Array(frames * stride))
      const sum = new Float64Array(size)
      for (let f = 0; f < frames; f++) {
        sum.fill(0)
        let band = levels.length - 1
        for (let n = 1; n <= limits[0]; n++) {
          const a = weight(table, n, f / (frames - 1))
          const partial = basis[n]
          for (let i = 0; i < size; i++) sum[i] += a * partial[i]
          if (n !== limits[band]) continue
          let peak = 0
          for (let i = 0; i < size; i++) peak = Math.max(peak, Math.abs(sum[i]))
          const dst = levels[band--], start = f * stride
          for (let i = 0; i < size; i++) dst[start+i] = sum[i] / peak
          dst[start+size] = dst[start]
        }
      }
      return levels
    })
  }

  // Bilinear interpolation in phase and frame position, including the last frame.
  function sample(data, phase, position) {
    const i = phase | 0, frac = phase - i
    const f = Math.min(frames - 2, position | 0), at = i + f * stride
    const a = data[at] + frac * (data[at + 1] - data[at])
    const b = data[at+stride] + frac * (data[at+stride+1] - data[at+stride])
    return a + (position - f) * (b - a)
  }

  function env(time, gate, attack, decay, sustain, release) {
    const held = Math.min(time, gate)
    const value = held < attack ? held / attack :
      1 - Math.min(1, (held - attack) / decay) * (1 - sustain / 100)
    return time <= gate ? value : value * Math.max(0, 1 - (time - gate) / release)
  }
  function position(p, t, gate) {
    const envelope = env(t, gate, p.scanA, p.scanD, p.scanS, p.scanR)
    const lfo = Math.sin(tau * t * p.wtRate / 10000)
    return (frames - 1) * clamp01((p.wtPosition + envelope*p.wtMotion + lfo*p.wtDepth) / 100)
  }

  class Voice {
    constructor(event, midi, rate, bank, p) {
      this.rate = rate
      this.id = event.id
      this.start = event.at
      this.end = this.cut = Infinity
      this.lane = event.lane
      this.midi = midi
      this.table = p.wtTable
      this.band = octave(midi)
      this.data = bank[this.table][this.band]
      this.count = p.wtVoices
      this.level = event.level * 0.255 / Math.sqrt(this.count)
      this.phase = new Float64Array(this.count)
      this.inc = new Float64Array(this.count)
      this.pan = new Float64Array(this.count)
      this.step = size * hz(midi) / rate
      this.pos = position(p, 0, Infinity)
      this.amp = 0
      this.g = Math.tan(Math.PI * p.wtCut / rate)
      this.k = 1 / (0.62 + p.wtRes * 0.045)
      this.l1 = this.l2 = this.r1 = this.r2 = 0
      for (let i = 0; i < this.count; i++) {
        this.phase[i] = size * ((i * 0.381966) % 1)
        this.pan[i] = this.spread(i) * p.wtWidth / 100
      }
    }
    spread(i) {
      return this.count === 1 ? 0 : 2 * i / (this.count - 1) - 1
    }
    render(outputs, block, p) {
      const [left, right] = outputs[this.lane]
      const rate = this.rate, scale = 1000 / rate
      const last = Math.min(this.end + Math.ceil(p.ampR / scale), this.cut + Math.ceil(8 / scale))
      const gate = (this.end - this.start) * scale
      const stop = Math.min(left.length, last - block)
      if (block + left.length <= this.start) return true
      for (let i = 0; i < this.count; i++) {
        this.inc[i] = this.step * 2 ** (p.wtDetune * this.spread(i) / 1200)
        this.pan[i] += (this.spread(i) * p.wtWidth / 100 - this.pan[i]) * 0.2
      }
      // Ramp the modulation signals between 16-sample control points.
      for (let offset = Math.max(0, this.start - block); offset < stop;) {
        const next = Math.min(stop, offset + 16)
        const n = next - offset
        const time = (block + next - this.start) * scale
        const level = env(time,gate,p.ampA,p.ampD,p.ampS,p.ampR)
        const damp = clamp01(1 - (block + next - this.cut) * scale / 8)
        const gain = this.level * level * damp
        const da = (gain - this.amp) / n
        const dp = Math.max(-1,Math.min(1,position(p,time,gate)-this.pos)) / n
        const tone = env(time,gate,p.toneA,p.toneD,p.toneS,p.toneR)
        const cutoff = Math.max(35, Math.min(rate * 0.43,p.wtCut * 2 ** (p.wtSweep * tone / 12)))
        const dg = (Math.tan(Math.PI * cutoff / rate) - this.g) / n
        const dk = (1 / (0.62 + p.wtRes * 0.045) - this.k) / n
        for (; offset < next; offset++) {
          let l = 0, r = 0
          for (let j = 0; j < this.count; j++) {
            const v = sample(this.data, this.phase[j], this.pos)
            this.phase[j] += this.inc[j]
            if (this.phase[j] >= size) this.phase[j] -= size
            l += v * (1 - this.pan[j])
            r += v * (1 + this.pan[j])
          }
          // Stereo topology-preserving state-variable low-pass.
          const g = this.g, a = 1 / (1 + g * (g + this.k))
          const lb = a * (this.l1 + g * (l - this.l2))
          const rb = a * (this.r1 + g * (r - this.r2))
          const lp = this.l2 + g * lb, rp = this.r2 + g * rb
          this.l1 = 2*lb - this.l1
          this.l2 = 2*lp - this.l2
          this.r1 = 2*rb - this.r1
          this.r2 = 2*rp - this.r2
          left[offset] += lp * this.amp
          right[offset] += rp * this.amp
          this.amp += da
          this.pos += dp
          this.g += dg
          this.k += dk
        }
      }
      return last > block + left.length
    }
  }
  globalThis.Wavetable = {build, size, frames, names, limits, sample, position, env, octave, Voice}
  if (typeof AudioWorkletProcessor === 'undefined') return
  class SynthProcessor extends AudioWorkletProcessor {
    constructor(options) {
      super()
      const {bank, patch, score} = options.processorOptions
      this.bank = bank
      this.patch = patch
      this.active = []
      this.counter = 0
      this.port.onmessage = e => this.receive(e.data)
      if (score) for (const event of score) this.receive(event)
    }
    receive(event) {
      if (event.patch) {
        this.patch = event.patch
      } else if (event.notes) {
        for (const midi of event.notes) {
          const voice = new Voice(event,midi,sampleRate,this.bank,this.patch)
          for (const other of this.active) {
            if (other.lane === voice.lane && other.id !== voice.id &&
                (other.midi === midi || !voice.lane) && other.end <= voice.start)
              other.cut = Math.min(other.cut, voice.start)
          }
          this.active.push(voice)
        }
      } else {
        for (const v of this.active) {
          if (event.stop) v.cut = Math.min(v.cut, event.at)
          else if (v.id === event.id) v.end = Math.min(v.end, event.at)
        }
      }
    }
    process(_, outputs) {
      let keep = 0, latest = null
      for (let i = 0; i < this.active.length; i++) {
        const v = this.active[i]
        if (v.render(outputs,currentFrame,this.patch)) {
          this.active[keep++] = v
          if (v.start <= currentFrame && (!latest || latest.start <= v.start)) latest = v
        }
      }
      this.active.length = keep
      if (++this.counter % 12 === 0 && (latest || this.showing)) {
        this.showing = !!latest
        this.port.postMessage(latest ? {pos:latest.pos, table:latest.table, band:latest.band} : null)
      }
      return true
    }
  }
  registerProcessor('beatfarmer-wavetable', SynthProcessor)
})()
