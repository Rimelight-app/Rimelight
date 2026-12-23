import { EQ_BANDS, useAudioFx } from '@/store/audio-fx.store'
import { logger } from '@/utils/logger'
import { resolveOutputDevice } from '@/utils/output-device'

export type Ctx = AudioContext & {
  setSinkId?: (id: string) => Promise<void>
}

/**
 * The live context (for the output readout in Settings) and the last node of
 * the graph, which the Now Playing visualizer listens to.
 */
export const audioEngine: { ctx: Ctx | null; tap: AudioNode | null } = {
  ctx: null,
  tap: null,
}

const dbToGain = (db: number) => 10 ** (db / 20)

/** Routes the context to the saved output device (see output-device.ts). */
export function applySink(ctx: Ctx) {
  if (!ctx.setSinkId) return
  resolveOutputDevice()
    .then((sink) => {
      const current = (ctx as Ctx & { sinkId?: string }).sinkId ?? ''
      if (current === sink || ctx.state === 'closed') return
      return ctx.setSinkId?.(sink)
    })
    .catch((e) => logger.error('setSinkId failed', e))
}

/** EQ (10 bands) → preamp → mono/stereo: the effects part of the graph. */
export type FxChain = {
  eq: BiquadFilterNode[]
  preamp: GainNode
  mono: GainNode
}

export function createFxChain(ctx: AudioContext): FxChain {
  const eq = EQ_BANDS.map((freq, i) => {
    const f = ctx.createBiquadFilter()
    f.type =
      i === 0 ? 'lowshelf' : i === EQ_BANDS.length - 1 ? 'highshelf' : 'peaking'
    f.frequency.value = freq
    f.Q.value = 1.1
    f.gain.value = 0
    return f
  })
  const preamp = ctx.createGain()
  const mono = ctx.createGain()
  mono.channelCountMode = 'explicit'
  mono.channelInterpretation = 'speakers'
  let node: AudioNode = eq[0]
  for (const next of [...eq.slice(1), preamp, mono]) {
    node.connect(next)
    node = next
  }
  return { eq, preamp, mono }
}

/** The effect settings (EQ, preamp, mono) and the output device, applied. */
export function applyFxChain(ctx: Ctx, chain: FxChain) {
  const { eqEnabled, eqGains, preamp, mono } = useAudioFx.getState()
  const t = ctx.currentTime
  chain.eq.forEach((f, i) => {
    f.gain.setTargetAtTime(eqEnabled ? (eqGains[i] ?? 0) : 0, t, 0.03)
  })
  chain.preamp.gain.setTargetAtTime(eqEnabled ? dbToGain(preamp) : 1, t, 0.03)
  chain.mono.channelCount = mono ? 1 : 2
  applySink(ctx)
}
