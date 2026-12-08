/**
 * Settings backup file, format v1, shared with Rimelight for Android (1.6.5,
 * android/app/src/main/java/com/tonihk00/clearplay/data/SettingsBackup.kt):
 * both apps pass the same cases (tools/dev-rig/settings-backup-cases.json,
 * a copy of Android's file).
 *
 * One JSON object: "format": "rimelight-settings", "version": 1, "exportedAt",
 * "from" {app, version, platform}, "shared" (both apps) and "desktop" (this
 * app only). This app never writes an "android" section and doesn't read one.
 * Never in the file: passwords, tokens, salts, podcast credentials, the queue,
 * play history, caches, downloads, library data, output devices, window
 * state, "Continue" bookkeeping (handledChanged).
 *
 * Reading (as Android): not a Rimelight file / a newer version → an error and
 * nothing changes; a missing key keeps its setting; an unknown key is
 * ignored; a wrong type or a value outside the allowed list or range is
 * skipped (never clamped) and counted; a section that isn't an object counts
 * once. Pure: no React, no Electron, no stores; data only (nothing fetched,
 * followed or run). All mapping between the file and the app lives here;
 * settings-backup-stores.ts only reads and writes the stores.
 */
import { z } from 'zod'

export const FORMAT = 'rimelight-settings'
export const VERSION = 1
export const MAX_BYTES = 256 * 1024
export const APP = 'Rimelight'

/** The bitrate caps both apps offer (kbit/s); 0 = original. */
export const BITRATES = [0, 320, 256, 192, 128, 96] as const

export const NOT_RIMELIGHT = "This isn't a Rimelight settings file."
export const NEWER =
  'This file was made by a newer Rimelight. Update the app to restore it.'

// ----------------------------------------------------------------- values

export type Json =
  | null
  | boolean
  | number
  | string
  | Json[]
  | { [key: string]: Json }
type JsonObject = { [key: string]: Json }

/** Values the desktop's settings can take (checked when reading a file). */
export const THEMES = [
  'glass',
  'light',
  'dark',
  'black',
  'one-dark',
  'night-owl-light',
  'marmalade-beaver',
  'noctis-lilac',
  'material-theme',
  'monokai-pro',
  'github-dark',
  'shades-of-purple',
  'bearded-solarized',
  'catppuccin-mocha',
  'nuclear-dark',
  'achiever',
  'dracula',
  'discord',
  'everforest-dark',
  'tinacious-design',
  'vue-dark',
  'vim-dark-soft',
  'vesper',
  'mirage',
  'arduino-light',
] as const

export const LANGUAGES = [
  'cs',
  'de',
  'en-US',
  'es-ES',
  'eu',
  'fr-CA',
  'fi',
  'fr',
  'gsw',
  'hu',
  'it',
  'ko',
  'ml',
  'pl',
  'pt',
  'pt-BR',
  'ru',
  'sv',
  'ta',
  'tr',
  'uk',
  'yue-Hant',
  'zh-Hans',
] as const

/** EQ_PRESETS' names (src/store/audio-fx.store.ts) and "custom". */
export const EQ_PRESETS = [
  'flat',
  'bass',
  'treble',
  'vocal',
  'loudness',
  'rock',
  'electronic',
  'acoustic',
  'hiphop',
  'night',
  'custom',
] as const

/** How a desktop key's value is checked. */
export type Rule =
  | { t: 'bool' }
  | { t: 'choice'; values: readonly string[] }
  | { t: 'numberIn'; values: readonly number[] }
  /** A number from min to max in steps of `step` (from min). */
  | { t: 'range'; min: number; max: number; step: number }
  /** `n` numbers, each a range. */
  | { t: 'list'; n: number; min: number; max: number; step: number }
  /** An http(s) address that the Settings page's own check accepts. */
  | { t: 'url' }

/**
 * The "desktop" section: every setting the user can change, in Settings
 * order. File names are the file's own (grouped camelCase), not the stores'
 * paths, and contain none of the neverInFile words.
 */
export const DESKTOP_KEYS: readonly { key: string; rule: Rule }[] = [
  // Servers
  { key: 'desktop.servers.autoSelectFastest', rule: { t: 'bool' } },
  // Appearance
  {
    key: 'desktop.interface.startPage',
    rule: {
      t: 'choice',
      values: ['/', '/library/albums', '/search', '/stats'],
    },
  },
  {
    key: 'desktop.interface.lyricsSize',
    rule: { t: 'choice', values: ['s', 'm', 'l'] },
  },
  { key: 'desktop.interface.showQuality', rule: { t: 'bool' } },
  { key: 'desktop.interface.visualizer', rule: { t: 'bool' } },
  { key: 'desktop.appearance.autoFullscreen', rule: { t: 'bool' } },
  { key: 'desktop.appearance.reduceEffects', rule: { t: 'bool' } },
  { key: 'desktop.appearance.theme', rule: { t: 'choice', values: THEMES } },
  // The full player's own settings (its sliders button)
  { key: 'desktop.colors.fullPlayer', rule: { t: 'bool' } },
  {
    key: 'desktop.colors.intensity',
    rule: { t: 'range', min: 0.3, max: 1, step: 0.05 },
  },
  {
    key: 'desktop.colors.fullPlayerBlur',
    rule: { t: 'range', min: 20, max: 100, step: 10 },
  },
  // Language
  { key: 'desktop.language', rule: { t: 'choice', values: LANGUAGES } },
  // Player & Audio
  {
    key: 'desktop.output.infoPlacement',
    rule: { t: 'choice', values: ['settings', 'player'] },
  },
  { key: 'desktop.equalizer.enabled', rule: { t: 'bool' } },
  {
    key: 'desktop.equalizer.preset',
    rule: { t: 'choice', values: EQ_PRESETS },
  },
  {
    key: 'desktop.equalizer.preamp',
    rule: { t: 'range', min: -12, max: 12, step: 0.5 },
  },
  {
    key: 'desktop.equalizer.gains',
    rule: { t: 'list', n: 10, min: -12, max: 12, step: 0.5 },
  },
  { key: 'desktop.sound.mono', rule: { t: 'bool' } },
  {
    key: 'desktop.sound.speed',
    rule: { t: 'numberIn', values: [0.75, 0.9, 1, 1.1, 1.25, 1.5] },
  },
  { key: 'desktop.playback.gapless', rule: { t: 'bool' } },
  { key: 'desktop.replayGain.enabled', rule: { t: 'bool' } },
  {
    key: 'desktop.replayGain.mode',
    rule: { t: 'choice', values: ['track', 'album'] },
  },
  {
    key: 'desktop.replayGain.preAmp',
    rule: { t: 'range', min: -15, max: 15, step: 1 },
  },
  {
    key: 'desktop.replayGain.defaultGain',
    rule: { t: 'range', min: -10, max: -1, step: 1 },
  },
  { key: 'desktop.lyrics.preferSynced', rule: { t: 'bool' } },
  // Content
  { key: 'desktop.home.autoScroll', rule: { t: 'bool' } },
  { key: 'desktop.home.loop', rule: { t: 'bool' } },
  { key: 'desktop.sidebar.artists', rule: { t: 'bool' } },
  { key: 'desktop.sidebar.songs', rule: { t: 'bool' } },
  { key: 'desktop.sidebar.albums', rule: { t: 'bool' } },
  { key: 'desktop.sidebar.genres', rule: { t: 'bool' } },
  { key: 'desktop.sidebar.radios', rule: { t: 'bool' } },
  { key: 'desktop.sidebar.favorites', rule: { t: 'bool' } },
  { key: 'desktop.sidebar.playlists', rule: { t: 'bool' } },
  { key: 'desktop.podcasts.active', rule: { t: 'bool' } },
  { key: 'desktop.podcasts.serviceUrl', rule: { t: 'url' } },
  { key: 'desktop.podcasts.useDefaultUser', rule: { t: 'bool' } },
  { key: 'desktop.storage.keepLyrics', rule: { t: 'bool' } },
  { key: 'desktop.storage.keepSongs', rule: { t: 'bool' } },
  // Desktop Application
  { key: 'desktop.system.minimizeToTray', rule: { t: 'bool' } },
  { key: 'desktop.system.taskbarProgress', rule: { t: 'bool' } },
  { key: 'desktop.system.keepAwake', rule: { t: 'bool' } },
  // Privacy & Security
  { key: 'desktop.liveCovers.customUrlEnabled', rule: { t: 'bool' } },
  { key: 'desktop.liveCovers.baseUrl', rule: { t: 'url' } },
  { key: 'desktop.lrclib.enabled', rule: { t: 'bool' } },
  { key: 'desktop.lrclib.customUrlEnabled', rule: { t: 'bool' } },
  { key: 'desktop.lrclib.customUrl', rule: { t: 'url' } },
]

/** Words no key of a backup may contain (the cases file's neverInFile). */
export const NEVER_IN_KEYS = [
  'password',
  'token',
  'salt',
  'handledchanged',
  'queue',
  'position',
  'history',
  'cache',
  'downloads',
  'scrobblelog',
  'pending',
]

// ------------------------------------------------------------------ state

/**
 * The desktop's settings as the stores hold them (shared ones) plus the
 * desktop section's values (file form), keyed by file key.
 */
export type Snapshot = {
  /** clearplay_settings.maxBitRate: '0', '320', … */
  maxBitRate: string
  streamFormat: string
  /** clearplay_settings.backdrop: 'off' | 'dim' | 'normal' | 'vivid' */
  backdrop: string
  autoDj: boolean
  syncQueue: boolean
  /** clearplay_scrobble.enabled */
  scrobble: boolean
  /** app_store.artwork: the live covers switch and its three screens. */
  artwork: {
    enabled: boolean
    album: boolean
    playerBar: boolean
    fullscreen: boolean
  }
  /** Desktop section, by file key ('desktop.interface.startPage'). */
  desktop: Record<string, Json>
}

/** The signed-in server (never a password or token). */
export type Server = { url: string; username: string }

export type AppInfo = {
  version: string
  platform: 'windows' | 'linux' | 'macos'
}

/** What this computer can do: a key it can't use is skipped. */
export type Capabilities = {
  /** LRCLIB can be turned on (a build can switch it off: DISABLE_LRCLIB). */
  lrclibAvailable: boolean
}

// ---------------------------------------------------------------- writing

const backdropToFile: Record<string, string> = {
  vivid: 'vivid',
  normal: 'balanced',
  dim: 'dim',
  off: 'off',
}
const backdropFromFile: Record<string, string> = {
  vivid: 'vivid',
  balanced: 'normal',
  dim: 'dim',
  off: 'off',
}
const FORMATS = ['opus', 'mp3', 'aac']

/** "Rimelight settings 2026-12-07.json". */
export function fileName(isoDate: string) {
  return `Rimelight settings ${isoDate}.json`
}

/** The shared values of a snapshot, by file key (also used by the preview). */
export function sharedValues(s: Snapshot): Record<string, Json> {
  const a = s.artwork
  const out: Record<string, Json> = {}
  const rate = Number(s.maxBitRate)
  if ((BITRATES as readonly number[]).includes(rate))
    out['shared.streaming.wifiMaxBitRate'] = rate
  if (FORMATS.includes(s.streamFormat))
    out['shared.streaming.format'] = s.streamFormat
  if (backdropToFile[s.backdrop])
    out['shared.appearance.backdrop'] = backdropToFile[s.backdrop]
  out['shared.playback.similarMusic'] = s.autoDj
  out['shared.playback.continueOnOtherDevices'] = s.syncQueue
  out['shared.scrobbling.enabled'] = s.scrobble
  out['shared.liveCovers.albumPage'] = a.enabled && a.album
  out['shared.liveCovers.nowPlayingBar'] = a.enabled && a.playerBar
  out['shared.liveCovers.fullPlayer'] = a.enabled && a.fullscreen
  return out
}

function setPath(root: JsonObject, key: string, value: Json) {
  const parts = key.split('.')
  let o = root
  for (const p of parts.slice(0, -1)) {
    if (!o[p] || typeof o[p] !== 'object' || Array.isArray(o[p])) o[p] = {}
    o = o[p] as JsonObject
  }
  o[parts[parts.length - 1]] = value
}

/**
 * The file for `s`. `server`: the signed-in server (null: none). `now`:
 * ISO-8601 UTC. Desktop values that aren't valid aren't written.
 */
export function exportBackup(
  s: Snapshot,
  server: Server | null,
  app: AppInfo,
  now: string,
): string {
  const root: JsonObject = {
    format: FORMAT,
    version: VERSION,
    exportedAt: now,
    from: { app: APP, version: app.version, platform: app.platform },
    shared: {},
    desktop: {},
  }
  for (const [k, v] of Object.entries(sharedValues(s))) setPath(root, k, v)
  const clean = server ? cleanUrl(server.url) : null
  if (server && clean) {
    setPath(root, 'shared.server.url', clean)
    setPath(root, 'shared.server.username', server.username)
  }
  for (const { key, rule } of DESKTOP_KEYS) {
    const v = s.desktop[key]
    if (v !== undefined && valid(rule, v)) setPath(root, key, v)
  }
  return JSON.stringify(root, null, 2)
}

/**
 * Only scheme, host, port and path of an http(s) address: never a user name /
 * password in the address, a query (t= s= p= …) or a fragment; no trailing
 * "/". Null when it isn't http(s) or has no host.
 *
 * As Android's cleanUrl, which reads the address with java.net.URI (RFC 2396
 * grammar): the scheme in lower case, the host and port as written (an
 * explicit :443 stays), the path still percent-encoded. An address java.net.URI
 * refuses (a space, an unescaped "@" in the user name or password, a host with
 * "_" or non-ASCII letters, a bad %-escape …) or reads without a host is null.
 */
export function cleanUrl(raw: string): string | null {
  const m =
    /^([A-Za-z][A-Za-z0-9+.-]*):\/\/([^/?#]*)([^?#]*)(?:\?([^#]*))?(?:#(.*))?$/s.exec(
      ktTrim(raw),
    )
  if (!m) return null
  const [, rawScheme, authority, path, query, fragment] = m
  const scheme = rawScheme.toLowerCase()
  if (scheme !== 'http' && scheme !== 'https') return null
  if (!uriChars(path, PATH_CHARS)) return null
  if (query !== undefined && !uriChars(query, QUERY_CHARS)) return null
  if (fragment !== undefined && !uriChars(fragment, QUERY_CHARS)) return null
  // java.net.URI's server-based authority: [userinfo "@"] host [":" port].
  // The user info ends at the first "@" (it can't hold one unescaped).
  let hostPort = authority
  const at = authority.indexOf('@')
  if (at >= 0) {
    if (!uriChars(authority.slice(0, at), USERINFO_CHARS)) return null
    hostPort = authority.slice(at + 1)
  }
  const hp = /^(\[[^\]]*\]|[^:]*)(?::(\d*))?$/.exec(hostPort)
  if (!hp || !isUriHost(hp[1])) return null
  const port = hp[2] ? `:${hp[2]}` : ''
  return `${scheme}://${hp[1]}${port}${path.replace(/\/+$/, '')}`
}

/** Kotlin's String.trim(): whitespace and space characters at both ends. */
function ktTrim(s: string) {
  return s.replace(/^[\s\p{Zs}]+|[\s\p{Zs}]+$/gu, '')
}

// java.net.URI's character classes (RFC 2396; its "other" characters, i.e.
// non-ASCII ones that aren't controls or spaces, are allowed where escapes are).
const UNRESERVED = "A-Za-z0-9\\-_.!~*'()"
const USERINFO_CHARS = new RegExp(`^[${UNRESERVED};:&=+$,]$`)
const PATH_CHARS = new RegExp(`^[${UNRESERVED};:@&=+$,/]$`)
const QUERY_CHARS = new RegExp(`^[${UNRESERVED};:@&=+$,/?\\[\\]]$`)

function uriChars(s: string, allowed: RegExp) {
  for (let i = 0; i < s.length; i++) {
    const c = s[i]
    if (c === '%') {
      if (!/^[0-9A-Fa-f]{2}$/.test(s.slice(i + 1, i + 3))) return false
      i += 2
      continue
    }
    if (allowed.test(c)) continue
    const code = s.codePointAt(i) ?? 0
    // "other": not ASCII, not a control, not a space character
    if (code > 0x7f && !/[\p{Cc}\p{Z}]/u.test(c)) {
      if (code > 0xffff) i++
      continue
    }
    return false
  }
  return true
}

/** A host java.net.URI reads as a server host: [IPv6], IPv4 or a host name. */
function isUriHost(h: string): boolean {
  // [IPv6], with an optional zone id ("%25eth0")
  if (h.startsWith('['))
    return (
      /^\[[0-9A-Fa-f:.]+(?:%[0-9A-Za-z%._~-]+)?\]$/.test(h) && h.includes(':')
    )
  if (!h) return false
  const v4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(h)
  if (v4 && v4.slice(1).every((n) => Number(n) <= 255)) return true
  // hostname = *( domainlabel "." ) toplabel [ "." ]; labels of letters,
  // digits and inner "-"; with more than one label the last starts with a letter.
  const labels = h.replace(/\.$/, '').split('.')
  if (!labels.every((l) => /^[A-Za-z0-9]([A-Za-z0-9-]*[A-Za-z0-9])?$/.test(l)))
    return false
  return labels.length === 1 || /^[A-Za-z]/.test(labels[labels.length - 1])
}

// ---------------------------------------------------------------- reading

const settingsUrl = z.string().url()

/** The Settings page's check (zod's url()), and http(s) only. */
export function isSettingsUrl(v: unknown): v is string {
  if (!settingsUrl.safeParse(v).success) return false
  try {
    const p = new URL(v as string).protocol
    return p === 'http:' || p === 'https:'
  } catch {
    return false
  }
}

const isWhole = (v: number) =>
  Number.isFinite(v) && Math.floor(v) === v && Math.abs(v) < 1e9

function onStep(v: number, min: number, step: number) {
  const n = (v - min) / step
  return Math.abs(n - Math.round(n)) < 1e-9
}

function inRange(v: unknown, min: number, max: number, step: number) {
  return (
    typeof v === 'number' &&
    Number.isFinite(v) &&
    v >= min - 1e-9 &&
    v <= max + 1e-9 &&
    onStep(v, min, step)
  )
}

/** Whether `v` is an allowed value for `rule`. */
export function valid(rule: Rule, v: unknown): boolean {
  switch (rule.t) {
    case 'bool':
      return typeof v === 'boolean'
    case 'choice':
      return typeof v === 'string' && rule.values.includes(v)
    case 'numberIn':
      return typeof v === 'number' && rule.values.includes(v)
    case 'range':
      return inRange(v, rule.min, rule.max, rule.step)
    case 'list':
      return (
        Array.isArray(v) &&
        v.length === rule.n &&
        v.every((x) => inRange(x, rule.min, rule.max, rule.step))
      )
    case 'url':
      return isSettingsUrl(v)
  }
}

/** One setting the restore changes, for the preview ("Label: old → new"). */
export type Change = { key: string; from: Json; to: Json }

export type ErrorKind = 'not-rimelight' | 'newer-version'

export type Restore = {
  /** The settings after Restore. */
  next: Snapshot
  /** No server saved: open the add-server form with these. */
  prefill: Server | null
  changes: Change[]
  /** File keys that couldn't be used (wrong type, value not allowed). */
  skipped: string[]
  /** "Rimelight for Android", "Rimelight", … (from "from.app"), or null. */
  fromApp: string | null
  fromVersion: string | null
  /** YYYY-MM-DD of "exportedAt", or null. */
  date: string | null
}

export type ParseResult =
  | { ok: true; restore: Restore }
  | { ok: false; kind: ErrorKind; message: string }

const notRimelight = (): ParseResult => ({
  ok: false,
  kind: 'not-rimelight',
  message: NOT_RIMELIGHT,
})

const isObject = (v: unknown): v is JsonObject =>
  typeof v === 'object' && v !== null && !Array.isArray(v)

const str = (v: unknown) => (typeof v === 'string' ? v : null)

/** Letters and digits of any script, and the given characters. */
const plain = (s: string, extra: string) =>
  [...s].every((c) => /[\p{L}\p{N}]/u.test(c) || extra.includes(c))

function appName(app: string | null): string | null {
  if (app === null) return null
  if (app === 'Rimelight-Android') return 'Rimelight for Android'
  if (app === 'Rimelight') return 'Rimelight'
  return app.length <= 40 && plain(app, '.-_ ') ? app : null
}

/** Collects the new settings and the keys it couldn't use. */
class Reader {
  out: Snapshot
  skipped: string[] = []

  constructor(start: Snapshot) {
    this.out = structuredClone(start)
  }

  /** [key] of [parent] as an object; absent → null; not an object → null and skipped. */
  section(parent: JsonObject | null, key: string, path: string) {
    if (!parent || !(key in parent)) return null
    const e = parent[key]
    if (isObject(e)) return e
    // Counted once, even when several keys sit in it.
    if (!this.skipped.includes(path)) this.skipped.push(path)
    return null
  }

  /** The value of [key] if present and accepted by `ok`; else undefined (skipped when present). */
  take<T>(
    o: JsonObject | null,
    key: string,
    path: string,
    ok: (v: unknown) => v is T,
  ): T | undefined {
    if (!o || !(key in o)) return undefined
    const v = o[key]
    if (ok(v)) return v
    this.skipped.push(path)
    return undefined
  }
}

const isBool = (v: unknown): v is boolean => typeof v === 'boolean'
const isBitrate = (v: unknown): v is number =>
  typeof v === 'number' &&
  isWhole(v) &&
  (BITRATES as readonly number[]).includes(v)
const isFormat = (v: unknown): v is string =>
  typeof v === 'string' && FORMATS.includes(v)
const isBackdrop = (v: unknown): v is string =>
  typeof v === 'string' && v in backdropFromFile

function decode(input: string | Uint8Array): string | null {
  if (typeof input === 'string') {
    if (new TextEncoder().encode(input).length > MAX_BYTES) return null
    return input
  }
  if (input.length > MAX_BYTES) return null
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(input)
  } catch {
    return null
  }
}

/**
 * Reads a backup (its text, or its bytes: at most MAX_BYTES + 1 are needed)
 * against the current settings. `hasSavedServer`: a server is saved (the
 * file's server is then ignored, never switched to or added).
 */
export function parseBackup(
  input: string | Uint8Array,
  current: Snapshot,
  hasSavedServer: boolean,
  caps: Capabilities,
): ParseResult {
  const text = decode(input)
  if (text === null) return notRimelight()
  let root: unknown
  try {
    root = JSON.parse(text.replace(/^﻿/, ''))
  } catch {
    return notRimelight()
  }
  if (!isObject(root)) return notRimelight()
  if (str(root.format) !== FORMAT) return notRimelight()
  const version = root.version
  if (typeof version !== 'number' || !isWhole(version)) return notRimelight()
  if (version < 1) return notRimelight()
  if (version > VERSION) {
    return { ok: false, kind: 'newer-version', message: NEWER }
  }

  const r = new Reader(current)
  const shared = r.section(root, 'shared', 'shared')
  const streaming = r.section(shared, 'streaming', 'shared.streaming')
  const rate = r.take(
    streaming,
    'wifiMaxBitRate',
    'shared.streaming.wifiMaxBitRate',
    isBitrate,
  )
  if (rate !== undefined) r.out.maxBitRate = String(rate)
  // shared.streaming.mobileMaxBitRate: phone only, not read here.
  const format = r.take(
    streaming,
    'format',
    'shared.streaming.format',
    isFormat,
  )
  if (format !== undefined) r.out.streamFormat = format
  const appearance = r.section(shared, 'appearance', 'shared.appearance')
  const backdrop = r.take(
    appearance,
    'backdrop',
    'shared.appearance.backdrop',
    isBackdrop,
  )
  if (backdrop !== undefined) r.out.backdrop = backdropFromFile[backdrop]
  const playback = r.section(shared, 'playback', 'shared.playback')
  const similar = r.take(
    playback,
    'similarMusic',
    'shared.playback.similarMusic',
    isBool,
  )
  if (similar !== undefined) r.out.autoDj = similar
  const cont = r.take(
    playback,
    'continueOnOtherDevices',
    'shared.playback.continueOnOtherDevices',
    isBool,
  )
  if (cont !== undefined) r.out.syncQueue = cont
  const scrobbling = r.section(shared, 'scrobbling', 'shared.scrobbling')
  const scrobble = r.take(
    scrobbling,
    'enabled',
    'shared.scrobbling.enabled',
    isBool,
  )
  if (scrobble !== undefined) r.out.scrobble = scrobble

  // Live covers: one switch and three screens here, three switches in the
  // file. Any of them on → the switch on and the screens as in the file; all
  // off → the switch off and the screens left as they were.
  const live = r.section(shared, 'liveCovers', 'shared.liveCovers')
  const a = current.artwork
  const eff = {
    album: a.enabled && a.album,
    playerBar: a.enabled && a.playerBar,
    fullscreen: a.enabled && a.fullscreen,
  }
  const album = r.take(live, 'albumPage', 'shared.liveCovers.albumPage', isBool)
  const bar = r.take(
    live,
    'nowPlayingBar',
    'shared.liveCovers.nowPlayingBar',
    isBool,
  )
  const full = r.take(
    live,
    'fullPlayer',
    'shared.liveCovers.fullPlayer',
    isBool,
  )
  if (album !== undefined || bar !== undefined || full !== undefined) {
    const next = {
      album: album ?? eff.album,
      playerBar: bar ?? eff.playerBar,
      fullscreen: full ?? eff.fullscreen,
    }
    if (next.album || next.playerBar || next.fullscreen) {
      r.out.artwork = { enabled: true, ...next }
    } else {
      r.out.artwork = { ...a, enabled: false }
    }
  }

  // shared.server: used only when no server is saved; an address that isn't
  // http(s) is skipped. Nothing connects to it here.
  let prefill: Server | null = null
  const server = r.section(shared, 'server', 'shared.server')
  if (server) {
    let url: string | null = null
    if ('url' in server) {
      const raw = str(server.url)
      url = raw === null ? null : cleanUrl(raw)
      if (url === null) r.skipped.push('shared.server.url')
    }
    let user: string | null = null
    if ('username' in server) {
      const u = str(server.username)
      user = u !== null && u.length <= 200 ? u : null
      if (user === null) r.skipped.push('shared.server.username')
    }
    if (!hasSavedServer && url !== null) prefill = { url, username: user ?? '' }
  }

  // The desktop section ("android" isn't read here).
  const desktop = r.section(root, 'desktop', 'desktop')
  if (desktop) {
    for (const { key, rule } of DESKTOP_KEYS) {
      const parts = key.split('.').slice(1)
      let o: JsonObject | null = desktop
      let path = 'desktop'
      for (const p of parts.slice(0, -1)) {
        path = `${path}.${p}`
        o = r.section(o, p, path)
        if (!o) break
      }
      const last = parts[parts.length - 1]
      const v = r.take(o, last, key, (x): x is Json => valid(rule, x))
      if (v === undefined) continue
      if (
        key === 'desktop.lrclib.enabled' &&
        v === true &&
        !caps.lrclibAvailable
      ) {
        r.skipped.push(key)
        continue
      }
      r.out.desktop[key] = structuredClone(v)
    }
  }

  const from = isObject(root.from) ? root.from : null
  const fromVersion = str(from?.version)
  const exportedAt = str(root.exportedAt)
  return {
    ok: true,
    restore: {
      next: r.out,
      prefill,
      changes: changes(current, r.out),
      skipped: r.skipped,
      fromApp: appName(str(from?.app)),
      fromVersion:
        fromVersion !== null &&
        fromVersion.length <= 40 &&
        plain(fromVersion, '.-+_ ')
          ? fromVersion
          : null,
      date: exportedAt
        ? (/^(\d{4}-\d{2}-\d{2})T/.exec(exportedAt)?.[1] ?? null)
        : null,
    },
  }
}

// ---------------------------------------------------------------- preview

/** Every key of a snapshot in file form, Settings order (shared first as on Android). */
export function fileValues(s: Snapshot): Record<string, Json> {
  const out = sharedValues(s)
  for (const { key } of DESKTOP_KEYS)
    if (s.desktop[key] !== undefined) out[key] = s.desktop[key]
  return out
}

/** What changes between two snapshots, by file key. */
export function changes(a: Snapshot, b: Snapshot): Change[] {
  const x = fileValues(a)
  const y = fileValues(b)
  const out: Change[] = []
  for (const key of new Set([...Object.keys(x), ...Object.keys(y)])) {
    if (JSON.stringify(x[key]) !== JSON.stringify(y[key]))
      out.push({ key, from: x[key] ?? null, to: y[key] ?? null })
  }
  return out
}

/** "Restore settings from Rimelight for Android 1.6.5, 2026-12-07?" */
export function question(r: Restore): string {
  const from = [r.fromApp, r.fromVersion].filter((x) => x !== null).join(' ')
  const parts = [from || null, r.date].filter((x) => x !== null).join(', ')
  return parts === ''
    ? 'Restore settings from this file?'
    : `Restore settings from ${parts}?`
}

export function summary(r: Restore): string {
  if (r.changes.length === 0) return 'No settings will change.'
  if (r.changes.length === 1) return '1 setting will change.'
  return `${r.changes.length} settings will change.`
}

export function skippedLine(r: Restore): string | null {
  if (r.skipped.length <= 0) return null
  if (r.skipped.length === 1) return "1 setting in the file couldn't be used."
  return `${r.skipped.length} settings in the file couldn't be used.`
}

/** "Then sign in to music.example.org as toni: you type the password." */
export function signInLine(p: Server): string {
  const who = p.username ? ` as ${p.username}` : ''
  const host = p.url.replace(/^https:\/\//, '').replace(/^http:\/\//, '')
  return `Then sign in to ${host}${who}: you type the password.`
}
