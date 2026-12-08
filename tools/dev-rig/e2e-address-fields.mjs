// Settings address fields (0.6.7): LRCLIB, the live cover service and the
// podcast service accept only http: and https:. Typing javascript:, file: or
// ftp: shows "URL must start with http:// or https://" and the saved address
// stays as it was; an https address is saved. Screenshots of the errors.
// Usage (from tools/dev-rig): perf/xrun.sh node e2e-address-fields.mjs
import fs from 'node:fs'
import path from 'node:path'
import { launch, RIG, sleep } from './perf/lib.mjs'

const shots = path.join(RIG, 'shots')
fs.mkdirSync(shots, { recursive: true })
let passed = 0
let failed = 0
async function t(name, fn) {
  try {
    await fn()
    passed++
    console.log(`PASS  ${name}`)
  } catch (e) {
    failed++
    console.log(`FAIL  ${name}: ${String(e.message ?? e).split('\n').slice(0, 3).join(' ')}`)
    process.exitCode = 1
  }
}
const assert = (ok, msg) => {
  if (!ok) throw new Error(msg)
}
const MESSAGE = 'URL must start with http:// or https://'

const s = await launch({ userData: path.join(RIG, 'userdata-address-fields'), fresh: true, size: [1440, 900] })
const { win } = s

async function open(page) {
  await win.evaluate((p) => {
    const st = window.__cp.app.getState().settings
    st.setCurrentPage(p)
    st.setOpenDialog(true)
  }, page)
  await sleep(900)
}

// Turn the fields on, as by hand.
await win.evaluate(() => {
  const c = window.__cp
  const lr = c.player.getState().settings.privacy.lrclib
  lr.setEnabled(true)
  lr.setCustomUrlEnabled(true)
  c.app.getState().artwork.setEnabled(true)
  c.app.getState().artwork.setCustomUrlEnabled(true)
  c.app.getState().podcasts.setActive(true)
})
const saved = () =>
  win.evaluate(() => ({
    lrclib: window.__cp.player.getState().settings.privacy.lrclib.customUrl,
    covers: window.__cp.app.getState().artwork.baseUrl,
    podcasts: window.__cp.app.getState().podcasts.serviceUrl,
  }))

const fields = [
  { name: 'LRCLIB', page: 'privacy', key: 'lrclib', error: 'lrclib-url-error', selector: 'input[name="customUrl"]' },
  { name: 'live cover service', page: 'privacy', key: 'covers', error: 'live-covers-url-error', selector: 'input[name="baseUrl"]' },
  { name: 'podcast service', page: 'content', key: 'podcasts', error: 'podcast-url-error', selector: 'input[name="serviceUrl"]' },
]

for (const f of fields) {
  const input = () => win.locator(f.selector)
  for (const bad of ['javascript:alert(1)', 'file:///etc/passwd', 'ftp://music.example.org']) {
    await t(`${f.name}: "${bad}" is refused with the message, nothing saved`, async () => {
      await open(f.page)
      const before = (await saved())[f.key]
      await input().fill(bad)
      await sleep(900) // past the page's 500 ms save delay
      const msg = await win.locator(`[data-testid="${f.error}"]`).textContent()
      assert(msg === MESSAGE, `message: ${msg}`)
      const cls = await input().getAttribute('class')
      assert(cls.includes('border-destructive'), 'field not marked')
      const after = (await saved())[f.key]
      assert(after === before, `saved "${after}" (was "${before}")`)
      if (bad.startsWith('javascript')) {
        await input().scrollIntoViewIfNeeded()
        await win.mouse.move(2, 400)
        await win.screenshot({ path: path.join(shots, `address-error-${f.key}.png`) })
      }
    })
  }
  await t(`${f.name}: an https address is saved, no message`, async () => {
    await open(f.page)
    const url = `https://${f.key}.example.org/api`
    await input().fill(url)
    await sleep(900)
    assert((await win.locator(`[data-testid="${f.error}"]`).count()) === 0, 'message shown')
    const after = (await saved())[f.key]
    assert(after === url, `saved "${after}"`)
  })
}

await t('no page errors', async () => assert(s.errors.length === 0, s.errors.join(' | ')))
await s.close()
console.log(`\n${passed} passed, ${failed} failed`)
