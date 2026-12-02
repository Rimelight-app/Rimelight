import { useCallback, useEffect, useMemo, useRef } from 'react'
import {
  applyFxChain,
  applySink,
  audioEngine,
  type Ctx,
  createFxChain,
  type FxChain,
} from '@/app/hooks/use-audio-context'
import { useAudioFx } from '@/store/audio-fx.store'

type Source = { node: MediaElementAudioSourceNode; replayGain: GainNode }

/**
 * Built-in engine, songs: the playback graph for the two elements of
 * HtmlSongElement (native Web Audio, Chromium):
 *   <audio> A → source → ReplayGain A ┐
 *   <audio> B → source → ReplayGain B ┴→ volume → EQ (10 bands) → preamp
 *                                          → mono/stereo → output
 * Each element has its own source node (it can be made only once per
 * element) and its own ReplayGain, so the next song's level is set before it
 * starts. audioEngine.tap (the last node) feeds the visualizer. Built on
 * first play, like the single-element graph (use-audio-context.tsx).
 * `enabled` false: the server refuses cross-origin audio (replayGainError);
 * the elements play on their own, without the graph.
 */
export function useSongGraph(elements: HTMLAudioElement[], enabled: boolean) {
  const ctxRef = useRef<Ctx | null>(null)
  const sources = useRef(new Map<HTMLAudioElement, Source>())
  const volumeRef = useRef<GainNode | null>(null)
  const fxRef = useRef<FxChain | null>(null)
  /** Values asked for before the graph existed. */
  const wanted = useRef({ volume: 1, gains: new Map<HTMLAudioElement, number>() })

  const applyFx = useCallback(() => {
    const ctx = ctxRef.current
    if (ctx && fxRef.current) applyFxChain(ctx, fxRef.current)
  }, [])

  const setup = useCallback(() => {
    if (!enabled || !elements.length) return
    if (!ctxRef.current) {
      ctxRef.current = new AudioContext({ latencyHint: 'playback' }) as Ctx
      audioEngine.ctx = ctxRef.current
    }
    const ctx = ctxRef.current
    if (!volumeRef.current) {
      volumeRef.current = ctx.createGain()
      volumeRef.current.gain.value = wanted.current.volume
      fxRef.current = createFxChain(ctx)
      volumeRef.current.connect(fxRef.current.eq[0])
      fxRef.current.mono.connect(ctx.destination)
      audioEngine.tap = fxRef.current.mono
      applyFx()
    }
    for (const el of elements) {
      if (sources.current.has(el)) continue
      const node = ctx.createMediaElementSource(el)
      const replayGain = ctx.createGain()
      replayGain.gain.value = wanted.current.gains.get(el) ?? 1
      node.connect(replayGain)
      replayGain.connect(volumeRef.current)
      sources.current.set(el, { node, replayGain })
    }
  }, [elements, enabled, applyFx])

  useEffect(() => useAudioFx.subscribe(() => applyFx()), [applyFx])

  // A saved device that is plugged in later is picked up without a restart.
  useEffect(() => {
    const onChange = () => {
      if (ctxRef.current) applySink(ctxRef.current)
    }
    navigator.mediaDevices?.addEventListener('devicechange', onChange)
    return () =>
      navigator.mediaDevices?.removeEventListener('devicechange', onChange)
  }, [])

  const resume = useCallback(async () => {
    if (!enabled) return
    if (!ctxRef.current) setup()
    const ctx = ctxRef.current
    if (!ctx) return
    if (ctx.state === 'suspended') await ctx.resume()
  }, [enabled, setup])

  /** The volume slider (0..1). */
  const setVolume = useCallback(
    (v: number) => {
      if (!Number.isFinite(v) || v < 0) return
      wanted.current.volume = v
      if (!enabled) return
      setup()
      const ctx = ctxRef.current
      volumeRef.current?.gain.setValueAtTime(v, ctx?.currentTime ?? 0)
    },
    [enabled, setup],
  )

  /** ReplayGain of the song in this element (a factor). */
  const setReplayGain = useCallback(
    (el: HTMLAudioElement, gain: number) => {
      if (!Number.isFinite(gain) || gain <= 0) return
      wanted.current.gains.set(el, gain)
      const s = sources.current.get(el)
      if (s && ctxRef.current)
        s.replayGain.gain.setValueAtTime(gain, ctxRef.current.currentTime)
    },
    [],
  )

  const reset = useCallback(() => {
    for (const s of sources.current.values()) {
      s.node.disconnect()
      s.replayGain.disconnect()
    }
    sources.current.clear()
    volumeRef.current?.disconnect()
    volumeRef.current = null
    if (fxRef.current) {
      for (const n of [
        ...fxRef.current.eq,
        fxRef.current.preamp,
        fxRef.current.mono,
      ])
        n.disconnect()
      fxRef.current = null
    }
    audioEngine.tap = null
    if (ctxRef.current) {
      ctxRef.current.close()
      ctxRef.current = null
      audioEngine.ctx = null
    }
  }, [])

  useEffect(() => {
    if (!enabled) reset()
  }, [enabled, reset])

  useEffect(() => () => reset(), [reset])

  return useMemo(
    () => ({ setup, resume, setVolume, setReplayGain }),
    [setup, resume, setVolume, setReplayGain],
  )
}
