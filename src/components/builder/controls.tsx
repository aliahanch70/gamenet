import type { ReactNode } from 'react'
import type { FieldDef } from '../../builder/registry'
import { FONT_OPTIONS } from '../../builder/registry'

export type PickImage = (cb: (url: string) => void) => void

const uid = () => Math.random().toString(36).slice(2, 9)

function hexOr(value: string, fallback: string) {
  return /^#[0-9a-fA-F]{6}$/.test(value || '') ? value : fallback
}

export function TText({
  label, value, onChange, placeholder, hint, dir, onBlur,
}: {
  label?: string; value: string; onChange: (v: string) => void; placeholder?: string; hint?: string; dir?: 'ltr' | 'rtl'; onBlur?: () => void
}) {
  return (
    <label className="bf-field">
      {label && <span className="bf-label">{label}</span>}
      <input
        className="input bf-input"
        value={value ?? ''}
        onChange={e => onChange(e.target.value)}
        onBlur={onBlur}
        placeholder={placeholder}
        dir={dir}
      />
      {hint && <span className="bf-hint">{hint}</span>}
    </label>
  )
}

export function TArea({
  label, value, onChange, placeholder, rows = 3, hint, dir,
}: {
  label?: string; value: string; onChange: (v: string) => void; placeholder?: string; rows?: number; hint?: string; dir?: 'ltr' | 'rtl'
}) {
  return (
    <label className="bf-field">
      {label && <span className="bf-label">{label}</span>}
      <textarea
        className="input bf-input bf-textarea"
        rows={rows}
        value={value ?? ''}
        onChange={e => onChange(e.target.value)}
        placeholder={placeholder}
        dir={dir}
      />
      {hint && <span className="bf-hint">{hint}</span>}
    </label>
  )
}

export function TNum({
  label, value, onChange, min = 0, max = 100, step = 1, unit = 'px', hint,
}: {
  label?: string; value: number; onChange: (v: number) => void; min?: number; max?: number; step?: number; unit?: string; hint?: string
}) {
  const v = Number.isFinite(Number(value)) ? Number(value) : 0
  return (
    <div className="bf-field">
      {label && (
        <div className="bf-row">
          <span className="bf-label">{label}</span>
          <span className="bf-numwrap">
            <input
              className="bf-num"
              type="number"
              value={v}
              min={min}
              max={max}
              step={step}
              onChange={e => {
                const n = Number(e.target.value)
                onChange(Number.isFinite(n) ? n : 0)
              }}
            />
            {unit && <span className="bf-unit">{unit}</span>}
          </span>
        </div>
      )}
      <input
        className="bf-range"
        type="range"
        min={min}
        max={max}
        step={step}
        value={Math.max(min, Math.min(max, v))}
        onChange={e => onChange(Number(e.target.value))}
      />
      {hint && <span className="bf-hint">{hint}</span>}
    </div>
  )
}

export function TColor({
  label, value, onChange, allowEmpty = true, hint,
}: {
  label?: string; value: string; onChange: (v: string) => void; allowEmpty?: boolean; hint?: string
}) {
  const val = value || ''
  return (
    <div className="bf-field">
      {label && <span className="bf-label">{label}</span>}
      <div className="bf-color-row">
        <input
          type="color"
          className="bf-color-pick"
          value={hexOr(val, '#22c55e')}
          onChange={e => onChange(e.target.value)}
          aria-label={label || 'رنگ'}
        />
        <input
          className="input bf-input"
          value={val}
          onChange={e => onChange(e.target.value)}
          placeholder="خودکار / #rrggbb / rgba(...)"
          dir="ltr"
        />
        {allowEmpty && val && (
          <button type="button" className="bf-clear" title="پاک کردن (استفاده از پیش‌فرض)" onClick={() => onChange('')}>✕</button>
        )}
      </div>
      {hint && <span className="bf-hint">{hint}</span>}
    </div>
  )
}

export function TToggle({
  label, value, onChange, hint,
}: {
  label: string; value: boolean; onChange: (v: boolean) => void; hint?: string
}) {
  return (
    <div className="bf-field bf-toggle-field">
      <button
        type="button"
        role="switch"
        aria-checked={!!value}
        className={`bf-switch ${value ? 'on' : ''}`}
        onClick={() => onChange(!value)}
      >
        <span className="bf-switch-dot" />
      </button>
      <div style={{ minWidth: 0 }}>
        <div className="bf-label" style={{ margin: 0 }}>{label}</div>
        {hint && <div className="bf-hint" style={{ marginTop: 2 }}>{hint}</div>}
      </div>
    </div>
  )
}

export function TSelect({
  label, value, onChange, options, hint,
}: {
  label?: string; value: string; onChange: (v: string) => void; options: { value: string; label: string }[]; hint?: string
}) {
  return (
    <label className="bf-field">
      {label && <span className="bf-label">{label}</span>}
      <select className="input bf-input bf-select" value={value ?? ''} onChange={e => onChange(e.target.value)}>
        {options.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
      </select>
      {hint && <span className="bf-hint">{hint}</span>}
    </label>
  )
}

export function TSegmented({
  label, value, onChange, options,
}: {
  label?: string; value: string; onChange: (v: string) => void; options: { value: string; label: string }[]
}) {
  return (
    <div className="bf-field">
      {label && <span className="bf-label">{label}</span>}
      <div className="bf-seg">
        {options.map(o => (
          <button
            type="button"
            key={o.value}
            className={value === o.value ? 'on' : ''}
            onClick={() => onChange(o.value)}
          >
            {o.label}
          </button>
        ))}
      </div>
    </div>
  )
}

export function TImage({
  label, value, onChange, onPick, hint,
}: {
  label?: string; value: string; onChange: (v: string) => void; onPick?: PickImage; hint?: string
}) {
  const val = value || ''
  return (
    <div className="bf-field">
      {label && <span className="bf-label">{label}</span>}
      <div className="bf-img-box">
        {val
          ? <img src={val} alt="" loading="lazy" onError={e => { (e.currentTarget as HTMLImageElement).style.opacity = '.25' }} />
          : <span className="bf-img-ph">بدون تصویر</span>}
      </div>
      <div className="bf-img-actions">
        <input
          className="input bf-input"
          value={val}
          onChange={e => onChange(e.target.value)}
          placeholder="آدرس تصویر https://..."
          dir="ltr"
        />
        {onPick && (
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => onPick(url => onChange(url))}>
            📚 کتابخانه
          </button>
        )}
        {val && (
          <button type="button" className="btn btn-ghost btn-sm" style={{ color: '#ff6b7a' }} onClick={() => onChange('')} title="حذف تصویر">
            ✕
          </button>
        )}
      </div>
      {hint && <span className="bf-hint">{hint}</span>}
    </div>
  )
}

function TList({
  def, value, onChange, onPick,
}: {
  def: Extract<FieldDef, { type: 'list' }>
  value: any[]
  onChange: (v: any[]) => void
  onPick?: PickImage
}) {
  const items = Array.isArray(value) ? value : []
  const atMax = typeof def.max === 'number' && items.length >= def.max
  const update = (i: number, patch: Record<string, any>) => {
    const next = items.slice()
    next[i] = { ...next[i], ...patch }
    onChange(next)
  }
  const move = (i: number, dir: -1 | 1) => {
    const j = i + dir
    if (j < 0 || j >= items.length) return
    const next = items.slice()
    const tmp = next[i]; next[i] = next[j]; next[j] = tmp
    onChange(next)
  }
  const add = () => {
    if (atMax) return
    const item = JSON.parse(JSON.stringify(def.defaultItem || {}))
    if (Object.prototype.hasOwnProperty.call(item, 'id') && !item.id) item.id = uid()
    onChange([...items, item])
  }
  const dup = (i: number) => {
    if (atMax) return
    const copy = JSON.parse(JSON.stringify(items[i] || {}))
    if (Object.prototype.hasOwnProperty.call(copy, 'id')) copy.id = uid()
    const next = items.slice()
    next.splice(i + 1, 0, copy)
    onChange(next)
  }
  const remove = (i: number) => onChange(items.filter((_, j) => j !== i))

  return (
    <div className="bf-list">
      <div className="bf-list-head">
        <span className="bf-label" style={{ margin: 0 }}>{def.label}</span>
        <button type="button" className="btn btn-ghost btn-sm" disabled={atMax} onClick={add}>
          {def.addLabel || '+ افزودن'}
        </button>
      </div>
      {def.hint && <span className="bf-hint">{def.hint}</span>}
      {items.length === 0 && <div className="bf-list-empty">موردی ثبت نشده است.</div>}
      {items.map((it, i) => (
        <div key={i} className="bf-item">
          <div className="bf-item-head">
            <span className="bf-item-title">{def.itemLabel || 'آیتم'} {i + 1}</span>
            <div className="bf-item-btns">
              <button type="button" title="بالا" disabled={i === 0} onClick={() => move(i, -1)}>↑</button>
              <button type="button" title="پایین" disabled={i === items.length - 1} onClick={() => move(i, 1)}>↓</button>
              <button type="button" title="کپی" disabled={atMax} onClick={() => dup(i)}>⧉</button>
              <button type="button" title="حذف" className="danger" onClick={() => remove(i)}>🗑</button>
            </div>
          </div>
          <div className="bf-item-body">
            {def.fields.map(f => (
              <FieldControl
                key={f.key}
                def={f}
                value={it?.[f.key]}
                onChange={v => update(i, { [f.key]: v })}
                onPick={onPick}
              />
            ))}
          </div>
        </div>
      ))}
    </div>
  )
}

export function FieldControl({
  def, value, onChange, onPick,
}: {
  def: FieldDef
  value: any
  onChange: (v: any) => void
  onPick?: PickImage
}) {
  switch (def.type) {
    case 'text':
      return <TText label={def.label} value={String(value ?? '')} onChange={onChange} placeholder={def.placeholder} hint={def.hint} />
    case 'textarea':
      return <TArea label={def.label} value={String(value ?? '')} onChange={onChange} placeholder={def.placeholder} hint={def.hint} rows={def.rows || 3} />
    case 'link':
      return <TText label={def.label} value={String(value ?? '')} onChange={onChange} placeholder={def.placeholder || '/betting یا https://...'} hint={def.hint} dir="ltr" />
    case 'color':
      return <TColor label={def.label} value={String(value ?? '')} onChange={onChange} hint={def.hint} />
    case 'image':
      return <TImage label={def.label} value={String(value ?? '')} onChange={onChange} onPick={onPick} hint={def.hint} />
    case 'toggle':
      return <TToggle label={def.label} value={!!value} onChange={onChange} hint={def.hint} />
    case 'select':
      return <TSelect label={def.label} value={String(value ?? '')} onChange={onChange} options={def.options || []} hint={def.hint} />
    case 'range':
      return <TNum label={def.label} value={Number(value) || 0} onChange={onChange} min={def.min} max={def.max} step={def.step} hint={def.hint} unit="" />
    case 'font':
      return <TSelect label={def.label} value={String(value ?? '')} onChange={onChange} options={FONT_OPTIONS} hint={def.hint} />
    case 'list':
      return <TList def={def} value={value} onChange={onChange} onPick={onPick} />
    default:
      return null
  }
}

export function BtnGroup({ children }: { children: ReactNode }) {
  return <div className="bf-btns">{children}</div>
}
