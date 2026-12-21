// 0.7.0 follow-up 2: speed of Liquid Glass against Glass. For one theme it
// measures, with rAF frame times in the renderer:
//   scroll: Home, the album grid, the artist list, the 10 000-song playlist,
//     scrolled at 1440 CSS px/s for 2.5 s (fps, p95 and worst frame)
//   open: Home, an album page, an artist page, Settings (ms from the
//     click/navigation until the page's content is drawn and two frames passed)
//   anim: the Queue panel opening and closing, a right-click menu opening
//     (frames over the animation: mean, p95, worst)
// Usage (from tools/dev-rig):
//   THEME=glass|liquid-glass PROFILE=swgpu SIZE=1920x1080 perf/xrun.sh node perf/liquid-perf.mjs
//   ONLY=scroll|open|anim
import { api, findAlbum, findPlaylist, launch, RIG, sleep } from './lib.mjs'

const THEME = process.env.THEME || 'glass'
const ONLY = process.env.ONLY
const s = await launch({ userData: `${RIG}/userdata-lperf-${THEME}` })
const { win, app } = s
console.log('gpu', JSON.stringify(await app.evaluate(({ app }) => app.getGPUFeatureStatus().gpu_compositing)))
await win.evaluate((t) => window.__cp.theme.getState().setTheme(t), THEME)
if (process.env.BACKDROP)
  await win.evaluate((b) => window.__cp.settings.getState().set({ backdrop: b }), process.env.BACKDROP)
await win.evaluate(() => window.__cp.app.getState().update.setOpenDialog(false))
// EXP=<name>: switch one part off, to see what it costs (profiling only).
// 0.7.4 (LG-01): `nolens` only stops the LIVE backdrop filter. A settled
// gutter piece (the rail, a settled side panel) refracts a filtered sample
// child instead, which `nolens` leaves running; `nosample` stops that, and
// `nolensboth` stops both. Each run checks the computed styles and refuses
// to measure when the intended part is still on.
const EXP = {
  nolens: '[data-lens]{backdrop-filter:none!important}',
  nosample: '.lg-sample>div{filter:none!important}',
  nolensboth: '[data-lens]{backdrop-filter:none!important}.lg-sample>div{filter:none!important}',
  noedge: '.lg-edge{display:none!important}',
  norim: '.lg-glass::after{display:none!important}',
  noshadow: '.lg-glass{box-shadow:none!important}',
  nobackdrop: '.lg-backdrop{display:none!important}',
  noall: '[data-lens]{backdrop-filter:none!important}.lg-edge{display:none!important}.lg-glass::after{display:none!important}.lg-glass{box-shadow:none!important}',
}
if (process.env.EXP)
  await win.evaluate((css) => {
    const st = document.createElement('style')
    st.textContent = css
    document.head.appendChild(st)
  }, process.env.EXP.split(',').map((e) => { if (!Object.hasOwn(EXP,e)) throw new Error('Unknown EXP: '+e); return EXP[e] }).join(''))
// Which optical filters are on, outside any timed loop (0.7.4).
const lensState = () =>
  win.evaluate(() => ({
    live: [...document.querySelectorAll('[data-lens]')].filter((e) => {
      const f = getComputedStyle(e).backdropFilter
      return f && f !== 'none'
    }).length,
    sample: [...document.querySelectorAll('.lg-sample > div')].filter((e) => {
      const f = getComputedStyle(e).filter
      return f && f !== 'none' && e.getBoundingClientRect().width > 0
    }).length,
  }))
const checkIsolation = async (where) => {
  const exps = (process.env.EXP || '').split(',')
  const st = await lensState()
  const wantNoLive = exps.some((e) => e === 'nolens' || e === 'nolensboth' || e === 'noall')
  const wantNoSample = exps.some((e) => e === 'nosample' || e === 'nolensboth')
  console.log('isolation', where, JSON.stringify(st))
  if ((wantNoLive && st.live) || (wantNoSample && st.sample)) {
    console.log(`REJECTED: EXP=${process.env.EXP} did not isolate at ${where}`)
    process.exit(2)
  }
}
const album = await findAlbum('Fault Test')
const p10k = await findPlaylist('Big Playlist 10000')
const artist = (await api('getArtist', { id: album.artistId })).artist
const go = async (h, wait = 2500) => {
  await win.evaluate((x) => (window.location.hash = x), h)
  await sleep(wait)
}
// A song playing (paused), so the player bar and backdrop are as in use.
await go(`/library/albums/${album.id}`)
await win.getByRole('button', { name: /^(Play all|Pause)$/ }).first().click()
await sleep(1500)
await win.evaluate(() => window.__cp.player.getState().actions.setPlayingState(false))
await sleep(800)

if (process.env.LIST) {
  await go('/', 3500)
  console.log(
    JSON.stringify(
      await win.evaluate(() =>
        [...document.querySelectorAll('[data-lens], .lg-glass, [style*="backdrop"]')].map((e) => {
          const r = e.getBoundingClientRect()
          return {
            cls: String(e.className).slice(0, 60),
            lens: e.dataset.lens ?? null,
            bf: getComputedStyle(e).backdropFilter.slice(0, 40),
            r: [Math.round(r.x), Math.round(r.y), Math.round(r.width), Math.round(r.height)],
          }
        }),
      ),
      null,
      1,
    ),
  )
}
// PILL=1: the Continue pill shows above the player bar while measuring
// (follow-up 3: the pill is a glass piece too).
if (process.env.PILL === '1')
  await win.evaluate(() =>
    window.__cp.handoff.setState({
      offer: {
        offer: {
          kind: 'paused',
          device: 'Rimelight Android',
          song: { id: 'x', title: 'TORE UP', coverArt: '' },
          changed: new Date().toISOString(),
        },
      },
    }),
  )
const stats = (iv) => {
  const a = [...iv].sort((x, y) => x - y)
  const mean = iv.reduce((x, y) => x + y, 0) / Math.max(1, iv.length)
  return {
    fps: Math.round(1000 / mean),
    mean: Math.round(mean * 10) / 10,
    p95: Math.round(a[Math.floor(a.length * 0.95)] ?? 0),
    worst: Math.round(a[a.length - 1] ?? 0),
    n: iv.length,
  }
}
const frames = (ms) =>
  win.evaluate(
    (dur) =>
      new Promise((res) => {
        const out = []
        let last = performance.now()
        const t0 = last
        const tick = (t) => {
          out.push(t - last)
          last = t
          if (t - t0 < dur) requestAnimationFrame(tick)
          else res(out.slice(1))
        }
        requestAnimationFrame(tick)
      }),
    ms,
  )
const out = { theme: THEME }

if (process.env.EXP) await checkIsolation('before scroll')
if (!ONLY || ONLY === 'scroll') {
  // JEXP=<name>: change the lens filters themselves (profiling only).
  const jexp = () =>
    win.evaluate((names) => {
      const filters = [...document.querySelectorAll('#lg-lenses filter')]
      if (!filters.length) throw new Error('No live lens to profile')
      for (const f of filters) {
        if (names.includes('noblur'))
          for (const b of f.querySelectorAll('feGaussianBlur')) b.setAttribute('stdDeviation', '0')
        if (names.includes('onepass') || names.includes('nosat')) {
          const d = [...f.querySelectorAll('feDisplacementMap')]
          const rows = [...f.querySelectorAll('feColorMatrix[type="matrix"]')]
          if (d.length !== 3 || rows.length !== 3) throw new Error('Unexpected lens graph')
          // Preserve each row's dimming when taking saturation out.
          if (names.includes('nosat')) rows.forEach((row, i) => {
            const values = row.getAttribute('values').trim().split(/\s+/).map(Number)
            const dim = values.slice(i*5, i*5+3).reduce((a,b) => a+b, 0)
            values.splice(i*5, 3, ...[0,1,2].map(j => i === j ? dim : 0))
            row.setAttribute('values', values.join(' '))
          })
          if (names.includes('onepass')) {
            // One green displacement followed by a single full colour matrix.
            const values = rows.flatMap((row,i) =>
              row.getAttribute('values').trim().split(/\s+/).slice(i*5,i*5+5))
            rows[0].setAttribute('values', [...values,0,0,0,1,0].join(' '))
            rows[0].setAttribute('in', 'dg')
            for (const e of [d[0], d[2], rows[1], rows[2], ...f.querySelectorAll('feComposite')]) e.remove()
          }
        }
      }
      if (names.includes('nopanel'))
        document.querySelector('.lg-side-panel[data-lens]')?.style.setProperty('backdrop-filter', 'none')
      for (const [nm, f0] of [['halfmap', 2], ['quartermap', 4]])
        if (names.includes(nm))
          for (const f of filters)
            for (const i of f.querySelectorAll('feImage')) {
              // The same map, made smaller (the filter stretches it back).
              const img = new Image()
              img.src = i.getAttribute('href')
              const c = document.createElement('canvas')
              c.width = Math.max(1, Math.round(Number(i.getAttribute('width')) / f0))
              c.height = Math.max(1, Math.round(Number(i.getAttribute('height')) / f0))
              c.getContext('2d').drawImage(img, 0, 0, c.width, c.height)
              i.setAttribute('href', c.toDataURL('image/png'))
            }
      if (names.includes('tinymap'))
        for (const f of filters)
          for (const i of f.querySelectorAll('feImage'))
            i.setAttribute('href', 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkaPhfDwAEhQGAhKmMIQAAAABJRU5ErkJggg==')
      if (names.includes('svgmap'))
        for (const f of filters)
          for (const i of f.querySelectorAll('feImage')) {
            // The same map, as an SVG image instead of a PNG.
            const w = i.getAttribute('width')
            const h = i.getAttribute('height')
            i.setAttribute('href', `data:image/svg+xml,${encodeURIComponent(`<svg xmlns='http://www.w3.org/2000/svg' width='${w}' height='${h}'><rect width='100%' height='100%' fill='rgb(128,128,128)'/></svg>`)}`)
          }
      if (names.includes('nomap'))
        for (const f of filters) for (const i of f.querySelectorAll('feImage')) i.removeAttribute('href')
      if (names.includes('onlydisp'))
        for (const f of filters) {
          for (const e of f.querySelectorAll('feColorMatrix, feBlend, feComponentTransfer')) e.remove()
        }
      // Rebuild every lens: 'v9' = split R/G/B first, bend each, add them
      // (no blur, saturation or dimming in the filter); 'v6' = R and GB only.
      for (const v of ['v9', 'v6'])
        if (names.includes(v))
          for (const f of filters) {
            const img = f.querySelector('feImage')
            const disp = f.querySelector('feDisplacementMap')
            const scale = Number(disp.getAttribute('scale'))
            const NS = 'http://www.w3.org/2000/svg'
            const mk = (n, a) => {
              const e = document.createElementNS(NS, n)
              for (const [k, x] of Object.entries(a)) e.setAttribute(k, String(x))
              return e
            }
            const keep = img.cloneNode()
            f.replaceChildren(keep)
            const M = {
              r: '1 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 1 0',
              g: '0 0 0 0 0  0 1 0 0 0  0 0 0 0 0  0 0 0 1 0',
              b: '0 0 0 0 0  0 0 0 0 0  0 0 1 0 0  0 0 0 1 0',
              gb: '0 0 0 0 0  0 1 0 0 0  0 0 1 0 0  0 0 0 1 0',
            }
            const parts = v === 'v9' ? [['r', 1.11], ['g', 1], ['b', 0.89]] : [['r', 1.11], ['gb', 0.95]]
            for (const [c, k] of parts) {
              f.append(mk('feColorMatrix', { in: 'SourceGraphic', type: 'matrix', values: M[c], result: `s${c}` }))
              f.append(mk('feDisplacementMap', { in: `s${c}`, in2: 'map', scale: scale * k, xChannelSelector: 'R', yChannelSelector: 'G', result: `d${c}` }))
            }
            f.append(mk('feComposite', { in: `d${parts[0][0]}`, in2: `d${parts[1][0]}`, operator: 'arithmetic', k2: 1, k3: 1, result: 'sum' }))
            if (parts[2]) f.append(mk('feComposite', { in: 'sum', in2: `d${parts[2][0]}`, operator: 'arithmetic', k2: 1, k3: 1 }))
          }
      // 'rim': run the bending only in four strips along the rim (primitive
      // subregions); the middle is the blurred backdrop, unbent.
      if (names.includes('rim'))
        for (const f of filters) {
          const W = Number(f.getAttribute('width'))
          const H = Number(f.getAttribute('height'))
          const kids = [...f.children]
          const blur = kids[0]
          const chain = kids.slice(1)
          chain.forEach((n, i) => {
            if (!n.getAttribute('result')) n.setAttribute('result', `z${i}`)
          })
          const names0 = chain.map((n) => n.getAttribute('result'))
          const last = names0[names0.length - 1]
          const b = Math.min(Math.floor(H / 2), 40)
          const strips = [
            [0, 0, W, b],
            [0, H - b, W, b],
            [0, b, b, H - 2 * b],
            [W - b, b, b, H - 2 * b],
          ].filter((s) => s[2] > 0 && s[3] > 0)
          const img0 = chain.find((n) => n.tagName === 'feImage')
          f.replaceChildren(blur, img0)
          const merge = document.createElementNS('http://www.w3.org/2000/svg', 'feMerge')
          const add = (inp) => {
            const m = document.createElementNS('http://www.w3.org/2000/svg', 'feMergeNode')
            m.setAttribute('in', inp)
            merge.append(m)
          }
          add(names.includes('rimmid') ? 'mid' : 'blurred')
          if (names.includes('rimmid')) {
            const sat = chain.find((n) => n.getAttribute('type') === 'saturate')
            const m = sat.cloneNode(true)
            m.setAttribute('in', 'blurred')
            m.setAttribute('result', 'mid')
            f.append(m)
          }
          strips.forEach(([x, y, w, h], si) => {
            for (const n of chain) {
              if (n === img0) continue
              const c = n.cloneNode(true)
              for (const at of ['in', 'in2', 'result'])
                if (names0.includes(c.getAttribute(at)) && c.getAttribute(at) !== img0.getAttribute('result')) c.setAttribute(at, `${c.getAttribute(at)}_${si}`)
              if (n.tagName !== 'feImage') {
                c.setAttribute('x', x)
                c.setAttribute('y', y)
                c.setAttribute('width', w)
                c.setAttribute('height', h)
              }
              f.append(c)
            }
            add(`${last}_${si}`)
          })
          f.append(merge)
        }
      // 'rim2': channel picks first (whole piece), then bend each picked
      // channel only inside four strips along the rim; the middle is the
      // picks added up unbent.
      if (names.includes('rim2'))
        for (const f of filters) {
          const NS = 'http://www.w3.org/2000/svg'
          const mk = (n, a) => {
            const e = document.createElementNS(NS, n)
            for (const [k, x] of Object.entries(a)) e.setAttribute(k, String(x))
            return e
          }
          const W = Number(f.getAttribute('width'))
          const H = Number(f.getAttribute('height'))
          const blur = f.querySelector('feGaussianBlur')
          const img = f.querySelector('feImage')
          const disps = [...f.querySelectorAll('feDisplacementMap')]
          const picks = [...f.querySelectorAll('feColorMatrix')]
          const src = blur ? 'blurred' : 'SourceGraphic'
          const b = Math.min(Number(window.__RIMB || 28), Math.floor(H / 2), Math.floor(W / 2))
          const strips = [
            [0, 0, W, b],
            [0, H - b, W, b],
            [0, b, b, H - 2 * b],
            [W - b, b, b, H - 2 * b],
          ].filter((q) => q[2] > 0 && q[3] > 0)
          const kids = []
          if (blur) kids.push(blur)
          kids.push(img)
          picks.forEach((p, i) => kids.push(mk('feColorMatrix', { in: src, type: 'matrix', values: p.getAttribute('values'), result: `p${i}` })))
          kids.push(mk('feComposite', { in: 'p0', in2: 'p1', operator: 'arithmetic', k2: 1, k3: 1, result: 'p01' }))
          kids.push(mk('feComposite', { in: 'p01', in2: 'p2', operator: 'arithmetic', k2: 1, k3: 1, result: 'mid' }))
          const merge = mk('feMerge', {})
          merge.append(mk('feMergeNode', { in: 'mid' }))
          strips.forEach(([x, y, w, h], si) => {
            const box = { x, y, width: w, height: h }
            disps.forEach((d, i) =>
              kids.push(mk('feDisplacementMap', { ...box, in: `p${i}`, in2: 'map', scale: d.getAttribute('scale'), xChannelSelector: 'R', yChannelSelector: 'G', result: `s${si}d${i}` })),
            )
            kids.push(mk('feComposite', { ...box, in: `s${si}d0`, in2: `s${si}d1`, operator: 'arithmetic', k2: 1, k3: 1, result: `s${si}a` }))
            kids.push(mk('feComposite', { ...box, in: `s${si}a`, in2: `s${si}d2`, operator: 'arithmetic', k2: 1, k3: 1, result: `s${si}` }))
            merge.append(mk('feMergeNode', { in: `s${si}` }))
          })
          kids.push(merge)
          f.replaceChildren(...kids)
        }
      if (names.includes('trivial'))
        for (const f of filters) {
          const o = document.createElementNS('http://www.w3.org/2000/svg', 'feOffset')
          o.setAttribute('dx', '0')
          f.replaceChildren(o)
        }
      if (names.includes('cssblur'))
        for (const el of document.querySelectorAll('[data-lens]')) el.style.backdropFilter = 'blur(2px)'
      if (names.includes('onlyimage'))
        for (const f of filters) {
          const i = f.querySelector('feImage')
          const blend = document.createElementNS('http://www.w3.org/2000/svg', 'feBlend')
          blend.setAttribute('in', 'SourceGraphic')
          blend.setAttribute('in2', 'map')
          blend.setAttribute('mode', 'multiply')
          f.replaceChildren(i, blend)
        }
      if (names.includes('onlybar'))
        for (const el of document.querySelectorAll('[data-lens]'))
          if (!el.classList.contains('cp-player-bar')) el.style.backdropFilter = 'none'
      if (names.includes('nobar'))
        document.querySelector('.cp-player-bar[data-lens]')?.style.setProperty('backdrop-filter', 'none')
    }, (process.env.JEXP || '').split(','))
  const scroll = async (name, hash, sel) => {
    await go(hash, 3500)
    if (process.env.JEXP) await jexp()
    let cdp = null
    const events = []
    if (process.env.TRACE) {
      cdp = await win.context().newCDPSession(win)
      cdp.on('Tracing.dataCollected', (e) => events.push(...e.value))
      await cdp.send('Tracing.start', {
        categories: 'devtools.timeline,disabled-by-default-devtools.timeline,cc,viz,gpu,skia',
        transferMode: 'ReportEvents',
      })
    }
    const iv = await win.evaluate(
      (selector) =>
        new Promise((res) => {
          const v = document.querySelector(selector)
          const out = []
          let last = performance.now()
          const t0 = last
          const start = v.scrollTop
          const end = v.scrollHeight - v.clientHeight
          if (end <= 0) throw new Error('Nothing to scroll')
          const tick = (t) => {
            out.push(t - last)
            last = t
            const x = (start + 1.44 * Math.min(2500, Math.max(0, t - t0))) % (2 * end)
            v.scrollTop = Math.min(x, 2 * end - x)
            if (t - t0 < 2500) requestAnimationFrame(tick)
            else res(out.slice(2))
          }
          requestAnimationFrame(tick)
        }),
      sel,
    )
    out[`scroll ${name}`] = stats(iv)
    if (cdp) {
      const done = new Promise((r) => cdp.once('Tracing.tracingComplete', r))
      await cdp.send('Tracing.end')
      await done
      // Total time per event name and thread (complete events only).
      const threads = {}
      for (const e of events) if (e.ph === 'M' && e.name === 'thread_name') threads[`${e.pid}:${e.tid}`] = e.args.name
      const agg = {}
      for (const e of events) {
        if (e.ph !== 'X' || !e.dur) continue
        const k = `${threads[`${e.pid}:${e.tid}`] ?? e.tid} | ${e.name}`
        agg[k] = (agg[k] ?? 0) + e.dur / 1000
      }
      const top = Object.entries(agg).sort((x, y) => y[1] - x[1]).slice(0, Number(process.env.TRACE) > 1 ? Number(process.env.TRACE) : 30)
      console.log(`--- trace ${name} (ms over 2.5 s)`)
      for (const [k, v] of top) console.log(String(Math.round(v)).padStart(6), k)
    }
  }
  const main = '#main-scroll-area [data-radix-scroll-area-viewport]'
  const only = process.env.SCROLLS?.split(',')
  if (!only || only.includes('home')) await scroll('Home', '/', main)
  if (!only || only.includes('albums')) await scroll('Albums grid', '/library/albums', main)
  if (only) {
    for (const [k, v] of Object.entries(out)) console.log(k.padEnd(22), JSON.stringify(v))
    await s.close()
    process.exit(0)
  }
  await scroll('Artists list', '/library/artists', main)
  // The 10 000-song playlist: Glass scrolls inside its card (when it has one).
  await scroll('Playlist 10000', `/library/playlists/${p10k.id}`, main)
}

if (!ONLY || ONLY === 'open') {
  const open = async (name, fn, ready) => {
    const ts = []
    for (let i = 0; i < 3; i++) {
      await go('/library/genres', 2000)
      const t0 = Date.now()
      await fn()
      await win.waitForSelector(ready, { timeout: 15000 })
      await win.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))))
      ts.push(Date.now() - t0)
      if (name === 'Settings') {
        await win.evaluate(() => window.__cp.app.getState().settings.setOpenDialog(false))
        await sleep(600)
      }
    }
    ts.sort((a, b) => a - b)
    out[`open ${name}`] = { median: ts[1], runs: ts }
  }
  const nav = (h) => () => win.evaluate((x) => (window.location.hash = x), h)
  await open('Home', nav('/'), '[data-testid="header-carousel"], .lg-home-hero')
  await open('Album page', nav(`/library/albums/${album.id}`), '#image-header-container [data-testid="header-image"], #cover-art-image')
  await open('Artist page', nav(`/library/artists/${artist.id}`), '#image-header-container')
  await open(
    'Settings',
    () =>
      win.evaluate(() => {
        const st = window.__cp.app.getState().settings
        st.setCurrentPage('servers')
        st.setOpenDialog(true)
      }),
    '[role="dialog"].cp-settings-dialog main',
  )
}

if (process.env.EXP) await checkIsolation('before anim')
if (!ONLY || ONLY === 'anim') {
  await go('/library/albums', 3500)
  const queue = async (open) => {
    let cdp = null
    const events = []
    if (process.env.TRACE && open) {
      cdp = await win.context().newCDPSession(win)
      cdp.on('Tracing.dataCollected', (e) => events.push(...e.value))
      await cdp.send('Tracing.start', {
        categories: 'devtools.timeline,disabled-by-default-devtools.timeline,cc,viz',
        transferMode: 'ReportEvents',
      })
    }
    const p = frames(700)
    await win.evaluate(() => window.__cp.player.getState().actions.toggleQueueAction())
    const r = stats(await p)
    if (cdp) {
      const done = new Promise((res) => cdp.once('Tracing.tracingComplete', res))
      await cdp.send('Tracing.end')
      await done
      const threads = {}
      for (const e of events) if (e.ph === 'M' && e.name === 'thread_name') threads[`${e.pid}:${e.tid}`] = e.args.name
      const agg = {}
      for (const e of events) {
        if (e.ph !== 'X' || !e.dur) continue
        const k = `${threads[`${e.pid}:${e.tid}`] ?? e.tid} | ${e.name}`
        agg[k] = (agg[k] ?? 0) + e.dur / 1000
      }
      console.log('--- trace queue open (ms over 0.7 s)')
      for (const [k, v] of Object.entries(agg).sort((x, y) => y[1] - x[1]).slice(0, Number(process.env.TRACE)))
        console.log(String(Math.round(v)).padStart(6), k)
    }
    return r
  }
  const qo = []
  const qc = []
  for (let i = 0; i < 3; i++) {
    qo.push(await queue(true))
    await sleep(700)
    qc.push(await queue(false))
    await sleep(700)
  }
  const pick = (arr) => arr.sort((a, b) => a.mean - b.mean)[1]
  out['anim Queue open'] = pick(qo)
  out['anim Queue close'] = pick(qc)
  const mm = []
  await go(`/library/albums/${album.id}`, 2500)
  for (let i = 0; i < 3; i++) {
    const p = frames(400)
    await win.locator('[data-test-id="table-row"]').nth(1).click({ button: 'right' })
    mm.push(stats(await p))
    await win.keyboard.press('Escape')
    await sleep(500)
  }
  out['anim Menu open'] = pick(mm)
}

for (const [k, v] of Object.entries(out)) console.log(k.padEnd(22), JSON.stringify(v))
await s.close()
