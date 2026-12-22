// Holding the same card while the grid's width changes (0.7.5):
// src/app/components/grid-anchor.ts and src/utils/view-memory.ts' findSpot.
// In the app: e2e-grid-anchor.mjs. Usage: node tools/dev-rig/grid-anchor-unit.mjs
import assert from 'node:assert/strict'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const { anchorRow, pushPerPixel, scrollForItem } = await import(
  pathToFileURL(path.join(root, 'src/app/components/grid-anchor.ts')).href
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
const G = { card: 200, titleHeight: 40, gap: 16, rows: 200, top: 94 }
const H = 256
const rowTop = (g, r) => g.top + r * (g.card + g.titleHeight + g.gap)

t('the first row below the header is held', () => {
  assert.equal(anchorRow(G, 0, 94, 800), 0)
  assert.equal(anchorRow(G, 10 * H, 94, 800), 10)
  assert.equal(anchorRow(G, 10 * H + 5, 94, 800), 11)
  assert.equal(anchorRow(G, 1e9, 94, 800), 199)
})
t('a view smaller than a row holds the row passing through it', () => {
  assert.equal(anchorRow(G, 10 * H + 100, 0, 120), 10 + 0)
})
t('the held row stays put at every width, and after the push becomes scroll', () => {
  for (const scrollTop of [2560, 7777, 20000])
    for (const narrower of [62, -62]) {
      const row = anchorRow(G, scrollTop, 94, 800)
      const max = rowTop(G, 200) - 800 - 200 * narrower
      const per = pushPerPixel(row, scrollTop, { narrower, maxScrollTop: max, dpr: 1 })
      const seen = rowTop(G, row) - scrollTop
      for (const part of [0, 0.3, 0.8, 1]) {
        const g = { ...G, card: G.card - narrower * part }
        near(rowTop(g, row) + per * narrower * part - scrollTop, seen, 0.51)
      }
      const end = scrollTop - per * narrower
      near(end, Math.round(end), 1e-9)
      near(rowTop({ ...G, card: G.card - narrower }, row) - end, seen, 0.51)
    }
})
t('whole device pixels at 125 and 150 %', () => {
  for (const dpr of [1.25, 1.5]) {
    const per = pushPerPixel(33, 9000, { narrower: 61.7, maxScrollTop: 1e6, dpr })
    const px = per * 61.7 * dpr
    near(px, Math.round(px), 1e-6)
  }
})
t('never above the top or past the end', () => {
  near(9 - pushPerPixel(3, 9, { narrower: 62, maxScrollTop: 1e6, dpr: 1 }) * 62, 0)
  near(5000 - pushPerPixel(20, 5000, { narrower: 62, maxScrollTop: 3000, dpr: 1 }) * 62, 3000)
})
t('an item is found again in another number of columns', () => {
  const g = { ...G, card: 150 }
  near(scrollForItem(g, 4, 60, 120) + 120, rowTop(g, 15))
  assert.equal(scrollForItem(G, 6, 0, 500), 0)
})
console.log(`${n} passed`)
