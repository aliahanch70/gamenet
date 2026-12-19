import { Component, useEffect, useRef, type ReactNode } from 'react'
import { createPortal } from 'react-dom'

/** کارت آمار داشبورد */
export function Stat({ label, value, sub, color, bg, border }:{ label:string; value:string; sub?:string; color?:string; bg?:string; border?:string }){
  return (
    <div className="card" style={{padding:'12px 14px',background:bg,border:border}}>
      <div style={{fontSize:11,color:'var(--muted)'}}>{label}</div>
      <div style={{fontWeight:900,fontSize:'clamp(15px,4vw,19px)',marginTop:4,color:color||'var(--text)'}}>{value}</div>
      {sub && <div style={{fontSize:10,color:'var(--muted)',marginTop:2}}>{sub}</div>}
    </div>
  )
}

/** مودال مشترک — با Portal روی body رندر می‌شود تا داخل کارت‌ها گیر نکند؛ روی موبایل شیت پایینی */
export function Modal({ open, onClose, title, children, wide }:{ open:boolean; onClose:()=>void; title:string; children:ReactNode; wide?:boolean }){
  const closeRef = useRef(onClose)
  closeRef.current = onClose
  // قفل اسکرول پس‌زمینه + بستن با Esc (روی موبایل هنگام باز بودن شیت پایینی)
  useEffect(() => {
    if (!open) return
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') closeRef.current() }
    window.addEventListener('keydown', onKey)
    return () => {
      document.body.style.overflow = prev
      window.removeEventListener('keydown', onKey)
    }
  }, [open])
  if(!open) return null
  return createPortal(
    <div
      className="cafe-modal-overlay"
      onMouseDown={e => { if (e.target === e.currentTarget) onClose() }}
    >
      <div
        className={'cafe-modal-card' + (wide ? ' wide' : '')}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        onClick={e => e.stopPropagation()}
      >
        <div className="cafe-modal-head">
          <h3 className="cafe-modal-title">{title}</h3>
          <button type="button" className="cafe-modal-close" onClick={onClose} aria-label="بستن">✕</button>
        </div>
        <div className="cafe-modal-body">{children}</div>
      </div>
    </div>,
    document.body,
  )
}

/** فیلد فرم */
export function Field({ label, children }:{ label:string; children:ReactNode }){
  return (
    <label style={{display:'block',marginBottom:10}}>
      <div style={{fontSize:11,color:'var(--muted)',marginBottom:4}}>{label}</div>
      {children}
    </label>
  )
}

/** پیام موفقیت/خطا */
export function Msg({ text, tone }:{ text:string; tone?:'ok'|'err' }){
  const ok = tone !== 'err'
  return (
    <div style={{marginTop:10,padding:'10px 12px',borderRadius:12,fontSize:13,background: ok?'rgba(34,197,94,.12)':'rgba(255,60,90,.12)',border:`1px solid ${ok?'rgba(34,197,94,.3)':'rgba(255,60,90,.3)'}`}}>
      {text}
    </div>
  )
}

/** حالت خالی */
export function Empty({ text }:{ text:string }){
  return <div className="card" style={{padding:'18px 14px',textAlign:'center',color:'var(--muted)',fontSize:13}}>{text}</div>
}

/** دیالوگ تأیید */
export function Confirm({ open, title, text, confirmLabel, danger, busy, onCancel, onConfirm }:{
  open:boolean; title:string; text:ReactNode; confirmLabel?:string; danger?:boolean; busy?:boolean;
  onCancel:()=>void; onConfirm:()=>void
}){
  if(!open) return null
  return (
    <Modal open onClose={onCancel} title={title}>
      <div style={{fontSize:13,color:'var(--muted)',lineHeight:1.8}}>{text}</div>
      <div style={{display:'flex',gap:8,marginTop:14}}>
        <button className={danger?'btn btn-sm':'btn btn-primary btn-sm'} style={danger?{flex:1,color:'#ff6b7a',borderColor:'rgba(255,90,110,.4)'}:{flex:1}} disabled={busy} onClick={onConfirm}>
          {busy?'…':(confirmLabel||'تأیید')}
        </button>
        <button className="btn btn-ghost btn-sm" style={{flex:1}} onClick={onCancel}>انصراف</button>
      </div>
    </Modal>
  )
}

/** اسکلت بارگذاری */
export function Loading({ rows=3 }:{ rows?:number }){
  return (
    <div style={{display:'grid',gap:10,marginTop:4}} aria-busy="true">
      {Array.from({length:rows}).map((_,i)=>(
        <div key={i} className="skeleton" style={{height:i===0?86:56}}/>
      ))}
    </div>
  )
}

/**
 * با برگشتن به یک تب (که قبلاً باز شده)، داده‌های همان بخش تازه‌سازی می‌شود.
 * رویداد: window.dispatchEvent(new CustomEvent('cafe:refresh', { detail: { topic } }))
 */
export function useCafeRefresh(topic: string, fn: () => void){
  const ref = useRef(fn)
  ref.current = fn
  useEffect(() => {
    const handler = (e: Event) => {
      const t = (e as CustomEvent<{ topic?: string }>).detail?.topic
      if (!t || t === topic) ref.current()
    }
    window.addEventListener('cafe:refresh', handler)
    return () => window.removeEventListener('cafe:refresh', handler)
  }, [topic])
}

/** مرز خطا — کرش یک بخش به‌جای سفید شدن کل صفحه، پیام خطا نشان می‌دهد */
export class ErrorBoundary extends Component<{ children: ReactNode }, { err: string | null }>{
  state = { err: null as string | null }
  static getDerivedStateFromError(e: any){ return { err: String(e?.message || e) } }
  componentDidCatch(e: any){ console.error('[cafe error boundary]', e) }
  render(){
    if (this.state.err) return (
      <div>
        <Msg text={'خطا در نمایش این بخش: ' + this.state.err} tone="err" />
        <button className="btn btn-ghost btn-sm" style={{ marginTop: 8 }} onClick={() => location.reload()}>بارگذاری مجدد صفحه</button>
      </div>
    )
    return this.props.children
  }
}
