// A keyring of its own for a script (gnome-keyring in a temporary folder), on
// the session bus of perf/xrun.sh. Needs gnome-keyring and dbus-x11.
import { execFileSync, spawn, spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { sleep } from '../perf/lib.mjs'

export const SECRET = 'keyring-password'
export const canHaveKeyring = () => !spawnSync('which', ['gnome-keyring-daemon']).status

const home = fs.mkdtempSync(path.join(os.tmpdir(), 'rimelight-keyring-'))
let daemon = null
/** `open`: unlocked with its password, or locked until somebody types it. */
export async function keyring(open) {
  daemon?.kill()
  await sleep(400)
  daemon = spawn('gnome-keyring-daemon', ['--foreground', '--replace', '--components=secrets', ...(open ? ['--unlock'] : [])], {
    env: { ...process.env, HOME: home, XDG_DATA_HOME: path.join(home, 'data'), XDG_RUNTIME_DIR: home },
    stdio: ['pipe', 'ignore', 'ignore'],
  })
  daemon.stdin.end(open ? SECRET : '')
  await sleep(1200)
}
export function endKeyring() {
  daemon?.kill()
  fs.rmSync(home, { recursive: true, force: true })
}
/**
 * The window that asks for the password is started by the session bus. Until it
 * knows the screen, a keyring can ask nobody: like a computer without one.
 */
export const showQuestions = () =>
  execFileSync('dbus-update-activation-environment', ['DISPLAY', ...(process.env.XAUTHORITY ? ['XAUTHORITY'] : [])], { stdio: 'ignore' })
