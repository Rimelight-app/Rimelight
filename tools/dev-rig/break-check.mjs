// Runs the checks that have to notice the twelve faults (break-build.mjs)
// against a broken build. Every one of them must FAIL here.
// Usage: RIMELIGHT_APP=<broken build> node tools/dev-rig/break-check.mjs [ids]
import { spawnSync } from 'node:child_process'
import path from 'node:path'
import { FAULTS } from './break-build.mjs'
import { SCRIPTS } from './suite.mjs'

if (!process.env.RIMELIGHT_APP) throw new Error('set RIMELIGHT_APP to the broken build')
const here = path.dirname(new URL(import.meta.url).pathname)
const only = process.argv[2]?.split(',')
let missed = 0
for (const f of FAULTS) {
  if (only && !only.includes(f.id)) continue
  const s = SCRIPTS.find((x) => x.f === f.caughtBy)
  const r = spawnSync('bash', ['perf/xrun.sh', 'node', f.caughtBy], {
    cwd: here,
    env: { ...process.env, SIZE: s?.size ?? '1920x1080', ...s?.env },
    encoding: 'utf8',
    timeout: (s?.min ?? 5) * 60_000,
  })
  const fails = `${r.stdout}`.split('\n').filter((l) => /^\s*FAIL/.test(l))
  // "stopped" is a crash of the script, not a check that noticed something.
  const real = fails.filter((l) => !/stopped/.test(l))
  const noticed = real.length > 0
  if (!noticed) missed++
  console.log(`${noticed ? 'NOTICED' : 'MISSED '} ${f.claim} (${f.caughtBy})${noticed ? `\n          ${real[0].trim().slice(0, 200)}` : `\n          ${(fails[0] ?? `${r.stderr}`.slice(-200)).trim()}`}`)
}
console.log(missed ? `\n${missed} faults were not noticed` : '\nevery fault was noticed')
process.exit(missed ? 1 : 0)
