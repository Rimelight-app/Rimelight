import { useAudioFx } from '@/store/audio-fx.store'
import {
  applyFxChain,
  applySink,
  audioEngine,
  type Ctx,
  createFxChain,
  type FxChain,
} from './audio-output'

type Source = { node: MediaElementAudioSourceNode; replayGain: GainNode }

/**
 * Built-in engine: the playback graph for the two elements of
 * HtmlSongElement (native Web Audio, Chromium):
 *   <audio> A → source → ReplayGain A ┐
 *   <audio> B → source → ReplayGain B ┴→ volume → EQ (10 bands) → preamp
 *                                          → mono/stereo → output
 * Each element has its own source node (it can be made only once per
 * element) and its own ReplayGain, so the next song's level is set before it
 * starts. audioEngine.tap (the last node) feeds the visualizer. Built on
 * first play.
 * `enabled` false: the server refuses cross-origin audio; the elements play
 * on their own, without the graph.
 */
export class SongGraph {
  private ctx: Ctx | null = null
  private sources = new Map<HTMLAudioElement, Source>()
  private volume: GainNode | null = null
  private fx: FxChain | null = null
  /** Values asked for before the graph existed. */
  private wantedVolume = 1
  private wantedGains = new Map<HTMLAudioElement, number>()
  private offs: (() => void)[] = []

  constructor(
    private readonly elements: HTMLAudioElement[],
    private readonly enabled: boolean,
  ) {
    // A saved device that is plugged in later is picked up without a restart.
    const onDevices = () => {
      if (this.ctx) applySink(this.ctx)
    }
    navigator.mediaDevices?.addEventListener('devicechange', onDevices)
    this.offs.push(
      useAudioFx.subscribe(() => this.applyFx()),
      () =>
        navigator.mediaDevices?.removeEventListener('devicechange', onDevices),
    )
  }

  private applyFx() {
    if (this.ctx && this.fx) applyFxChain(this.ctx, this.fx)
  }

  private setup() {
    if (!this.enabled) return
    if (!this.ctx) {
      this.ctx = new AudioContext({ latencyHint: 'playback' }) as Ctx
      audioEngine.ctx = this.ctx
    }
    const { ctx } = this
    if (!this.volume) {
      this.volume = ctx.createGain()
      this.volume.gain.value = this.wantedVolume
      this.fx = createFxChain(ctx)
      this.volume.connect(this.fx.eq[0])
      this.fx.mono.connect(ctx.destination)
      audioEngine.tap = this.fx.mono
      this.applyFx()
    }
    for (const el of this.elements) {
      if (this.sources.has(el)) continue
      const node = ctx.createMediaElementSource(el)
      const replayGain = ctx.createGain()
      replayGain.gain.value = this.wantedGains.get(el) ?? 1
      node.connect(replayGain)
      replayGain.connect(this.volume)
      this.sources.set(el, { node, replayGain })
    }
  }

  async resume() {
    if (!this.enabled) return
    if (!this.ctx) this.setup()
    if (this.ctx?.state === 'suspended') await this.ctx.resume()
  }

  /** The volume slider (0..1). */
  setVolume(v: number) {
    if (!Number.isFinite(v) || v < 0) return
    this.wantedVolume = v
    if (!this.enabled) return
    this.setup()
    this.volume?.gain.setValueAtTime(v, this.ctx?.currentTime ?? 0)
  }

  /** ReplayGain of the song in this element (a factor). */
  setReplayGain(el: HTMLAudioElement, gain: number) {
    if (!Number.isFinite(gain) || gain <= 0) return
    this.wantedGains.set(el, gain)
    const s = this.sources.get(el)
    if (s && this.ctx)
      s.replayGain.gain.setValueAtTime(gain, this.ctx.currentTime)
  }

  close() {
    for (const off of this.offs) off()
    this.offs = []
    for (const s of this.sources.values()) {
      s.node.disconnect()
      s.replayGain.disconnect()
    }
    this.sources.clear()
    this.volume?.disconnect()
    this.volume = null
    if (this.fx) {
      for (const n of [...this.fx.eq, this.fx.preamp, this.fx.mono])
        n.disconnect()
      this.fx = null
    }
    audioEngine.tap = null
    if (this.ctx) {
      this.ctx.close()
      this.ctx = null
      audioEngine.ctx = null
    }
  }
}
