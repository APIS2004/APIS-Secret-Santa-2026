import type { ReactNode } from 'react'
import { Bee, Countdown, FlyingBee, Logo, Snow, StringLights } from '../components/festive'

export function Shell({ children, title, lead, countdownTo }: { children: ReactNode; title?: string; lead?: ReactNode; countdownTo?: string | null }) {
  const target = countdownTo ? new Date(countdownTo) : null
  const [first, ...rest] = (title ?? 'Secret Santa 2026').split(' ')
  return (
    <div className="paper-grain min-h-full">
      <header className="relative overflow-hidden bg-navy-900 text-white">
        <div className="honeycomb absolute inset-0" />
        <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_20%_0%,rgba(245,184,0,.18),transparent_55%),radial-gradient(ellipse_at_90%_100%,rgba(179,32,42,.28),transparent_50%)]" />
        <Snow />
        <StringLights />
        <FlyingBee path="M-80 210 C 160 60, 380 250, 620 130 S 1020 30, 1500 170" duration={24} />
        <div className="relative mx-auto max-w-5xl px-5 pb-24 pt-12 sm:pt-14">
          <Logo className="rise h-12 sm:h-14" />
          <h1 className="rise rise-1 font-display mt-7 text-4xl font-semibold leading-[1.05] sm:text-6xl">
            {first} <span className="italic text-honey-400">{rest.join(' ')}</span>
          </h1>
          {lead && <p className="rise rise-2 mt-4 max-w-xl text-base leading-relaxed text-navy-100">{lead}</p>}
          {target && target.getTime() > Date.now() && (
            <div className="rise rise-3 mt-8"><Countdown to={target} label="to the gift exchange" /></div>
          )}
        </div>
        <svg className="absolute inset-x-0 bottom-[-1px] h-10 w-full text-paper" viewBox="0 0 1200 40" preserveAspectRatio="none" aria-hidden="true">
          <path d="M0 40V22c60-8 90 6 150 2s80-16 140-14 90 14 150 12 70-18 130-16 100 16 160 14 80-14 140-12 90 12 150 10 60-12 130-8V40z" fill="currentColor" />
        </svg>
      </header>
      <main className="relative mx-auto -mt-12 max-w-5xl px-5 pb-12">{children}</main>
      <footer className="mx-auto flex max-w-3xl flex-col items-center gap-2 px-5 pb-10 text-center text-xs text-slate-500">
        <Bee size={26} hat={false} />
        <p>Organised by the HR team, APIS India Limited. Questions or changes? Please contact HR.</p>
      </footer>
    </div>
  )
}

export function Panel({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <section className={`rise rise-2 rounded-3xl border border-paper-200 bg-white p-6 shadow-[0_24px_48px_-28px_rgba(20,33,61,.35)] sm:p-8 ${className}`}>{children}</section>
}
