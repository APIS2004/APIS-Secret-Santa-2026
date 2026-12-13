import { useEffect, useRef, useState } from 'react'

/** Small, free, browser-native touches for the Golden Gift: a synthesized chime (Web Audio, no files),
 * a short vibration (Android browsers; iPhones ignore it), and a share card drawn on a canvas.
 * Everything degrades silently when the browser does not support it. */

const SOUND_KEY = 'santa-sound'
export const soundOn = () => localStorage.getItem(SOUND_KEY) !== 'off'
const reduced = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches

/** Call directly from a tap (browsers only allow sound that starts from a gesture); `delay` schedules the chime. */
export function playChime(delay = 0) {
  if (!soundOn()) return
  const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
  if (!Ctx) return
  try {
    const ctx = new Ctx()
    const master = ctx.createGain()
    master.gain.value = 0.14
    master.connect(ctx.destination)
    // A bright bell arpeggio: C6 E6 G6 C7, each with a soft overtone.
    ;[1046.5, 1318.5, 1568, 2093].forEach((f, i) => {
      const t = ctx.currentTime + delay + i * 0.11
      for (const [mult, vol, type] of [[1, 1, 'sine'], [2.01, 0.25, 'triangle']] as const) {
        const o = ctx.createOscillator(), g = ctx.createGain()
        o.type = type; o.frequency.value = f * mult
        g.gain.setValueAtTime(0.0001, t)
        g.gain.exponentialRampToValueAtTime(vol, t + 0.015)
        g.gain.exponentialRampToValueAtTime(0.0001, t + 1.1)
        o.connect(g); g.connect(master); o.start(t); o.stop(t + 1.2)
      }
    })
    window.setTimeout(() => { void ctx.close() }, 2000 + delay * 1000)
  } catch { /* audio blocked: stay silent */ }
}

export function buzz(pattern: number[] = [25, 60, 45]) {
  if (reduced() || !('vibrate' in navigator)) return
  try { navigator.vibrate(pattern) } catch { /* not allowed */ }
}

export function SoundToggle({ className = '' }: { className?: string }) {
  const [on, setOn] = useState(soundOn)
  return (
    <button type="button" aria-pressed={on} className={className} onClick={() => { localStorage.setItem(SOUND_KEY, on ? 'off' : 'on'); setOn(!on) }}>
      <svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M11 5 6 9H2v6h4l5 4z" />{on ? <path d="M15.5 8.5a5 5 0 0 1 0 7M19 5a10 10 0 0 1 0 14" /> : <path d="M22 9l-6 6M16 9l6 6" />}
      </svg>
      Sound {on ? 'on' : 'off'}
    </button>
  )
}

/** A square card that says "I'm a Secret Santa" without ever naming who the person gives to. */
export async function drawShareCard(firstName: string, eventName: string): Promise<Blob | null> {
  const S = 1080
  const c = document.createElement('canvas'); c.width = S; c.height = S
  const g = c.getContext('2d')
  if (!g) return null
  await document.fonts?.ready
  const bg = g.createRadialGradient(S / 2, S * 0.42, 60, S / 2, S / 2, S * 0.75)
  bg.addColorStop(0, '#1d6b52'); bg.addColorStop(1, '#0a2a20')
  g.fillStyle = bg; g.fillRect(0, 0, S, S)
  // Snow
  g.fillStyle = 'rgba(255,255,255,.55)'
  for (let i = 0; i < 90; i++) { const x = (i * 337) % S, y = (i * 571) % S, r = 2 + (i % 4); g.beginPath(); g.arc(x, y, r, 0, 7); g.fill() }
  // Glow and golden box
  const glow = g.createRadialGradient(S / 2, 470, 20, S / 2, 470, 330)
  glow.addColorStop(0, 'rgba(255,212,90,.55)'); glow.addColorStop(1, 'rgba(255,212,90,0)')
  g.fillStyle = glow; g.fillRect(0, 100, S, 760)
  const gold = g.createLinearGradient(380, 380, 700, 640)
  gold.addColorStop(0, '#ffe08a'); gold.addColorStop(.5, '#f5b800'); gold.addColorStop(1, '#c98a00')
  g.fillStyle = gold
  g.beginPath(); g.roundRect(400, 430, 280, 230, 22); g.fill()
  g.beginPath(); g.roundRect(380, 380, 320, 70, 18); g.fill()
  g.fillStyle = '#c8102e'; g.fillRect(522, 380, 36, 280); g.fillRect(400, 520, 280, 30)
  g.strokeStyle = '#c8102e'; g.lineWidth = 22; g.lineCap = 'round'
  g.beginPath(); g.ellipse(495, 350, 58, 30, -0.5, 0, 7); g.stroke()
  g.beginPath(); g.ellipse(585, 350, 58, 30, 0.5, 0, 7); g.stroke()
  // Words
  g.textAlign = 'center'; g.fillStyle = '#ffffff'
  g.font = '92px "DM Serif Display", Georgia, serif'
  g.fillText(firstName ? `${firstName} is a` : 'I am a', S / 2, 790)
  g.fillStyle = '#ffd45a'
  g.fillText('Secret Santa!', S / 2, 890)
  g.fillStyle = 'rgba(255,255,255,.8)'
  g.font = '600 34px "Inter Variable", Inter, system-ui, sans-serif'
  g.fillText('Who for? That stays a secret until the exchange.', S / 2, 960)
  g.font = '500 28px "Inter Variable", Inter, system-ui, sans-serif'
  g.fillStyle = 'rgba(255,255,255,.6)'
  g.fillText(eventName, S / 2, 160)
  return new Promise((res) => c.toBlob(res, 'image/png'))
}

export function ShareCardButton({ firstName, eventName, className = '' }: { firstName: string; eventName: string; className?: string }) {
  const [busy, setBusy] = useState(false)
  // Draw the card ahead of time: iPhones only allow sharing straight after a tap, not after a slow drawing step.
  const ready = useRef<Promise<Blob | null> | null>(null)
  useEffect(() => { ready.current = drawShareCard(firstName, eventName) }, [firstName, eventName])
  return (
    <button type="button" disabled={busy} className={className} onClick={async () => {
      setBusy(true)
      try {
        const blob = await (ready.current ?? drawShareCard(firstName, eventName))
        if (!blob) return
        const file = new File([blob], 'secret-santa.png', { type: 'image/png' })
        if (navigator.canShare?.({ files: [file] })) {
          try { await navigator.share({ files: [file], title: 'Secret Santa', text: 'I am a Secret Santa this year!' }) } catch { /* cancelled */ }
        } else {
          const url = URL.createObjectURL(blob)
          const a = Object.assign(document.createElement('a'), { href: url, download: 'secret-santa.png' })
          document.body.appendChild(a); a.click(); a.remove()
          window.setTimeout(() => URL.revokeObjectURL(url), 4000)
        }
      } finally { setBusy(false) }
    }}>
      <svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M4 12v8h16v-8M12 3v13M7 8l5-5 5 5" /></svg>
      {busy ? 'Making your card...' : 'Share "I am a Secret Santa" card'}
    </button>
  )
}
