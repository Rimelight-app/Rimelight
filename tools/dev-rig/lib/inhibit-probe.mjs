// Watches sleep blockers on Linux through lib/inhibit-stub.py (a stand-in for
// the GNOME / freedesktop inhibit services on the session bus). Run the test
// under dbus-run-session; start this before the app so Chromium finds the
// services.
import { spawn, spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const here = path.dirname(new URL(import.meta.url).pathname)

/** A Python that has PyGObject (some systems have a newer python3 without it). */
function python() {
  for (const p of ['python3', '/usr/bin/python3', '/usr/bin/python3.12', '/usr/bin/python3.13']) {
    const r = spawnSync(p, ['-c', 'import gi'], { stdio: 'ignore' })
    if (r.status === 0) return p
  }
  throw new Error('No Python with PyGObject (python3-gobject / python3-gi) for the inhibit stub')
}

/** mode: 'gnome' (GNOME's SessionManager answers first) or 'kde' (freedesktop only). */
export async function startInhibitProbe(mode = 'gnome') {
  if (!process.env.DBUS_SESSION_BUS_ADDRESS)
    throw new Error('No session bus: run under dbus-run-session')
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'cp-inhibit-')), 'log.jsonl')
  const child = spawn(python(), [path.join(here, 'inhibit-stub.py'), file, mode], {
    stdio: ['ignore', 'pipe', 'inherit'],
  })
  await new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error('inhibit stub did not start')), 8000)
    child.stdout.on('data', (d) => {
      if (String(d).includes('ready')) {
        clearTimeout(t)
        resolve()
      }
    })
    child.on('exit', (c) => reject(new Error(`inhibit stub exited (${c})`)))
  })
  const entries = () =>
    fs
      .readFileSync(file, 'utf8')
      .split('\n')
      .filter(Boolean)
      .map((l) => JSON.parse(l))
      .filter((e) => e.api !== 'stub')
  /** Blockers held now: Inhibit calls whose cookie wasn't released. */
  const held = () => {
    const open = new Map()
    for (const e of entries()) {
      if (e.method === 'Inhibit') open.set(e.cookie, e)
      else open.delete(e.cookie)
    }
    return [...open.values()]
  }
  return {
    file,
    entries,
    held,
    /** Held blockers that stop system sleep (not only the screen saver). */
    sleepHeld: () =>
      held().filter(
        (e) =>
          (e.api === 'org.gnome.SessionManager' && (e.args[3] & 4) !== 0) ||
          e.api === 'org.freedesktop.PowerManagement.Inhibit',
      ),
    since: (t) => entries().filter((e) => e.t * 1000 >= t),
    stop: () => child.kill(),
  }
}
