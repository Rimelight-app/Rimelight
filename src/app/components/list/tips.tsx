import { TooltipPortal } from '@radix-ui/react-tooltip'
import { type ReactNode, type RefObject, useEffect, useState } from 'react'
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from '@/app/components/ui/tooltip'
import { StandIn } from './stand-in'

/** Names in a list: a tooltip only for whoever stays on them. */
const NAME_DELAY = 1000
/** Small signs that say little by themselves. */
const SIGN_DELAY = 100

type Tip = { id: number; el: HTMLElement; focus: boolean }
let ids = 0

interface TipsProps {
  list: RefObject<HTMLElement | null>
  /** The content of `data-tip-of="…"` in the row with this number. */
  tipOf?: (what: string, rowIndex: number) => ReactNode
}

/**
 * The tooltips of a list: `data-tip="text"` on an element is all it needs
 * (`data-tip-of` for one with more than text in it). The last one stays for
 * as long as the next is there, so it can fade out.
 */
export function Tips({ list, tipOf }: TipsProps) {
  const [tips, setTips] = useState<Tip[]>([])

  useEffect(() => {
    const el = list.current
    if (!el) return
    const over = (e: Event, focus: boolean) => {
      const target =
        e.target instanceof Element
          ? e.target.closest<HTMLElement>('[data-tip],[data-tip-of]')
          : null
      if (!target || (focus && !target.matches(':focus-visible'))) return
      setTips((now) =>
        now.at(-1)?.el === target
          ? now
          : [...now.slice(-1), { id: ++ids, el: target, focus }],
      )
    }
    // Moved, not merely scrolled under: a pointer at rest opens nothing.
    const moved = (e: PointerEvent) => {
      if (e.pointerType !== 'touch') over(e, false)
    }
    const focused = (e: FocusEvent) => {
      if (e.target instanceof HTMLElement && e.target.matches('[data-tip]'))
        over(e, true)
    }
    el.addEventListener('pointermove', moved)
    el.addEventListener('focusin', focused)
    return () => {
      el.removeEventListener('pointermove', moved)
      el.removeEventListener('focusin', focused)
    }
  }, [list])

  return tips.map((tip) => <OneTip key={tip.id} tip={tip} tipOf={tipOf} />)
}

const EVENTS = [
  'onPointerMove',
  'onPointerLeave',
  'onPointerDown',
  'onFocus',
  'onBlur',
  'onClick',
]

function OneTip({
  tip: { el, focus },
  tipOf,
}: { tip: Tip } & Omit<TipsProps, 'list'>) {
  const what = el.dataset.tipOf
  return (
    <TooltipProvider delayDuration={what ? SIGN_DELAY : NAME_DELAY}>
      <Tooltip>
        <TooltipTrigger asChild>
          <StandIn
            el={el}
            events={EVENTS}
            onStand={(h) => {
              // It is under the pointer (or has the keyboard) already.
              const start = h[focus ? 'onFocus' : 'onPointerMove']
              ;(start as (e: object) => void)({ pointerType: 'mouse' })
            }}
          />
        </TooltipTrigger>
        <TooltipPortal>
          {what ? (
            <TooltipContent className="flex flex-col items-center p-0 divide-y">
              {tipOf?.(
                what,
                Number(
                  el.closest<HTMLElement>('[data-row-index]')?.dataset.rowIndex,
                ),
              )}
            </TooltipContent>
          ) : (
            <TooltipContent side="top" avoidCollisions align="center">
              <p className="font-normal max-w-md text-center">
                {el.dataset.tip}
              </p>
            </TooltipContent>
          )}
        </TooltipPortal>
      </Tooltip>
    </TooltipProvider>
  )
}
