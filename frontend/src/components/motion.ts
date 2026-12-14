/**
 * One set of animation timings for the whole app, so buttons, cards, toasts and reveals move alike.
 * The same values exist as CSS variables in index.css (--ease-out-soft, --dur-*), for CSS animations.
 */
export const EASE = [0.2, 0.8, 0.2, 1] as const
export const DUR = { fast: 0.2, base: 0.35, slow: 0.6, reveal: 1.2 } as const
/** Delay between items that arrive one after another. */
export const STAGGER = 0.06
export const SPRING = { type: 'spring', stiffness: 420, damping: 32 } as const

export const reducedMotion = () => typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches

/** Snow for the countdown: light weeks out, heavier as the exchange nears, full on the day. */
export function snowDensity(exchange: Date | null, now = Date.now()): number {
  if (!exchange) return 60
  const days = (exchange.getTime() - now) / 86_400_000
  if (days <= 0.5 && days > -1) return 170
  if (days <= 0) return 50
  if (days >= 30) return 35
  return Math.round(35 + (30 - days) * 4)
}
