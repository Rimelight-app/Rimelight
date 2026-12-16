import i18n from '@/i18n'
import { usePerfStore } from '@/store/perf.store'
import { getAppInfo } from '@/utils/appName'
import {
  type FrameStats,
  formatHz,
  frameStats,
  loafCulprit,
  refreshIntervalFrom,
} from './frame-stats'

/**
 * The frame-rate overlay (0.7.1), bottom-left: refresh rate, % of frames on
 * time, the 99th-percentile frame time and long animation frames, counted
 * since it was shown or since Reset. Turned on in Settings → About →
 * Performance info, or by starting Rimelight with RIMELIGHT_FPS=1. It is plain
 * DOM (no React) and updates its text twice a second. Replaces 0.6.x's
 * fps-meter.
 */

type Loaf = {
  duration: number
  blockingDuration: number
  culprit: string
}

/** The long frames list keeps the last few for the report. */
const LOAF_KEEP = 20
/** At most a minute at 360 Hz. */
const MAX_INTERVALS = 21_600

let box: HTMLDivElement | null = null
let raf = 0
let timer = 0
let observer: PerformanceObserver | null = null
let intervals: number[] = []
let last = 0
let loafs: Loaf[] = []
let loafCount = 0
let since = 0

function reset() {
  intervals = []
  loafs = []
  loafCount = 0
  last = 0
  since = performance.now()
}

function current(): { refreshMs: number; stats: FrameStats } {
  // The refresh rate from the last ~2 s (the display can change).
  const refreshMs = refreshIntervalFrom(intervals.slice(-400))
  return { refreshMs, stats: frameStats(intervals, refreshMs) }
}

function tick(t: number) {
  if (last && document.visibilityState === 'visible') {
    intervals.push(t - last)
    if (intervals.length > MAX_INTERVALS)
      intervals.splice(0, intervals.length - MAX_INTERVALS)
  }
  last = t
  raf = requestAnimationFrame(tick)
}

function onVisibility() {
  // Hidden windows get no frames (or slow ones): don't count the gap.
  last = 0
}

function fmt(n: number, digits = 1) {
  return Number.isFinite(n) ? n.toFixed(digits) : '–'
}

async function report() {
  const { refreshMs, stats } = current()
  const info = await window.api?.perf?.systemInfo().catch(() => null)
  const lines = [
    `Rimelight ${getAppInfo().version}`,
    `Refresh rate (measured): ${formatHz(refreshMs)}`,
    info
      ? `System: ${info.platform}${info.displayServer ? ` (${info.displayServer})` : ''}, display ${info.displayHz || '?'} Hz, scale ${info.scaleFactor}, GPU compositing: ${info.gpuCompositing}`
      : '',
    `Theme: ${document.documentElement.classList.contains('liquid-glass') ? `Liquid Glass (${document.documentElement.classList.contains('lg-frosted') ? 'frosted' : 'full'})` : 'Glass'}`,
    `Window: ${window.innerWidth}×${window.innerHeight} CSS px, devicePixelRatio ${window.devicePixelRatio}`,
    `Since reset: ${((performance.now() - since) / 1000).toFixed(1)} s, ${stats.frames} frames`,
    `On time: ${fmt(stats.onTimePct)} % (late = over ${fmt(refreshMs * 1.5)} ms; ${stats.late} late)`,
    `Frame time p99: ${fmt(stats.p99)} ms, worst: ${fmt(stats.worst)} ms`,
    `Long animation frames (over 50 ms): ${loafCount}`,
    ...loafs.map(
      (l) =>
        `  ${Math.round(l.duration)} ms (blocking ${Math.round(l.blockingDuration)} ms): ${l.culprit}`,
    ),
  ].filter(Boolean)
  await navigator.clipboard.writeText(lines.join('\n')).catch(() => undefined)
}

function render() {
  if (!box) return
  const { refreshMs, stats } = current()
  const t = i18n.t.bind(i18n)
  const text = box.querySelector<HTMLDivElement>('[data-perf-text]')
  if (text)
    text.textContent = [
      `${formatHz(refreshMs)} · ${fmt(stats.onTimePct)} % ${t('perf.overlay.onTime')} · p99 ${fmt(stats.p99)} ms`,
      `${t('perf.overlay.longFrames')} ${loafCount}${loafs.length ? ` · ${t('perf.overlay.last')}: ${loafs[loafs.length - 1].culprit}` : ''}`,
    ].join('\n')
}

function button(label: string, onClick: () => void, testId: string) {
  const b = document.createElement('button')
  b.type = 'button'
  b.textContent = label
  b.dataset.testid = testId
  Object.assign(b.style, {
    pointerEvents: 'auto',
    font: 'inherit',
    color: '#fff',
    background: 'rgb(255 255 255 / 0.14)',
    border: '0',
    borderRadius: '5px',
    padding: '1px 6px',
    cursor: 'pointer',
  })
  b.addEventListener('click', onClick)
  return b
}

function show() {
  if (box) return
  reset()
  box = document.createElement('div')
  box.dataset.testid = 'perf-overlay'
  box.setAttribute('role', 'status')
  Object.assign(box.style, {
    position: 'fixed',
    left: '6px',
    bottom: '6px',
    zIndex: '2147483647',
    pointerEvents: 'none',
    font: '600 11px/1.35 ui-monospace, monospace',
    color: '#fff',
    background: 'rgb(0 0 0 / 0.78)',
    padding: '4px 7px',
    borderRadius: '7px',
    maxWidth: '460px',
    // Its own layer: updating the text never repaints the page under it.
    contain: 'layout paint',
    willChange: 'transform',
  })
  const text = document.createElement('div')
  text.dataset.perfText = ''
  text.style.whiteSpace = 'pre-wrap'
  const row = document.createElement('div')
  Object.assign(row.style, { display: 'flex', gap: '6px', marginTop: '3px' })
  const copy = button(
    i18n.t('perf.overlay.copy'),
    () => {
      report().then(() => {
        copy.textContent = i18n.t('about.copied')
        window.setTimeout(
          () => (copy.textContent = i18n.t('perf.overlay.copy')),
          1500,
        )
      })
    },
    'perf-overlay-copy',
  )
  row.append(
    button(
      i18n.t('perf.overlay.reset'),
      () => {
        reset()
        render()
      },
      'perf-overlay-reset',
    ),
    copy,
  )
  box.append(text, row)
  document.body.appendChild(box)

  if (
    PerformanceObserver.supportedEntryTypes?.includes('long-animation-frame')
  ) {
    observer = new PerformanceObserver((list) => {
      for (const e of list.getEntries() as unknown as {
        startTime: number
        duration: number
        blockingDuration: number
        scripts: Parameters<typeof loafCulprit>[0]
      }[]) {
        if (e.startTime < since || e.duration <= 50) continue
        loafCount++
        loafs.push({
          duration: e.duration,
          blockingDuration: e.blockingDuration,
          culprit: loafCulprit(e.scripts ?? []),
        })
        if (loafs.length > LOAF_KEEP) loafs.shift()
      }
    })
    observer.observe({ type: 'long-animation-frame', buffered: false })
  }
  document.addEventListener('visibilitychange', onVisibility)
  raf = requestAnimationFrame(tick)
  timer = window.setInterval(render, 500)
  render()
}

function hide() {
  if (!box) return
  cancelAnimationFrame(raf)
  window.clearInterval(timer)
  observer?.disconnect()
  observer = null
  document.removeEventListener('visibilitychange', onVisibility)
  box.remove()
  box = null
}

export function installFrameOverlay() {
  const apply = (on: boolean) => (on ? show() : hide())
  const start = () => {
    apply(usePerfStore.getState().overlay)
    usePerfStore.subscribe((s, prev) => {
      if (s.overlay !== prev.overlay) apply(s.overlay)
    })
  }
  if (document.body) start()
  else window.addEventListener('DOMContentLoaded', start, { once: true })
}

/** Measures the refresh rate over ~1 s of frames (Performance info). */
export function measureRefresh(ms = 1000): Promise<number> {
  return new Promise((resolve) => {
    const iv: number[] = []
    let prev = 0
    const t0 = performance.now()
    const step = (t: number) => {
      if (prev) iv.push(t - prev)
      prev = t
      if (t - t0 < ms) requestAnimationFrame(step)
      else resolve(refreshIntervalFrom(iv))
    }
    requestAnimationFrame(step)
  })
}
