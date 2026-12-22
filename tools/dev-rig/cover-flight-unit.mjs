// The cover's trip between the player bar and the fullscreen player (0.7.5):
// src/app/components/fullscreen/cover-flight-rules.ts. In the app:
// e2e-cover-flight.mjs. Usage: node tools/dev-rig/cover-flight-unit.mjs
import assert from 'node:assert/strict'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const r = await import(
  pathToFileURL(path.join(root, 'src/app/components/fullscreen/cover-flight-rules.ts')).href
)
let n = 0
const t = (name, fn) => {
  try {
    fn()
    n++
    console.log(`PASS  ${name}`)
  } catch (e) {
    process.exitCode = 1
    console.log(`FAIL  ${name}: ${e.message}`)
  }
}
const near = (a, b, e = 1e-6) => assert.ok(Math.abs(a - b) <= e, `${a} ≠ ${b}`)
const bar = r.boxOf({ left: 24, top: 723, width: 54, height: 54 }, 14)
const full = r.boxOf({ left: 180, top: 90, width: 360, height: 360 }, 24)

t('Android 1.7.2 timing', () => {
  assert.deepEqual([r.TRAVEL_MS, r.FADE_IN_MS, r.FADE_OUT_MS, r.LAND], [300, 200, 250, 0.97])
  assert.equal(r.TRAVEL_EASING, 'cubic-bezier(0.22, 1, 0.36, 1)')
})
t('the curve: ends exact, rises, known values', () => {
  assert.equal(r.ease(0), 0)
  assert.equal(r.ease(1), 1)
  let last = 0
  for (let i = 1; i <= 300; i++) {
    const v = r.ease(i / 300)
    assert.ok(v >= last)
    last = v
  }
  // Solved independently (Newton on the x polynomial).
  const ref = (x) => {
    let s = x
    for (let i = 0; i < 60; i++) {
      const f = 3 * 0.22 * s * (1 - s) ** 2 + 3 * 0.36 * s * s * (1 - s) + s ** 3 - x
      const d = 3 * 0.22 * (1 - s) ** 2 + 6 * (0.36 - 0.22) * s * (1 - s) + 3 * (1 - 0.36) * s * s
      s -= f / d
    }
    return 3 * s * (1 - s) ** 2 + 3 * s * s * (1 - s) + s ** 3
  }
  for (const x of [0.05, 0.25, 0.5, 0.75, 0.95]) near(r.ease(x), ref(x), 1e-6)
})
t('both ends are the real covers, both ways', () => {
  for (const [p, box] of [[0, bar], [1, full]]) {
    const q = r.poseAt(bar, full, p)
    for (const k of ['x', 'y', 'side', 'radius']) near(q[k], box[k])
  }
  near(r.progressAt(0, 0, 1), 0)
  near(r.progressAt(300, 0, 1), 1)
  near(r.progressAt(0, 1, 0), 1)
  near(r.progressAt(300, 1, 0), 0)
  // A full close is 1 − E(t).
  for (const ms of [75, 150, 225]) near(r.progressAt(ms, 1, 0), 1 - r.ease(ms / 300))
})
t('centre, side and visible corner are straight mixes of p', () => {
  for (const p of [0.1, 0.5, 0.9]) {
    const q = r.poseAt(bar, full, p)
    near(q.x, bar.x + (full.x - bar.x) * p)
    near(q.side, 54 + 306 * p)
    near(q.radius, 14 + 10 * p)
  }
})
t('the drawn corner × scale is the visible corner at every step', () => {
  for (const [from, to] of [[0, 1], [1, 0], [0.4, 1], [0.7, 0]])
    for (const f of r.cornerFrames(bar, full, from, to)) {
      const q = r.poseAt(bar, full, from + (to - from) * f.offset)
      near(Number.parseFloat(f.borderRadius) * q.scale, q.radius, 0.01)
    }
})
t('a round cover (Liquid Glass) starts as a circle', () => {
  const round = r.boxOf({ left: 0, top: 0, width: 54, height: 54 }, 9999)
  assert.equal(round.radius, 27)
})
t('the transform puts the centre where the pose says', () => {
  for (const p of [0, 0.33, 1]) {
    const m = r.transformAt(bar, full, p).match(/-?[\d.]+/g).map(Number)
    const q = r.poseAt(bar, full, p)
    near(m[0] + full.side / 2, q.x, 1e-3)
    near(m[1] + full.side / 2, q.y, 1e-3)
    near(m[2] * full.side, q.side, 1e-3)
  }
})
t('the shadow arrives over the last 3 %', () => {
  assert.equal(r.poseAt(bar, full, 0.96).shadow, 0)
  assert.equal(r.poseAt(bar, full, 0.97).shadow, 0)
  near(r.poseAt(bar, full, 0.985).shadow, 0.5)
  assert.equal(r.poseAt(bar, full, 1).shadow, 1)
})
t('turning round: starts at the same pose, takes its part of the time', () => {
  for (const ms of [75, 150, 240]) {
    const p = r.progressAt(ms, 0, 1)
    near(r.progressAt(0, p, 0), p)
    near(r.tripMs(p, 0), 300 * p)
    near(r.tripMs(p, 1), 300 * (1 - p))
  }
})
t('opacity steps fall where p says, also from half-way', () => {
  const f = r.opacityFrames(0.5, 1, (p) => p, [0.2, 0.97])
  assert.deepEqual(f.map((x) => +x.offset.toFixed(3)), [0, 0.94, 1])
  near(f[1].opacity, 0.97)
})
t('the small picture covers only the small part of the way', () => {
  const s = r.smallOpacity(bar, full)
  assert.equal(s.at(0), 1)
  assert.equal(s.at(1), 0)
  assert.ok(r.poseAt(bar, full, s.turns[1]).side <= 54 * 3.2)
})
t('who stays, and why', () => {
  const ok = {
    still: false, coverArt: 'a', live: false, decoded: true, sameArt: true,
    bar: { left: 24, top: 723, width: 54, height: 54 },
    full: { left: 180, top: 90, width: 360, height: 360 },
    view: { width: 1280, height: 800 },
  }
  assert.equal(r.whyStay(ok), null)
  for (const [change, reason] of [
    [{ still: true }, 'reduced-motion'],
    [{ coverArt: undefined }, 'missing-art'],
    [{ live: true }, 'live-art'],
    [{ decoded: false }, 'not-decoded'],
    [{ sameArt: false }, 'other-song'],
    [{ bar: null }, 'bar-hidden'],
    [{ full: { left: 180, top: 700, width: 360, height: 360 } }, 'cover-hidden'],
    [{ full: { left: 0, top: 0, width: 0, height: 0 } }, 'cover-hidden'],
  ])
    assert.equal(r.whyStay({ ...ok, ...change }), reason)
})
console.log(`${n} passed`)
