import { create } from 'zustand'
import type { PersistStorage, StorageValue } from 'zustand/middleware'
import { tokenFromEncodedPassword } from '@/utils/salt'
import type { SignInTokens } from '../../electron/preload/types'

/**
 * Where the sign-ins are kept (0.8.0). Until 0.7.5 each one's token stood in
 * the window's own storage, in "app_store" (the server in use) and
 * "clearplay_servers" (the saved ones), readable for every program. Now those
 * two only say who and where, and the tokens are in a file that the system
 * protects (electron/main/core/sign-ins.ts): the keyring on Linux, the user's
 * account on Windows.
 *
 * - **The move.** A token that still stands in the old place is written to the
 *   file, read back and compared. Only then it is taken out of the old place.
 *   If anything goes wrong on the way, both are there, or only the old one.
 * - **Without protection** (no keyring, or it refuses) everything stays as in
 *   0.7.5, and Settings → Servers says so. Tried again at every start.
 * - **Locked** (the keyring wants its password and doesn't get it): the
 *   sign-in page, with the address and the name filled in. The file stays as
 *   it is. When the keyring opens later, the app goes on signed in.
 *
 * The stores know nothing of this: signInStorage takes the tokens out when
 * they are saved and puts them back when they are read.
 */
interface SignIn {
  url?: string
  username?: string
  password?: string
}
type Saved = StorageValue<Record<string, unknown>>
type Each = (signIn: SignIn) => SignIn

/** The sign-ins in each of the two. */
const PLACES: Record<string, (state: Saved['state'], each: Each) => object> = {
  app_store: (state, each) => ({
    ...state,
    data: each((state.data ?? {}) as SignIn),
  }),
  clearplay_servers: (state, each) => ({
    ...state,
    servers: ((state.servers ?? []) as SignIn[]).map(each),
  }),
}

/** How long a new sign-in waits for the system before it is kept as before. */
const PATIENCE_MS = 5_000

const api = typeof window === 'undefined' ? undefined : window.api?.signIns
const loaded = api?.load()

/** Every token known in this session, by "name@address". */
const known = new Map(Object.entries(loaded?.tokens ?? {}))
/** Those that are in the protected file, read back. */
let stored: SignInTokens = loaded?.stored ?? {}

/**
 * `kept`: 'safe' in the protected file, 'open' as in 0.7.5, null while that
 * isn't known or nobody is signed in. `locked`: there are sign-ins, but the
 * system didn't open them.
 */
export const useSignIns = create<{
  kept: 'safe' | 'open' | null
  locked: boolean
}>()(() => ({
  kept: Object.keys(stored).length ? 'safe' : null,
  locked: loaded?.closed ?? false,
}))

/**
 * The server in use has its token. False on the sign-in page of a locked
 * keyring; somebody who has signed in by hand there isn't interrupted later.
 */
let signedIn = false

const who = ({ url, username }: SignIn) =>
  url && username ? `${username}@${url}` : null

function read(place: string): Saved | null {
  try {
    const text = localStorage.getItem(place)
    return text ? (JSON.parse(text) as Saved) : null
  } catch {
    return null
  }
}

const change = (place: string, saved: Saved, each: Each): Saved => ({
  ...saved,
  state: PLACES[place](saved.state, each) as Saved['state'],
})

const write = (place: string, saved: Saved) =>
  localStorage.setItem(place, JSON.stringify(saved))

/** What the two places hold themselves, as tokens. */
function inOldPlace() {
  const found = new Map<string, string>()
  for (const place of Object.keys(PLACES)) {
    const saved = read(place)
    if (!saved) continue
    change(place, saved, (signIn) => {
      const name = who(signIn)
      if (name && signIn.password)
        found.set(
          name,
          tokenFromEncodedPassword(signIn.password) ?? signIn.password,
        )
      return signIn
    })
  }
  return found
}

/** Everybody who is in one of the two places; '' for an unknown token. */
function wanted(): SignInTokens {
  const old = inOldPlace()
  const all: SignInTokens = {}
  for (const place of Object.keys(PLACES)) {
    const saved = read(place)
    if (!saved) continue
    change(place, saved, (signIn) => {
      const name = who(signIn)
      if (name) all[name] = known.get(name) ?? old.get(name) ?? ''
      return signIn
    })
  }
  return all
}

/** Out of the old places what is in the file; back into them what isn't. */
function tidy(safe: boolean) {
  for (const place of Object.keys(PLACES)) {
    const saved = read(place)
    if (!saved) continue
    let changed = false
    const next = change(place, saved, (signIn) => {
      const name = who(signIn)
      if (!name) return signIn
      const isStored = Boolean(stored[name]) && stored[name] === known.get(name)
      const password =
        isStored && safe ? '' : signIn.password || known.get(name) || ''
      if (password === (signIn.password ?? '')) return signIn
      changed = true
      return { ...signIn, password }
    })
    if (changed) write(place, next)
  }
}

let timer = 0
let asked = 0
/** Soon, once: the stores are saved several times in a row. */
function saveSoon() {
  if (!api) return
  window.clearTimeout(timer)
  timer = window.setTimeout(save, 0)
}

async function save() {
  if (!api) return
  const tokens = wanted()
  const same = (a: SignInTokens, b: SignInTokens) =>
    Object.keys(a).length === Object.keys(b).length &&
    Object.entries(a).every(([name, token]) => b[name] === token)
  if (same(tokens, stored) && !inOldPlace().size) return
  const mine = ++asked
  // The system may be waiting for its password. Until it has it, a new
  // sign-in is kept as before, or closing the app now would lose it.
  const patience = window.setTimeout(() => tidy(true), PATIENCE_MS)
  const result = await api.save(tokens).catch(() => null)
  window.clearTimeout(patience)
  if (mine !== asked) return
  if (result) {
    stored = result
    for (const [name, token] of Object.entries(result))
      if (!known.has(name)) known.set(name, token)
  }
  tidy(result !== null)
  useSignIns.setState({
    kept: !Object.keys(tokens).length ? null : result ? 'safe' : 'open',
    ...(result ? { locked: false } : {}),
  })
}

/** For the two stores (zustand's `persist`). */
export function signInStorage<S>(): PersistStorage<S> {
  return {
    getItem: (place) => {
      const saved = read(place)
      if (!saved || !PLACES[place]) return saved as StorageValue<S> | null
      return change(place, saved, (signIn) => {
        const name = who(signIn)
        if (!name) return signIn
        // The old place first: it may be from a 0.7.5 used in between.
        if (signIn.password)
          known.set(
            name,
            tokenFromEncodedPassword(signIn.password) ?? signIn.password,
          )
        const password = known.get(name) ?? ''
        if (place === 'app_store') signedIn = password !== ''
        return { ...signIn, password }
      }) as StorageValue<S>
    },
    setItem: (place, value) => {
      const saved = value as Saved
      if (!api || !PLACES[place]) return write(place, saved)
      const old = inOldPlace()
      write(
        place,
        change(place, saved, (signIn) => {
          const name = who(signIn)
          if (place === 'app_store') signedIn = Boolean(signIn.password)
          if (!name || !signIn.password) return signIn
          known.set(name, signIn.password)
          // A copy that stands there stays until the file has been read back.
          return old.get(name) === signIn.password
            ? signIn
            : { ...signIn, password: '' }
        }),
      )
      saveSoon()
    },
    removeItem: (place) => localStorage.removeItem(place),
  }
}

/** At the start: the move from 0.7.5, and a keyring that opens late. */
export function startSignIns() {
  if (!api) return
  saveSoon()
  api.onOpened(() => {
    if (signedIn) saveSoon()
    else window.location.reload()
  })
}
