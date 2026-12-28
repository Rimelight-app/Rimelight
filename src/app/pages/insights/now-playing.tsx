import { useQuery } from '@tanstack/react-query'
import {
  ExternalLink,
  Headphones,
  Heart,
  Maximize2,
  MicVocal,
  Radio,
} from 'lucide-react'
import { ReactNode, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { getSimpleCoverArtUrl } from '@/api/httpClient'
import { EqualizerBars } from '@/app/components/icons/equalizer-bars'
import { Visualizer } from '@/app/components/insights/visualizer'
import { LiquidHeroTint } from '@/app/components/liquid/extension'
import { useIsLiquid } from '@/app/components/liquid/use-glass'
import { useGetAlbum, useGetArtistAlbums } from '@/app/hooks/use-album'
import { useGetArtistInfo } from '@/app/hooks/use-artist'
import type { TFunction } from '@/i18n'
import { useTranslation } from '@/i18n'
import { cn } from '@/lib/utils'
import { ROUTES } from '@/routes/routesList'
import { deviceName } from '@/service/queue-handoff'
import { problemText } from '@/service/server-message'
import { stats } from '@/service/stats'
import { useIsMpvSession } from '@/store/bitperfect.store'
import {
  useLyricsState,
  usePlayerActions,
  usePlayerCurrentSong,
  usePlayerFullscreen,
  usePlayerIsPlaying,
  usePlayerSongStarred,
} from '@/store/player.store'
import { useRimelightSettings } from '@/store/rimelight-settings.store'
import { getAudioQuality } from '@/utils/audioQuality'
import {
  convertSecondsToHumanRead,
  convertSecondsToTime,
} from '@/utils/convertSecondsToTime'
import { COVER_SIZE, headerCoverSize } from '@/utils/cover-size'
import { fmtInt } from '@/utils/numbers'

const chip =
  'glass-chip inline-flex h-7 items-center rounded-full px-3 text-[12px] font-medium text-white/80'

function Panel({
  title,
  action,
  children,
  className,
}: {
  title: string
  action?: ReactNode
  children: ReactNode
  className?: string
}) {
  return (
    <section
      className={cn('glass-panel cp-frame rounded-[20px] p-5', className)}
    >
      <div className="mb-4 flex items-center justify-between gap-3">
        <h2 className="text-[12px] font-semibold uppercase tracking-[0.14em] text-white/55">
          {title}
        </h2>
        {action}
      </div>
      {children}
    </section>
  )
}

function PanelLink({ to, children }: { to: string; children: ReactNode }) {
  return (
    <Link
      to={to}
      className="inline-flex items-center gap-1 text-[12px] text-white/55 transition-colors hover:text-white"
    >
      {children}
      <ExternalLink className="size-3" />
    </Link>
  )
}

/** The words only, without links ("Read more on Last.fm"); "&amp;" is "&". */
function stripHtml(html = '') {
  const { body } = new DOMParser().parseFromString(html, 'text/html')
  for (const link of body.querySelectorAll('a')) link.remove()
  return (body.textContent ?? '').replace(/\s+/g, ' ').trim()
}

function timeAgo(iso: string | undefined, t: TFunction) {
  if (!iso) return null
  const days = (Date.now() - Date.parse(iso)) / 86_400_000
  if (Number.isNaN(days)) return null
  if (days < 1) return t('rimelight.np.today')
  if (days < 30) return t('rimelight.np.daysAgo', { count: Math.floor(days) })
  if (days < 365)
    return t('rimelight.np.monthsAgo', { count: Math.floor(days / 30) })
  return t('rimelight.np.yearsAgo', { count: Math.floor(days / 365) })
}

function Hero() {
  const { t } = useTranslation()
  const song = usePlayerCurrentSong()
  const starred = usePlayerSongStarred()
  const { starCurrentSong } = usePlayerActions()
  const { toggleLyricsAction } = useLyricsState()
  const { setIsFullscreen } = usePlayerFullscreen()
  const q = getAudioQuality(song)
  const artists = song.artists?.length
    ? song.artists
    : [{ id: song.artistId ?? '', name: song.artist }]
  const added = timeAgo(song.created, t)
  // Liquid Glass (0.7.0): a hero on the page (no card), its artwork's
  // colours running out to the window edges.
  const liquid = useIsLiquid()

  const iconBtn =
    'glass-chip flex size-10 items-center justify-center rounded-full text-white/80 transition-colors hover:bg-white/[0.14] hover:text-white'

  return (
    <section
      className={
        liquid
          ? 'relative flex gap-7 py-6'
          : 'glass-panel cp-frame flex gap-7 rounded-[24px] p-6'
      }
    >
      {liquid && <LiquidHeroTint id={song.coverArt} type="song" />}
      <button
        type="button"
        onClick={() => setIsFullscreen(true)}
        aria-label={t('fullscreen.switchButton')}
        className="group relative size-[220px] shrink-0 overflow-hidden rounded-[20px] bg-white/5 shadow-cover-page ring-1 ring-white/10 2xl:size-[260px]"
      >
        <img
          key={song.id}
          src={getSimpleCoverArtUrl(song.coverArt, 'song', headerCoverSize())}
          alt=""
          className="size-full object-cover animate-in fade-in duration-300"
        />
        <span className="absolute inset-0 flex items-center justify-center bg-black/40 text-white opacity-0 transition-opacity group-hover:opacity-100">
          <Maximize2 className="size-6" />
        </span>
      </button>

      <div className="relative flex min-w-0 flex-1 flex-col justify-center gap-3">
        <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-white/50">
          {t('rimelight.np.kicker')}
        </p>
        <h1 className="truncate text-4xl font-bold tracking-tight 2xl:text-5xl">
          {song.title}
        </h1>
        <p className="flex flex-wrap items-center gap-x-2 text-[15px] text-white/70">
          {artists.map((a, i) => (
            <span key={`${a.id}-${a.name}`}>
              {a.id ? (
                <Link
                  to={ROUTES.ARTIST.PAGE(a.id)}
                  className="hover:text-white"
                >
                  {a.name}
                </Link>
              ) : (
                a.name
              )}
              {i < artists.length - 1 && ','}
            </span>
          ))}
          <span className="text-white/35">·</span>
          <Link
            to={ROUTES.ALBUM.PAGE(song.albumId)}
            className="hover:text-white"
          >
            {song.album}
          </Link>
          {song.year ? (
            <>
              <span className="text-white/35">·</span>
              <span>{song.year}</span>
            </>
          ) : null}
          {added && (
            <span className="italic text-white/50">
              · {t('rimelight.np.added', { when: added })}
            </span>
          )}
        </p>

        <div className="flex flex-wrap gap-1.5">
          {song.genre && (
            <Link
              to={ROUTES.ALBUMS.GENRE(song.genre)}
              className={cn(chip, 'hover:text-white')}
            >
              {song.genre}
            </Link>
          )}
          <span className={cn(chip, q.hiRes && 'bg-white/90 text-ink')}>
            {q.hiRes ? `${q.format} · HI-RES` : q.format}
          </span>
          {q.details.map((d) => (
            <span key={d} className={chip}>
              {d}
            </span>
          ))}
          <span className={chip}>{convertSecondsToTime(song.duration)}</span>
          {song.bpm > 0 && <span className={chip}>{song.bpm} BPM</span>}
        </div>

        <div className="mt-1 flex items-center gap-2">
          <button
            type="button"
            onClick={starCurrentSong}
            className={iconBtn}
            aria-label={t('rimelight.np.like')}
          >
            <Heart
              className={cn(
                'size-[18px]',
                starred && 'fill-rose-400 text-rose-400',
              )}
            />
          </button>
          <button
            type="button"
            onClick={toggleLyricsAction}
            className={iconBtn}
            aria-label={t('fullscreen.lyrics')}
          >
            <MicVocal className="size-[18px]" />
          </button>
          <span className="ml-2 inline-flex items-center gap-1.5 text-[13px] text-white/55">
            <Headphones className="size-4" />
            {t('rimelight.stats.playsCount', {
              count: song.playCount ?? 0,
              n: fmtInt(song.playCount ?? 0),
            })}
          </span>
        </div>
      </div>
    </section>
  )
}

function FromThisAlbum() {
  const { t } = useTranslation()
  const song = usePlayerCurrentSong()
  const isPlaying = usePlayerIsPlaying()
  const { setSongList } = usePlayerActions()
  const { data: album } = useGetAlbum(song.albumId)
  if (!album) return null
  const index = album.song.findIndex((s) => s.id === song.id)

  return (
    <Panel
      title={t('rimelight.np.fromAlbum')}
      action={
        <PanelLink to={ROUTES.ALBUM.PAGE(album.id)}>
          {t('rimelight.np.viewAlbum')}
        </PanelLink>
      }
    >
      <p className="mb-3 text-[13px] text-white/60">
        <span className="font-semibold text-white">{album.name}</span>
        {album.year ? ` · ${album.year}` : ''}
        {index >= 0 &&
          ` · ${t('rimelight.np.trackOf', { n: index + 1, total: album.song.length })}`}
        {album.duration
          ? ` · ${convertSecondsToHumanRead(album.duration)}`
          : ''}
      </p>
      <ol className="max-h-[360px] space-y-0.5 overflow-y-auto pr-1">
        {album.song.map((s, i) => {
          const active = s.id === song.id
          return (
            <li key={s.id}>
              <button
                type="button"
                onClick={() =>
                  setSongList(album.song, i, false, {
                    id: album.id,
                    name: album.name,
                    type: 'album',
                  })
                }
                className={cn(
                  'flex w-full items-center gap-3 rounded-xl px-3 py-2 text-left text-[13px] transition-colors hover:bg-white/[0.06]',
                  active && 'bg-white/[0.1]',
                )}
              >
                <span className="flex w-5 justify-end text-white/50 tabular-nums">
                  {active && isPlaying ? (
                    <EqualizerBars size={14} className="text-white" />
                  ) : (
                    (s.track ?? i + 1)
                  )}
                </span>
                <span
                  className={cn(
                    'min-w-0 flex-1 truncate',
                    active ? 'font-semibold text-white' : 'text-white/85',
                  )}
                >
                  {s.title}
                </span>
                <span className="tabular-nums text-white/50">
                  {convertSecondsToTime(s.duration)}
                </span>
              </button>
            </li>
          )
        })}
      </ol>
    </Panel>
  )
}

function AboutArtist() {
  const { t } = useTranslation()
  const song = usePlayerCurrentSong()
  const artists = useMemo(
    () =>
      song.artists?.length
        ? song.artists.filter((a) => a.id)
        : song.artistId
          ? [{ id: song.artistId, name: song.artist }]
          : [],
    [song],
  )
  const [selected, setSelected] = useState(0)
  const artist = artists[Math.min(selected, artists.length - 1)]
  const { data: info } = useGetArtistInfo(artist?.id ?? '')
  const { data: full } = useGetArtistAlbums(artist?.id ?? '')
  const [expanded, setExpanded] = useState(false)
  if (!artist) return null

  const bio = stripHtml(info?.biography)
  const albums = [...(full?.album ?? [])].sort(
    (a, b) => (b.year ?? 0) - (a.year ?? 0),
  )

  return (
    <div className="space-y-4">
      <Panel
        title={t('rimelight.np.aboutArtist')}
        action={
          <PanelLink to={ROUTES.ARTIST.PAGE(artist.id)}>
            {t('rimelight.np.goToArtist')}
          </PanelLink>
        }
      >
        {artists.length > 1 && (
          <div className="mb-4 flex flex-wrap gap-1.5">
            {artists.map((a, i) => (
              <button
                key={a.id}
                type="button"
                onClick={() => {
                  setSelected(i)
                  setExpanded(false)
                }}
                className={cn(
                  chip,
                  'transition-colors',
                  i === selected
                    ? 'bg-white/[0.2] text-white'
                    : 'hover:text-white',
                )}
              >
                {a.name}
              </button>
            ))}
          </div>
        )}
        <div className="flex gap-4">
          <img
            src={
              // Without a picture the server would send its own star.
              full && !full.coverArt
                ? getSimpleCoverArtUrl(undefined, 'artist')
                : info?.largeImageUrl ||
                  getSimpleCoverArtUrl(artist.id, 'artist', COVER_SIZE.card)
            }
            alt=""
            className="size-28 shrink-0 rounded-2xl bg-white/5 object-cover ring-1 ring-white/10"
          />
          <div className="min-w-0">
            <p className="text-lg font-semibold">{artist.name}</p>
            {bio ? (
              <>
                <p
                  className={cn(
                    'mt-1 text-[13px] leading-relaxed text-white/65',
                    !expanded && 'line-clamp-4',
                  )}
                >
                  {bio}
                </p>
                {bio.length > 260 && (
                  <button
                    type="button"
                    onClick={() => setExpanded((v) => !v)}
                    className="mt-1 text-[12px] text-white/55 hover:text-white"
                  >
                    {expanded ? t('rimelight.np.less') : t('rimelight.np.more')}
                  </button>
                )}
              </>
            ) : (
              <p className="mt-1 text-[13px] text-white/50">
                {t('rimelight.np.noBio')}
              </p>
            )}
          </div>
        </div>
        {info?.similarArtist && info.similarArtist.length > 0 && (
          <div className="mt-4">
            <p className="mb-2 text-[12px] text-white/50">
              {t('rimelight.np.similar')}
            </p>
            <div className="flex flex-wrap gap-1.5">
              {info.similarArtist.slice(0, 10).map((s) =>
                s.id ? (
                  <Link
                    key={s.id}
                    to={ROUTES.ARTIST.PAGE(s.id)}
                    className={cn(chip, 'hover:text-white')}
                  >
                    {s.name}
                  </Link>
                ) : (
                  <span key={s.name} className={cn(chip, 'text-white/50')}>
                    {s.name}
                  </span>
                ),
              )}
            </div>
          </div>
        )}
      </Panel>

      {albums.length > 0 && (
        <Panel
          title={t('rimelight.np.discography')}
          action={
            <PanelLink to={ROUTES.ARTIST.PAGE(artist.id)}>
              {t('rimelight.np.goToArtist')}
            </PanelLink>
          }
        >
          {/* Room for the ring and the lift: what scrolls cuts them off. */}
          <div className="-mx-1 -mt-1 flex gap-3 overflow-x-auto px-1 pb-1 pt-1">
            {albums.map((a) => (
              <Link
                key={a.id}
                to={ROUTES.ALBUM.PAGE(a.id)}
                className="group w-24 shrink-0"
                title={a.name}
              >
                <img
                  src={getSimpleCoverArtUrl(
                    a.coverArt,
                    'album',
                    COVER_SIZE.card,
                  )}
                  alt=""
                  loading="lazy"
                  className={cn(
                    'size-24 rounded-xl bg-white/5 object-cover ring-1 ring-white/10 transition-transform duration-300 group-hover:-translate-y-0.5',
                    a.id === song.albumId && 'ring-2 ring-white/80',
                  )}
                />
                <p className="mt-1.5 truncate text-[12px] text-white/75">
                  {a.name}
                </p>
                {a.year ? (
                  <p className="text-[11px] text-white/50">{a.year}</p>
                ) : null}
              </Link>
            ))}
          </div>
        </Panel>
      )}
    </div>
  )
}

function ServerListeners() {
  const { t } = useTranslation()
  const { data, error } = useQuery({
    queryKey: ['rimelight-now-playing'],
    queryFn: stats.getNowPlaying,
    refetchInterval: 15_000,
  })

  return (
    <Panel title={t('rimelight.nowPlaying.kicker')}>
      {!data || data.length === 0 ? (
        <p className="flex items-center gap-2 text-[13px] text-white/50">
          <Radio className="size-4" />
          {error ? problemText(error) : t('rimelight.nowPlaying.empty')}
        </p>
      ) : (
        <ul className="grid gap-2 lg:grid-cols-2">
          {data.map((e) => (
            <li
              key={`${e.username}-${e.playerId ?? ''}-${e.id}`}
              className="flex items-center gap-3 rounded-2xl bg-white/[0.04] p-2.5"
            >
              <img
                src={getSimpleCoverArtUrl(e.coverArt, 'song', COVER_SIZE.row)}
                alt=""
                className="size-11 rounded-xl object-cover"
              />
              <div className="min-w-0 flex-1">
                <p className="truncate text-[13px] font-medium">{e.title}</p>
                <p className="truncate text-[12px] text-white/50">{e.artist}</p>
              </div>
              <span className="inline-flex h-6 items-center gap-1.5 rounded-full bg-white/90 px-2.5 text-[11px] font-semibold text-ink">
                <span className="size-1.5 rounded-full bg-emerald-500" />
                {e.username}
              </span>
              <span className="text-[11px] text-white/50">
                {deviceName(e.playerName ?? '')}
                {' · '}
                {e.minutesAgo === 0
                  ? t('rimelight.nowPlaying.justNow')
                  : t('rimelight.nowPlaying.minutesAgo', {
                      count: e.minutesAgo,
                    })}
              </span>
            </li>
          ))}
        </ul>
      )}
    </Panel>
  )
}

/** Details about the current track, its album and artist, and server activity. */
export default function NowPlayingPage() {
  const { t } = useTranslation()
  const song = usePlayerCurrentSong()
  const hasSong = Boolean(song?.id)
  // The mpv engine plays outside Chromium: nothing to draw.
  const visualizerOn = useRimelightSettings((s) => s.visualizer)
  const mpv = useIsMpvSession()
  const visualizer = visualizerOn && !mpv

  return (
    <div className="w-full space-y-4 px-8 pb-8 pt-6">
      {hasSong ? (
        <>
          <Hero />
          {visualizer && (
            <Panel title={t('rimelight.np.visualizer')}>
              <Visualizer />
            </Panel>
          )}
          <div className="grid gap-4 xl:grid-cols-2">
            <FromThisAlbum />
            <AboutArtist />
          </div>
        </>
      ) : (
        <div className="glass-panel cp-frame flex h-48 flex-col items-center justify-center gap-3 rounded-[24px] text-white/55">
          <Headphones className="size-6" />
          <p className="text-sm">{t('rimelight.np.nothing')}</p>
        </div>
      )}
      <ServerListeners />
    </div>
  )
}
