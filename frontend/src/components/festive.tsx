import { useEffect, useRef, useState, type CSSProperties } from 'react'
import confetti from 'canvas-confetti'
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
    <div className="inline-flex items-end gap-2.5 sm:gap-3" aria-label={`${label}: ${parts.map((p) => `${p.v} ${p.u}`).join(' ')}`}>
      {parts.map((p) => (
        <div key={p.u} className="text-center">
          <div className="grid h-16 w-16 place-items-center rounded-2xl bg-white/10 ring-1 ring-white/15 backdrop-blur-sm sm:h-[72px] sm:w-[72px]">
            <span key={p.v} className="digit text-[28px] font-bold tabular-nums text-white sm:text-[32px]">{String(p.v).padStart(2, '0')}</span>
          </div>
          <div className="mt-1.5 text-xs font-medium text-white/70">{p.u}</div>
        </div>
      ))}
      <div className="max-w-[9rem] pb-7 text-sm leading-snug text-white/75">{label}</div>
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

/** Confetti burst in the brand colours. Does nothing for people who ask for reduced motion. */
export function celebrate(opts: { y?: number; big?: boolean } = {}) {
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
  const colors = ['#c8102e', '#f5b800', '#ffd45a', '#1d6b52', '#ffffff']
  const base = { colors, disableForReducedMotion: true, zIndex: 60, origin: { y: opts.y ?? 0.55 } }
  confetti({ ...base, particleCount: opts.big ? 140 : 90, spread: 75, startVelocity: 42, scalar: 1 })
  if (opts.big) {
    window.setTimeout(() => confetti({ ...base, particleCount: 60, angle: 60, spread: 60, origin: { x: 0, y: 0.7 } }), 180)
    window.setTimeout(() => confetti({ ...base, particleCount: 60, angle: 120, spread: 60, origin: { x: 1, y: 0.7 } }), 260)
  }
}

/** The welcome illustration: a snowy pine, a glowing golden gift and Buzzy flying in a Santa hat. */
export function ChristmasScene({ className = '' }: { className?: string }) {
  return (
    <svg className={`h-auto w-full drop-shadow-[0_30px_40px_rgba(0,0,0,.25)] ${className}`} viewBox="0 0 560 470" role="img" aria-label="A glowing gift under a snowy pine tree, with Buzzy the APIS bee flying above">
      <defs>
        <linearGradient id="sc-tree" x1="0" x2="1"><stop offset="0" stopColor="#1d6b52" /><stop offset="1" stopColor="#0f4a39" /></linearGradient>
        <linearGradient id="sc-gold" x1="0" x2="1"><stop offset="0" stopColor="#ffd45a" /><stop offset="1" stopColor="#e8a400" /></linearGradient>
        <radialGradient id="sc-halo"><stop offset="0" stopColor="#ffd45a" stopOpacity=".55" /><stop offset="1" stopColor="#ffd45a" stopOpacity="0" /></radialGradient>
      </defs>
      <ellipse cx="280" cy="420" rx="250" ry="34" fill="#0a2e23" opacity=".6" />
      <g opacity=".45" fill="#2a7a5f"><path d="M60 400 95 300 130 400Z" /><path d="M430 400 470 280 510 400Z" /></g>
      <path d="M200 380 L300 90 L400 380Z" fill="url(#sc-tree)" />
      <path d="M215 300 L300 130 L385 300Z" fill="#1d6b52" />
      <path d="M232 220 L300 100 L368 220Z" fill="#23805f" />
      <path d="M300 90 L400 380 L370 380 L300 150Z" fill="#0c3f30" opacity=".5" />
      <path d="M218 300c40 14 120 16 168-6M236 222c30 10 92 12 130-4" stroke="#ffd45a" strokeWidth="3" fill="none" strokeDasharray="2 10" strokeLinecap="round" />
      <g>
        {[[262, 270, 7, '#c8102e'], [335, 250, 7, '#ffd45a'], [300, 200, 6, '#c8102e'], [350, 330, 7, '#ffd45a'], [250, 340, 6, '#fff']].map(([cx, cy, r, c], i) => (
          <circle key={i} className="bulb" cx={cx} cy={cy} r={r} fill={c as string} style={{ animationDelay: `${i * 0.45}s` }} />
        ))}
      </g>
      <path d="M300 62l9 19 21 3-15 15 4 21-19-10-19 10 4-21-15-15 21-3z" fill="#ffd45a" className="glow-soft" />
      <rect x="286" y="380" width="28" height="26" fill="#5a3a22" />
      <circle cx="410" cy="380" r="90" fill="url(#sc-halo)" className="glow-soft" />
      <rect x="360" y="350" width="104" height="72" rx="6" fill="url(#sc-gold)" />
      <rect x="360" y="350" width="104" height="10" fill="#c98f00" opacity=".35" />
      <rect x="403" y="350" width="18" height="72" fill="#c8102e" />
      <rect x="352" y="334" width="120" height="22" rx="5" fill="#ffd45a" />
      <rect x="403" y="334" width="18" height="22" fill="#a50d26" />
      <path d="M412 334c-16-30-46-26-32-4M412 334c16-30 46-26 32-4" stroke="#c8102e" strokeWidth="8" fill="none" strokeLinecap="round" />
      <rect x="150" y="372" width="70" height="50" rx="5" fill="#c8102e" /><rect x="179" y="372" width="12" height="50" fill="#fff" /><rect x="144" y="362" width="82" height="16" rx="4" fill="#e01b3c" />
      <path d="M20 432c60-30 170-34 260-22s190 8 260-8c14 10 14 30 0 40-170 22-350 22-520 6-12-6-12-12 0-16Z" fill="#f4faf7" />
      <g className="hover-fly">
        <g transform="translate(110 120)">
          <path d="M-80 70c40-40 90-50 120-30" stroke="#ffd45a" strokeWidth="2" strokeDasharray="3 9" fill="none" opacity=".7" />
          <ellipse className="bee-wing" cx="34" cy="-4" rx="16" ry="24" fill="#e7f4ff" opacity=".9" />
          <ellipse className="bee-wing" cx="54" cy="-2" rx="14" ry="20" fill="#e7f4ff" opacity=".8" style={{ animationDelay: '.035s' }} />
          <ellipse cx="44" cy="30" rx="46" ry="32" fill="#ffc21a" />
          <path d="M20 4c-6 16-6 36 0 52M44 0c-6 18-6 42 0 60M66 6c-5 16-5 34 0 48" stroke="#1d1a14" strokeWidth="9" fill="none" />
          <circle cx="88" cy="22" r="22" fill="#ffc21a" />
          <circle cx="94" cy="18" r="4" fill="#1d1a14" /><circle cx="95.5" cy="16.5" r="1.4" fill="#fff" />
          <path d="M90 30c4 4 9 4 12 0" stroke="#1d1a14" strokeWidth="2.5" fill="none" strokeLinecap="round" />
          <path d="M70 4 L96 -22 L108 2Z" fill="#c8102e" /><circle cx="96" cy="-24" r="6" fill="#fff" /><rect x="68" y="0" width="42" height="9" rx="4.5" fill="#fff" />
          <path d="M-2 30 l-12 0" stroke="#1d1a14" strokeWidth="4" strokeLinecap="round" />
        </g>
      </g>
    </svg>
  )
}

/** The big golden gift on the reveal screen. Add the gift-opening class to a parent to lift the lid off. */
export function GoldenBox({ size = 220 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 240 240" aria-hidden="true" className="relative overflow-visible drop-shadow-[0_24px_30px_rgba(0,0,0,.35)]">
      <defs><linearGradient id="gb-gold" x1="0" x2="1"><stop offset="0" stopColor="#ffd45a" /><stop offset="1" stopColor="#e8a400" /></linearGradient></defs>
      <ellipse cx="120" cy="222" rx="80" ry="10" fill="#000" opacity=".25" />
      <rect x="44" y="110" width="152" height="108" rx="8" fill="url(#gb-gold)" />
      <rect x="44" y="110" width="152" height="14" fill="#c98f00" opacity=".35" />
      <rect x="110" y="110" width="20" height="108" fill="#c8102e" />
      <g className="gg-lid">
        <rect x="34" y="86" width="172" height="30" rx="6" fill="#ffd45a" />
        <rect x="110" y="86" width="20" height="30" fill="#a50d26" />
        <path d="M120 86c-22-40-62-34-44-6M120 86c22-40 62-34 44-6" stroke="#c8102e" strokeWidth="11" fill="none" strokeLinecap="round" />
      </g>
    </svg>
  )
}

/** Animated tick for success moments. */
export function SuccessCheck() {
  return (
    <div className="pop mx-auto grid h-20 w-20 place-items-center rounded-full bg-pine-50 ring-8 ring-pine-50/50" aria-hidden="true">
      <svg width="40" height="40" viewBox="0 0 24 24"><path className="draw-check" d="M5 12.5l4.5 4.5L19 7.5" stroke="#17804f" strokeWidth="2.6" fill="none" strokeLinecap="round" strokeLinejoin="round" /></svg>
    </div>
  )
}
