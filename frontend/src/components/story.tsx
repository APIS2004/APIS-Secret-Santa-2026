import { useEffect, useState } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import { Buzzy, type Mood } from './buzzy'

const SCENES: { mood: Mood; title: string; text: string }[] = [
  { mood: 'wave', title: 'Hi, I am Buzzy!', text: 'I look after the Secret Santa workshop at Head Office. Here is how this year works.' },
  { mood: 'think', title: 'Tell me what you like', text: 'Join with your employee ID and leave a few gift hints, even a shop link or two.' },
  { mood: 'deliver', title: 'I deliver your Golden Gift', text: 'On draw day I bring you the name of one colleague to surprise. Only you can see it.' },
  { mood: 'cheer', title: 'Then we celebrate', text: 'Wrap your gift, drop it at the HR desk, and swap gifts together on exchange day.' },
]

/** Buzzy's four-scene story. CSS/SVG and the existing motion library only; respects reduced motion. */
export function BuzzyStory() {
  const reduced = typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches
  const [i, setI] = useState(0)
  const [paused, setPaused] = useState(reduced)
  useEffect(() => {
    if (paused) return
    const t = window.setTimeout(() => setI((n) => (n + 1) % SCENES.length), 4800)
    return () => window.clearTimeout(t)
  }, [i, paused])
  const s = SCENES[i]
  return (
    <section aria-roledescription="carousel" aria-label="Buzzy's story" onMouseEnter={() => setPaused(true)} onMouseLeave={() => setPaused(reduced)}
      onFocus={() => setPaused(true)}
      className="relative overflow-hidden rounded-3xl bg-navy-900 p-6 text-white sm:p-9">
      <div className="pointer-events-none absolute -right-16 -top-16 h-56 w-56 rounded-full bg-[#f5b800]/20 blur-3xl" aria-hidden="true" />
      <div className="grid items-center gap-6 sm:grid-cols-[auto_1fr]">
        <div className="mx-auto h-[132px] w-[132px]">
          <AnimatePresence mode="wait">
            <motion.div key={i} initial={reduced ? false : { opacity: 0, scale: .8, rotate: -8 }} animate={{ opacity: 1, scale: 1, rotate: 0 }} exit={{ opacity: 0, scale: .8, rotate: 8 }} transition={{ duration: .35 }}>
              <Buzzy mood={s.mood} size={132} />
            </motion.div>
          </AnimatePresence>
        </div>
        <div aria-live={paused ? 'polite' : 'off'}>
          <p className="text-sm font-semibold text-[#ffd45a]">Buzzy's story · {i + 1} of {SCENES.length}</p>
          <AnimatePresence mode="wait">
            <motion.div key={i} initial={reduced ? false : { opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -10 }} transition={{ duration: .3 }}>
              <h3 className="font-display mt-1 text-3xl sm:text-4xl">{s.title}</h3>
              <p className="mt-2 max-w-xl text-lg leading-relaxed text-white/80">{s.text}</p>
            </motion.div>
          </AnimatePresence>
          <div className="mt-5 flex items-center gap-2">
            {SCENES.map((sc, n) => (
              <button key={sc.title} type="button" aria-label={`Scene ${n + 1}: ${sc.title}`} aria-current={n === i} onClick={() => { setI(n); setPaused(true) }}
                className="grid h-10 w-10 place-items-center rounded-full">
                <span className={`block h-2.5 rounded-full transition-all duration-300 ${n === i ? 'w-7 bg-[#ffd45a]' : 'w-2.5 bg-white/35'}`} />
              </button>
            ))}
            <button type="button" onClick={() => setPaused(!paused)} className="ml-auto rounded-full px-3 py-2 text-sm font-semibold text-white/70 hover:bg-white/10 hover:text-white">{paused ? 'Play' : 'Pause'}</button>
          </div>
        </div>
      </div>
    </section>
  )
}
