import { Component, type ReactNode } from 'react'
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

/** مودال مشترک — با Portal روی body رندر می‌شود تا داخل آکاردئون/کارت‌ها گیر نکند */
export function Modal({ open, onClose, title, children, wide }:{ open:boolean; onClose:()=>void; title:string; children:ReactNode; wide?:boolean }){
  if(!open) return null
  return createPortal(
    <div style={{position:'fixed',inset:0,zIndex:200,display:'grid',placeItems:'center',padding:14,overflowY:'auto',background:'rgba(3,6,18,.62)',backdropFilter:'blur(4px)'}} onClick={onClose}>
      <div className="card" style={{width:wide?680:430,maxWidth:'100%',maxHeight:'calc(100dvh - 28px)',padding:16,margin:'auto',display:'flex',flexDirection:'column',overflow:'hidden'}} onClick={e=>e.stopPropagation()}>
        <div style={{display:'flex',justifyContent:'space-between',alignItems:'center',marginBottom:12,flexShrink:0}}>
          <h3 style={{fontWeight:900,fontSize:15}}>{title}</h3>
          <button className="btn btn-ghost btn-sm" onClick={onClose}>✕</button>
        </div>
        <div style={{overflowY:'auto',minHeight:0,paddingInlineEnd:2}}>{children}</div>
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
    <div style={{display:'grid',gap:10,marginTop:14}} aria-busy="true">
      {Array.from({length:rows}).map((_,i)=>(
        <div key={i} className="skeleton" style={{height:i===0?86:56}}/>
      ))}
    </div>
  )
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
