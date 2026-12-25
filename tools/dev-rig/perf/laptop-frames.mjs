// What a real screen shows (0.8.0): scrolling, the right-hand panel and
// fullscreen in two builds, in both themes, on a computer with a graphics
// chip, plus four traces of the new build by the app's own recorder (cleaned
// of addresses). perf/laptop-test.sh is the way in.
//
// Per action, from Chromium's frame reports: pictures shown per second, the
// refreshes that got no new picture, the longest pause between two pictures,
// scroll frames that waited for the main thread, frames with parts missing,
// and the longest task of the window's main thread.
//
// Environment: BASE, NEW (built checkouts), RIG, OUT (folder), SIZE,
//   ROUNDS (default 2), TRACES=0 (without the recorder's traces)
import fs from 'node:fs'
import path from 'node:path'
import { go, measured, open, queueButton, scroll, SIZE, toTop } from './laptop-lib.mjs'
import { findAlbum, median, sleep } from './lib.mjs'

const { BASE, NEW, OUT = '.' } = process.env
const ROUNDS = Number(process.env.ROUNDS || 2)
if (!BASE || !NEW) throw new Error('BASE= and NEW= built app folders')
fs.mkdirSync(OUT, { recursive: true })
const album = await findAlbum('Fault Test')
/** name → what is done, and how long to go on looking. */
const ACTIONS = {
  'Albums, slow scroll': async (s) => {
    await go(s, '/library/albums')
    await toTop(s)
    return measured(s, () => scroll(s, 5000, 1200), 300)
  },
  'Albums, fast scroll': async (s) => {
    await toTop(s)
    return measured(s, () => scroll(s, 14000, 5000), 300)
  },
  'Songs, fast scroll': async (s) => {
    await go(s, '/library/songs')
    await toTop(s)
    return measured(s, () => scroll(s, 14000, 5000), 300)
  },
  'Queue opens and closes on Albums': async (s) => {
    await go(s, '/library/albums')
    await toTop(s)
    return measured(
      s,
      async () => {
        for (let i = 0; i < 6; i++) {
          await queueButton(s)
          await sleep(700)
        }
      },
      200,
      130,
    )
  },
  'Queue opens and closes on an album': async (s) => {
    await go(s, `/library/albums/${album.id}`)
    return measured(
      s,
      async () => {
        for (let i = 0; i < 6; i++) {
          await queueButton(s)
          await sleep(700)
        }
      },
      200,
      130,
    )
  },
}

const report = { when: new Date().toISOString(), size: SIZE, rounds: ROUNDS, computers: {}, runs: [] }
const save = () => fs.writeFileSync(path.join(OUT, 'frames.json'), JSON.stringify(report, null, 1))
let bad = 0
for (let round = 0; round < ROUNDS; round++)
  for (const theme of ['glass', 'liquid-glass'])
    for (const [name, dir] of round % 2 ? [['new', NEW], ['base', BASE]] : [['base', BASE], ['new', NEW]]) {
      const s = await open(dir, name, theme)
      report.computers[`${name} ${theme}`] = s.info
      if (s.info.windowFps < s.hz * 0.8) {
        console.log(`WARNING  the window was drawn only ${s.info.windowFps} times a second (screen: ${s.hz} Hz). Is it covered, or on another workspace?`)
        bad++
      }
      for (const [action, run] of Object.entries(ACTIONS)) {
        try {
          const got = await run(s)
          report.runs.push({ round, build: name, theme, action, ...got })
          console.log(`${name.padEnd(4)} ${theme.padEnd(12)} ${action.padEnd(36)} ${got.perSecond} pictures/s, ${got.refreshesMissed} refreshes missed, longest pause ${got.longestPause} ms, longest task ${got.longestTask} ms`)
        } catch (e) {
          bad++
          report.runs.push({ round, build: name, theme, action, error: String(e).slice(0, 300) })
          console.log(`FAILED  ${name} ${theme} ${action}: ${String(e).slice(0, 200)}`)
        }
        save()
      }
      // The app's own recorder (10 s), new build only, once per theme.
      if (name === 'new' && round === 0 && process.env.TRACES !== '0') {
        const record = async (label, act) => {
          const saved = s.win.evaluate(() => window.api.perf.recordTrace())
          await sleep(600)
          await act()
          const file = await saved
          const to = path.join(OUT, `${label}-${theme}${path.extname(file)}`)
          fs.copyFileSync(file, to)
          fs.rmSync(file)
          console.log(`trace  ${to}`)
        }
        try {
          await go(s, '/library/albums')
          await toTop(s)
          await record('albums-scroll', async () => {
            await scroll(s, 4000, 1200)
            await scroll(s, 12000, 4000)
          })
          await toTop(s)
          await record('albums-queue-panel', async () => {
            for (let i = 0; i < 6; i++) {
              await queueButton(s)
              await sleep(900)
            }
          })
        } catch (e) {
          bad++
          console.log(`FAILED  trace: ${String(e).slice(0, 200)}`)
        }
      }
      await s.close()
    }

const lines = ['| Theme | Action | | 0.7.5 | 0.8.0 F |', '|---|---|---|---|---|']
for (const theme of ['glass', 'liquid-glass'])
  for (const action of Object.keys(ACTIONS))
    for (const [k, label] of [['perSecond', 'pictures per second'], ['refreshesMissed', 'refreshes missed'], ['longestPause', 'longest pause, ms'], ['waitedForMain', 'scroll frames that waited'], ['partsMissing', 'frames with parts missing'], ['longestTask', 'longest task, ms']]) {
      const of = (b) => {
        const v = report.runs.filter((r) => r.build === b && r.theme === theme && r.action === action && r[k] != null).map((r) => r[k])
        return v.length ? `${median(v)}${v.length > 1 ? ` (${Math.min(...v)}–${Math.max(...v)})` : ''}` : '–'
      }
      lines.push(`| ${theme} | ${action} | ${label} | ${of('base')} | ${of('new')} |`)
    }
fs.writeFileSync(path.join(OUT, 'frames.md'), `${lines.join('\n')}\n`)
save()
console.log(`\n${lines.join('\n')}\n\n${bad} problems`)
process.exit(bad ? 1 : 0)
