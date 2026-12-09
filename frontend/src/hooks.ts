import { useCallback, useEffect, useState } from 'react'

export function useLoad<T>(loader: () => Promise<T>, deps: unknown[]) {
  const [data, setData] = useState<T | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const run = useCallback(loader, deps)
  const reload = useCallback(async () => {
    setLoading(true)
    try {
      setData(await run())
      setError(null)
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setLoading(false)
    }
  }, [run])
  useEffect(() => {
    reload()
  }, [reload])
  return { data, error, loading, reload, setData }
}

export function useFlash() {
  const [msg, setMsg] = useState<{ tone: 'success' | 'error'; text: string } | null>(null)
  useEffect(() => {
    if (!msg) return
    const t = setTimeout(() => setMsg(null), 6000)
    return () => clearTimeout(t)
  }, [msg])
  return {
    msg,
    ok: (text: string) => setMsg({ tone: 'success', text }),
    fail: (e: unknown) => setMsg({ tone: 'error', text: e instanceof Error ? e.message : String(e) }),
  }
}

/** Re-run `fn` every `ms` while the tab is visible ("live" views). */
export function usePoll(fn: () => unknown, ms: number, enabled = true) {
  useEffect(() => {
    if (!enabled) return
    const t = setInterval(() => {
      if (document.visibilityState === 'visible') fn()
    }, ms)
    return () => clearInterval(t)
  }, [fn, ms, enabled])
}
