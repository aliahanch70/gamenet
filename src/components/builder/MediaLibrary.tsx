import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import {
  listMedia, uploadMedia, deleteMedia, replaceMediaFile,
  type MediaItem,
} from '../../builder/api'

type Props = {
  open: boolean
  onClose: () => void
  onSelect?: (url: string) => void
}

function pickFile(multiple: boolean, cb: (files: File[]) => void) {
  const input = document.createElement('input')
  input.type = 'file'
  input.accept = 'image/*'
  input.multiple = multiple
  input.onchange = () => { cb(Array.from(input.files || [])) }
  input.click()
}

export default function MediaLibrary({ open, onClose, onSelect }: Props) {
  const [items, setItems] = useState<MediaItem[]>([])
  const [loading, setLoading] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const [q, setQ] = useState('')
  const [busy, setBusy] = useState(false)
  const [drag, setDrag] = useState(false)
  const [note, setNote] = useState<string | null>(null)
  const fileRef = useRef<HTMLInputElement>(null)

  const load = async () => {
    setLoading(true); setErr(null)
    try {
      setItems(await listMedia())
    } catch (e: any) {
      setErr('خطا در بارگذاری کتابخانه: ' + (e?.message || 'نامشخص') + ' — مطمئن شوید migration_page_builder.sql اجرا شده است.')
      setItems([])
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    if (!open) return
    setNote(null)
    setQ('')
    load()
  }, [open])

  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, onClose])

  if (!open) return null

  const flash = (t: string) => {
    setNote(t)
    window.setTimeout(() => setNote(null), 2200)
  }

  const handleFiles = async (files: File[]) => {
    const images = files.filter(f => f.type.startsWith('image/'))
    if (!images.length) { setErr('فایل تصویری انتخاب کنید.'); return }
    setBusy(true); setErr(null)
    let done = 0
    for (const f of images) {
      try {
        const item = await uploadMedia(f)
        setItems(prev => [item, ...prev])
        done++
      } catch (e: any) {
        setErr('آپلود ناموفق ' + f.name + ': ' + (e?.message || ''))
      }
    }
    setBusy(false)
    if (done) flash(`${done} تصویر با موفقیت آپلود شد`)
  }

  const replaceItem = (it: MediaItem) => {
    pickFile(false, async files => {
      if (!files[0]) return
      setBusy(true); setErr(null)
      try {
        const updated = await replaceMediaFile(it, files[0])
        setItems(prev => prev.map(x => x.id === it.id ? updated : x))
        flash('تصویر جایگزین شد')
      } catch (e: any) {
        setErr('تعویض ناموفق: ' + (e?.message || ''))
      } finally {
        setBusy(false)
      }
    })
  }

  const removeItem = async (it: MediaItem) => {
    if (!window.confirm(`تصویر «${it.name}» از کتابخانه حذف شود؟`)) return
    setBusy(true); setErr(null)
    try {
      await deleteMedia(it)
      setItems(prev => prev.filter(x => x.id !== it.id))
      flash('تصویر حذف شد')
    } catch (e: any) {
      setErr('حذف ناموفق: ' + (e?.message || ''))
    } finally {
      setBusy(false)
    }
  }

  const copyUrl = async (url: string) => {
    try {
      await navigator.clipboard.writeText(url)
      flash('آدرس تصویر کپی شد')
    } catch {
      setErr('کپی آدرس ناموفق بود')
    }
  }

  const filtered = q.trim()
    ? items.filter(it => (it.name || '').toLowerCase().includes(q.trim().toLowerCase()))
    : items

  return createPortal(
    <div className="bmodal-backdrop" onMouseDown={onClose}>
      <div className="bmodal" role="dialog" aria-label="کتابخانه رسانه" onMouseDown={e => e.stopPropagation()}>
        <div className="bmodal-head">
          <div>
            <b style={{ fontSize: 15 }}>📚 کتابخانه رسانه</b>
            <span className="bmodal-count">{items.length} تصویر</span>
          </div>
          <button type="button" className="bf-clear" onClick={onClose} aria-label="بستن">✕</button>
        </div>

        <div className="bmodal-toolbar">
          <input
            className="input bf-input"
            placeholder="جستجوی نام تصویر…"
            value={q}
            onChange={e => setQ(e.target.value)}
            style={{ flex: '1 1 160px' }}
          />
          <button
            type="button"
            className="btn btn-primary btn-sm"
            disabled={busy}
            onClick={() => fileRef.current?.click()}
          >
            {busy ? 'در حال پردازش…' : '⬆ آپلود تصویر'}
          </button>
          <input
            ref={fileRef}
            type="file"
            accept="image/*"
            multiple
            hidden
            onChange={e => {
              const files = Array.from(e.target.files || [])
              e.currentTarget.value = ''
              handleFiles(files)
            }}
          />
        </div>

        {note && <div className="bmodal-note">✅ {note}</div>}
        {err && <div className="bmodal-err">⚠️ {err}</div>}

        <div
          className={`bmodal-body ${drag ? 'dragging' : ''}`}
          onDragOver={e => { e.preventDefault(); setDrag(true) }}
          onDragLeave={() => setDrag(false)}
          onDrop={e => {
            e.preventDefault(); setDrag(false)
            const files = Array.from(e.dataTransfer.files || [])
            if (files.length) handleFiles(files)
          }}
        >
          {loading ? (
            <div className="bmedia-empty">در حال بارگذاری…</div>
          ) : filtered.length === 0 ? (
            <div className="bmedia-empty">
              <div style={{ fontSize: 34 }}>🖼️</div>
              <b>{items.length === 0 ? 'هنوز تصویری آپلود نشده' : 'نتیجه‌ای پیدا نشد'}</b>
              <span>تصاویر را بکشید و اینجا رها کنید یا دکمه «آپلود تصویر» را بزنید.</span>
            </div>
          ) : (
            <div className="bmedia-grid">
              {filtered.map(it => (
                <div key={it.id} className="bmedia-item">
                  <div className="bmedia-thumb">
                    <img src={it.url} alt={it.name} loading="lazy" />
                  </div>
                  <div className="bmedia-meta">
                    <div className="bmedia-name" title={it.name}>{it.name}</div>
                    <div className="bmedia-sub">
                      {it.width && it.height ? `${it.width}×${it.height}` : ''}
                      {it.size ? ` · ${Math.max(1, Math.round(it.size / 1024))}KB` : ''}
                    </div>
                    <div className="bmedia-btns">
                      {onSelect && (
                        <button
                          type="button"
                          className="btn btn-primary btn-sm"
                          disabled={busy}
                          onClick={() => { onSelect(it.url); onClose() }}
                        >
                          انتخاب
                        </button>
                      )}
                      <button type="button" title="کپی آدرس" disabled={busy} onClick={() => copyUrl(it.url)}>🔗</button>
                      <button type="button" title="تعویض تصویر" disabled={busy} onClick={() => replaceItem(it)}>🔄</button>
                      <button type="button" title="حذف" className="danger" disabled={busy} onClick={() => removeItem(it)}>🗑</button>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
          {drag && <div className="bmodal-dropoverlay">تصویر را برای آپلود رها کنید</div>}
        </div>
      </div>
    </div>,
    document.body
  )
}
