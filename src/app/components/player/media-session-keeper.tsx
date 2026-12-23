import { useEffect, useRef } from 'react'
import { updatePosition } from '@/playback/mpv-driver'
import { usePlayerIsPlaying, usePlayerStore } from '@/store/player.store'

/** 60 s of silence (4 kHz, 8-bit mono WAV, 240 kB). */
function silentWavUrl(): string {
  const rate = 4000
  const samples = rate * 60
  const buffer = new ArrayBuffer(44 + samples)
  const v = new DataView(buffer)
  const str = (o: number, s: string) => {
    for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i))
  }
  str(0, 'RIFF')
  v.setUint32(4, 36 + samples, true)
  str(8, 'WAVE')
  str(12, 'fmt ')
  v.setUint32(16, 16, true)
  v.setUint16(20, 1, true)
  v.setUint16(22, 1, true)
  v.setUint32(24, rate, true)
  v.setUint32(28, rate, true)
  v.setUint16(32, 1, true)
  v.setUint16(34, 8, true)
  str(36, 'data')
  v.setUint32(40, samples, true)
  new Uint8Array(buffer, 44).fill(128)
  return URL.createObjectURL(new Blob([buffer], { type: 'audio/wav' }))
}

let silentUrl: string | null = null

/**
 * With the mpv engine Chromium plays nothing, so the system media controls
 * (MPRIS on Linux, the Windows media overlay) would not show Rimelight. A
 * silent loop keeps them active; Chromium's own audio output is switched off
 * in this mode, so it never touches a sound device.
 */
export function MediaSessionKeeper() {
  const ref = useRef<HTMLAudioElement>(null)
  const isPlaying = usePlayerIsPlaying()
  const hasMedia = usePlayerStore((s) => s.songlist.currentList.length > 0)
  if (!silentUrl) silentUrl = silentWavUrl()

  useEffect(() => {
    const el = ref.current
    if (!el) return
    if (isPlaying && hasMedia) el.play().catch(() => {})
    else el.pause()
  }, [isPlaying, hasMedia])

  // When the silent loop starts over, Chromium takes its position from it;
  // give the real one back (and refresh it now and then).
  useEffect(() => {
    const el = ref.current
    if (!el) return
    let last = 0
    let lastSent = 0
    const onTime = () => {
      const now = Date.now()
      if (el.currentTime < last || now - lastSent > 5000) {
        lastSent = now
        updatePosition()
      }
      last = el.currentTime
    }
    el.addEventListener('timeupdate', onTime)
    return () => el.removeEventListener('timeupdate', onTime)
  }, [])

  return (
    <audio
      ref={ref}
      src={silentUrl}
      loop
      preload="auto"
      data-testid="media-session-keeper"
      hidden
    />
  )
}
