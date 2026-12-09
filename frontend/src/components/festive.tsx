import { useEffect, useRef, useState, type CSSProperties } from 'react'
import logo from '../assets/apis-logo.png'

export function Logo({ className = 'h-10' }: { className?: string }) {
  return <img src={logo} alt="APIS India Limited" className={`${className} w-auto max-w-none shrink-0 self-start object-contain select-none`} draggable={false} />
}

/** The APIS bee, drawn to match the logo mascot: honey body, navy stripes, glassy wings. */
export function Bee({ size = 44, hat = true }: { size?: number; hat?: boolean }) {
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" aria-hidden="true" className="bee-body overflow-visible">
      <g opacity=".85">
        <ellipse className="bee-wing" cx="26" cy="16" rx="8" ry="12" fill="#e8f3ff" stroke="#9fb6d6" strokeWidth="1.2" />
        <ellipse className="bee-wing" cx="37" cy="17" rx="7" ry="10.5" fill="#f2f8ff" stroke="#9fb6d6" strokeWidth="1.2" style={{ animationDelay: '.035s' }} />
      </g>
      <path d="M8 36 2 38l6 2" fill="#14213d" />
      <ellipse cx="30" cy="36" rx="20" ry="13" fill="#f5b800" stroke="#14213d" strokeWidth="2" />
      <path d="M22 24.5c-2 7-2 16 0 23M31 23.2c-2 8-2 17.6 0 25.6M40 25c-1.6 6.6-1.6 15.4 0 22" stroke="#14213d" strokeWidth="4.2" fill="none" />
      <circle cx="51" cy="31" r="9" fill="#f8c51f" stroke="#14213d" strokeWidth="2" />
      <circle cx="54" cy="29.5" r="2.1" fill="#14213d" />
      <circle cx="54.7" cy="28.8" r=".7" fill="#fff" />
      <path d="M52 35.5q2.4 1.6 4.6-.2" stroke="#14213d" strokeWidth="1.6" fill="none" strokeLinecap="round" />
      <path d="M48 23q-1-6-5-8M53 22.6q1.4-6 5.4-7" stroke="#14213d" strokeWidth="1.6" fill="none" strokeLinecap="round" />
      <circle cx="43" cy="15" r="1.8" fill="#14213d" /><circle cx="58.4" cy="15.6" r="1.8" fill="#14213d" />
      {hat && (
        <g transform="rotate(14 51 22)">
          <path d="M42.5 23.5 52 8.5l9 15z" fill="#b3202a" />
          <rect x="41.5" y="22" width="20.5" height="4.2" rx="2.1" fill="#fff" />
          <circle cx="52" cy="8.5" r="2.6" fill="#fff" />
        </g>
      )}
    </svg>
  )
}

/** A bee that loops across the hero along a lazy figure path (CSS offset-path; hidden for reduced motion). */
export function FlyingBee({ path, duration = 26, delay = 0, size = 42 }: { path: string; duration?: number; delay?: number; size?: number }) {
  return (
    <div
      className="bee-flight pointer-events-none absolute left-0 top-0"
      style={{ offsetPath: `path("${path}")`, animationDuration: `${duration}s`, animationDelay: `${delay}s` }}
      aria-hidden="true"
    >
      <Bee size={size} />
    </div>
  )
}

/** Light snowfall on a canvas. Pauses when the tab is hidden; off for reduced motion. */
export function Snow({ density = 70 }: { density?: number }) {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const canvas = ref.current
    if (!canvas || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    let w = 0, h = 0, raf = 0
    const dpr = Math.min(window.devicePixelRatio || 1, 2)
    const resize = () => {
      w = canvas.clientWidth; h = canvas.clientHeight
      canvas.width = w * dpr; canvas.height = h * dpr
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    }
    resize()
    const flakes = Array.from({ length: density }, () => ({
      x: Math.random() * w, y: Math.random() * h, r: 0.8 + Math.random() * 2.2,
      s: 0.25 + Math.random() * 0.7, d: Math.random() * Math.PI * 2, o: 0.35 + Math.random() * 0.55,
    }))
    let t = 0
    const draw = () => {
      t += 0.01
      ctx.clearRect(0, 0, w, h)
      for (const f of flakes) {
        f.y += f.s; f.x += Math.sin(t + f.d) * 0.35
        if (f.y > h + 4) { f.y = -4; f.x = Math.random() * w }
        ctx.beginPath(); ctx.arc(f.x, f.y, f.r, 0, Math.PI * 2)
        ctx.fillStyle = `rgba(255,255,255,${f.o})`; ctx.fill()
      }
      raf = requestAnimationFrame(draw)
    }
    const onVis = () => { cancelAnimationFrame(raf); if (document.visibilityState === 'visible') raf = requestAnimationFrame(draw) }
    raf = requestAnimationFrame(draw)
    window.addEventListener('resize', resize)
    document.addEventListener('visibilitychange', onVis)
    return () => { cancelAnimationFrame(raf); window.removeEventListener('resize', resize); document.removeEventListener('visibilitychange', onVis) }
  }, [density])
  return <canvas ref={ref} className="pointer-events-none absolute inset-0 h-full w-full" aria-hidden="true" />
}

/** A sagging string of fairy lights across the top edge. */
export function StringLights({ count = 18 }: { count?: number }) {
  const colors = ['#f5b800', '#e5484d', '#4cc38a', '#f8f1e0', '#5b8def']
  return (
    <svg className="pointer-events-none absolute inset-x-0 top-0 h-10 w-full" viewBox="0 0 1000 40" preserveAspectRatio="none" aria-hidden="true">
      <path d="M0 4 Q 250 30 500 6 Q 750 30 1000 4" fill="none" stroke="#0b1428" strokeWidth="1.6" opacity=".6" />
      {Array.from({ length: count }, (_, i) => {
        const x = ((i + 0.5) / count) * 1000
        const t = (x % 500) / 500
        const [y0, y1] = x < 500 ? [4, 6] : [6, 4]
        const y = (1 - t) ** 2 * y0 + 2 * (1 - t) * t * 30 + t ** 2 * y1
        const c = colors[i % colors.length]
        return (
          <g key={i} style={{ color: c }}>
            <rect x={x - 1.6} y={y} width="3.2" height="3" fill="#0b1428" />
            <ellipse className="bulb" cx={x} cy={y + 7.5} rx="3.4" ry="5" fill={c} style={{ animationDelay: `${(i * 0.37) % 2.4}s` }} />
          </g>
        )
      })}
    </svg>
  )
}

/** Days / hours / minutes to a moment. Ticks every 30 s. */
export function Countdown({ to, label }: { to: Date; label: string }) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 30000); return () => clearInterval(t) }, [])
  const ms = Math.max(0, to.getTime() - now)
  const parts = [
    { v: Math.floor(ms / 86400000), u: 'days' },
    { v: Math.floor((ms % 86400000) / 3600000), u: 'hrs' },
    { v: Math.floor((ms % 3600000) / 60000), u: 'min' },
  ]
  if (ms === 0) return null
  return (
    <div className="inline-flex items-end gap-4" aria-label={`${label}: ${parts.map((p) => `${p.v} ${p.u}`).join(' ')}`}>
      {parts.map((p) => (
        <div key={p.u} className="text-center">
          <div key={p.v} className="digit font-display text-3xl font-semibold tabular-nums text-honey-400 sm:text-4xl">{String(p.v).padStart(2, '0')}</div>
          <div className="text-[10px] font-semibold uppercase tracking-[0.18em] text-navy-100/70">{p.u}</div>
        </div>
      ))}
      <div className="pb-1 text-xs leading-tight text-navy-100/80">{label}</div>
    </div>
  )
}

/** Wrapped gift that opens, scattering honeycomb confetti. Used for "you're in". */
export function GiftOpen() {
  const bits = Array.from({ length: 16 }, (_, i) => {
    const a = (i / 16) * Math.PI * 2
    const r = 70 + (i % 3) * 22
    return { dx: Math.cos(a) * r, dy: Math.sin(a) * r - 30, rot: (i % 2 ? 1 : -1) * (90 + i * 20), c: ['#f5b800', '#b3202a', '#1f6a43', '#14213d'][i % 4], hex: i % 2 === 0 }
  })
  return (
    <div className="relative mx-auto h-36 w-36" aria-hidden="true">
      {bits.map((b, i) => (
        <span key={i} className="burst absolute left-1/2 top-1/2" style={{ '--dx': `${b.dx}px`, '--dy': `${b.dy}px`, '--rot': `${b.rot}deg` } as CSSProperties}>
          {b.hex
            ? <svg width="12" height="13" viewBox="0 0 12 13"><path d="M6 0l6 3.25v6.5L6 13 0 9.75v-6.5z" fill={b.c} /></svg>
            : <span className="block h-2 w-1 rounded-sm" style={{ background: b.c }} />}
        </span>
      ))}
      <svg viewBox="0 0 120 120" className="absolute inset-0">
        <rect x="22" y="56" width="76" height="52" rx="4" fill="#b3202a" />
        <rect x="55" y="56" width="10" height="52" fill="#f5b800" />
        <g className="gift-lid">
          <rect x="16" y="42" width="88" height="16" rx="3" fill="#941a23" />
          <rect x="55" y="42" width="10" height="16" fill="#f8c51f" />
          <path d="M60 42c-10-16-26-12-18-2M60 42c10-16 26-12 18-2" stroke="#f8c51f" strokeWidth="5" fill="none" strokeLinecap="round" />
        </g>
      </svg>
    </div>
  )
}

/** A hanging bauble for section corners. */
export function Ornament({ color = '#b3202a', className = '' }: { color?: string; className?: string }) {
  return (
    <svg viewBox="0 0 40 80" className={`ornament ${className}`} aria-hidden="true">
      <line x1="20" y1="0" x2="20" y2="38" stroke="#d6c7a6" strokeWidth="1.2" />
      <rect x="15" y="36" width="10" height="6" rx="1.5" fill="#d99a00" />
      <circle cx="20" cy="56" r="15" fill={color} />
      <path d="M8 52q12 6 24 0" stroke="#fff" strokeOpacity=".5" strokeWidth="2" fill="none" />
      <circle cx="14" cy="50" r="3.2" fill="#fff" opacity=".45" />
    </svg>
  )
}
