// Loading, failing and searching (0.7.5):
//   - a list that couldn't be loaded says so, with Retry in its place; it is
//     never shown as an empty library;
//   - a failed next page keeps what is loaded and goes on from there;
//   - an expired login offers to log in again;
//   - a quick page never flashes a skeleton, a slow one does show it;
//   - search: only the last query's results, whatever order the replies come
//     in; Enter doesn't wait; nothing found and failed are different;
//   - another account never sees the last one's results.
// Without the library on this computer: these are the first minutes with a
// server, when pages still wait for it (docs/library.md; then: e2e-library.mjs).
// Usage (from tools/dev-rig): perf/xrun.sh node e2e-loading.mjs
import path from 'node:path'
import { launch, RIG, sleep } from './perf/lib.mjs'

const s = await launch({ size: [1440, 900], userData: path.join(RIG, 'userdata-loading'), fresh: true, library: false })
const { win } = s
let failed = 0
const check = (name, ok, detail = '') => {
  if (process.env.TIMES) console.log(((Date.now() - s.launchedAt) / 1000).toFixed(1))
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`)
  if (!ok) failed++
}
/** (endpoint, params) → what to do with the request, or nothing. */
let rule = () => null
const asked = []
await win.route(/\/rest\//, async (route) => {
  const u = new URL(route.request().url())
  const end = u.pathname.split('/').pop().replace('.view', '')
  const what = rule(end, u.searchParams)
  if (end !== 'getCoverArt') asked.push([end, u.searchParams.get('query') ?? u.searchParams.get('type') ?? '', u.searchParams.get('u')])
  if (what?.wait) await sleep(what.wait)
  try {
    if (what?.fail) await route.fulfill({ status: 500, body: 'no', headers: { 'access-control-allow-origin': '*' } })
    else if (what?.body) await route.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify({ 'subsonic-response': { status: 'ok', version: '1.16.1', ...what.body } }) })
    else await route.continue()
  } catch {}
})
const go = async (hash, ms = 1200) => {
  await win.evaluate((h) => (window.location.hash = h), hash)
  await sleep(ms)
}
const page = () =>
  win.evaluate(() => {
    const p = document.querySelector('[data-testid=load-problem]')
    return {
      problem: p?.innerText.replace(/\n/g, ' ') ?? null,
      kind: p?.dataset.kind ?? null,
      cards: document.querySelectorAll('[data-testid=card-image-link]').length,
      rows: document.querySelectorAll('[data-row-index], [role=row]').length,
      nothing: document.querySelector('[data-testid=nothing-here]')?.innerText.replace(/\n/g, ' ') ?? null,
      text: document.querySelector('#main-scroll-area')?.innerText.slice(0, 160).replace(/\n/g, ' '),
      focus: document.activeElement?.tagName,
      height: document.querySelector('#main-scroll-area #scroll-viewport')?.scrollHeight,
    }
  })
const clear = () => win.evaluate(() => window.__cp.app.setState((st) => {
      st.data.username = `x${Math.random()}`
    }))
const admin = () => win.evaluate(() => window.__cp.app.setState((st) => {
      st.data.username = 'admin'
    }))
/** Forget what is loaded (the account "changes" and comes back). */
const forget = async () => {
  await go('/library/genres', 700)
  await clear()
  await sleep(100)
  await admin()
  await sleep(300)
}
const problem = (ms = 15000) => win.waitForSelector('[data-testid=load-problem]', { timeout: ms }).then(() => true, () => false)
const retry = () => win.evaluate(() => document.querySelector('[data-testid=load-problem] button').click())
try {
  await win.evaluate(() => window.__cp.app.getState().update.setOpenDialog(false))
  await sleep(800)
  // --- each list: fails, then Retry.
  for (const [name, hash, end, more] of [
    ['Albums', '/library/albums', 'getAlbumList2', (x) => x.cards > 10],
    ['Songs', '/library/songs', 'search3', (x) => x.rows > 5],
    ['Artists', '/library/artists', 'getArtists', (x) => x.rows > 5 || x.cards > 5],
  ]) {
    await forget()
    rule = (e) => (e === end || e === end.replace('2', '') ? { fail: true } : null)
    await go(hash, 300)
    const shown = await problem()
    let x = await page()
    check(`${name}: a failure is named, not an empty library`, shown && /Couldn.t load/.test(x.problem ?? '') && !x.nothing && x.focus === 'BODY', x.problem ?? x.text)
    rule = () => null
    if (shown) await retry()
    await sleep(2500)
    x = await page()
    check(`${name}: Retry loads it`, !x.problem && more(x), `${x.cards} cards, ${x.rows} rows`)
  }
  // --- the next page fails.
  await forget()
  rule = (e, q) => (e.startsWith('getAlbumList') && Number(q.get('offset')) > 0 ? { fail: true } : null)
  await go('/library/albums', 2500)
  await win.evaluate(async () => {
    const b = document.querySelector('#main-scroll-area #scroll-viewport')
    for (let i = 0; i < 40; i++) {
      b.scrollTop += 700
      await new Promise((r) => setTimeout(r, 60))
    }
  })
  const shown = await problem()
  let x = await page()
  const top = await win.evaluate(() => document.querySelector('#main-scroll-area #scroll-viewport').scrollTop)
  check('Albums: a failed next page keeps what is loaded', shown && x.cards > 10 && /more albums/.test(x.problem ?? '') && top > 1000, `${x.cards} cards, ${x.problem}`)
  const h = x.height
  rule = () => null
  if (shown) await retry()
  await sleep(2500)
  x = await page()
  const top2 = await win.evaluate(() => document.querySelector('#main-scroll-area #scroll-viewport').scrollTop)
  check('Albums: Retry goes on from there', !x.problem && x.height > h + 1000 && Math.abs(top2 - top) < 60, `${h} → ${x.height} px, at ${top} → ${top2}`)
  // --- the login has expired.
  await forget()
  rule = (e) => (e.startsWith('getAlbumList') ? { body: { status: 'failed', error: { code: 40, message: 'Wrong username or password' } } } : null)
  await go('/library/albums', 300)
  await problem()
  x = await page()
  check('Albums: an expired login offers to log in again', x.kind === 'auth' && /Log in/i.test(x.problem ?? ''), x.problem)
  // --- skeletons.
  const skeleton = async (wait) => {
    await forget()
    rule = (e) => (e.startsWith('getAlbumList') ? { wait } : null)
    if (process.env.TIMES) console.log('forgotten', asked.length)
    return win.evaluate(async () => {
      window.location.hash = '/library/albums'
      let most = 0
      const t0 = performance.now()
      while (performance.now() - t0 < 1600) {
        await new Promise((r) => requestAnimationFrame(r))
        for (const el of document.querySelectorAll('.cp-delayed-fallback')) most = Math.max(most, Number(getComputedStyle(el).opacity))
      }
      return most
    })
  }
  const quick = await skeleton(0)
  check('a quick page shows no skeleton', quick < 0.2, `${quick.toFixed(2)} at most`)
  const slow = await skeleton(900)
  check('a slow page does', slow > 0.9, `${slow.toFixed(2)}`)
  // --- search.
  rule = () => null
  const reply = (q) => ({ searchResult3: { song: [{ id: `s-${q}`, title: `Song for ${q}`, artist: 'X', album: 'Y', duration: 60, coverArt: 'none' }] } })
  await go('/search', 900)
  const field = win.locator('#main-scroll-area input').first()
  const results = () =>
    win.evaluate(() => {
      const r = document.querySelector('[data-testid=search-results]')
      return { q: r?.dataset.query ?? null, inert: r?.inert, dim: r ? Number(getComputedStyle(r).opacity) : null, text: r?.innerText.replace(/\n/g, ' ').slice(0, 60) ?? '', none: Boolean(document.querySelector('[data-testid=search-none]')), problem: document.querySelector('[data-testid=load-problem]')?.innerText.replace(/\n/g, ' ') ?? null, hash: window.location.hash, value: document.querySelector('#main-scroll-area input')?.value, focus: document.activeElement?.tagName }
    })
  rule = (e, q) => (e === 'search3' ? { body: reply(q.get('query')), wait: q.get('query') === 'one' ? 1500 : 150 } : null)
  await field.fill('one')
  await sleep(320)
  await field.fill('two')
  const seen = new Set()
  for (let i = 0; i < 25; i++) {
    const r = await results()
    if (r.text && r.q) seen.add(`${r.q}: ${r.text.match(/Song for \w+/)?.[0]}`)
    await sleep(80)
  }
  let r = await results()
  check('search: slow "one", quick "two": only the results for two', r.q === 'two' && /Song for two/.test(r.text) && ![...seen].some((x) => /one/.test(x)), [...seen].join(' | '))
  // The next query: the old results can't be used meanwhile.
  rule = (e, q) => (e === 'search3' ? { body: reply(q.get('query')), wait: 1200 } : null)
  await field.fill('three')
  await sleep(800)
  r = await results()
  check('search: old results are dimmed and out of reach while the next ones load', r.inert === true && r.dim < 0.6 && r.focus === 'INPUT', JSON.stringify(r))
  await sleep(1000)
  r = await results()
  check('search: … then the new ones', r.q === 'three' && !r.inert && r.dim > 0.95, `${r.text}`)
  // Enter.
  rule = (e, q) => (e === 'search3' ? { body: reply(q.get('query')) } : null)
  asked.length = 0
  const gap = await (async () => {
    await field.fill('four')
    const t0 = Date.now()
    await win.keyboard.press('Enter')
    while (!asked.some((a) => a[1] === 'four') && Date.now() - t0 < 1000) await sleep(5)
    return Date.now() - t0
  })()
  check('search: Enter asks at once', gap < 150, `${gap} ms`)
  await field.fill('  four  ')
  await sleep(500)
  check('search: spaces around the words ask nothing new', asked.filter((a) => a[0] === 'search3').length === 1, `${asked.filter((a) => a[0] === 'search3').length} requests`)
  // Nothing found; failed.
  rule = (e) => (e === 'search3' ? { body: { searchResult3: {} } } : null)
  await field.fill('zzz')
  await sleep(900)
  r = await results()
  check('search: nothing found', r.none && !r.problem)
  rule = (e) => (e === 'search3' ? { fail: true } : null)
  await field.fill('broken')
  await problem()
  r = await results()
  check('search: failed is not "nothing found"; the words stay', !r.none && /Couldn.t search/.test(r.problem ?? '') && r.value === 'broken' && r.focus === 'INPUT', r.problem)
  rule = (e, q) => (e === 'search3' ? { body: reply(q.get('query')) } : null)
  if (r.problem) await retry()
  await sleep(900)
  r = await results()
  check('search: Retry', r.q === 'broken' && /Song for broken/.test(r.text), r.text)
  // --- another account.
  rule = (e, q) => (e === 'search3' ? { body: { searchResult3: { song: [{ id: 's', title: `Song of ${q.get('u')}`, artist: 'X', album: 'Y', duration: 60 }] } }, wait: q.get('u') === 'admin' ? 900 : 100 } : null)
  await field.fill('mine')
  await sleep(350)
  await win.evaluate(() => window.__cp.app.setState((st) => {
      st.data.username = 'second'
    }))
  const names = new Set()
  for (let i = 0; i < 25; i++) {
    const m = (await results()).text.match(/Song of \w+/)?.[0]
    if (m) names.add(m)
    await sleep(70)
  }
  check('another account never sees the first one\'s results', names.size === 1 && names.has('Song of second'), [...names].join(', '))
  await admin()
  check('no page errors', s.errors.length === 0, s.errors.join(' | ').slice(0, 300))
} catch (e) {
  failed++
  console.log(`FAIL  stopped: ${e.stack} ${s.errors.join(' | ').slice(0, 500)}`)
} finally {
  await s.close()
}
process.exit(failed ? 1 : 0)
