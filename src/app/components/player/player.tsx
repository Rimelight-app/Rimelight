import {
  memo,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useSyncExternalStore,
} from 'react'
import { getSongStreamUrl } from '@/api/httpClient'
import { glassClass, useGlass } from '@/app/components/liquid/use-glass'
import { MiniPlayerButton } from '@/app/components/mini-player/button'
import { TrackInfo } from '@/app/components/player/track-info'
import { cn } from '@/lib/utils'
import { notePlaybackProgress } from '@/service/playback-errors'
import { useAppMediaCache, useAppStore } from '@/store/app.store'
import { useIsMpvSession } from '@/store/bitperfect.store'
import {
  getVolume,
  usePlayerActions,
  usePlayerLoop,
  usePlayerRef,
  usePlayerSonglist,
} from '@/store/player.store'
import { useRimelightSettings } from '@/store/rimelight-settings.store'
import { LoopState } from '@/types/playerContext'
import { hasPiPSupport } from '@/utils/browser'
import { m4aVersion, subscribeM4a } from '@/utils/m4a'
import { builtinSongUrl } from '@/utils/song-stream-url'
import { PlayerControls } from './controls'
import { PlayerExpandButton } from './expand-button'
import { HtmlSongAudio } from './html-song-audio'
import { PlayerLikeButton } from './like-button'
import { PlayerLyricsButton } from './lyrics-button'
import { MediaSessionKeeper, MpvAudio } from './mpv-audio'
import { PlayerProgress } from './progress'
import { PlayerQueueButton } from './queue-button'
import { SleepTimerButton } from './sleep-timer'
import { PlayerVolume } from './volume'

const MemoTrackInfo = memo(TrackInfo)
const MemoPlayerControls = memo(PlayerControls)
const MemoPlayerProgress = memo(PlayerProgress)
const MemoPlayerLikeButton = memo(PlayerLikeButton)
const MemoPlayerQueueButton = memo(PlayerQueueButton)
const MemoPlayerVolume = memo(PlayerVolume)
const MemoPlayerExpandButton = memo(PlayerExpandButton)
const MemoLyricsButton = memo(PlayerLyricsButton)
const MemoMiniPlayerButton = memo(MiniPlayerButton)

export function Player() {
  const hideFavoritesSection = useAppStore().pages.hideFavoritesSection
  const audioRef = useRef<HTMLAudioElement>(null)
  // Liquid Glass (0.7.0): the bar is a floating glass capsule.
  const barRef = useRef<HTMLElement>(null)
  // Clear glass (Hristo, 15 Dec 2026): what passes under it stays sharp.
  const glass = useGlass(barRef, { thickness: 'bar', variant: 'clear' })
  const {
    setAudioPlayerRef,
    setCurrentDuration,
    setProgress,
    setPlayingState,
    handleSongEnded,
    getCurrentProgress,
  } = usePlayerActions()
  const { currentList, currentSongIndex } = usePlayerSonglist()
  const loopState = usePlayerLoop()
  const audioPlayerRef = usePlayerRef()

  const song = currentList[currentSongIndex]

  const mediaCacheEnabled = useAppMediaCache()
  const songId = song?.id

  const maxBitRate = useRimelightSettings((s) => s.maxBitRate)
  const streamFormat = useRimelightSettings((s) => s.streamFormat)
  // mpv engine: always the original file (bit-perfect needs it untouched).
  const mpv = useIsMpvSession()

  const songBitRate = song?.bitRate ?? 0
  const songSuffix = song?.suffix ?? ''
  // An .m4a that failed as the original is asked for converted on the retry
  // (utils/m4a.ts): a new URL for the same song.
  const m4aRetry = useSyncExternalStore(subscribeM4a, m4aVersion)

  // Depends on primitives only: liking or rating the playing song replaces
  // its object in the queue, and a new URL here would restart the track.
  // biome-ignore lint/correctness/useExhaustiveDependencies: m4aRetry re-reads the m4a safety net
  const songStreamUrl = useMemo(() => {
    if (!songId) return ''
    if (mpv) return getSongStreamUrl(songId, '0', 'raw')

    return builtinSongUrl(
      { id: songId, bitRate: songBitRate, suffix: songSuffix },
      { mediaCache: mediaCacheEnabled, maxBitRate, streamFormat },
    )
  }, [
    songId,
    songBitRate,
    songSuffix,
    mediaCacheEnabled,
    maxBitRate,
    streamFormat,
    mpv,
    m4aRetry,
  ])

  // biome-ignore lint/correctness/useExhaustiveDependencies: audioRef needed
  useEffect(() => {
    if (audioPlayerRef === null && audioRef.current)
      setAudioPlayerRef(audioRef.current)
  }, [audioPlayerRef, audioRef, setAudioPlayerRef, song])

  const setupDuration = useCallback(() => {
    const audio = audioRef.current
    if (!audio) return

    const audioDuration = Math.floor(audio.duration)
    const infinityDuration = audioDuration === Infinity

    if (!infinityDuration) {
      setCurrentDuration(audioDuration)
    } else if (song?.duration) {
      setCurrentDuration(song.duration)
    }

    audio.currentTime = getCurrentProgress()
  }, [song, setCurrentDuration, getCurrentProgress])

  const setupProgress = useCallback(() => {
    const audio = audioRef.current
    if (!audio) return

    const currentProgress = Math.floor(audio.currentTime)
    setProgress(currentProgress)
    // A song is really playing: ends a failure streak (and its pill state).
    if (song && audio.currentTime > 0) notePlaybackProgress(song.id)
  }, [setProgress, song])

  const setupInitialVolume = useCallback(() => {
    const audio = audioRef.current
    if (!audio) return

    audio.volume = getVolume() / 100
  }, [])

  return (
    <footer
      ref={barRef}
      className={
        glass === 'off'
          ? 'cp-player-bar glass-panel h-[76px] flex items-center fixed bottom-3 left-3 right-3 z-40 rounded-[22px]'
          : cn(
              'cp-player-bar h-[76px] flex items-center fixed bottom-3 left-3 right-3 z-40 rounded-full',
              glassClass(glass, 'bar', 'clear'),
            )
      }
    >
      <div className="w-full h-full grid grid-cols-player gap-2 pl-3 pr-4">
        {/* Track Info */}
        <div className="flex items-center gap-2 w-full">
          <MemoTrackInfo song={song} />
        </div>
        {/* Main Controls */}
        <div className="col-span-2 flex flex-col justify-center items-center px-4 gap-1">
          <MemoPlayerControls song={song} />
          <MemoPlayerProgress audioRef={audioRef} />
        </div>
        {/* Remain Controls and Volume */}
        <div className="flex items-center w-full justify-end">
          <div className="flex items-center gap-1">
            {!hideFavoritesSection && <MemoPlayerLikeButton disabled={!song} />}
            <MemoLyricsButton disabled={!song} />
            <MemoPlayerQueueButton disabled={!song} />
            <SleepTimerButton />
            <MemoPlayerVolume audioRef={audioRef} disabled={!song} />
            <MemoPlayerExpandButton disabled={!song} />
            {hasPiPSupport && <MemoMiniPlayerButton />}
          </div>
        </div>
      </div>

      {mpv && <MediaSessionKeeper />}

      {mpv && song && (
        <MpvAudio
          src={songStreamUrl}
          song={song}
          audioRef={audioRef}
          loop={loopState === LoopState.One}
          getStart={getCurrentProgress}
          onPlay={() => setPlayingState(true)}
          onPause={() => setPlayingState(false)}
          onLoadedMetadata={setupDuration}
          onTimeUpdate={setupProgress}
          onEnded={handleSongEnded}
          data-testid="player-song-audio"
        />
      )}

      {!mpv && song && (
        <HtmlSongAudio
          song={song}
          src={songStreamUrl}
          audioRef={audioRef}
          loop={loopState === LoopState.One}
          onPlay={() => setPlayingState(true)}
          onPause={() => setPlayingState(false)}
          onLoadedMetadata={setupDuration}
          onTimeUpdate={setupProgress}
          onEnded={handleSongEnded}
          onLoadStart={setupInitialVolume}
          data-testid="player-song-audio"
        />
      )}
    </footer>
  )
}
