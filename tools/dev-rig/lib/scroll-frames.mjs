// How Chromium made the frames of a scroll, from its own frame reporter
// (0.8.0, part F). On a layer of its own a list moves in the compositor and
// its content is painted once; otherwise it is painted again at every step,
// and on a real screen that comes late.
import { sleep } from '../perf/lib.mjs'

/** Runs `act` under a trace; returns { SCROLL_…: frames } without SCROLL_NONE. */
export async function scrollFrames(cdp, act, settle = 250) {
  const events = []
  const on = (e) => events.push(...e.value)
  cdp.on('Tracing.dataCollected', on)
  await cdp.send('Tracing.start', { categories: 'cc,benchmark', transferMode: 'ReportEvents' })
  try {
    await act()
    await sleep(settle)
  } finally {
    const done = new Promise((r) => cdp.once('Tracing.tracingComplete', r))
    await cdp.send('Tracing.end')
    await done
    cdp.off('Tracing.dataCollected', on)
  }
  const states = {}
  for (const e of events) {
    if (e.name !== 'PipelineReporter') continue
    const fr = e.args?.frame_reporter ?? e.args?.chrome_frame_reporter
    const s = fr?.scroll_state
    if (s && s !== 'SCROLL_NONE') states[s] = (states[s] ?? 0) + 1
  }
  return states
}

/**
 * Everything on screen that can be scrolled with the wheel now, in viewport
 * coordinates: [{ name, x, y, dx, dy }]. Marks each with data-scroller.
 */
export const scrollersOnScreen = (win) =>
  win.evaluate(() => {
    const out = []
    let n = 0
    for (const el of document.querySelectorAll('[data-scroller]')) delete el.dataset.scroller
    for (const el of document.querySelectorAll('*')) {
      const cs = getComputedStyle(el)
      const down = /auto|scroll/.test(cs.overflowY) && el.scrollHeight > el.clientHeight + 1
      const right = /auto|scroll/.test(cs.overflowX) && el.scrollWidth > el.clientWidth + 1
      if (!down && !right) continue
      if (cs.visibility === 'hidden' || !el.checkVisibility()) continue
      const r = el.getBoundingClientRect()
      const box = [Math.max(r.left, 0), Math.max(r.top, 0), Math.min(r.right, innerWidth), Math.min(r.bottom, innerHeight)]
      if (box[2] - box[0] < 8 || box[3] - box[1] < 8) continue
      // A point where the wheel reaches it: not under a bar, a panel or a list inside it.
      let at = null
      // Nor close to a bar: its shadow belongs to it, and there the page is
      // asked first.
      const bars = [...document.querySelectorAll('header, .cp-player-bar, aside, nav')].filter((b) => !b.contains(el)).map((b) => b.getBoundingClientRect())
      const near = (x, y) => bars.some((b) => x > b.left - 48 && x < b.right + 48 && y > b.top - 48 && y < b.bottom + 24)
      for (const far of [true, false]) for (const fy of [0.5, 0.3, 0.7, 0.15, 0.85])
        for (const fx of [0.5, 0.25, 0.75, 0.05, 0.95]) {
          if (at) break
          const x = box[0] + (box[2] - box[0]) * fx
          const y = box[1] + (box[3] - box[1]) * fy
          if (far && near(x, y)) continue
          let hit = document.elementFromPoint(x, y)
          while (hit && hit !== el) {
            const h = getComputedStyle(hit)
            if ((/auto|scroll/.test(h.overflowY) && hit.scrollHeight > hit.clientHeight + 1) || (/auto|scroll/.test(h.overflowX) && hit.scrollWidth > hit.clientWidth + 1)) break
            hit = hit.parentElement
          }
          if (hit === el) at = [x, y]
        }
      if (!at) continue
      const own = el.closest('[id]:not([id="scroll-viewport"]):not([id^="radix-"])')
      const cls = typeof el.className === 'string' ? el.className.split(' ').slice(0, 3).join('.') : ''
      el.dataset.scroller = String(n)
      out.push({ n: n++, name: `${own ? `#${own.id} ` : ''}${el.id && el.id !== own?.id ? `#${el.id}` : el.tagName.toLowerCase()}${cls && !el.id ? `.${cls}` : ''}`, x: at[0], y: at[1], down, right })
    }
    return out
  })
