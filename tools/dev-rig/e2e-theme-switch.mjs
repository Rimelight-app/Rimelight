// 0.7.0: switching between Glass and Liquid Glass (and back) without a
// restart: the layout changes at once, playback goes on (the audio element is
// the same one), and the root classes are right for each theme.
// Usage (from tools/dev-rig): RIMELIGHT_GPU=on perf/xrun.sh node e2e-theme-switch.mjs
import path from 'node:path'
import { findAlbum, go, launch, RIG, sleep } from './perf/lib.mjs'

let passed = 0
let failed = 0
async function t(name, fn) {
  try {
    await fn()
    passed++
    console.log(`PASS  ${name}`)
  } catch (e) {
    failed++
    process.exitCode = 1
    console.log(`FAIL  ${name}: ${String(e.message ?? e).split('\n')[0]}`)
  }
}
const assert = (ok, msg) => {
  if (!ok) throw new Error(msg)
}

const s = await launch({
  userData: path.join(RIG, 'userdata-switch'),
  fresh: true,
  size: [1440, 900],
})
const { win } = s
const album = await findAlbum('Fault Test')
await go(win, `/library/albums/${album.id}`, 2500)
await win
  .getByRole('button', { name: /^(Play all|Pause)$/ })
  .first()
  .click()
await sleep(2000)

const state = () =>
  win.evaluate(() => {
    // The player's audio elements: the same ones must keep playing.
    const els = [...document.querySelectorAll('audio')]
    const el = els.find((a) => !a.paused) ?? els[0]
    if (el && !el.dataset.tag) el.dataset.tag = String(Math.random())
    return {
      tag: el?.dataset.tag ?? null,
      time: el?.currentTime ?? 0,
      playing: window.__cp.player.getState().playerState.isPlaying,
      root: document.documentElement.className,
      liquidHeader: !!document.querySelector('header.lg-header'),
      lens: document.querySelectorAll('[data-lens]').length,
    }
  })
const setTheme = (th) =>
  win.evaluate((x) => window.__cp.theme.getState().setTheme(x), th)

const before = await state()
await t('a song is playing (Glass)', async () => {
  assert(before.playing && before.tag, JSON.stringify(before))
  assert(
    /\bglass\b/.test(before.root) && !/liquid-glass/.test(before.root),
    before.root,
  )
  assert(!before.liquidHeader && before.lens === 0, 'Liquid pieces in Glass')
})
for (const [theme, n] of [
  ['liquid-glass', 1],
  ['glass', 2],
  ['liquid-glass', 3],
  ['glass', 4],
]) {
  await setTheme(theme)
  await sleep(1500)
  const now = await state()
  await t(
    `switch ${n} → ${theme}: layout changes, playback goes on`,
    async () => {
      assert(now.tag === before.tag, 'audio element was replaced')
      assert(now.playing, 'stopped playing')
      assert(
        now.time > before.time,
        `time did not move on (${before.time} → ${now.time})`,
      )
      if (theme === 'liquid-glass') {
        assert(
          /liquid-glass/.test(now.root) &&
            /\bglass\b/.test(now.root) &&
            /\bdark\b/.test(now.root),
          now.root,
        )
        assert(now.liquidHeader, 'no Liquid Glass header')
        assert(now.lens >= 4, `only ${now.lens} glass pieces with a lens`)
      } else {
        assert(!/liquid-glass|lg-full|lg-frosted/.test(now.root), now.root)
        assert(
          !now.liquidHeader && now.lens === 0,
          'Liquid pieces left in Glass',
        )
      }
    },
  )
}
await t('no lens filters left behind after switching back', async () => {
  const n = await win.evaluate(
    () => document.querySelectorAll('#lg-lenses filter').length,
  )
  assert(n === 0, `${n} filters left`)
})
// 0.7.0 removed the 23 themes inherited from Aonsoku: one that is still
// saved (e.g. 'dracula', restored from an old backup) falls back to Glass.
await t('a removed theme that is still saved falls back to Glass', async () => {
  await win.evaluate(() => {
    localStorage.setItem(
      'theme_store',
      JSON.stringify({ state: { theme: 'dracula' }, version: 2 }),
    )
  })
  await win.reload()
  await sleep(3500)
  const st = await win.evaluate(() => ({
    theme: window.__cp.theme.getState().theme,
    root: document.documentElement.className,
  }))
  assert(st.theme === 'glass', `theme is ${st.theme}`)
  assert(
    /\bglass\b/.test(st.root) &&
      /\bdark\b/.test(st.root) &&
      !/dracula/.test(st.root),
    st.root,
  )
})
console.log(
  `errors: ${s.errors.length ? s.errors.slice(0, 3).join(' | ') : 'none'}`,
)
console.log(`${passed} passed, ${failed} failed`)
await s.close()
