import { useState } from 'react'

/** WhatsApp click-to-chat link. The person picks the chat or group in their own WhatsApp; nothing is sent by us and it costs nothing. */
export function whatsappUrl(text: string) {
  return `https://wa.me/?text=${encodeURIComponent(text)}`
}

const btn = 'inline-flex min-h-11 items-center justify-center gap-2 rounded-full px-5 text-sm font-semibold transition active:scale-95'

export function WhatsAppButton({ text, label = 'Share on WhatsApp', className = '' }: { text: string; label?: string; className?: string }) {
  return (
    <a href={whatsappUrl(text)} target="_blank" rel="noopener noreferrer" className={`${btn} bg-[#1f8f4e] text-white shadow-[0_8px_18px_-10px_rgba(31,143,78,.9)] hover:bg-[#187a42] ${className}`}>
      <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2zm0 18.2a8.2 8.2 0 0 1-4.2-1.2l-.3-.2-3 .8.8-2.9-.2-.3A8.2 8.2 0 1 1 12 20.2zm4.5-6.1c-.2-.1-1.5-.7-1.7-.8-.2-.1-.4-.1-.6.1l-.8 1c-.1.2-.3.2-.5.1a6.7 6.7 0 0 1-3.3-2.9c-.2-.4.2-.4.7-1.3.1-.2 0-.3 0-.4l-.8-1.8c-.2-.5-.4-.4-.6-.4h-.5a1 1 0 0 0-.7.3 3 3 0 0 0-.9 2.2 5.2 5.2 0 0 0 1.1 2.7 11.8 11.8 0 0 0 4.5 4c1.7.7 2.3.8 3.2.6.5-.1 1.5-.6 1.7-1.2.2-.6.2-1.1.2-1.2-.1-.1-.2-.2-.4-.3z" /></svg>
      {label}
    </a>
  )
}

/** Native share sheet where the phone has one (free, browser built-in); otherwise copies the text. */
export function ShareOrCopy({ text, title, label = 'More ways to share' }: { text: string; title: string; label?: string }) {
  const [copied, setCopied] = useState(false)
  return (
    <button type="button" className={`${btn} bg-white text-ink ring-1 ring-inset ring-paper-200 hover:bg-paper`} onClick={async () => {
      if (navigator.share) { try { await navigator.share({ title, text }); return } catch { return } }
      try { await navigator.clipboard.writeText(text); setCopied(true); setTimeout(() => setCopied(false), 1800) } catch { /* clipboard blocked */ }
    }}>{copied ? 'Copied' : label}</button>
  )
}
