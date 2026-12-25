import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import { httpClient } from '@/api/httpClient'
import { pingServer } from '@/api/pingServer'
import { checkSignIn, SignInProblem } from '@/service/sign-in'
import { useAppStore } from '@/store/app.store'
import { signInStorage } from '@/store/sign-ins'
import { SubsonicResponse } from '@/types/responses/subsonicResponse'
import { TOKEN_SIGN_IN } from '@/types/serverConfig'
import { tokenFromEncodedPassword } from '@/utils/salt'

export interface SavedServer {
  id: string
  name: string
  url: string
  username: string
  /** The token (utils/salt.ts), as the app stores it for the active server. */
  password: string
  authType: number
  protocolVersion: string
  serverType: string
  extensionsSupported: unknown
}

interface ServersState {
  servers: SavedServer[]
  /** Pick the fastest reachable saved server at start (e.g. LAN vs Tailscale). */
  autoSelectFastest: boolean
  setAutoSelectFastest: (value: boolean) => void
  upsert: (server: SavedServer) => void
  remove: (id: string) => void
  rename: (id: string, name: string) => void
}

export const useServersStore = create<ServersState>()(
  persist(
    (set) => ({
      servers: [],
      autoSelectFastest: false,
      setAutoSelectFastest: (autoSelectFastest) => set({ autoSelectFastest }),
      upsert: (server) =>
        set((s) => {
          const i = s.servers.findIndex(
            (x) =>
              x.id === server.id ||
              (x.url === server.url && x.username === server.username),
          )
          const servers = [...s.servers]
          if (i >= 0)
            servers[i] = { ...servers[i], ...server, id: servers[i].id }
          else servers.push(server)
          return { servers }
        }),
      remove: (id) =>
        set((s) => ({ servers: s.servers.filter((x) => x.id !== id) })),
      rename: (id, name) =>
        set((s) => ({
          servers: s.servers.map((x) => (x.id === id ? { ...x, name } : x)),
        })),
    }),
    {
      name: 'clearplay_servers',
      storage: signInStorage(),
      // Sign-ins saved as the password itself become tokens (0.8.0).
      merge: (persisted, current) => {
        const saved = (persisted ?? {}) as Partial<ServersState>
        return {
          ...current,
          ...saved,
          servers: (saved.servers ?? []).map((s) => {
            const token = tokenFromEncodedPassword(s.password)
            return token
              ? { ...s, password: token, authType: TOKEN_SIGN_IN }
              : s
          }),
        }
      },
    },
  ),
)

const normalizeUrl = (url: string) => url.trim().replace(/\/+$/, '')

export const defaultServerName = (url: string) => {
  try {
    return new URL(url).host
  } catch {
    return url
  }
}

/** The server the app is connected to right now, as a SavedServer. */
export function currentServerSnapshot(): SavedServer | null {
  const d = useAppStore.getState().data
  if (!d.isServerConfigured || !d.url) return null
  return {
    id: `${d.username}@${d.url}`,
    name: defaultServerName(d.url),
    url: d.url,
    username: d.username,
    password: d.password,
    authType: TOKEN_SIGN_IN,
    protocolVersion: d.protocolVersion ?? '1.16.0',
    serverType: d.serverType ?? 'navidrome',
    extensionsSupported: d.extensionsSupported,
  }
}

/** Make sure the active server is in the saved list. */
export function rememberCurrentServer() {
  const snap = currentServerSnapshot()
  if (!snap) return
  const exists = useServersStore
    .getState()
    .servers.some((s) => s.url === snap.url && s.username === snap.username)
  if (!exists) useServersStore.getState().upsert(snap)
}

/** Checks a sign-in and makes a SavedServer of it, or says what is wrong. */
export async function verifyServer(
  rawUrl: string,
  username: string,
  password: string,
  name?: string,
): Promise<{ server: SavedServer } | { problem: SignInProblem }> {
  const url = normalizeUrl(rawUrl)
  const result = await checkSignIn(url, username, password)
  if (!result.ok) return { problem: result }
  return {
    server: {
      id: `${username}@${url}`,
      name: name?.trim() || defaultServerName(url),
      url,
      username,
      password: result.token,
      authType: TOKEN_SIGN_IN,
      protocolVersion: result.info.protocolVersion,
      serverType: result.info.type,
      extensionsSupported: result.info.extensionsSupported,
    },
  }
}

/** Round-trip time of a ping in ms, or null if unreachable within the timeout. */
export async function measureServer(server: SavedServer, timeoutMs = 3000) {
  const started = performance.now()
  const answer = await Promise.race([
    pingServer(
      server.url,
      server.username,
      server.password,
      server.protocolVersion,
    ),
    new Promise<'late'>((r) => setTimeout(() => r('late'), timeoutMs)),
  ])
  return answer === 'ok' ? Math.round(performance.now() - started) : null
}

/** Switches the app to a saved server and reloads so every view refetches. */
export function switchToServer(server: SavedServer) {
  rememberCurrentServer()
  useAppStore.setState((state) => {
    state.data.url = server.url
    state.data.username = server.username
    state.data.password = server.password
    state.data.authType = server.authType
    state.data.protocolVersion = server.protocolVersion
    state.data.serverType = server.serverType as typeof state.data.serverType
    state.data.extensionsSupported =
      server.extensionsSupported as typeof state.data.extensionsSupported
    state.data.isServerConfigured = true
  })
  // Let the persisted store flush before reloading.
  setTimeout(() => window.location.reload(), 150)
}

type ExtensionsResponse = SubsonicResponse & {
  openSubsonicExtensions?: { name: string; versions: number[] }[]
}

/**
 * Asks the active server again which OpenSubsonic extensions it has (they
 * change when the server is updated) and keeps the answer with that server.
 * If the server can't be reached, the saved list stays.
 */
export async function refreshServerExtensions() {
  const { url, username, isServerConfigured } = useAppStore.getState().data
  if (!isServerConfigured || !url) return
  const res = await httpClient<ExtensionsResponse>(
    '/getOpenSubsonicExtensions',
    { method: 'GET', timeLimit: 'quick' },
  )
  const list = res?.data?.openSubsonicExtensions
  if (res?.data?.status !== 'ok' || !Array.isArray(list)) return

  const map: Record<string, number[]> = {}
  for (const e of list) {
    if (e?.name) map[e.name] = Array.isArray(e.versions) ? e.versions : []
  }
  // The user may have switched server meanwhile.
  const now = useAppStore.getState().data
  if (now.url !== url || now.username !== username) return
  if (JSON.stringify(now.extensionsSupported) !== JSON.stringify(map)) {
    useAppStore.setState((state) => {
      state.data.extensionsSupported = map
    })
  }
  const saved = useServersStore
    .getState()
    .servers.find((s) => s.url === url && s.username === username)
  if (saved)
    useServersStore.getState().upsert({ ...saved, extensionsSupported: map })
}
