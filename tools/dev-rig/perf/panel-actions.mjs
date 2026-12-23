// Page side and driving of the right-hand panel for perf/panel-trace.mjs
// (0.7.5): the recorder that marks each step, the ways to press the button,
// and the checks that the right panel, with the right content, is what was
// measured.
import { sleep } from './lib.mjs'

export const TABS = { queue: 'player-queue-button', lyrics: 'player-lyrics-button' }

/** React commits by component, plus a mark when the grid re-renders. */
export const REACT_HOOK = () => {
  if (window.__rc) return
  const S = (window.__rc = { commits: 0, byName: {}, onGrid: null })
  const nameOf = (f) => {
    const t = f.type
    if (!t) return '?'
    const inner = t.render || t.type || t
    return t.displayName || inner.displayName || inner.name || t.name || 'anonymous'
  }
  const COMPONENT = new Set([0, 1, 11, 14, 15])
  const walk = (root) => {
    const stack = [root]
    let grid = false
    while (stack.length) {
      const f = stack.pop()
      const alt = f.alternate
      if (COMPONENT.has(f.tag) && alt && f.flags & 1) {
        const n = nameOf(f)
        S.byName[n] = (S.byName[n] || 0) + 1
        if (n === 'GridViewWrapper') grid = true
      }
      if (!alt || f.child !== alt.child)
        for (let c = f.child; c; c = c.sibling) stack.push(c)
    }
    if (grid) S.onGrid?.()
  }
  const renderers = new Map()
  window.__REACT_DEVTOOLS_GLOBAL_HOOK__ = {
    renderers,
    supportsFiber: true,
    inject(r) {
      renderers.set(renderers.size + 1, r)
      return renderers.size
    },
    onCommitFiberRoot(_id, root) {
      S.commits++
      try {
        walk(root.current)
      } catch {}
    },
    onCommitFiberUnmount() {},
    onPostCommitFiberRoot() {},
    onScheduleFiberRoot() {},
    checkDCE() {},
  }
}

/** Installed once per page; __panel.arm(token, tab) starts one recording. */
export const RECORDER = () => {
  if (window.__panel) return
  const panel = () => document.querySelector('[data-testid=side-panel-queue]')?.closest('aside')
  const ready = (tab) =>
    tab === 'lyrics'
      ? Boolean(panel()?.querySelector('p.origin-left'))
      : Boolean(panel()?.querySelector('[data-row-index]'))
  const state = () => {
    const s = window.__cp.player.getState().playerState
    return `${s.mainDrawerState}/${s.queueState}/${s.lyricsState}`
  }
  window.__panel = {
    ready,
    arm(token, tab) {
      const times = {}
      const LAST = new Set(['gridCommit', 'slideEnd', 'pageEnd'])
      const mark = (k, at) => {
        if (!LAST.has(k) && times[k] !== undefined) return
        const t = at ?? performance.now()
        times[k] = t
        performance.mark(`rl:${token}:${k}`, { startTime: t })
      }
      const root = document.body
      const page =
        document.querySelector('.lg-page') ?? document.querySelector('[data-slot=page-inset]') ?? document.querySelector('main')
      const before = state()
      const offStore = window.__cp.player.subscribe(() => {
        if (times.input !== undefined && state() !== before) mark('intent')
      })
      const onInput = (e) => mark('input', e.isTrusted ? e.timeStamp : undefined)
      const look = () => {
        if (times.input === undefined) return
        if (ready(tab)) mark('contentReady')
        const p = panel()
        if (p?.hasAttribute('data-settled')) mark('lensHandoff')
      }
      const mo = new MutationObserver((list) => {
        for (const m of list)
          if (
            times.input !== undefined &&
            m.attributeName === 'data-shown' &&
            m.target === panel()
          )
            mark('shown')
        look()
      })
      mo.observe(root, {
        subtree: true,
        childList: true,
        attributes: true,
        attributeFilter: ['data-shown', 'data-settled'],
      })
      // Only what the input caused: before a reversal's press, the slide it
      // turns round is already there.
      const mine = (e) =>
        times.input !== undefined &&
        e.target === panel() &&
        e.propertyName === 'transform'
      const on = {
        transitionrun: (e) => mine(e) && mark('slideRun'),
        transitionstart: (e) => mine(e) && mark('slideStart'),
        transitioncancel: (e) => mine(e) && mark('slideCancel'),
        transitionend: (e) => {
          // Under load Chromium can report an end at 0 ms and start again.
          if (e.elapsedTime === 0) return
          if (mine(e)) mark('slideEnd')
          else if (
            times.input !== undefined &&
            e.target === page &&
            e.propertyName.startsWith('padding')
          )
            mark('pageEnd')
        },
      }
      for (const [k, f] of Object.entries(on)) document.addEventListener(k, f, true)
      for (const k of ['pointerdown', 'keydown', 'click'])
        window.addEventListener(k, onInput, true)
      if (window.__rc)
        window.__rc.onGrid = () => times.input !== undefined && mark('gridCommit')
      const intervals = []
      let last = 0
      let raf = requestAnimationFrame(function tick(t) {
        if (times.input !== undefined && last) intervals.push(+(t - last).toFixed(2))
        last = t
        raf = requestAnimationFrame(tick)
      })
      this.done = () => {
        cancelAnimationFrame(raf)
        offStore()
        mo.disconnect()
        for (const [k, f] of Object.entries(on))
          document.removeEventListener(k, f, true)
        for (const k of ['pointerdown', 'keydown', 'click'])
          window.removeEventListener(k, onInput, true)
        if (window.__rc) window.__rc.onGrid = null
        performance.clearMarks()
        const rel = {}
        for (const [k, t] of Object.entries(times))
          rel[k] = +(t - (times.input ?? 0)).toFixed(1)
        return { marks: rel, callbackIntervals: intervals }
      }
    },
  }
}

/**
 * One press of a player-bar button. `script` is the DOM click() of the older
 * runs (repeatable, no input latency); `pointer` moves the mouse there and
 * clicks through the browser's input pipeline; `keyboard` focuses the button
 * and presses Enter.
 */
export async function prepareInput(win, input, id) {
  if (input === 'pointer') {
    const box = await win.locator(`[data-testid="${id}"]`).boundingBox()
    if (!box) throw new Error(`no button ${id}`)
    await win.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
    await sleep(300) // the button's hover and tooltip are not the panel's
  } else if (input === 'keyboard')
    await win.locator(`[data-testid="${id}"]`).focus()
}
export async function press(win, input, id) {
  if (input === 'pointer') {
    await win.mouse.down()
    await win.mouse.up()
  } else if (input === 'keyboard') await win.keyboard.press('Enter')
  else
    await win.evaluate(
      (b) => document.querySelector(`[data-testid=${b}]`).click(),
      id,
    )
}

/** What the panel shows now, for checking and for the result file. */
export const panelState = (win) =>
  win.evaluate(() => {
    const p = document.querySelector('[data-testid=side-panel-queue]')?.closest('aside')
    if (!p) return { exists: false }
    const r = p.getBoundingClientRect()
    const lines = [...p.querySelectorAll('p.origin-left')]
    const active = lines.find((l) => Number(l.style.opacity) === 1)
    return {
      exists: true,
      open: p.getAttribute('aria-hidden') !== 'true' && p.hasAttribute('data-shown'),
      onScreen: r.right <= innerWidth + 1 && r.left < innerWidth,
      moving: p.getAnimations().some((a) => a.transitionProperty === 'transform'),
      tab: p.querySelector('[aria-pressed=true]')?.dataset.testid?.replace('side-panel-', '') ?? null,
      queueRows: p.querySelectorAll('[data-row-index]').length,
      lyricLines: lines.length,
      activeLine: active?.textContent ?? null,
    }
  })

/** Throws unless `tab` is open, at rest, with its real content. */
export function assertPanel(state, tab, { playing = false } = {}) {
  if (!state.exists) throw new Error('the panel is not in the page')
  if (!state.open || !state.onScreen) throw new Error('the panel did not open')
  if (state.tab !== tab) throw new Error(`the panel shows ${state.tab}, not ${tab}`)
  if (tab === 'queue' && !state.queueRows) throw new Error('the queue has no rows')
  if (tab === 'lyrics') {
    if (!state.lyricLines) throw new Error('no synced lyric lines')
    if (playing && !state.activeLine) throw new Error('no active lyric line')
  }
}
