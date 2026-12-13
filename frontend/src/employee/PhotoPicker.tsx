import { useRef, useState, type DragEvent } from 'react'

const MAX_SIDE = 1200
const MAX_BYTES = 900_000

/** Shrinks a photo in the browser (phone photos are 3 to 8 MB) and returns a JPEG data URL. */
async function compress(file: File): Promise<string> {
  const bitmap = await createImageBitmap(file)
  let scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height))
  for (let quality = 0.85; ; quality -= 0.12) {
    const canvas = document.createElement('canvas')
    canvas.width = Math.round(bitmap.width * scale)
    canvas.height = Math.round(bitmap.height * scale)
    const ctx = canvas.getContext('2d')!
    ctx.fillStyle = '#fff'
    ctx.fillRect(0, 0, canvas.width, canvas.height)
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
    const url = canvas.toDataURL('image/jpeg', quality)
    if (url.length * 0.75 <= MAX_BYTES || quality < 0.4) return url
    if (quality < 0.6) scale *= 0.8
  }
}

export function PhotoPicker({ value, onChange }: { value: string | null; onChange: (v: string | null) => void }) {
  const input = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [over, setOver] = useState(false)

  async function take(file: File | undefined) {
    setError(null)
    if (!file) return
    if (!/^image\/(jpeg|png|webp|heic|heif)$/.test(file.type) && !/\.(jpe?g|png|webp|heic)$/i.test(file.name)) {
      setError('Please choose a photo (JPG, PNG or WebP).')
      return
    }
    if (file.size > 15_000_000) { setError('That file is over 15 MB. Please pick a smaller photo.'); return }
    setBusy(true)
    try { onChange(await compress(file)) } catch { setError('This photo could not be read. Try a JPG or PNG.') } finally { setBusy(false) }
  }

  const drop = (e: DragEvent) => { e.preventDefault(); setOver(false); take(e.dataTransfer.files[0]) }

  return (
    <div>
      <span className="mb-1.5 block text-sm font-semibold text-navy-900">Photo of a gift idea <span className="font-normal text-slate-500">(optional)</span></span>
      {value ? (
        <div className="rise flex items-center gap-4 rounded-2xl border border-paper-200 bg-paper p-3">
          <img src={value} alt="Your gift idea" className="h-24 w-24 rounded-xl object-cover shadow-sm" />
          <div className="text-sm">
            <p className="font-semibold text-navy-900">Looks good.</p>
            <p className="text-slate-600">Your Secret Santa will see this picture in their email.</p>
            <div className="mt-2 flex gap-3">
              <button type="button" className="font-semibold text-navy-700 underline decoration-dotted underline-offset-4" onClick={() => input.current?.click()}>Change</button>
              <button type="button" className="font-semibold text-holly-700 underline decoration-dotted underline-offset-4" onClick={() => onChange(null)}>Remove</button>
            </div>
          </div>
        </div>
      ) : (
        <button
          type="button"
          onClick={() => input.current?.click()}
          onDragOver={(e) => { e.preventDefault(); setOver(true) }}
          onDragLeave={() => setOver(false)}
          onDrop={drop}
          className={`group flex w-full items-center gap-4 rounded-2xl border-2 border-dashed p-4 text-left transition ${over ? 'border-honey-500 bg-honey-50' : 'border-[#ddd3c0] bg-white hover:border-honey-400 hover:bg-honey-50/60'}`}
        >
          <span className="grid h-14 w-14 shrink-0 place-items-center rounded-xl bg-honey-50 text-honey-800 transition group-hover:scale-105">
            {busy ? <span className="h-5 w-5 animate-spin rounded-full border-2 border-honey-600 border-t-transparent" /> : (
              <svg width="26" height="26" viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="5" width="18" height="14" rx="3" fill="none" stroke="currentColor" strokeWidth="1.6" /><circle cx="9" cy="10" r="1.8" fill="currentColor" /><path d="M4 17l5-4.5 3.5 3 3-2.5L20 17" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" /></svg>
            )}
          </span>
          <span className="text-sm">
            <span className="block font-semibold text-navy-900">{busy ? 'Preparing your photo...' : 'Add a picture'}</span>
            <span className="text-slate-600">A screenshot from a shop, or a photo of something you like. Tap to choose, or drop it here.</span>
          </span>
        </button>
      )}
      <input ref={input} type="file" accept="image/*" className="hidden" aria-label="Photo of a gift idea" onChange={(e) => { take(e.target.files?.[0]); e.target.value = '' }} />
      {error && <p className="mt-2 text-sm text-holly-700" role="alert">{error}</p>}
    </div>
  )
}
