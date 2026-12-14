import type { AnchorHTMLAttributes, MouseEvent } from 'react'
import { flushSync } from 'react-dom'
import { useNavigate } from 'react-router'

/**
 * In-app link that cross-fades to the next page with the browser's own View Transitions.
 * Browsers without them (and modified clicks such as Ctrl+click) navigate exactly as a normal link.
 */
export function VLink({ to, onClick, ...rest }: { to: string } & Omit<AnchorHTMLAttributes<HTMLAnchorElement>, 'href'>) {
  const navigate = useNavigate()
  const go = (e: MouseEvent<HTMLAnchorElement>) => {
    onClick?.(e)
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return
    e.preventDefault()
    if (!document.startViewTransition) { navigate(to); return }
    document.startViewTransition(() => {
      flushSync(() => navigate(to))
      window.scrollTo(0, 0)
    })
  }
  return <a href={to} onClick={go} {...rest} />
}

/** The shared name that lets the gold gift box glide from one page to the next. */
export const GIFT_VT = { viewTransitionName: 'golden-gift' } as const
