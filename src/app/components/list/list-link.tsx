import type { ComponentPropsWithRef, MouseEvent } from 'react'
import { createPath } from 'react-router-dom'
import { router } from '@/routes/router'

/** What the router's own link does with a plain click. */
function follow(e: MouseEvent<HTMLAnchorElement>, to: string) {
  if (e.defaultPrevented || e.button !== 0) return
  if (e.metaKey || e.altKey || e.ctrlKey || e.shiftKey) return
  e.preventDefault()
  router.navigate(to, { replace: createPath(router.state.location) === to })
}

interface ListLinkProps extends Omit<ComponentPropsWithRef<'a'>, 'href'> {
  to: string
}

/**
 * A link in a row or a card. The router's `Link` looks through the whole
 * document for a <base> element every time it is drawn, and there are three
 * of them in a card. This app has none, and all its addresses are complete.
 */
export function ListLink({ to, onClick, ...props }: ListLinkProps) {
  return (
    <a
      {...props}
      href={`#${to}`}
      onClick={(e) => {
        onClick?.(e)
        follow(e, to)
      }}
    />
  )
}
