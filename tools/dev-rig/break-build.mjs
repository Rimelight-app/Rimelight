// The twelve faults (0.8.0). The review of 0.7.5 broke twelve things its
// changelog promises, on purpose, to see whether a check notices. GitHub's
// noticed one. This puts the same faults into a COPY of the source, so the
// checks can be tried against them:
//
//   git worktree add --detach /tmp/rl-broken HEAD
//   node tools/dev-rig/break-build.mjs /tmp/rl-broken [--only cover,undo]
//   (cd /tmp/rl-broken && pnpm install && pnpm electron:build)
//   RIMELIGHT_APP=/tmp/rl-broken node tools/dev-rig/break-check.mjs
//
// Each fault names the script that has to fail. A place that no longer looks
// as expected stops the script: move the fault along with the code.
import fs from 'node:fs'
import path from 'node:path'

/** @type {{ id: string, claim: string, caughtBy: string, rig: string, file: string, find: string, put: string }[]} */
export const FAULTS = [
  {
    id: 'cover',
    claim: 'The cover travels',
    caughtBy: 'e2e-cover-flight.mjs',
    rig: 'big',
    file: 'src/app/components/fullscreen/cover-flight.ts',
    find: 'if (reason || !bar || !full',
    put: 'if (true || reason || !bar || !full',
  },
  {
    id: 'grid',
    claim: 'The album under your eyes stays',
    caughtBy: 'e2e-grid-anchor.mjs',
    rig: 'big',
    file: 'src/app/components/grid-anchor.ts',
    find: '  return push / narrower\n',
    put: '  return 0 * (push / narrower)\n',
  },
  {
    id: 'tab',
    claim: 'Nothing in a closed panel can be reached with Tab',
    caughtBy: 'e2e-panel-focus.mjs',
    rig: 'big',
    file: 'src/app/components/glass/side-panel.tsx',
    find: 'panel.inert = !openTab',
    put: 'panel.inert = false',
  },
  {
    id: 'undo',
    claim: 'Remove a song and undo it',
    caughtBy: 'e2e-queue-undo.mjs',
    rig: 'big',
    file: 'src/service/queue-undo.ts',
    find: 'if (!actions.restoreQueueEntry(offer.removed)) return null',
    put: 'if (offer.removed) return null',
  },
  {
    id: 'seek',
    claim: 'One drag, one seek',
    caughtBy: 'e2e-seek.mjs',
    rig: 'big',
    file: 'src/app/hooks/use-seek.ts',
    find: "onValueChange: ([value]: number[]) => send({ type: 'move', value }),",
    put: "onValueChange: ([value]: number[]) => {\n        send({ type: 'move', value })\n        const el = elementRef.current()\n        if (el) el.currentTime = value\n      },",
  },
  {
    id: 'lyrics',
    claim: 'Read ahead in lyrics',
    caughtBy: 'e2e-lyrics-browse.mjs',
    rig: 'big',
    file: 'src/app/components/fullscreen/smooth-lyrics.tsx',
    find: '    if (!seen) return\n    const left = lastWheel.current + BROWSE_PAUSE_MS - performance.now()',
    put: '    const left = 0',
  },
  {
    id: 'search',
    claim: "Old search results can't be clicked",
    caughtBy: 'e2e-loading.mjs',
    rig: 'big',
    file: 'src/app/pages/insights/search.tsx',
    find: 'if (el) el.inert = waiting',
    put: 'if (el) el.inert = false',
  },
  {
    id: 'background',
    claim: 'The background follows the last song chosen',
    caughtBy: 'e2e-backdrop-race.mjs',
    rig: 'big',
    file: 'src/app/hooks/use-cover-picture.ts',
    find: '      if (!current) return\n      window.clearTimeout(waited)',
    put: '      window.clearTimeout(waited)',
  },
  {
    id: 'window',
    claim: "The window doesn't grow at 125 %",
    caughtBy: 'e2e-window-restore.mjs',
    rig: 'big',
    file: 'electron/main/core/windowPosition.ts',
    find: '? (this.asked[k] ?? winBounds[k])',
    put: "? winBounds[k] + (k === 'width' || k === 'height' ? 1 : 0)",
  },
  {
    id: 'account',
    claim: 'Signing in as somebody else clears everything loaded before',
    caughtBy: 'e2e-account-scope.mjs',
    rig: 'big',
    file: 'src/service/account-scope.ts',
    find: '    queryClient.clear()\n',
    put: '',
  },
  {
    id: 'bright',
    claim: 'Bright covers are darkened',
    caughtBy: 'e2e-bright-cover.mjs',
    rig: 'big',
    file: 'src/utils/coverImage.ts',
    find: 'light > most ? 1 - most / light : 0',
    put: 'light > most * 1000 ? 1 - most / light : 0',
  },
  {
    id: 'names',
    claim: 'Every icon button has a name for screen readers',
    caughtBy: 'e2e-names.mjs',
    rig: 'big',
    file: 'src/app/components/player/queue-button.tsx',
    find: "aria-label={t('queue.title')}",
    put: "data-was-named={t('queue.title')}",
  },
]

if (import.meta.url === `file://${process.argv[1]}`) {
  const dir = process.argv[2]
  const only = process.argv.includes('--only')
    ? process.argv[process.argv.indexOf('--only') + 1].split(',')
    : null
  if (!dir || path.resolve(dir) === path.resolve(path.dirname(new URL(import.meta.url).pathname), '../..'))
    throw new Error('usage: break-build.mjs <a copy of the source, not this checkout> [--only id,id]')
  for (const f of FAULTS) {
    if (only && !only.includes(f.id)) continue
    const file = path.join(dir, f.file)
    const text = fs.readFileSync(file, 'utf8')
    const n = text.split(f.find).length - 1
    if (n !== 1) throw new Error(`${f.id}: found ${n} times in ${f.file}`)
    fs.writeFileSync(file, text.replace(f.find, () => f.put))
    console.log(`broken: ${f.id} – ${f.claim}`)
  }
}
