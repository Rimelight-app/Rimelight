/**
 * Settings → About (0.6.7): the texts the page shows and "Copy debug info"
 * copies. Pure: no React, no Electron, relative imports only (the unit check
 * tools/dev-rig/about-unit.mjs imports this file directly).
 */

/** Licences the app could carry, recognised by a sentence of their text. */
const KNOWN_LICENCES: { name: string; marker: RegExp }[] = [
  {
    name: 'MIT',
    marker:
      /permission is hereby granted, free of charge, to any person obtaining a copy/i,
  },
  { name: 'Apache 2.0', marker: /apache license,?\s+version 2\.0/i },
  { name: 'GPL 3', marker: /gnu general public license\s+version 3/i },
  {
    name: 'ISC',
    marker: /permission to use, copy, modify, and\/or distribute/i,
  },
]

/**
 * "MIT licence · Copyright (c) 2026 Victor Alves" from the text of
 * LICENSE.txt: the licence's name from the file itself (a title line such as
 * "MIT License", else the licence its text is), the copyright from its first
 * line that starts with "Copyright". Either part may be missing; null when
 * neither is there.
 */
export function licenceSummary(text: string): string | null {
  const lines = text
    .replace(/^﻿/, '')
    .split(/\r?\n/)
    .map((l) => l.trim())
  const copyright =
    lines.find((l) => /^copyright\b/i.test(l))?.replace(/\s+/g, ' ') ?? null

  let name: string | null = null
  const title = lines.find((l) => l.length > 0)
  const titled = title?.match(/^(?:the\s+)?(.{1,40}?)\s+licen[cs]e$/i)
  if (titled) {
    name = titled[1]
  } else {
    name = KNOWN_LICENCES.find((l) => l.marker.test(text))?.name ?? null
  }

  const parts = [name ? `${name} licence` : null, copyright].filter(
    (p): p is string => !!p,
  )
  return parts.length ? parts.join(' · ') : null
}

/**
 * A value from the server, mpv or the system, as it may appear in the page
 * and in the debug text. A value with any part of an address, path or query
 * in it (/ \\ : @ ? = & # %) is dropped whole (''); otherwise letters, digits,
 * . _ - + ( ) and spaces, at most 60 characters. So no address, path, account
 * name or token can get in through a version field.
 */
export function cleanToken(value: unknown): string {
  if (typeof value !== 'string' && typeof value !== 'number') return ''
  const raw = String(value)
  if (/[/\\:@?=&#%]/.test(raw)) return ''
  return raw
    .replace(/[^\p{L}\p{N}._+\-() ]/gu, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 60)
    .trim()
}

/** What subsonic.ping.pingInfo returns (only what this page reads). */
export type PingInfo = {
  status?: string
  type?: unknown
  serverVersion?: unknown
  version?: unknown
}

/**
 * "Navidrome 0.64.2 (6d253225) · API 1.16.1", from the ping. Null when there
 * is no answer (offline).
 */
export function serverLine(info: PingInfo | null | undefined): string | null {
  if (!info || info.status !== 'ok') return null
  const rawType = cleanToken(info.type)
  const type = rawType
    ? rawType.charAt(0).toUpperCase() + rawType.slice(1)
    : 'Server'
  const serverVersion = cleanToken(info.serverVersion)
  const api = cleanToken(info.version)
  const name = serverVersion ? `${type} ${serverVersion}` : type
  return api ? `${name} · API ${api}` : name
}

/** The engine this session plays with. */
export type EngineInfo = {
  engine: 'builtin' | 'mpv'
  /** mpv's version when known (from the existing probe). */
  mpvVersion?: string | null
}

/** "built-in" or "bit-perfect (mpv 0.40.0)" (debug text form). */
export function engineDebug(e: EngineInfo): string {
  if (e.engine !== 'mpv') return 'built-in'
  const v = cleanToken(e.mpvVersion ?? '').replace(/^mpv\s+/i, '')
  return v ? `bit-perfect (mpv ${v})` : 'bit-perfect (mpv)'
}

/** Versions the renderer can't read itself (IpcChannels.AppVersions). */
export type AppVersions = {
  electron: string
  chromium: string
  node: string
  os: { type: string; arch: string; release: string }
  /** The name of a test build; null in a normal one. */
  test?: string | null
}

export type DebugInput = {
  appVersion: string
  /** null in the web build. */
  versions: AppVersions | null
  engine: EngineInfo
  /** From the ping; null or a failed ping = offline. */
  server: PingInfo | null | undefined
}

/**
 * "Copy debug info": versions and system only, one per line. Never a user
 * name, server address, host name, file path, device name or token (every
 * value goes through cleanToken).
 */
export function debugInfo(input: DebugInput): string {
  const known = (x: unknown) => cleanToken(x) || 'unknown'
  const lines = [`Rimelight ${known(input.appVersion)}`]
  const v = input.versions
  if (v) {
    lines.push(
      `Electron ${known(v.electron)} · Chromium ${known(v.chromium)} · Node ${known(v.node)}`,
    )
    lines.push(
      `OS: ${[v.os.type, v.os.arch, v.os.release].map(known).join(' ')}`,
    )
  }
  lines.push(`Engine: ${engineDebug(input.engine)}`)
  const s = input.server
  if (s && s.status === 'ok') {
    const rawType = cleanToken(s.type)
    const type = rawType
      ? rawType.charAt(0).toUpperCase() + rawType.slice(1)
      : 'Server'
    const sv = cleanToken(s.serverVersion)
    const api = cleanToken(s.version)
    lines.push(
      `Server: ${[type, sv].filter(Boolean).join(' ')}${api ? ` (API ${api})` : ''}`,
    )
  } else {
    lines.push('Server: offline')
  }
  return lines.join('\n')
}
