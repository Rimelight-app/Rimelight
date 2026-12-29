// Settings → Version history against the changelog (0.8.2): every version is in
// both, in the same order and with the same date, and each has one to three
// short points. src/data/version-history.json, CHANGELOG.md, package.json.
// Usage: node tools/dev-rig/version-history-unit.mjs
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'

const root = path.resolve(import.meta.dirname, '../..')
const text = (f) => fs.readFileSync(path.join(root, f), 'utf8')
const MOST_POINTS = 3
const MOST_LETTERS = 70

const list = JSON.parse(text('src/data/version-history.json'))
const changelog = text('CHANGELOG.md')
const sections = [...changelog.matchAll(/^## \[(\d+\.\d+\.\d+)\](?: - (\S+))?/gm)].map(([, version, date]) => ({ version, date: date === 'Unreleased' ? null : date }))
const versions = (all) => all.map((x) => x.version)

const t = (name, fn) => {
  try {
    fn()
    console.log(`PASS  ${name}`)
  } catch (e) {
    process.exitCode = 1
    console.log(`FAIL  ${name}: ${e.message}`)
  }
}
/** Which ones are wrong; empty when all is well. */
const wrong = (name, of) => t(name, () => assert.deepEqual(of, []))

t('the changelog was understood', () => assert.ok(sections.length >= 30 && sections.length === changelog.match(/^## /gm).length, `${sections.length} sections`))
wrong('every version of the changelog has an entry', versions(sections).filter((v) => !versions(list).includes(v)))
wrong('every entry has a section in the changelog', versions(list).filter((v) => !versions(sections).includes(v)))
t('both have the same order, each version once', () => assert.deepEqual(versions(list), versions(sections)))
wrong('the dates are the same ("Unreleased" has none)', sections.filter(({ version, date }) => list.some((e) => e.version === version && e.date !== date)).map(({ version, date }) => `${version}: ${date}`))
t("package.json's version has an entry", () => assert.ok(versions(list).includes(JSON.parse(text('package.json')).version)))
wrong('one to three points each', list.filter(({ points }) => !Array.isArray(points) || !points.length || points.length > MOST_POINTS).map((e) => e.version))
wrong(
  `no point is empty or longer than ${MOST_LETTERS} characters`,
  list.flatMap(({ version, points }) => points.filter((p) => typeof p !== 'string' || !p.trim() || p.length > MOST_LETTERS).map((p) => `${version}: ${p.length} "${p}"`)),
)
wrong('a credit is a name on GitHub', list.filter(({ credit }) => credit !== undefined && !/^[a-z\d](?:-?[a-z\d]){0,38}$/i.test(credit)).map((e) => `${e.version}: ${e.credit}`))
