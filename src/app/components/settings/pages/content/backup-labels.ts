import type { TFunction } from '@/i18n'
import type { Change, Json } from '@/service/settings-backup'

/** How a value shows in the preview. */
type Fmt =
  | 'onOff'
  | 'bitrate'
  | 'format'
  | 'backdrop'
  | 'theme'
  | 'gains'
  | 'db'
  | 'percent'
  | 'px'
  | 'speed'
  | { prefix: string }
  | { options: Record<string, string> }

/**
 * Each file key in the Settings pages' own words: the row's label, and its
 * group's name where the label alone wouldn't say which setting it is
 * ("ReplayGain · Mode"). Order = the preview's order.
 */
const BACKUP_LABELS: Record<
  string,
  { label: string; group?: string; value: Fmt }
> = {
  'desktop.servers.autoSelectFastest': {
    label: 'rimelight.servers.fastest.label',
    value: 'onOff',
  },
  'shared.appearance.backdrop': {
    label: 'rimelight.settings.interface.backdrop.label',
    value: 'backdrop',
  },
  'desktop.interface.startPage': {
    label: 'rimelight.settings.interface.startPage.label',
    value: {
      options: {
        '/': 'sidebar.home',
        '/library/albums': 'sidebar.library',
        '/search': 'sidebar.search',
        '/stats': 'rimelight.statsNav',
      },
    },
  },
  'desktop.interface.lyricsSize': {
    label: 'rimelight.settings.interface.lyricsSize.label',
    value: { prefix: 'rimelight.settings.interface.lyricsSize' },
  },
  'desktop.interface.showQuality': {
    label: 'rimelight.settings.interface.showQuality.label',
    value: 'onOff',
  },
  'desktop.interface.visualizer': {
    label: 'rimelight.settings.interface.visualizer.label',
    value: 'onOff',
  },
  'desktop.appearance.autoFullscreen': {
    label: 'settings.appearance.general.fullscreen.label',
    value: 'onOff',
  },
  'desktop.appearance.reduceEffects': {
    label: 'rimelight.reduceEffects.label',
    value: 'onOff',
  },
  'desktop.appearance.theme': { label: 'theme.label', value: 'theme' },
  'desktop.colors.fullPlayer': {
    label: 'settings.appearance.colors.bigPlayer.label',
    group: 'settings.appearance.colors.group',
    value: 'onOff',
  },
  'desktop.colors.intensity': {
    label: 'settings.appearance.colors.queue.intensity',
    value: 'percent',
  },
  'desktop.colors.fullPlayerBlur': {
    label: 'settings.appearance.colors.bigPlayer.blurSize',
    value: 'px',
  },
  'desktop.output.infoPlacement': {
    label: 'rimelight.bitperfect.placement.label',
    value: { prefix: 'rimelight.bitperfect.placement' },
  },
  'desktop.equalizer.enabled': { label: 'rimelight.sound.eq', value: 'onOff' },
  'desktop.equalizer.preset': {
    label: 'settings.backup.labels.eqPreset',
    value: { prefix: 'rimelight.sound.presets' },
  },
  'desktop.equalizer.preamp': { label: 'rimelight.sound.preamp', value: 'db' },
  'desktop.equalizer.gains': {
    label: 'settings.backup.labels.eqBands',
    value: 'gains',
  },
  'desktop.sound.mono': { label: 'rimelight.sound.mono.label', value: 'onOff' },
  'desktop.sound.speed': {
    label: 'rimelight.sound.speed.label',
    value: 'speed',
  },
  'desktop.playback.gapless': {
    label: 'rimelight.queue.gapless.label',
    value: 'onOff',
  },
  'shared.playback.continueOnOtherDevices': {
    label: 'rimelight.queue.sync.label',
    value: 'onOff',
  },
  'shared.playback.similarMusic': {
    label: 'rimelight.queue.autoDj.label',
    value: 'onOff',
  },
  'shared.streaming.wifiMaxBitRate': {
    label: 'rimelight.settings.streaming.quality.label',
    value: 'bitrate',
  },
  'shared.streaming.format': {
    label: 'rimelight.settings.streaming.format.label',
    value: 'format',
  },
  'shared.scrobbling.enabled': {
    label: 'rimelight.settings.scrobbling.enabled.label',
    value: 'onOff',
  },
  'desktop.replayGain.enabled': {
    label: 'settings.audio.replayGain.enabled',
    group: 'settings.audio.replayGain.group',
    value: 'onOff',
  },
  'desktop.replayGain.mode': {
    label: 'settings.audio.replayGain.mode.label',
    group: 'settings.audio.replayGain.group',
    value: { prefix: 'settings.audio.replayGain.mode' },
  },
  'desktop.replayGain.preAmp': {
    label: 'settings.audio.replayGain.preAmp',
    group: 'settings.audio.replayGain.group',
    value: 'db',
  },
  'desktop.replayGain.defaultGain': {
    label: 'settings.audio.replayGain.defaultGain.label',
    group: 'settings.audio.replayGain.group',
    value: 'db',
  },
  'desktop.lyrics.preferSynced': {
    label: 'settings.audio.lyrics.preferSynced.label',
    value: 'onOff',
  },
  'desktop.home.autoScroll': {
    label: 'settings.content.home.autoScroll.label',
    value: 'onOff',
  },
  'desktop.home.loop': {
    label: 'settings.content.home.loop.label',
    value: 'onOff',
  },
  'desktop.sidebar.artists': {
    label: 'sidebar.artists',
    group: 'settings.content.sidebar.group',
    value: 'onOff',
  },
  'desktop.sidebar.songs': {
    label: 'sidebar.songs',
    group: 'settings.content.sidebar.group',
    value: 'onOff',
  },
  'desktop.sidebar.albums': {
    label: 'sidebar.albums',
    group: 'settings.content.sidebar.group',
    value: 'onOff',
  },
  'desktop.sidebar.genres': {
    label: 'sidebar.genres',
    group: 'settings.content.sidebar.group',
    value: 'onOff',
  },
  'desktop.sidebar.favorites': {
    label: 'sidebar.favorites',
    group: 'settings.content.features.group',
    value: 'onOff',
  },
  'desktop.sidebar.playlists': {
    label: 'sidebar.playlists',
    group: 'settings.content.features.group',
    value: 'onOff',
  },
  'desktop.storage.keepLyrics': {
    label: 'settings.content.caches.lyrics.label',
    value: 'onOff',
  },
  'desktop.storage.keepSongs': {
    label: 'settings.content.caches.media.label',
    value: 'onOff',
  },
  'desktop.system.minimizeToTray': {
    label: 'settings.desktop.general.tray.label',
    value: 'onOff',
  },
  'desktop.system.taskbarProgress': {
    label: 'rimelight.taskbarProgress.label',
    value: 'onOff',
  },
  'desktop.system.keepAwake': {
    label: 'rimelight.keepAwake.label',
    value: 'onOff',
  },
  'desktop.miniPlayer.keepOnTop': {
    label: 'rimelight.mini.settings.keepOnTop.label',
    group: 'rimelight.mini.settings.group',
    value: 'onOff',
  },
  'desktop.miniPlayer.minimizeMain': {
    label: 'rimelight.mini.settings.minimizeMain.label',
    group: 'rimelight.mini.settings.group',
    value: 'onOff',
  },
  'desktop.miniPlayer.lyrics': {
    label: 'rimelight.mini.settings.lyrics.label',
    group: 'rimelight.mini.settings.group',
    value: 'onOff',
  },
  'desktop.miniPlayer.nextSongs': {
    label: 'rimelight.mini.settings.nextSongs.label',
    group: 'rimelight.mini.settings.group',
    value: 'onOff',
  },
  'desktop.miniPlayer.wheelVolume': {
    label: 'rimelight.mini.settings.wheelVolume.label',
    group: 'rimelight.mini.settings.group',
    value: 'onOff',
  },
  'desktop.miniPlayer.snap': {
    label: 'rimelight.mini.settings.snap.label',
    group: 'rimelight.mini.settings.group',
    value: 'onOff',
  },
  'desktop.miniPlayer.allWorkspaces': {
    label: 'rimelight.mini.settings.allWorkspaces.label',
    group: 'rimelight.mini.settings.group',
    value: 'onOff',
  },
  'shared.liveCovers.albumPage': {
    label: 'settings.privacy.services.animatedCover.screens.album.label',
    group: 'settings.privacy.services.animatedCover.enabled.label',
    value: 'onOff',
  },
  'shared.liveCovers.nowPlayingBar': {
    label: 'settings.privacy.services.animatedCover.screens.playerBar.label',
    group: 'settings.privacy.services.animatedCover.enabled.label',
    value: 'onOff',
  },
  'shared.liveCovers.fullPlayer': {
    label: 'settings.privacy.services.animatedCover.screens.fullscreen.label',
    group: 'settings.privacy.services.animatedCover.enabled.label',
    value: 'onOff',
  },
  'desktop.liveCovers.customUrlEnabled': {
    label: 'settings.privacy.services.animatedCover.customUrl.toggle',
    group: 'settings.privacy.services.animatedCover.enabled.label',
    value: 'onOff',
  },
  'desktop.liveCovers.baseUrl': {
    label: 'settings.privacy.services.animatedCover.customUrl.label',
    group: 'settings.privacy.services.animatedCover.enabled.label',
    value: { options: {} },
  },
  'desktop.lrclib.enabled': {
    label: 'settings.privacy.services.lrclib.label',
    value: 'onOff',
  },
  'desktop.lrclib.customUrlEnabled': {
    label: 'settings.privacy.services.lrclib.customUrl.toggle',
    group: 'settings.privacy.services.lrclib.label',
    value: 'onOff',
  },
  'desktop.lrclib.customUrl': {
    label: 'settings.privacy.services.lrclib.customUrl.label',
    group: 'settings.privacy.services.lrclib.label',
    value: { options: {} },
  },
}

const ORDER = Object.keys(BACKUP_LABELS)

function show(t: TFunction, fmt: Fmt, v: Json): string {
  if (v === null || v === undefined) return '—'
  if (typeof fmt === 'object') {
    if ('prefix' in fmt) return t(`${fmt.prefix}.${String(v)}`)
    const key = fmt.options[String(v)]
    return key ? t(key).replace('…', '') : String(v)
  }
  switch (fmt) {
    case 'onOff':
      return v ? t('settings.backup.on') : t('settings.backup.off')
    case 'bitrate':
      return v === 0
        ? t('rimelight.settings.streaming.original')
        : `${String(v)} kbps`
    case 'format':
      return String(v) === 'mp3' ? 'MP3' : String(v) === 'aac' ? 'AAC' : 'Opus'
    case 'backdrop': {
      const store = v === 'balanced' ? 'normal' : String(v)
      return t(`rimelight.settings.interface.backdrop.${store}`)
    }
    case 'theme':
      // A theme 0.7.0 removed (from an older backup) shows by its id.
      return String(v) === 'glass'
        ? 'Glass'
        : String(v) === 'liquid-glass'
          ? 'Liquid Glass'
          : String(v)
    case 'gains':
      return Array.isArray(v)
        ? v.map((x) => `${Number(x) > 0 ? '+' : ''}${String(x)}`).join(' ')
        : String(v)
    case 'db':
      return `${Number(v) > 0 ? '+' : ''}${String(v)} dB`
    case 'percent':
      return `${Math.round(Number(v) * 100)}%`
    case 'px':
      return `${String(v)}px`
    case 'speed':
      return `${String(v)}×`
  }
}

/** "Cover background: Normal → Vivid", in the Settings pages' order. */
export function changeLines(t: TFunction, changes: Change[]): string[] {
  return [...changes]
    .sort((a, b) => ORDER.indexOf(a.key) - ORDER.indexOf(b.key))
    .map((c) => {
      const l = BACKUP_LABELS[c.key]
      if (!l) return `${c.key}: ${String(c.from)} → ${String(c.to)}`
      const label = l.group ? `${t(l.group)} · ${t(l.label)}` : t(l.label)
      return `${label}: ${show(t, l.value, c.from)} → ${show(t, l.value, c.to)}`
    })
}
