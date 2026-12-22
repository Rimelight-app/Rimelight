/**
 * What the right-hand panel is doing (0.7.5), as a plain state machine with
 * no React and no DOM (tools/dev-rig/panel-motion-unit.mjs).
 *
 *   closed ──open──▶ preparing ──ready──▶ opening ──finished──▶ open
 *     ▲                                                          │
 *     └──────────finished────────── closing ◀──────close─────────┘
 *
 * Every change of direction starts a new `generation`. A finished slide, a
 * timer or a frame callback carries the generation it was started for, and
 * one from an earlier generation changes nothing: it can't clear content
 * that was asked for since.
 */
export type PanelTab = 'lyrics' | 'queue'
export type PanelPhase = 'closed' | 'preparing' | 'opening' | 'open' | 'closing'

export interface PanelState {
  phase: PanelPhase
  /** What the panel shows; kept while it slides out, null once closed. */
  tab: PanelTab | null
  /** `tab` replaced the other one in a panel already on screen: it fades in. */
  switched: boolean
  generation: number
  /** The panel is in place or sliding in: the page's inset follows this. */
  shown: boolean
}

export type PanelEvent =
  /** The wanted tab, or null to close. `still`: no motion (reduced motion). */
  | { type: 'request'; tab: PanelTab | null; still?: boolean }
  | { type: 'ready'; generation: number }
  | { type: 'finished'; generation: number }

export const CLOSED: PanelState = {
  phase: 'closed',
  tab: null,
  switched: false,
  generation: 0,
  shown: false,
}

const at = (s: PanelState, next: Partial<PanelState>): PanelState => {
  const merged = { ...s, ...next }
  merged.shown = merged.phase === 'opening' || merged.phase === 'open'
  if (merged.phase === 'closed') {
    merged.tab = null
    merged.switched = false
  }
  return merged
}

export function panelStep(s: PanelState, e: PanelEvent): PanelState {
  if (e.type === 'ready')
    return s.phase === 'preparing' && e.generation === s.generation
      ? at(s, { phase: 'opening' })
      : s

  if (e.type === 'finished') {
    if (e.generation !== s.generation) return s
    if (s.phase === 'opening') return at(s, { phase: 'open' })
    if (s.phase === 'closing') return at(s, { phase: 'closed' })
    return s
  }

  const { tab, still = false } = e
  const next = { generation: s.generation + 1 }
  if (tab === null) {
    if (s.phase === 'closed') return s
    if (still) return at(s, { ...next, phase: 'closed' })
    return s.phase === 'closing' ? s : at(s, { ...next, phase: 'closing' })
  }

  const same = s.tab === tab
  const shown = { tab, switched: same ? s.switched : s.tab !== null }
  // Reduced motion: there, at once, whatever was going on.
  if (still)
    return s.phase === 'open' && same
      ? s
      : at(s, { ...next, ...shown, phase: 'open' })
  switch (s.phase) {
    case 'closed':
      return at(s, { ...next, ...shown, phase: 'preparing' })
    case 'closing':
      // The same tab is still mounted, lens and all: turn round now. The
      // other tab's content has to be drawn first.
      return at(s, { ...next, ...shown, phase: same ? 'opening' : 'preparing' })
    default:
      return same ? s : at(s, shown)
  }
}
