import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { listVersions, type PageVersion } from '../../builder/api'

type Props = {
  open: boolean
  onClose: () => void
  onRestore: (id: string, mode: 'draft' | 'publish') => Promise<void>
  currentVersion: number | null
  publishedAt: string | null
  refreshKey: number
}

function fmt(iso: string) {
  try {
    return new Date(iso).toLocaleString('fa-IR', { year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })
  } catch { return iso }
}

export default function VersionsModal({ open, onClose, onRestore, currentVersion, publishedAt, refreshKey }: Props) {
  const [versions, setVersions] = useState<PageVersion[]>([])
  const [loading, setLoading] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const [busyId, setBusyId] = useState<string | null>(null)

  useEffect(() => {
    if (!open) return
    let alive = true
    setLoading(true); setErr(null)
    listVersions()
      .then(v => { if (alive) setVersions(v) })
      .catch(e => { if (alive) setErr('خطا در بارگذاری نسخه‌ها: ' + (e?.message || 'نامشخص')) })
      .finally(() => { if (alive) setLoading(false) })
    return () => { alive = false }
  }, [open, refreshKey])

  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, onClose])

  if (!open) return null

  const restore = async (v: PageVersion, mode: 'draft' | 'publish') => {
    if (mode === 'publish' && !window.confirm(`نسخه ${v.version} مستقیماً منتشر شود؟ نسخه فعلی سایت جایگزین می‌شود.`)) return
    if (mode === 'draft' && !window.confirm(`نسخه ${v.version} در پیش‌نویس بارگذاری شود؟ تغییرات ذخیره‌نشده فعلی از بین می‌رود.`)) return
    setBusyId(v.id + mode)
    try {
      await onRestore(v.id, mode)
    } catch (e: any) {
      setErr('بازیابی ناموفق: ' + (e?.message || ''))
    } finally {
      setBusyId(null)
    }
  }

  return createPortal(
    <div className="bmodal-backdrop" onMouseDown={onClose}>
      <div className="bmodal bmodal-sm" role="dialog" aria-label="تاریخچه نسخه‌ها" onMouseDown={e => e.stopPropagation()}>
        <div className="bmodal-head">
          <div>
            <b style={{ fontSize: 15 }}>🕓 تاریخچه نسخه‌ها</b>
            <span className="bmodal-count">
              {currentVersion ? `نسخه منتشرشده: ${currentVersion}` : 'هنوز منتشر نشده'}
              {publishedAt ? ` · ${fmt(publishedAt)}` : ''}
            </span>
          </div>
          <button type="button" className="bf-clear" onClick={onClose} aria-label="بستن">✕</button>
        </div>

        {err && <div className="bmodal-err">⚠️ {err}</div>}

        <div className="bmodal-body bversions-body">
          {loading ? (
            <div className="bmedia-empty">در حال بارگذاری…</div>
          ) : versions.length === 0 ? (
            <div className="bmedia-empty">
              <div style={{ fontSize: 34 }}>📭</div>
              <b>هنوز نسخه‌ای منتشر نشده است</b>
              <span>با اولین انتشار، نسخه‌ها اینجا ذخیره می‌شوند و می‌توانید به آن‌ها برگردید.</span>
            </div>
          ) : (
            <div className="bversions-list">
              {versions.map(v => {
                const isCurrent = currentVersion === v.version
                return (
                  <div key={v.id} className={`bversion-item ${isCurrent ? 'current' : ''}`}>
                    <div className="bversion-info">
                      <div className="bversion-title">
                        <span className="bversion-num">v{v.version}</span>
                        <b>{v.label || `نسخه ${v.version}`}</b>
                        {isCurrent && <span className="bversion-badge">منتشرشده فعلی</span>}
                      </div>
                      <div className="bversion-date">{fmt(v.created_at)}</div>
                    </div>
                    <div className="bversion-btns">
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm"
                        disabled={!!busyId}
                        onClick={() => restore(v, 'draft')}
                      >
                        {busyId === v.id + 'draft' ? '…' : '↩ بازیابی به پیش‌نویس'}
                      </button>
                      <button
                        type="button"
                        className="btn btn-primary btn-sm"
                        disabled={!!busyId || isCurrent}
                        onClick={() => restore(v, 'publish')}
                      >
                        {busyId === v.id + 'publish' ? '…' : '🚀 انتشار'}
                      </button>
                    </div>
                  </div>
                )
              })}
            </div>
          )}
        </div>
      </div>
    </div>,
    document.body
  )
}
