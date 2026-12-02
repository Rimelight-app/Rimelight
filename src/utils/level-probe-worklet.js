// Test rig only (see test-hook.ts): an AudioWorklet that reports the level of
// what the built-in engine plays, per millisecond, so the gapless tests can
// see a pause (quiet milliseconds) or two songs at once (louder than one)
// around a song change. Loaded only when the app runs under the tests.
const g = globalThis

class LevelProbe extends g.AudioWorkletProcessor {
  constructor() {
    super()
    this.per = Math.max(1, Math.round(g.sampleRate / 1000))
    this.n = 0
    this.peak = 0
    this.sq = 0
    this.start = 0
    this.batch = []
  }

  process(inputs) {
    const channels = inputs[0] ?? []
    const frames = channels[0]?.length ?? 128
    const base = g.currentFrame
    for (let i = 0; i < frames; i++) {
      if (this.n === 0) this.start = base + i
      let v = 0
      for (const ch of channels) {
        const a = Math.abs(ch[i])
        if (a > v) v = a
      }
      if (v > this.peak) this.peak = v
      this.sq += v * v
      this.n++
      if (this.n === this.per) {
        this.batch.push(
          this.start / g.sampleRate,
          this.peak,
          Math.sqrt(this.sq / this.n),
        )
        this.n = 0
        this.peak = 0
        this.sq = 0
      }
    }
    if (this.batch.length >= 3 * 50) {
      this.port.postMessage(this.batch)
      this.batch = []
    }
    return true
  }
}

g.registerProcessor('rimelight-level-probe', LevelProbe)
