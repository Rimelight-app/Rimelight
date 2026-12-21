import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { PerfSystemInfo } from '@/../electron/preload/types'
import { useLiquidMode } from '@/app/components/liquid/use-glass'
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@/app/components/ui/popover'
import { Switch } from '@/app/components/ui/switch'
import { usePerfStore } from '@/store/perf.store'
import { getAppInfo } from '@/utils/appName'
import { isDesktop } from '@/utils/desktop'
import { measureRefresh } from '@/utils/frame-overlay'
import { formatHz } from '@/utils/frame-stats'

/**
 * Settings → About → Performance info (0.7.1): a quiet text link at the very
 * bottom of About, opening a small panel with how this computer draws
 * Rimelight, the frame-rate overlay switch and a 10-second trace. For
 * checking smoothness; nothing here changes how the app looks or plays.
 */
export function PerformanceInfo() {
  const { t } = useTranslation()
  const [open, setOpen] = useState(false)
  return (
    <div className="flex justify-center pt-1 pb-2">
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <button
            type="button"
            data-testid="perf-info-link"
            className="text-[11px] text-muted-foreground/70 underline-offset-2 hover:text-muted-foreground hover:underline focus-visible:outline-none focus-visible:underline"
          >
            {t('perf.link')}
          </button>
        </PopoverTrigger>
        <PopoverContent
          side="top"
          align="center"
          className="w-80 p-4"
          data-testid="perf-info-panel"
        >
          {open && <PanelBody />}
        </PopoverContent>
      </Popover>
    </div>
  )
}

function Row({
  label,
  value,
  testId,
}: {
  label: string
  value: string
  testId: string
}) {
  return (
    <div className="flex items-baseline justify-between gap-3 text-[12px] leading-5">
      <span className="text-muted-foreground">{label}</span>
      <span
        className="min-w-0 truncate text-right text-foreground"
        data-testid={testId}
        title={value}
      >
        {value}
      </span>
    </div>
  )
}

function PanelBody() {
  const { t } = useTranslation()
  const mode = useLiquidMode()
  const overlay = usePerfStore((s) => s.overlay)
  const setOverlay = usePerfStore((s) => s.setOverlay)
  const trace = usePerfStore((s) => s.trace)
  const recordTrace = usePerfStore((s) => s.recordTrace)
  const [info, setInfo] = useState<PerfSystemInfo | null>(null)
  const [refreshMs, setRefreshMs] = useState(Number.NaN)
  const [now, setNow] = useState(Date.now())

  // Measured when shown, and again when the window changes size or scale
  // (e.g. moved to another screen).
  useEffect(() => {
    let alive = true
    let timer = 0
    const load = () => {
      window.api?.perf
        ?.systemInfo()
        .then((i) => alive && setInfo(i))
        .catch(() => undefined)
      measureRefresh(1000).then((ms) => alive && setRefreshMs(ms))
    }
    const later = () => {
      window.clearTimeout(timer)
      timer = window.setTimeout(load, 600)
    }
    load()
    window.addEventListener('resize', later)
    return () => {
      alive = false
      window.clearTimeout(timer)
      window.removeEventListener('resize', later)
    }
  }, [])

  // The recording's countdown, once a second while it records.
  useEffect(() => {
    if (trace.status !== 'recording') return
    const id = window.setInterval(() => setNow(Date.now()), 1000)
    return () => window.clearInterval(id)
  }, [trace.status])

  const measured = formatHz(refreshMs)
  const systemHz = info?.displayHz ?? 0
  const refresh =
    systemHz &&
    Number.isFinite(refreshMs) &&
    Math.abs(1000 / refreshMs - systemHz) > 1.5
      ? `${measured} (${t('perf.refreshSystem', { hz: systemHz })}${info?.displayEstimated ? `, ${t('perf.estimated')}` : ''})`
      : measured
  const themeText =
    mode === 'off'
      ? 'Glass'
      : `Liquid Glass – ${mode === 'full' ? t('perf.mode.full') : t('perf.mode.frosted')}`
  const scale = info?.scaleFactor ?? window.devicePixelRatio
  const desktop = isDesktop() && !!window.api?.perf

  return (
    <div className="space-y-3">
      <p className="text-sm font-semibold text-foreground">{t('perf.title')}</p>
      <div className="space-y-0.5">
        <Row label={t('perf.refresh')} value={refresh} testId="perf-refresh" />
        {info?.displayServer && (
          <Row
            label={t('perf.displayServer')}
            value={info.displayServer === 'wayland' ? 'Wayland' : 'X11'}
            testId="perf-display-server"
          />
        )}
        <Row
          label={t('perf.gpu')}
          value={info?.gpuCompositing ?? '…'}
          testId="perf-gpu"
        />
        <Row label={t('perf.theme')} value={themeText} testId="perf-theme" />
        <Row
          label={t('perf.scale')}
          value={`${Math.round(scale * 100)} %`}
          testId="perf-scale"
        />
        <Row
          label={t('perf.version')}
          value={getAppInfo().version}
          testId="perf-version"
        />
      </div>
      <label className="flex items-center justify-between gap-3 text-[12px]">
        <span className="text-foreground">{t('perf.overlaySwitch')}</span>
        <Switch
          checked={overlay}
          onCheckedChange={setOverlay}
          data-testid="perf-overlay-switch"
        />
      </label>
      {desktop && (
        <div className="space-y-1.5">
          <button
            type="button"
            data-testid="perf-trace-button"
            // Not `disabled`: a disabled button loses focus, and the panel
            // would close as if clicked away from.
            aria-disabled={trace.status === 'recording'}
            onClick={() => {
              if (trace.status !== 'recording') recordTrace()
            }}
            className="glass-chip inline-flex h-8 w-full items-center justify-center rounded-full px-4 text-[12px] text-white/85 transition-colors hover:bg-white/[0.14] aria-disabled:opacity-60"
          >
            {trace.status === 'recording'
              ? t('perf.trace.recording', {
                  s: Math.max(0, Math.ceil((trace.until - now) / 1000)),
                })
              : t('perf.trace.button')}
          </button>
          {trace.status === 'saved' && (
            <p
              className="text-[11px] leading-snug text-muted-foreground"
              data-testid="perf-trace-saved"
            >
              {t('perf.trace.saved')}{' '}
              <span className="break-all text-foreground">{trace.file}</span>{' '}
              <button
                type="button"
                className="underline underline-offset-2 hover:text-foreground"
                onClick={() => window.api?.perf?.showTrace(trace.file)}
              >
                {t('perf.trace.show')}
              </button>
            </p>
          )}
          {trace.status === 'failed' && (
            <p
              className="text-[11px] leading-snug text-muted-foreground"
              data-testid="perf-trace-failed"
            >
              {t('perf.trace.failed', { error: trace.error })}
            </p>
          )}
        </div>
      )}
    </div>
  )
}
