import { storeNextSong } from '@/service/mpv-player'
import { usePlayerStore } from '@/store/player.store'
import type { ISong } from '@/types/responses/song'
import { withoutCacheToken } from '@/utils/song-stream-url'

/**
 * Built-in engine, songs: a stand-in for the <audio> element (the same
 * contract MpvMediaElement keeps: play, pause, currentTime, duration,
 * volume, loop, playbackRate, readyState, src and the usual events) with two
 * real <audio> elements inside. One plays; the other loads the next song
 * ahead of time (15 s before the end), so when the playing one ends the next
 * one starts in the same moment, already downloaded and decoded.
 *
 * An <audio> element can't be started on an exact sample, so this is near-
 * gapless, not sample-exact (that would mean decoding the songs ourselves).
 * Radio and podcasts keep the single element (AudioPlayer).
 */

/** Start preparing the next song this long before the end (seconds). */
export const PRELOAD_BEFORE_END_S = 15

const FORWARDED = [
  'play',
  'playing',
  'pause',
  'loadstart',
  'loadedmetadata',
  'loadeddata',
  'durationchange',
  'timeupdate',
  'seeking',
  'seeked',
  'canplay',
  'waiting',
  'ratechange',
  'error',
] as const

type Slot = {
  el: HTMLAudioElement
  /** The song in this slot (id) and the URL it was loaded from. */
  songId: string | null
  url: string
}

export type HtmlSongHooks = {
  /** Gapless playback is on (Settings). */
  enabled: () => boolean
  /** URL for a song, built as player.tsx does (bitrate cap, _cb token...). */
  urlFor: (song: ISong) => string
  /** Called with the slot's element before a song starts in it (ReplayGain). */
  prepare: (el: HTMLAudioElement, song: ISong) => void
  /** Playback speed for a song that starts. */
  speed: () => number
}

let live: HtmlSongElement | null = null

/** For the automated tests (window.__cp): both elements of the player. */
export const currentHtmlElement = () => live?.describe() ?? null

export class HtmlSongElement extends EventTarget {
  readonly slots: [Slot, Slot]
  private active = 0
  /** The next song is being loaded into the other slot for this song id. */
  private preloadFor: string | null = null
  private detached = false
  /** The player rewinds to the saved progress on loadedmetadata: not at a step. */
  private ignoreSeek = false
  song: ISong | null = null

  constructor(private readonly hooks: HtmlSongHooks) {
    super()
    const make = (): Slot => {
      const el = document.createElement('audio')
      el.preload = 'auto'
      el.hidden = true
      return { el, songId: null, url: '' }
    }
    this.slots = [make(), make()]
    live = this
    this.slots.forEach((slot, i) => {
      for (const name of FORWARDED) {
        slot.el.addEventListener(name, (e) => this.forward(i, name, e))
      }
      slot.el.addEventListener('ended', () => this.onEnded(i))
    })
  }

  /** The element that plays now. */
  get element(): HTMLAudioElement {
    return this.slots[this.active].el
  }

  /** The element that holds (or will hold) the next song. */
  get standby(): HTMLAudioElement {
    return this.slots[1 - this.active].el
  }

  /** Both elements (for the audio graph: one source node each). */
  get elements(): HTMLAudioElement[] {
    return this.slots.map((s) => s.el)
  }

  /** For the tests (window.__cp): which song each element holds. */
  describe() {
    return this.slots.map((s, i) => ({
      active: i === this.active,
      songId: s.songId,
      paused: s.el.paused,
      time: s.el.currentTime,
      readyState: s.el.readyState,
      error: s.el.error?.code ?? null,
    }))
  }

  private forward(i: number, name: string, e: Event) {
    if (i !== this.active || this.detached) return
    // Chromium fires 'pause' just before 'ended' at the end of a song. Hold
    // it: if the next song takes over, the player never paused.
    if (name === 'pause' && this.slots[i].el.ended) return
    // It also fires 'pause' right after a source fails to load. That isn't
    // the user pausing: the error path decides (retry keeps playing).
    if (name === 'pause' && this.slots[i].el.error) return
    if (name === 'timeupdate') this.maybePreload()
    this.dispatchEvent(new Event(e.type))
  }

  // ---- the <audio> contract ----

  get src() {
    return this.element.src
  }

  get currentTime() {
    return this.element.currentTime
  }

  set currentTime(t: number) {
    if (this.ignoreSeek) return
    this.element.currentTime = t
  }

  get duration() {
    return this.element.duration
  }

  get paused() {
    return this.element.paused
  }

  get ended() {
    return this.element.ended
  }

  get volume() {
    return this.element.volume
  }

  set volume(v: number) {
    for (const s of this.slots) s.el.volume = v
  }

  get loop() {
    return this.element.loop
  }

  set loop(v: boolean) {
    this.element.loop = v
  }

  get playbackRate() {
    return this.element.playbackRate
  }

  set playbackRate(v: number) {
    this.element.playbackRate = v
  }

  set defaultPlaybackRate(v: number) {
    for (const s of this.slots) s.el.defaultPlaybackRate = v
  }

  get readyState() {
    return this.element.readyState
  }

  get networkState() {
    return this.element.networkState
  }

  get error() {
    return this.element.error
  }

  set crossOrigin(v: string | null) {
    for (const s of this.slots) {
      if (s.el.crossOrigin !== v) s.el.crossOrigin = v
    }
  }

  play() {
    return this.element.play()
  }

  pause() {
    this.element.pause()
  }

  load() {
    this.element.load()
  }

  /**
   * Load the playing song again after it failed. Its URL may have changed
   * since (an .m4a that failed as AAC is asked for converted): then the new
   * URL is loaded, not the one that failed.
   */
  reload() {
    const slot = this.slots[this.active]
    const song = this.song
    if (song && slot.songId === song.id) {
      const url = this.hooks.urlFor(song)
      if (withoutCacheToken(url) !== withoutCacheToken(slot.url)) {
        slot.url = url
        slot.el.src = url
        return
      }
    }
    this.element.load()
  }

  // ---- songs ----

  /**
   * The player's song changed (or its URL did). Songs are compared by id
   * (and URL without the _cb token): after a gapless step the player
   * computes a new URL for the song already playing, which must not restart
   * it.
   */
  setSong(song: ISong | null, url: string) {
    const slot = this.slots[this.active]
    if (!song || !url) {
      this.song = null
      this.abortPreload()
      for (const s of this.slots) this.clearSlot(s)
      return
    }
    if (
      slot.songId === song.id &&
      withoutCacheToken(slot.url) === withoutCacheToken(url)
    ) {
      this.song = song
      return
    }
    this.song = song
    this.abortPreload()
    slot.songId = song.id
    slot.url = url
    this.hooks.prepare(slot.el, song)
    slot.el.src = url
    // A new song: the next one is prepared again near its end.
    this.preloadFor = null
  }

  private clearSlot(s: Slot) {
    s.songId = null
    s.url = ''
    if (s.el.getAttribute('src') !== null) {
      s.el.removeAttribute('src')
      s.el.load()
    }
  }

  private abortPreload() {
    const standby = this.slots[1 - this.active]
    if (standby.songId !== null) this.clearSlot(standby)
    this.preloadFor = null
  }

  /** Loads the next song into the other element when it is time. */
  maybePreload() {
    if (this.detached) return
    const el = this.element
    const playing = this.slots[this.active]
    if (!playing.songId || !this.hooks.enabled()) {
      if (this.slots[1 - this.active].songId) this.abortPreload()
      return
    }
    const duration = el.duration
    if (!Number.isFinite(duration) || duration <= 0) return
    const left = duration - el.currentTime
    if (duration > PRELOAD_BEFORE_END_S && left > PRELOAD_BEFORE_END_S) return
    const next = storeNextSong()
    const standby = this.slots[1 - this.active]
    if (!next) {
      if (standby.songId) this.abortPreload()
      return
    }
    if (standby.songId === next.id && this.preloadFor === playing.songId)
      return
    // A different next song: drop the old download, start the new one.
    this.clearSlot(standby)
    standby.songId = next.id
    standby.url = this.hooks.urlFor(next)
    this.preloadFor = playing.songId
    standby.el.preload = 'auto'
    standby.el.src = standby.url
    standby.el.load()
  }

  /** The playing element ended: start the prepared one, or end as today. */
  private onEnded(i: number) {
    if (i !== this.active || this.detached) return
    const ended = this.slots[i]
    const standby = this.slots[1 - i]
    const next = storeNextSong()
    const ready =
      this.hooks.enabled() &&
      next !== null &&
      standby.songId === next.id &&
      standby.el.error === null &&
      standby.el.readyState >= HTMLMediaElement.HAVE_FUTURE_DATA
    if (!ready || !next) {
      if (standby.songId) this.abortPreload()
      // Today's path: the pause held back above, then ended.
      this.dispatchEvent(new Event('pause'))
      this.dispatchEvent(new Event('ended'))
      return
    }
    const el = standby.el
    el.playbackRate = this.hooks.speed()
    el.loop = false
    this.hooks.prepare(el, next)
    const started = el.play()
    this.active = 1 - i
    this.preloadFor = null
    this.song = next
    started.catch((e) => {
      if ((e as DOMException)?.name === 'AbortError') return
      if (this.slots[this.active].el === el)
        this.dispatchEvent(new Event('error'))
    })
    // The ended element is free for the song after this one.
    this.clearSlot(ended)
    usePlayerStore.getState().actions.advanceGapless()
    // The player reads the new duration; it must not seek the song that
    // just started (setupDuration rewinds to the saved progress).
    this.ignoreSeek = true
    try {
      this.dispatchEvent(new Event('loadedmetadata'))
      this.dispatchEvent(new Event('durationchange'))
      this.dispatchEvent(new Event('timeupdate'))
    } finally {
      this.ignoreSeek = false
    }
  }

  detach() {
    this.detached = true
    if (live === this) live = null
    for (const s of this.slots) this.clearSlot(s)
  }
}
