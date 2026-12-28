import { handleSongError } from '@/service/playback-errors'
import type { ISong } from '@/types/responses/song'
import type { Driver } from './engine'
import { MpvMediaElement } from './mpv-player'
import { usePlaybackStore, usePositionStore } from './stores'

/**
 * The mpv engine: a stand-in for <audio> whose sound comes from mpv in the
 * main process (mpv-player.ts). Volume, device and bit-perfect output are
 * decided there, for each song.
 */
export class MpvDriver implements Driver {
  private readonly mpv = new MpvMediaElement()
  private readonly marker = document.createElement('span')

  constructor() {
    this.mpv.getStart = () => usePositionStore.getState().progress
    // What plays, for the tests (there is no <audio> to look at).
    this.marker.hidden = true
    this.marker.dataset.testid = 'player-song-audio'
    document.body.append(this.marker)
    positionSource = this.mpv
    this.mpv.addEventListener('loadedmetadata', () => updatePosition(this.mpv))
    this.mpv.addEventListener('seeked', () => updatePosition(this.mpv))
    this.mpv.addEventListener('error', () => {
      // The shared error path: retry once, then skip.
      const failed = this.mpv.song
      if (!failed) return
      handleSongError(
        failed.id,
        () => {
          const wasPlaying = usePlaybackStore.getState().isPlaying
          this.mpv.retry()
          if (wasPlaying) this.mpv.play()
        },
        { silent: this.mpv.silent },
      )
    })
  }

  get element() {
    return this.mpv as unknown as HTMLAudioElement
  }

  setLoop(loop: boolean) {
    this.mpv.loop = loop
  }

  setSong(song: ISong, url: string, playing: boolean) {
    this.mpv.song = song
    this.marker.dataset.mpvSrc = url
    this.mpv.open(url, playing)
    updatePosition(this.mpv)
  }

  noteSong(song: ISong) {
    this.mpv.song = song
  }

  setPlaying(playing: boolean) {
    if (playing) this.mpv.play()
    else this.mpv.pause()
    updatePosition(this.mpv)
  }

  setVolume(volume: number) {
    this.mpv.volume = volume
  }

  // Bit-perfect: mpv plays every song as it is, at its own speed and level.
  setSpeed() {}
  applyGain() {}
  // mpv-player.ts tells mpv the next song itself.
  checkNext() {}

  close() {
    this.mpv.detach()
    if (positionSource === this.mpv) positionSource = null
    this.marker.remove()
  }
}

let positionSource: MpvMediaElement | null = null

/** The system media controls (MPRIS, Windows) show mpv's position. */
export function updatePosition(
  element: MpvMediaElement | null = positionSource,
) {
  if (!element) return
  const ms = navigator.mediaSession
  if (!ms?.setPositionState) return
  const { duration } = element
  try {
    if (!Number.isFinite(duration) || duration <= 0) {
      ms.setPositionState()
      return
    }
    ms.setPositionState({
      duration,
      position: Math.min(Math.max(0, element.currentTime), duration),
      playbackRate: element.paused ? 1 : element.playbackRate || 1,
    })
  } catch {
    // invalid state while switching songs
  }
}
