import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import type { Section } from '../../builder/types'
import { SECTION_CATEGORIES, SECTION_LIST, getSectionDef, type SectionCategory } from '../../builder/registry'
import type { EditorAction } from '../../builder/render'

type Props = {
  sections: Section[]
  selectedId: string | null
  onSelect: (id: string) => void
  onAdd: (type: string) => void
  onAction: (action: EditorAction, id: string) => void
  onReorder: (fromId: string, toId: string, place: 'before' | 'after') => void
}

function AddSectionModal({ open, onClose, onAdd }: { open: boolean; onClose: () => void; onAdd: (type: string) => void }) {
  const [cat, setCat] = useState<'all' | SectionCategory>('all')
  const [q, setQ] = useState('')

  useEffect(() => {
    if (open) { setCat('all'); setQ('') }
  }, [open])

  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, onClose])

  if (!open) return null

  const filtered = SECTION_LIST.filter(d => {
    if (cat !== 'all' && d.category !== cat) return false
    if (q.trim()) {
      const needle = q.trim().toLowerCase()
      if (!d.label.toLowerCase().includes(needle) && !d.desc.toLowerCase().includes(needle) && !d.type.includes(needle)) return false
    }
    return true
  })

  return createPortal(
    <div className="bmodal-backdrop" onMouseDown={onClose}>
      <div className="bmodal bmodal-md" role="dialog" aria-label="افزودن بخش" onMouseDown={e => e.stopPropagation()}>
        <div className="bmodal-head">
          <div>
            <b style={{ fontSize: 15 }}>➕ افزودن بخش جدید</b>
            <span className="bmodal-count">{SECTION_LIST.length} نوع بخش آماده</span>
          </div>
          <button type="button" className="bf-clear" onClick={onClose} aria-label="بستن">✕</button>
        </div>
        <div className="bmodal-toolbar" style={{ flexWrap: 'wrap' }}>
          <input
            className="input bf-input"
            placeholder="جستجوی بخش…"
            value={q}
            onChange={e => setQ(e.target.value)}
            style={{ flex: '1 1 160px' }}
          />
          <div className="b-add-cats">
            <button type="button" className={cat === 'all' ? 'on' : ''} onClick={() => setCat('all')}>همه</button>
            {SECTION_CATEGORIES.map(c => (
              <button type="button" key={c.id} className={cat === c.id ? 'on' : ''} onClick={() => setCat(c.id)}>{c.label}</button>
            ))}
          </div>
        </div>
        <div className="bmodal-body">
          <div className="b-add-grid">
            {filtered.map(d => (
              <button
                type="button"
                key={d.type}
                className="b-add-card"
                onClick={() => { onAdd(d.type); onClose() }}
              >
                <span className="b-add-ic">{d.icon}</span>
                <span className="b-add-info">
                  <b>{d.label}</b>
                  <small>{d.desc}</small>
                </span>
                <span className="b-add-plus">＋</span>
              </button>
            ))}
            {filtered.length === 0 && <div className="bmedia-empty" style={{ gridColumn: '1/-1' }}>بخشی با این مشخصات پیدا نشد.</div>}
          </div>
        </div>
      </div>
    </div>,
    document.body
  )
}

export default function SectionsPanel({ sections, selectedId, onSelect, onAdd, onAction, onReorder }: Props) {
  const [addOpen, setAddOpen] = useState(false)
  const [dragId, setDragId] = useState<string | null>(null)
  const [overId, setOverId] = useState<string | null>(null)
  const [overPlace, setOverPlace] = useState<'before' | 'after'>('before')

  const handleDrop = (e: React.DragEvent, targetId: string) => {
    e.preventDefault()
    const from = dragId || e.dataTransfer.getData('text/plain')
    if (from && from !== targetId) onReorder(from, targetId, overPlace)
    setDragId(null); setOverId(null)
  }

  return (
    <div className="b-sections">
      <div className="b-panel-head">
        <div>
          <div className="b-panel-title">🧩 بخش‌های صفحه</div>
          <div className="b-panel-sub">{sections.length} بخش · ترتیب را با کشیدن تغییر دهید</div>
        </div>
        <button type="button" className="btn btn-primary btn-sm" onClick={() => setAddOpen(true)}>＋ افزودن</button>
      </div>

      <div className="b-sections-list">
        {sections.map((s, i) => {
          const def = getSectionDef(s.type)
          const isOver = overId === s.id && dragId && dragId !== s.id
          return (
            <div
              key={s.id}
              className={[
                'b-sec',
                selectedId === s.id ? 'active' : '',
                !s.enabled ? 'off' : '',
                dragId === s.id ? 'dragging' : '',
                isOver ? (overPlace === 'before' ? 'drop-before' : 'drop-after') : '',
              ].filter(Boolean).join(' ')}
              draggable
              onClick={() => onSelect(s.id)}
              onDragStart={e => {
                setDragId(s.id)
                e.dataTransfer.effectAllowed = 'move'
                try { e.dataTransfer.setData('text/plain', s.id) } catch {}
              }}
              onDragEnd={() => { setDragId(null); setOverId(null) }}
              onDragOver={e => {
                e.preventDefault()
                const rect = e.currentTarget.getBoundingClientRect()
                setOverId(s.id)
                setOverPlace(e.clientY > rect.top + rect.height / 2 ? 'after' : 'before')
              }}
              onDrop={e => handleDrop(e, s.id)}
            >
              <span className="b-sec-grip" title="برای جابه‌جایی بکشید">⋮⋮</span>
              <span className="b-sec-ic">{def.icon}</span>
              <span className="b-sec-nm">
                <b>{s.name || def.label}</b>
                <small>#{i + 1} · {def.label}</small>
              </span>
              <span className="b-sec-acts" onClick={e => e.stopPropagation()}>
                <button
                  type="button"
                  title={s.enabled ? 'مخفی کردن' : 'نمایش'}
                  onClick={() => onAction('toggle', s.id)}
                >{s.enabled ? '👁' : '🚫'}</button>
                <button type="button" title="کپی" onClick={() => onAction('duplicate', s.id)}>⧉</button>
                <button type="button" title="حذف" className="danger" onClick={() => onAction('delete', s.id)}>🗑</button>
              </span>
            </div>
          )
        })}
        {sections.length === 0 && (
          <div className="b-sec-empty">
            <span>هنوز بخشی ندارید.</span>
            <button type="button" className="btn btn-primary btn-sm" onClick={() => setAddOpen(true)}>＋ افزودن اولین بخش</button>
          </div>
        )}
      </div>

      <div className="b-panel-foot">
        <button type="button" className="btn btn-ghost btn-sm" style={{ width: '100%' }} onClick={() => setAddOpen(true)}>＋ افزودن بخش جدید</button>
      </div>

      <AddSectionModal open={addOpen} onClose={() => setAddOpen(false)} onAdd={onAdd} />
    </div>
  )
}
