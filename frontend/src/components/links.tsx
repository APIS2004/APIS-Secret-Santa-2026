/** Wishlist links shown as simple cards. Built from the address itself: nothing is fetched from the shop. */

export function linkParts(url: string): { site: string; title: string } {
  try {
    const u = new URL(url)
    const site = u.hostname.replace(/^www\./, '')
    const seg = u.pathname.split('/').filter(Boolean).find((s) => /[a-z]{3,}/i.test(s) && s.length > 6 && !/^(dp|gp|p|product|products|item|itm)$/i.test(s))
    const title = seg ? decodeURIComponent(seg).replace(/\.[a-z]{2,5}$/i, '').replace(/[-_+]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 70) : ''
    return { site, title: title ? title[0].toUpperCase() + title.slice(1) : 'Gift idea' }
  } catch {
    return { site: url, title: 'Gift idea' }
  }
}

export function LinkCard({ url }: { url: string }) {
  const { site, title } = linkParts(url)
  return (
    <a href={url} target="_blank" rel="noopener noreferrer nofollow" referrerPolicy="no-referrer"
      className="group flex min-h-14 items-center gap-3 rounded-2xl bg-white p-3 ring-1 ring-inset ring-[#dfe6e2] transition hover:-translate-y-0.5 hover:ring-navy-600 hover:shadow-[0_10px_24px_-16px_rgba(13,59,46,.8)]">
      <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-paper text-base font-bold uppercase text-navy-800" aria-hidden="true">{site.charAt(0)}</span>
      <span className="min-w-0 flex-1">
        <span className="block truncate font-semibold text-ink">{title}</span>
        <span className="block truncate text-[13px] text-muted">{site}</span>
      </span>
      <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true" className="shrink-0 text-muted transition group-hover:text-navy-700"><path d="M6 3h7v7M13 3L5.5 10.5M11 9v4H3V5h4" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" /></svg>
      <span className="sr-only">(opens in a new tab)</span>
    </a>
  )
}

export function LinkList({ links }: { links: string[] }) {
  if (!links.length) return null
  return <div className="grid gap-2">{links.map((l) => <LinkCard key={l} url={l} />)}</div>
}
