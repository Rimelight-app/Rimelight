import { overlay } from '@/design/tokens'
import i18n from '@/i18n'
import { isMpvSession } from '@/store/bitperfect.store'
import { useEffectsStore } from '@/store/effects.store'
import { usePerfStore } from '@/store/perf.store'
import { getAppInfo } from '@/utils/appName'
import {
  FrameWindow,
  formatHz,
  frameStats,
  loafCulprit,
  refreshIntervalFrom,
} from './frame-stats'

/**
 * The frame-rate overlay (0.7.1), bottom-left: refresh rate, % of frames on
 * time, the 99th-percentile frame time and long animation frames, with rolling frame statistics
 * and cumulative long frames since Reset. Turned on in Settings → About →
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
// Keep exact percentiles over a short rolling window. Avoid shifting a
// minute of samples on each frame and sorting the whole session twice a second.
const intervals = new FrameWindow(2048)
let displayKey = ''
let targetHz = 0
let displayTimer = 0
async function refreshDisplay() {
  const owner = box
  const info = await window.api?.perf?.systemInfo().catch(() => null)
  if (!info || !owner || owner !== box) return
  const key = [info.displayIndex, info.scaleFactor, info.displayHz].join('/')
  if (displayKey && key !== displayKey) reset()
  displayKey = key
  targetHz = info.displayHz
}

let box: HTMLDivElement | null = null
let raf = 0
let timer = 0
let observer: PerformanceObserver | null = null
let last = 0
let loafs: Loaf[] = []
let loafCount = 0
let since = 0

function reset() {
  intervals.clear()
  loafs = []
  loafCount = 0
  last = 0
  since = performance.now()
}

function current() {
  const sample = intervals.values()
  const measured = refreshIntervalFrom(sample.slice(-400))
  const refreshMs = targetHz > 0 ? 1000 / targetHz : measured
  return { measured, refreshMs, stats: frameStats(sample, refreshMs) }
}

function tick(t: number) {
  if (last && document.visibilityState === 'visible') {
    intervals.push(t - last)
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
  const { measured, refreshMs, stats } = current()
  const info = await window.api?.perf?.systemInfo().catch(() => null)
  const lines = [
    `Rimelight ${getAppInfo().version}`,
    info
      ? `Electron ${info.electron}, Chromium ${info.chromium}, ${info.os}${info.displayServer ? ` (${info.displayServer})` : ''}`
      : '',
    info
      ? `Screen: ${info.displayIndex} of ${info.displayCount}${info.displayEstimated ? ' (estimated)' : ''}, reported ${info.displayHz ? `${info.displayHz} Hz` : 'refresh unknown'}, scale ${info.scaleFactor}; GPU compositing: ${info.gpuCompositing}`
      : '',
    `Frame cadence (measured): ${formatHz(measured)} · Target: ${formatHz(refreshMs)}`,
    `Theme: ${document.documentElement.classList.contains('liquid-glass') ? `Liquid Glass (${document.documentElement.classList.contains('lg-frosted') ? 'frosted' : 'full'})` : 'Glass'}; Reduce effects: ${useEffectsStore.getState().reduceEffects ? 'on' : 'off'}`,
    `Audio engine: ${isMpvSession() ? 'mpv' : 'built-in'}`,
    `Window: ${window.innerWidth}×${window.innerHeight} CSS px, devicePixelRatio ${window.devicePixelRatio}`,
    `Since reset: ${((performance.now() - since) / 1000).toFixed(1)} s, ${intervals.total} callbacks`,
    `Frame statistics for latest ${stats.frames} intervals`,
    `On time: ${fmt(stats.onTimePct)} % (late = over ${fmt(refreshMs * 1.5)} ms; ${stats.late} late; about ${stats.missed} refresh intervals missed)`,
    `Frame time median ${fmt(stats.median)} ms, p95 ${fmt(stats.p95)} ms, p99 ${fmt(stats.p99)} ms, worst ${fmt(stats.worst)} ms`,
    `Long animation frames (over 50 ms): ${loafCount}`,
    ...loafs.map(
      (l) =>
        `  ${Math.round(l.duration)} ms (blocking ${Math.round(l.blockingDuration)} ms): ${l.culprit}`,
    ),
    'Frame times are when the app drew (requestAnimationFrame), not when the screen showed it; a trace shows that.',
  ].filter(Boolean)
  await navigator.clipboard.writeText(lines.join('\n')).catch(() => undefined)
}

function render() {
  if (!box) return
  const { refreshMs, stats } = current()
  const t = i18n.t.bind(i18n)
  const text = box.querySelector<HTMLDivElement>('[data-perf-text]')
  const message = [
    `${formatHz(refreshMs)} · ${fmt(stats.onTimePct)} % ${t('perf.overlay.onTime')} · p99 ${fmt(stats.p99)} ms`,
    `${t('perf.overlay.longFrames')} ${loafCount}${loafs.length ? ` · ${t('perf.overlay.last')}: ${loafs[loafs.length - 1].culprit}` : ''}`,
  ].join('\n')
  if (text && text.textContent !== message) text.textContent = message
}

function button(label: string, onClick: () => void, testId: string) {
  const b = document.createElement('button')
  b.type = 'button'
  b.textContent = label
  b.dataset.testid = testId
  Object.assign(b.style, {
    pointerEvents: 'auto',
    font: 'inherit',
    color: overlay.text,
    background: overlay.button,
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
    color: overlay.text,
    background: overlay.fill,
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
  displayKey = ''
  targetHz = 0
  refreshDisplay()
  displayTimer = window.setInterval(refreshDisplay, 3000)
  timer = window.setInterval(render, 500)
  render()
}

function hide() {
  if (!box) return
  cancelAnimationFrame(raf)
  window.clearInterval(timer)
  window.clearInterval(displayTimer)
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
