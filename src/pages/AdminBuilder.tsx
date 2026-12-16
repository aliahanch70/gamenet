import { useCallback, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Link } from 'react-router-dom'
import PageRenderer, { type EditorAction } from '../builder/render'
import SectionsPanel from '../components/builder/SectionsPanel'
import Inspector from '../components/builder/Inspector'
import MediaLibrary from '../components/builder/MediaLibrary'
import VersionsModal from '../components/builder/VersionsModal'
import type { PickImage } from '../components/builder/controls'
import { configFromLegacy, makeSection } from '../builder/defaults'
import {
  loadBuilder, saveDraft, publishDraft, fetchVersionConfig,
} from '../builder/api'
import { supabase } from '../lib/supabase'
import { newSectionId, type DeviceKey, type PageConfig, type Section, type SectionStyle } from '../builder/types'

const DEVICES: { key: DeviceKey; label: string; icon: string }[] = [
  { key: 'desktop', label: 'دسکتاپ', icon: '🖥️' },
  { key: 'tablet', label: 'تبلت', icon: '📲' },
  { key: 'mobile', label: 'موبایل', icon: '📱' },
]

function fmtTime(d: Date) {
  try { return d.toLocaleTimeString('fa-IR', { hour: '2-digit', minute: '2-digit' }) }
  catch { return '' }
}

function fmtDateTime(iso: string | null) {
  if (!iso) return ''
  try { return new Date(iso).toLocaleString('fa-IR', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }) }
  catch { return '' }
}

export default function AdminBuilder() {
  const [config, setConfig] = useState<PageConfig | null>(null)
  const [loading, setLoading] = useState(true)
  const [loadErr, setLoadErr] = useState<string | null>(null)

  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [device, setDevice] = useState<DeviceKey>('desktop')

  const [dirty, setDirty] = useState(false)
  const [saving, setSaving] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle')
  const [saveErr, setSaveErr] = useState<string | null>(null)
  const [savedAt, setSavedAt] = useState<Date | null>(null)
  const [draftUpdatedAt, setDraftUpdatedAt] = useState<string | null>(null)
  const [publishedVersion, setPublishedVersion] = useState<number | null>(null)
  const [publishedAt, setPublishedAt] = useState<string | null>(null)

  const [panel, setPanel] = useState<'left' | 'right' | null>(null)
  const [mediaOpen, setMediaOpen] = useState(false)
  const [versionsOpen, setVersionsOpen] = useState(false)
  const [versionsRefresh, setVersionsRefresh] = useState(0)
  const [publishOpen, setPublishOpen] = useState(false)
  const [publishLabel, setPublishLabel] = useState('')
  const [publishBusy, setPublishBusy] = useState(false)
  const [publishErr, setPublishErr] = useState<string | null>(null)
  const [toast, setToast] = useState<{ t: string; kind: 'ok' | 'err' } | null>(null)

  const latestRef = useRef<PageConfig | null>(null)
  const pastRef = useRef<PageConfig[]>([])
  const futureRef = useRef<PageConfig[]>([])
  const [, setHistTick] = useState(0)
  const saveSeq = useRef(0)
  const mediaCbRef = useRef<((url: string) => void) | null>(null)
  const toastTimer = useRef<number | undefined>(undefined)

  const showToast = useCallback((t: string, kind: 'ok' | 'err' = 'ok') => {
    setToast({ t, kind })
    if (toastTimer.current) window.clearTimeout(toastTimer.current)
    toastTimer.current = window.setTimeout(() => setToast(null), 3200)
  }, [])
  useEffect(() => () => { if (toastTimer.current) window.clearTimeout(toastTimer.current) }, [])

  /* ───────── load ───────── */
  useEffect(() => {
    let alive = true
    ;(async () => {
      try {
        const res = await loadBuilder()
        let cfg = res.draft
        let initial = false
        if (!cfg) {
          // اولین بار: ساخت پیش‌نویس از تنظیمات فعلی سایت
          const { data } = await supabase
            .from('site_settings')
            .select('hero,features,gallery,games,contact,widgets')
            .eq('id', 1)
            .maybeSingle()
          cfg = configFromLegacy(data as any)
          initial = true
        }
        if (!alive) return
        latestRef.current = cfg
        setConfig(cfg)
        setSelectedId(cfg.sections[0]?.id || null)
        setPublishedVersion(res.published_version ?? null)
        setPublishedAt(res.published_at)
        setDraftUpdatedAt(res.draft_updated_at)
        if (initial) setDirty(true)
        if (initial) showToast('پیش‌نویس اولیه از تنظیمات فعلی سایت ساخته شد', 'ok')
      } catch (e: any) {
        if (alive) setLoadErr(e?.message || 'خطای نامشخص')
      } finally {
        if (alive) setLoading(false)
      }
    })()
    return () => { alive = false }
  }, [showToast])

  /* ───────── save ───────── */
  const doSave = useCallback(async (cfg: PageConfig) => {
    const seq = ++saveSeq.current
    setSaving('saving')
    setSaveErr(null)
    try {
      await saveDraft(cfg)
      if (seq === saveSeq.current) {
        setSaving('saved')
        setSavedAt(new Date())
        setDraftUpdatedAt(new Date().toISOString())
        if (latestRef.current === cfg) setDirty(false)
      }
    } catch (e: any) {
      if (seq === saveSeq.current) {
        setSaving('error')
        setSaveErr(e?.message || 'خطا در ذخیره پیش‌نویس')
      }
      throw e
    }
  }, [])

  // ذخیره خودکار با تاخیر
  useEffect(() => {
    if (!config || !dirty) return
    const t = window.setTimeout(() => {
      const cfg = latestRef.current
      if (cfg) doSave(cfg).catch(() => {})
    }, 1400)
    return () => window.clearTimeout(t)
  }, [config, dirty, doSave])

  const handleSaveClick = useCallback(async () => {
    const cfg = latestRef.current
    if (!cfg) return
    try {
      await doSave(cfg)
      showToast('✅ پیش‌نویس ذخیره شد')
    } catch (e: any) {
      showToast('خطا در ذخیره: ' + (e?.message || ''), 'err')
    }
  }, [doSave, showToast])

  /* ───────── history & mutations ───────── */
  const mutate = useCallback((fn: (c: PageConfig) => PageConfig, history = true) => {
    const prev = latestRef.current
    if (!prev) return
    const next = fn(prev)
    if (next === prev) return
    if (history) {
      pastRef.current = [...pastRef.current.slice(-49), prev]
      futureRef.current = []
      setHistTick(t => t + 1)
    }
    latestRef.current = next
    setConfig(next)
    setDirty(true)
  }, [])

  const undo = useCallback(() => {
    const prev = pastRef.current.pop()
    const cur = latestRef.current
    if (!prev || !cur) return
    futureRef.current = [cur, ...futureRef.current].slice(0, 50)
    latestRef.current = prev
    setConfig(prev)
    setDirty(true)
    setHistTick(t => t + 1)
    setSelectedId(id => (id && prev.sections.some(s => s.id === id)) ? id : (prev.sections[0]?.id || null))
  }, [])

  const redo = useCallback(() => {
    const next = futureRef.current.shift()
    const cur = latestRef.current
    if (!next || !cur) return
    pastRef.current = [...pastRef.current.slice(-49), cur]
    latestRef.current = next
    setConfig(next)
    setDirty(true)
    setHistTick(t => t + 1)
    setSelectedId(id => (id && next.sections.some(s => s.id === id)) ? id : (next.sections[0]?.id || null))
  }, [])

  /* ───────── section operations ───────── */
  const addSection = useCallback((type: string) => {
    const sec = makeSection(type)
    mutate(c => ({ ...c, sections: [...c.sections, sec] }))
    setSelectedId(sec.id)
    if (window.innerWidth <= 1180) setPanel('right')
    showToast(`بخش «${sec.name}» اضافه شد`)
  }, [mutate, showToast])

  const applyAction = useCallback((action: EditorAction, id: string) => {
    if (action === 'delete') {
      const cur = latestRef.current
      const idx = cur ? cur.sections.findIndex(s => s.id === id) : -1
      if (!cur || idx < 0) return
      if (!window.confirm('این بخش حذف شود؟')) return
      const nextSections = cur.sections.filter(s => s.id !== id)
      mutate(c => ({ ...c, sections: c.sections.filter(s => s.id !== id) }))
      if (selectedId === id) {
        const ns = nextSections[Math.max(0, Math.min(idx, nextSections.length - 1))] || null
        setSelectedId(ns ? ns.id : null)
      }
      return
    }
    if (action === 'duplicate') {
      const cur = latestRef.current
      const src = cur?.sections.find(s => s.id === id)
      if (!cur || !src) return
      const copy: Section = { ...JSON.parse(JSON.stringify(src)), id: newSectionId(), name: (src.name || 'بخش') + ' (کپی)' }
      mutate(c => {
        const i = c.sections.findIndex(s => s.id === id)
        const arr = c.sections.slice()
        if (i < 0) return c
        arr.splice(i + 1, 0, copy)
        return { ...c, sections: arr }
      })
      setSelectedId(copy.id)
      return
    }
    if (action === 'toggle') {
      mutate(c => ({ ...c, sections: c.sections.map(s => s.id === id ? { ...s, enabled: !s.enabled } : s) }))
      return
    }
    if (action === 'up' || action === 'down') {
      mutate(c => {
        const arr = c.sections.slice()
        const i = arr.findIndex(s => s.id === id)
        const j = i + (action === 'up' ? -1 : 1)
        if (i < 0 || j < 0 || j >= arr.length) return c
        const tmp = arr[i]; arr[i] = arr[j]; arr[j] = tmp
        return { ...c, sections: arr }
      })
    }
  }, [mutate, selectedId])

  const reorderSection = useCallback((fromId: string, toId: string, place: 'before' | 'after') => {
    mutate(c => {
      const arr = c.sections.slice()
      const fromIdx = arr.findIndex(s => s.id === fromId)
      if (fromIdx < 0) return c
      const target = arr.findIndex(s => s.id === toId)
      if (target < 0) return c
      const [item] = arr.splice(fromIdx, 1)
      let targetIdx = arr.findIndex(s => s.id === toId)
      if (targetIdx < 0) return c
      if (place === 'after') targetIdx += 1
      arr.splice(targetIdx, 0, item)
      return { ...c, sections: arr }
    })
  }, [mutate])

  const selected = config?.sections.find(s => s.id === selectedId) || null

  const patchSelected = useCallback((fn: (s: Section) => Section) => {
    if (!selectedId) return
    mutate(c => ({
      ...c,
      sections: c.sections.map(s => s.id === selectedId ? fn(s) : s),
    }))
  }, [mutate, selectedId])

  const onProps = useCallback((patch: Record<string, any>) => {
    patchSelected(s => ({ ...s, props: { ...s.props, ...patch } }))
  }, [patchSelected])

  const onStyle = useCallback((patch: Partial<SectionStyle>) => {
    patchSelected(s => ({ ...s, style: { ...s.style, ...patch } }))
  }, [patchSelected])

  const onRename = useCallback((name: string) => {
    patchSelected(s => ({ ...s, name }))
  }, [patchSelected])

  const onPageSettings = useCallback((patch: Partial<PageConfig['settings']>) => {
    mutate(c => ({ ...c, settings: { ...c.settings, ...patch } }))
  }, [mutate])

  const onPickImage: PickImage = useCallback((cb) => {
    mediaCbRef.current = cb
    setMediaOpen(true)
  }, [])

  /* ───────── publish & versions ───────── */
  const publishNow = useCallback(async (label: string) => {
    const res = await publishDraft(label)
    setPublishedVersion(res.version)
    setPublishedAt(res.published_at)
    setVersionsRefresh(x => x + 1)
    return res
  }, [])

  const confirmPublish = async () => {
    setPublishBusy(true); setPublishErr(null)
    try {
      const cfg = latestRef.current
      if (!cfg) return
      if (dirty || saving === 'error') await doSave(cfg)
      const res = await publishNow(publishLabel.trim() || `انتشار نسخه ${(publishedVersion || 0) + 1}`)
      setPublishOpen(false)
      setPublishLabel('')
      showToast(`🚀 نسخه ${res.version} با موفقیت منتشر شد`)
    } catch (e: any) {
      setPublishErr(e?.message || 'خطا در انتشار')
    } finally {
      setPublishBusy(false)
    }
  }

  const restoreVersion = async (id: string, mode: 'draft' | 'publish') => {
    const cfg = await fetchVersionConfig(id)
    const cur = latestRef.current
    if (cur) {
      pastRef.current = [...pastRef.current.slice(-49), cur]
      futureRef.current = []
    }
    latestRef.current = cfg
    setConfig(cfg)
    setSelectedId(prev => (prev && cfg.sections.some(s => s.id === prev)) ? prev : (cfg.sections[0]?.id || null))
    setDirty(true)
    await doSave(cfg)
    if (mode === 'publish') {
      const res = await publishNow('انتشار مجدد نسخه انتخاب‌شده')
      showToast(`🚀 نسخه ${res.version} منتشر شد`)
    } else {
      showToast('نسخه در پیش‌نویس بارگذاری شد — برای اعمال روی سایت «انتشار» را بزنید')
    }
    setVersionsOpen(false)
    setVersionsRefresh(x => x + 1)
  }

  /* ───────── keyboard shortcuts ───────── */
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null
      const editing = !!t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable)
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        e.preventDefault()
        handleSaveClick()
        return
      }
      if (editing) return
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault()
        if (e.shiftKey) redo(); else undo()
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') {
        e.preventDefault()
        redo()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [handleSaveClick, undo, redo])

  /* ───────── loading / error screens ───────── */
  if (loading) {
    return (
      <div className="builder-loading">
        <div className="skeleton" style={{ height: 44, borderRadius: 12 }} />
        <div style={{ display: 'grid', gridTemplateColumns: '220px 1fr 300px', gap: 12, flex: 1 }}>
          <div className="skeleton" style={{ borderRadius: 14 }} />
          <div className="skeleton" style={{ borderRadius: 14 }} />
          <div className="skeleton" style={{ borderRadius: 14 }} />
        </div>
        <div style={{ textAlign: 'center', color: 'var(--muted)', fontSize: 12 }}>در حال بارگذاری صفحه‌ساز…</div>
      </div>
    )
  }

  if (loadErr || !config) {
    return (
      <div className="container" style={{ padding: '28px 16px', maxWidth: 720 }}>
        <div className="card" style={{ padding: 20 }}>
          <h2 style={{ fontWeight: 900, fontSize: 18 }}>⚠️ خطا در بارگذاری صفحه‌ساز</h2>
          <p style={{ color: 'var(--muted)', fontSize: 13, marginTop: 8, lineHeight: 1.9 }}>
            {loadErr || 'کانفیگ صفحه در دسترس نیست.'}
          </p>
          <div style={{ marginTop: 12, padding: 12, borderRadius: 12, background: 'var(--surface2)', border: '1px solid var(--line)', fontSize: 12, lineHeight: 1.9 }}>
            برای فعال‌سازی صفحه‌ساز، فایل <code>supabase/migration_page_builder.sql</code> را در SQL Editor سوپابیس اجرا کنید.
            این فایل جدول‌های صفحه، نسخه‌ها، کتابخانه رسانه و توابع لازم را می‌سازد.
          </div>
          <div style={{ display: 'flex', gap: 8, marginTop: 14, flexWrap: 'wrap' }}>
            <button className="btn btn-primary btn-sm" onClick={() => window.location.reload()}>تلاش دوباره</button>
            <Link to="/admin" className="btn btn-ghost btn-sm">بازگشت به پنل ادمین</Link>
          </div>
        </div>
      </div>
    )
  }

  const statusText =
    saving === 'saving' ? '⏳ در حال ذخیره…'
      : saving === 'error' ? '⚠️ خطا در ذخیره'
        : dirty ? '● تغییرات ذخیره‌نشده'
          : savedAt ? `✓ ذخیره شد ${fmtTime(savedAt)}`
            : draftUpdatedAt ? `✓ پیش‌نویس ${fmtDateTime(draftUpdatedAt)}`
              : '✓ آماده'
  const statusKind = saving === 'error' ? 'err' : saving === 'saving' ? 'busy' : dirty ? 'dirty' : 'ok'

  return (
    <div className="builder">
      {/* ── نوار بالا ── */}
      <div className="builder-top">
        <div className="bt-side bt-right">
          <Link to="/admin" className="btn btn-ghost btn-sm" title="بازگشت به پنل ادمین">→</Link>
          <div className="bt-title">
            <b>🧩 صفحه‌ساز</b>
            <span className={`bt-status ${statusKind}`} title={saveErr || ''}>{statusText}</span>
          </div>
          <button type="button" className="btn btn-ghost btn-sm b-only-mobile" onClick={() => setPanel(p => p === 'left' ? null : 'left')}>☰ بخش‌ها</button>
          <button type="button" className="btn btn-ghost btn-sm b-only-mobile" onClick={() => setPanel(p => p === 'right' ? null : 'right')}>⚙️ تنظیمات</button>
        </div>

        <div className="bt-center">
          <div className="bt-devices" role="group" aria-label="اندازه پیش‌نمایش">
            {DEVICES.map(d => (
              <button
                type="button"
                key={d.key}
                className={device === d.key ? 'on' : ''}
                onClick={() => setDevice(d.key)}
                title={`پیش‌نمایش ${d.label}`}
              >
                <span>{d.icon}</span><span className="bt-dev-label">{d.label}</span>
              </button>
            ))}
          </div>
          <div className="bt-history">
            <button type="button" onClick={undo} disabled={pastRef.current.length === 0} title="واگرد (Ctrl+Z)">↩</button>
            <button type="button" onClick={redo} disabled={futureRef.current.length === 0} title="از نو (Ctrl+Shift+Z)">↪</button>
          </div>
        </div>

        <div className="bt-side bt-left">
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => { mediaCbRef.current = null; setMediaOpen(true) }}>📚 <span className="bt-btn-label">رسانه</span></button>
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => setVersionsOpen(true)} title="تاریخچه نسخه‌ها">🕓 <span className="bt-btn-label">نسخه‌ها</span></button>
          <a className="btn btn-ghost btn-sm" href="/?preview=draft" target="_blank" rel="noopener noreferrer" title="مشاهده پیش‌نویس در برگه جدید">↗ <span className="bt-btn-label">پیش‌نمایش</span></a>
          <button type="button" className="btn btn-ghost btn-sm" onClick={handleSaveClick} disabled={saving === 'saving'} title="ذخیره پیش‌نویس (Ctrl+S)">💾 <span className="bt-btn-label">ذخیره</span></button>
          <button
            type="button"
            className="btn btn-primary btn-sm"
            onClick={() => { setPublishLabel(''); setPublishErr(null); setPublishOpen(true) }}
            title="انتشار روی سایت"
          >
            🚀 انتشار
          </button>
        </div>
      </div>

      {/* ── بدنه ── */}
      <div className="builder-body">
        <aside className={`b-left ${panel === 'left' ? 'open' : ''}`}>
          <div className="b-drawer-close b-only-mobile">
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => setPanel(null)}>✕ بستن</button>
          </div>
          <SectionsPanel
            sections={config.sections}
            selectedId={selectedId}
            onSelect={id => {
              setSelectedId(id)
              if (window.innerWidth <= 1180) setPanel('right')
            }}
            onAdd={addSection}
            onAction={applyAction}
            onReorder={reorderSection}
          />
        </aside>

        <main className="b-center-col">
          <div className="b-canvas" onClick={() => setSelectedId(null)}>
            <div className={`b-device b-device-${device}`} onClick={e => e.stopPropagation()}>
              <div className="b-device-bar">
                <span className="b-device-dot" /><span className="b-device-dot" /><span className="b-device-dot" />
                <span className="b-device-url">localhost:3000/</span>
                <span className="b-device-size">
                  {device === 'desktop' ? '۱۰۰٪' : device === 'tablet' ? '768px' : '390px'}
                </span>
              </div>
              <div className="b-device-view">
                <PageRenderer
                  config={config}
                  editor
                  selectedId={selectedId}
                  onSelect={id => {
                    setSelectedId(id)
                    if (window.innerWidth <= 1180) setPanel('right')
                  }}
                  onAction={applyAction}
                />
              </div>
            </div>
          </div>
        </main>

        <aside className={`b-right ${panel === 'right' ? 'open' : ''}`}>
          <div className="b-drawer-close b-only-mobile">
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => setPanel(null)}>✕ بستن</button>
          </div>
          <Inspector
            section={selected}
            pageSettings={config.settings}
            onPageSettings={onPageSettings}
            onProps={onProps}
            onStyle={onStyle}
            onRename={onRename}
            onDuplicate={() => selectedId && applyAction('duplicate', selectedId)}
            onDelete={() => selectedId && applyAction('delete', selectedId)}
            onToggle={() => selectedId && applyAction('toggle', selectedId)}
            onPickImage={onPickImage}
          />
        </aside>

        {panel && <div className="builder-backdrop b-only-mobile" onClick={() => setPanel(null)} />}
      </div>

      {/* ── اعلان ── */}
      {toast && (
        <div className={`builder-toast ${toast.kind}`} role="status">{toast.t}</div>
      )}

      {/* ── مودال انتشار ── */}
      {publishOpen && createPortal(
        <div className="bmodal-backdrop" onMouseDown={() => !publishBusy && setPublishOpen(false)}>
          <div className="bmodal bmodal-xs" role="dialog" aria-label="انتشار صفحه" onMouseDown={e => e.stopPropagation()}>
            <div className="bmodal-head">
              <div>
                <b style={{ fontSize: 15 }}>🚀 انتشار تغییرات روی سایت</b>
                <span className="bmodal-count">
                  {publishedVersion ? `نسخه فعلی سایت: v${publishedVersion}` : 'هنوز نسخه‌ای منتشر نشده'}
                </span>
              </div>
              <button type="button" className="bf-clear" onClick={() => !publishBusy && setPublishOpen(false)}>✕</button>
            </div>
            <div className="bmodal-body" style={{ padding: 16 }}>
              <p style={{ fontSize: 12.5, color: 'var(--muted)', lineHeight: 1.9, marginBottom: 12 }}>
                با انتشار، پیش‌نویس فعلی بلافاصله روی صفحه اصلی سایت قرار می‌گیرد و یک نسخه در تاریخچه ذخیره می‌شود.
                می‌توانید بعداً از بخش «نسخه‌ها» به هر نسخه قبلی برگردید.
              </p>
              <label className="bf-field">
                <span className="bf-label">توضیح این نسخه (اختیاری)</span>
                <input
                  className="input bf-input"
                  autoFocus
                  value={publishLabel}
                  onChange={e => setPublishLabel(e.target.value)}
                  onKeyDown={e => { if (e.key === 'Enter' && !publishBusy) confirmPublish() }}
                  placeholder={`مثلاً انتشار نسخه ${(publishedVersion || 0) + 1}`}
                />
              </label>
              {publishErr && <div className="bmodal-err" style={{ marginTop: 10 }}>⚠️ {publishErr}</div>}
              <div className="bf-btns" style={{ marginTop: 14, justifyContent: 'flex-end' }}>
                <button type="button" className="btn btn-ghost btn-sm" disabled={publishBusy} onClick={() => setPublishOpen(false)}>انصراف</button>
                <button type="button" className="btn btn-primary" disabled={publishBusy} onClick={confirmPublish}>
                  {publishBusy ? 'در حال انتشار…' : '🚀 انتشار روی سایت'}
                </button>
              </div>
            </div>
          </div>
        </div>,
        document.body
      )}

      <MediaLibrary
        open={mediaOpen}
        onClose={() => setMediaOpen(false)}
        onSelect={mediaCbRef.current
          ? (url) => {
              const cb = mediaCbRef.current
              mediaCbRef.current = null
              cb?.(url)
            }
          : undefined}
      />

      <VersionsModal
        open={versionsOpen}
        onClose={() => setVersionsOpen(false)}
        onRestore={restoreVersion}
        currentVersion={publishedVersion}
        publishedAt={publishedAt}
        refreshKey={versionsRefresh}
      />
    </div>
  )
}
