import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { supabase } from '../lib/supabase'
import { useAuth } from '../contexts/AuthContext'
import { fa, faDT, isoDate, todayLocal, type CafeProduct, type CafeSale } from '../lib/cafe'
import './inventory-control.css'

/* ── انواع ─────────────────────────────────────────────────────────── */
type Product = CafeProduct & { unit?: string }
type Session = {
  id: string; session_no: number; check_date: string
  started_at: string; ended_at: string | null
  status: 'active' | 'completed' | 'archived'
  note: string | null
  snapshot: { id: string; name: string; category: string; stock: number; unit: string; low_stock: number }[] | null
  final_snapshot: { id: string; name: string; stock: number; unit: string }[] | null
  final_note: string | null
  final_confirmed_at: string | null
  total_products: number | null; verified_count: number | null
  discrepancy_count: number | null; pending_count: number | null
  started_by: string | null
  profiles?: { username: string | null } | null
}
type Check = {
  id: string; session_id: string; check_date: string; product_id: string; product_name: string
  expected_qty: number; actual_qty: number; discrepancy_id: string | null
  valid: boolean; invalidated_at: string | null; invalidation_reason: string | null
  admin_id: string | null; created_at: string; updated_at: string
  profiles?: { username: string | null } | null
}
type Disc = {
  id: string; session_id: string | null; check_date: string; product_id: string; product_name: string
  expected_qty: number; actual_qty: number; difference: number; reason: string
  status: 'pending' | 'investigating' | 'resolved'
  reported_by: string | null; reported_at: string
  resolved_by: string | null; resolved_at: string | null
  resolution_note: string | null; adjustment_id: string | null
  profiles?: { username: string | null } | null
}
type Adjust = {
  id: string; discrepancy_id: string | null; product_name: string
  previous_qty: number; new_qty: number; difference: number; reason: string
  admin_id: string | null; created_at: string
  profiles?: { username: string | null } | null
}
type Reset = {
  id: string; check_id: string; session_id: string; product_id: string; product_name: string
  previous_qty: number; new_qty: number; reason: string; source: string | null
  reset_at: string; admin_id: string | null
}
type PayMode = 'cash' | 'card' | 'credit'
type Toast = { t: string; tone: 'ok' | 'bad' | 'info' }

const STATUS_LABEL: Record<Disc['status'], string> = {
  pending: 'در انتظار بررسی', investigating: 'در حال بررسی', resolved: 'حل شده',
}
const PAY_LABEL: Record<PayMode, string> = { cash: 'نقد', card: 'کارت', credit: 'اعتباری' }
const newKey = () => {
  try { return typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random()}` }
  catch { return `${Date.now()}-${Math.random()}` }
}
const hhmm = (iso?: string | null) => iso ? new Date(iso).toLocaleTimeString('fa-IR', { hour: '2-digit', minute: '2-digit' }) : '—'

function MiniModal({ title, children, onClose, foot }: {
  title: string; children: React.ReactNode; onClose: () => void; foot?: React.ReactNode
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', onKey)
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => { window.removeEventListener('keydown', onKey); document.body.style.overflow = prev }
  }, [onClose])
  return createPortal(
    <div className="ict-overlay" onMouseDown={e => { if (e.target === e.currentTarget) onClose() }}>
      <div className="ict-modal" dir="rtl" role="dialog" aria-modal="true" aria-label={title}>
        <div className="ict-modal-head"><b>{title}</b><button className="ict-btn sm" onClick={onClose}>✕</button></div>
        <div className="ict-modal-body">{children}</div>
        {foot && <div className="ict-modal-foot">{foot}</div>}
      </div>
    </div>, document.body)
}

export default function AdminInventoryControl() {
  const { isAdmin, loading: authLoading } = useAuth() as any
  const [now, setNow] = useState(() => new Date())
  const checkDate = isoDate(todayLocal())

  const [products, setProducts] = useState<Product[]>([])
  const [sessions, setSessions] = useState<Session[]>([])
  const [checks, setChecks] = useState<Check[]>([])
  const [discs, setDiscs] = useState<Disc[]>([])
  const [adjusts, setAdjusts] = useState<Adjust[]>([])
  const [resets, setResets] = useState<Reset[]>([])
  const [sales, setSales] = useState<CafeSale[]>([])
  const [loadErr, setLoadErr] = useState('')
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)

  const [q, setQ] = useState('')
  const [tab, setTab] = useState<'stock' | 'activity'>('stock')
  const [actTab, setActTab] = useState<'disc' | 'checks' | 'adjust' | 'sales' | 'sessions' | 'resets'>('disc')
  const [verifyFor, setVerifyFor] = useState<string | null>(null)
  const [verifyQty, setVerifyQty] = useState('')
  const [verifyReason, setVerifyReason] = useState('')
  const [discFor, setDiscFor] = useState<Product | null>(null)
  const [discQty, setDiscQty] = useState('')
  const [discReason, setDiscReason] = useState('')
  const [adjustFor, setAdjustFor] = useState<Disc | null>(null)
  const [adjustQty, setAdjustQty] = useState('')
  const [adjustReason, setAdjustReason] = useState('')
  const [finalOpen, setFinalOpen] = useState(false)
  const [finalNote, setFinalNote] = useState('')
  const [startOpen, setStartOpen] = useState(false)
  const [startNote, setStartNote] = useState('')
  const [cmpA, setCmpA] = useState('')
  const [cmpB, setCmpB] = useState('')
  const [viewSess, setViewSess] = useState<Session | null>(null)
  const [viewChecks, setViewChecks] = useState<Check[]>([])
  const [viewDiscs, setViewDiscs] = useState<Disc[]>([])

  const [saleProd, setSaleProd] = useState('')
  const [saleQty, setSaleQty] = useState('1')
  const [saleMode, setSaleMode] = useState<PayMode>('cash')
  const [salePerson, setSalePerson] = useState('')
  const submitted = useRef<Set<string>>(new Set())
  const [toast, setToast] = useState<Toast | null>(null)
  const toastTimer = useRef<number | undefined>(undefined)

  const notify = (t: string, tone: Toast['tone'] = 'info') => {
    setToast({ t, tone }); window.clearTimeout(toastTimer.current)
    toastTimer.current = window.setTimeout(() => setToast(null), 3200)
  }
  useEffect(() => () => window.clearTimeout(toastTimer.current), [])
  useEffect(() => {
    const id = window.setInterval(() => setNow(new Date()), 1000)
    return () => window.clearInterval(id)
  }, [])

  const load = async () => {
    setLoading(true)
    // دورها را ابتدا میگیریم تا تأییدها مربوط به دور جاری خوانده شوند
    const se = await supabase.from('ict_sessions')
      .select('*, profiles!ict_sessions_started_by_fkey(username)')
      .order('session_no', { ascending: false }).limit(60)
    if (se.error) { setLoadErr(se.error.message); setLoading(false); return }
    const ss = (se.data as Session[]) || []
    setSessions(ss)
    const current = ss.find(s => s.status === 'active') || null
    setSession(current)
    const sid = current?.id

    let qc = supabase.from('ict_checks').select('*, profiles!ict_checks_admin_id_fkey(username)')
      .order('updated_at', { ascending: false }).limit(300)
    if (sid) qc = qc.eq('session_id', sid)

    const [p, c, d, a, r, sl] = await Promise.all([
      supabase.from('cafe_products').select('*').order('is_active', { ascending: false }).order('name'),
      qc,
      supabase.from('ict_discrepancies').select('*, profiles!ict_discrepancies_reported_by_fkey(username)')
        .order('reported_at', { ascending: false }).limit(150),
      supabase.from('ict_adjustments').select('*, profiles(username)')
        .order('created_at', { ascending: false }).limit(80),
      supabase.from('ict_resets').select('*').order('reset_at', { ascending: false }).limit(80),
      supabase.from('cafe_sales')
        .select('id,total,subtotal,discount,cash_amount,card_amount,credit_amount,method,person_name,status,created_by,created_at,profiles!cafe_sales_created_by_fkey(username),cafe_sale_items(product_name,qty)')
        .order('created_at', { ascending: false }).limit(10),
    ])
    const err = p.error || c.error || d.error || a.error || r.error || sl.error
    if (err) setLoadErr(err.message)
    else {
      setLoadErr('')
      setProducts((p.data as Product[]) || [])
      setChecks((c.data as Check[]) || [])
      setDiscs((d.data as Disc[]) || [])
      setAdjusts((a.data as Adjust[]) || [])
      setResets((r.data as Reset[]) || [])
      const rows = ((sl.data as any[]) || []).map(x => ({ ...x, profiles: x.profiles ?? x.cafe_sales_created_by_fkey ?? null })) as CafeSale[]
      setSales(rows)
      if (!cmpA && ss.length) setCmpA(ss[Math.min(1, ss.length - 1)].id)
      if (!cmpB && ss.length) setCmpB(ss[0].id)
    }
    setLoading(false)
  }
  useEffect(() => { load() }, [])

  const refreshCafe = (topic: string) =>
    window.dispatchEvent(new CustomEvent('cafe:refresh', { detail: { topic } }))

  const [session, setSession] = useState<Session | null>(null)
  const active = useMemo(() => products.filter(p => p.is_active), [products])
  const checkMap = useMemo(() => new Map(checks.filter(c => c.valid).map(c => [c.product_id, c])), [checks])
  const activeIds = useMemo(() => new Set(active.map(p => p.id)), [active])
  const verifiedCount = checks.filter(c => c.valid && activeIds.has(c.product_id)).length
  const lowCount = active.filter(p => p.stock > 0 && p.stock <= p.low_stock).length
  const outCount = active.filter(p => p.stock <= 0).length
  const openDisc = discs.filter(d => d.status !== 'resolved')
  const todaySales = sales.filter(s => new Date(s.created_at).toDateString() === now.toDateString() && s.status !== 'cancelled')
  const filtered = useMemo(() => products.filter(p => !q || p.name.includes(q) || (p.category || '').includes(q)), [products, q])
  const allVerified = !!session && active.length > 0 && active.every(p => checkMap.has(p.id))
  const sessionNo = (id: string | null) => sessions.find(s => s.id === id)?.session_no ?? null

  const openSession = async (s: Session) => {
    setViewSess(s); setViewChecks([]); setViewDiscs([])
    const [c, d] = await Promise.all([
      supabase.from('ict_checks').select('*, profiles!ict_checks_admin_id_fkey(username)').eq('session_id', s.id).order('updated_at', { ascending: false }),
      supabase.from('ict_discrepancies').select('*, profiles!ict_discrepancies_reported_by_fkey(username)').eq('session_id', s.id).order('reported_at', { ascending: false }),
    ])
    if (!c.error) setViewChecks((c.data as Check[]) || [])
    if (!d.error) setViewDiscs((d.data as Disc[]) || [])
  }

  const startSession = async () => {
    if (busy) return
    setBusy(true)
    const { error } = await supabase.rpc('ict_start_session', { p_note: startNote.trim() || null })
    setBusy(false)
    if (error) { notify(error.message, 'bad'); return }
    setStartOpen(false); setStartNote('')
    notify('دور بررسی جدید شروع شد', 'ok')
    await load()
  }

  const startVerify = (p: Product) => {
    const c = checkMap.get(p.id)
    setVerifyFor(p.id)
    setVerifyQty(String(c ? c.actual_qty : p.stock))
    setVerifyReason(c?.discrepancy_id ? (discs.find(d => d.id === c.discrepancy_id)?.reason || '') : '')
  }

  const doVerify = async (p: Product) => {
    if (busy || !session) return
    const actual = Number(verifyQty)
    if (!Number.isInteger(actual) || actual < 0) { notify('مقدار موجودی نامعتبر است', 'bad'); return }
    if (actual !== p.stock && !verifyReason.trim()) { notify('برای مغایرت باید دلیل وارد کنید', 'bad'); return }
    setBusy(true)
    const { error } = await supabase.rpc('ict_verify_product', {
      p_product_id: p.id, p_actual_qty: actual,
      p_reason: actual !== p.stock ? verifyReason.trim() : null,
      p_check_date: checkDate, p_session_id: session.id,
    })
    setBusy(false)
    if (error) { notify(error.message, 'bad'); return }
    setVerifyFor(null); setVerifyReason('')
    notify(actual === p.stock ? `موجودی «${p.name}» تأیید شد` : `مغایرت «${p.name}» ثبت شد`, 'ok')
    await load()
  }

  const doDisc = async () => {
    if (!discFor || busy || !session) return
    const actual = Number(discQty)
    if (!Number.isInteger(actual) || actual < 0) { notify('مقدار واقعی نامعتبر است', 'bad'); return }
    if (!discReason.trim()) { notify('دلیل مغایرت الزامی است', 'bad'); return }
    setBusy(true)
    const { error } = await supabase.rpc('ict_report_discrepancy', {
      p_product_id: discFor.id, p_actual_qty: actual, p_reason: discReason.trim(),
      p_check_date: checkDate, p_session_id: session.id,
    })
    setBusy(false)
    if (error) { notify(error.message, 'bad'); return }
    setDiscFor(null); setDiscReason('')
    notify('مغایرت ثبت و در تاریخچه ذخیره شد', 'ok')
    await load()
  }

  const doStatus = async (d: Disc, status: Disc['status']) => {
    if (busy) return
    setBusy(true)
    const { error } = await supabase.rpc('ict_set_discrepancy_status', { p_id: d.id, p_status: status, p_note: null })
    setBusy(false)
    if (error) { notify(error.message, 'bad'); return }
    notify(`وضعیت به «${STATUS_LABEL[status]}» تغییر یافت`, 'ok')
    await load()
  }

  const doAdjust = async () => {
    if (!adjustFor || busy) return
    const qty = Number(adjustQty)
    if (!Number.isInteger(qty) || qty < 0) { notify('موجودی جدید نامعتبر است', 'bad'); return }
    if (!adjustReason.trim()) { notify('تعدیل موجودی بدون دلیل مجاز نیست', 'bad'); return }
    setBusy(true)
    const { error } = await supabase.rpc('ict_adjust_stock', {
      p_discrepancy_id: adjustFor.id, p_new_qty: qty, p_reason: adjustReason.trim(),
    })
    setBusy(false)
    if (error) { notify(error.message, 'bad'); return }
    setAdjustFor(null)
    notify('موجودی تعدیل و با دلیل و ادمین ثبت شد', 'ok')
    await load(); refreshCafe('stock')
  }

  const doFinal = async () => {
    if (busy || !session) return
    setBusy(true)
    const { error } = await supabase.rpc('ict_finalize_session', { p_session_id: session.id, p_note: finalNote.trim() || null })
    setBusy(false)
    if (error) { notify(error.message, 'bad'); return }
    setFinalOpen(false)
    notify('تأیید نهایی دور جاری ثبت شد', 'ok')
    await load()
  }

  const doSale = async () => {
    if (busy) return
    const p = products.find(x => x.id === saleProd)
    if (!p) { notify('محصولی انتخاب نشده است', 'bad'); return }
    const qty = Number(saleQty)
    if (!Number.isInteger(qty) || qty < 1) { notify('تعداد نامعتبر است', 'bad'); return }
    if (qty > p.stock) { notify(`موجودی «${p.name}» کافی نیست`, 'bad'); return }
    if (saleMode === 'credit' && !salePerson.trim()) { notify('برای فروش اعتباری نام مشتری لازم است', 'bad'); return }
    const key = newKey()
    if (submitted.current.has(key)) return
    submitted.current.add(key)
    const total = qty * Number(p.sell_price || 0)
    setBusy(true)
    const { error } = await supabase.rpc('ict_record_sale', {
      p_items: [{ product_id: p.id, qty, unit_price: Number(p.sell_price || 0) }],
      p_payments: { cash: saleMode === 'cash' ? total : 0, card: saleMode === 'card' ? total : 0, credit: saleMode === 'credit' ? total : 0 },
      p_key: key, p_person_name: salePerson.trim() || null,
      p_note: 'ثبت از ترمینال کنترل موجودی', p_discount: 0,
    })
    setBusy(false)
    if (error) { submitted.current.delete(key); notify(error.message, 'bad'); return }
    setSaleQty('1'); setSalePerson('')
    notify(`فروش ${fa(qty)} عدد «${p.name}» ثبت شد`, 'ok')
    await load(); refreshCafe('pos')
  }

  const compare = useMemo(() => {
    const A = (sessions.find(s => s.id === cmpA)?.snapshot) || []
    const B = (sessions.find(s => s.id === cmpB)?.snapshot) || []
    const ids = Array.from(new Set([...A.map(x => x.id), ...B.map(x => x.id)]))
    return ids.map(id => {
      const a = A.find(x => x.id === id), b = B.find(x => x.id === id)
      return { id, name: a?.name || b?.name || '', a: a?.stock ?? null, b: b?.stock ?? null,
        diff: a && b ? b.stock - a.stock : null }
    }).sort((x, y) => x.name.localeCompare(y.name))
  }, [sessions, cmpA, cmpB])

  const timeText = new Intl.DateTimeFormat('fa-IR', { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false }).format(now)
  const dateText = new Intl.DateTimeFormat('fa-IR', { weekday: 'short', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now)

  if (!authLoading && !isAdmin) {
    return <div className="ict"><div className="ict-badbox">دسترسی به ترمینال کنترل موجودی فقط برای ادمین مجاز است.</div></div>
  }

  return (
    <div className="ict" dir="rtl">
      <header className="ict-top">
        <div className="ict-brand">
          <div className="ict-mark">IC</div>
          <div>
            <div className="ict-title">کنترل موجودی بوفه</div>
            <div className="ict-sub">Inventory Control Terminal · Admin only</div>
          </div>
        </div>
        <div className="ict-clock">
          <div className="ict-clock-box"><span>زمان سیستم</span><b className="ict-clock-time ict-num">{timeText}</b></div>
          <div className="ict-sep" />
          <div className="ict-clock-box"><span>تاریخ امروز</span><b>{dateText}</b></div>
          <div className="ict-sep" />
          <div className="ict-clock-box"><span>دور جاری</span><b className="ict-num">{session ? `دور ${fa(session.session_no)} · ${hhmm(session.started_at)}` : '—'}</b></div>
        </div>
      </header>

      {loadErr && (
        <div className="ict-badbox" style={{ marginBottom: 8 }}>
          خطای بارگذاری: {loadErr} — لازم است فایل­های <b>migration_inventory_control.sql</b> و <b>migration_inventory_control_sessions.sql</b> در Supabase اجرا شوند.
        </div>
      )}

      <div className="ict-kpis">
        <div className="ict-kpi blue"><span className="ict-kpi-label">کل کالاهای فعال</span><b className="ict-kpi-val ict-num">{fa(active.length)}</b><span className="ict-kpi-note">دفتر موجودی بوفه</span></div>
        <div className="ict-kpi warn"><span className="ict-kpi-label">موجودی کم</span><b className="ict-kpi-val ict-num">{fa(lowCount)}</b><span className="ict-kpi-note">≤ آستانه هشدار</span></div>
        <div className="ict-kpi bad"><span className="ict-kpi-label">اتمام موجودی</span><b className="ict-kpi-val ict-num">{fa(outCount)}</b><span className="ict-kpi-note">موجودی صفر</span></div>
        <div className={`ict-kpi ${allVerified ? 'good' : ''}`}><span className="ict-kpi-label">تأیید شده دور جاری</span><b className="ict-kpi-val ict-num">{fa(verifiedCount)}/{fa(active.length)}</b><span className="ict-kpi-note">{session ? `دور ${fa(session.session_no)}` : 'دوری شروع نشده'}</span></div>
        <div className={`ict-kpi ${openDisc.length ? 'bad' : 'good'}`}><span className="ict-kpi-label">مغایرت باز</span><b className="ict-kpi-val ict-num">{fa(openDisc.length)}</b><span className="ict-kpi-note">پیگیری و تعدیل</span></div>
        <div className="ict-kpi good"><span className="ict-kpi-label">دورهای ثبت شده</span><b className="ict-kpi-val ict-num">{fa(sessions.length)}</b><span className="ict-kpi-note">شامل {fa(resets.length)} باطل­شدن</span></div>
      </div>

      <div className="ict-bar">
        <div className="ict-search"><span>⌕</span><input value={q} onChange={e => setQ(e.target.value)} placeholder="جستجوی محصول یا دسته..." aria-label="جستجو" /></div>
        <div className="ict-tabs" role="tablist">
          <button className={`ict-tab ${tab === 'stock' ? 'on' : ''}`} onClick={() => setTab('stock')}>موجودی ({fa(filtered.length)})</button>
          <button className={`ict-tab ${tab === 'activity' ? 'on' : ''}`} onClick={() => setTab('activity')}>گزارش فعالیت</button>
        </div>
        <div className="ict-spacer" />
        <button className="ict-btn" disabled={busy} onClick={() => setStartOpen(true)}>＋ شروع دور جدید</button>
        <button className="ict-btn primary" disabled={busy || !allVerified} onClick={() => setFinalOpen(true)}
          title={!allVerified ? 'ابتدا تمام کالاها باید تک­تک تأیید شوند' : 'تأیید نهایی دور جاری'}>
          ✓ تأیید نهایی انبار
        </button>
      </div>

      {tab === 'stock' ? (
        <div className="ict-layout">
          <section className="ict-panel">
            <div className="ict-panel-head">
              <span className="ict-panel-title">بررسی فیزیکی موجودی</span>
              <span className="ict-panel-sub">{session ? `دور ${fa(session.session_no)} — ${session.check_date}` : 'برای شروع، «شروع دور جدید» بزنید'}</span>
              <div className="ict-spacer" />
              <span className="ict-status pending">تأیید نشده: {fa(active.length - verifiedCount)}</span>
            </div>
            <div className="ict-panel-body tight">
              {loading && !products.length ? <div className="ict-empty">در حال بارگذاری…</div> : filtered.length === 0 ? (
                <div className="ict-empty">کالایی یافت نشد.</div>
              ) : (
                <div className="ict-scroll">
                  <table className="ict-table">
                    <thead><tr><th>محصول</th><th>موجودی</th><th className="ict-col-unit">واحد</th><th>وضعیت موجودی</th><th>بررسی</th><th>عملیات</th></tr></thead>
                    <tbody>
                      {filtered.map(p => {
                        const c = checkMap.get(p.id)
                        const invalid = checks.some(x => x.product_id === p.id && !x.valid)
                        const state = p.stock <= 0 ? 'out' : p.stock <= p.low_stock ? 'low' : 'ok'
                        const diff = c ? c.actual_qty - c.expected_qty : 0
                        return [
                          <tr key={p.id} className={`${state === 'low' ? 'ict-row-low' : ''} ${state === 'out' ? 'ict-row-out' : ''} ${c ? 'ict-row-verified' : ''}`}>
                            <td><div className="ict-name">{p.name}</div><div className="ict-meta">{p.category || 'عمومی'} · حد هشدار {fa(p.low_stock || 0)}</div></td>
                            <td><span className={`ict-stock ${state === 'low' ? 'low' : ''} ${state === 'out' ? 'out' : ''} ict-num`}>{fa(p.stock || 0)}</span><span className="ict-unit">{p.unit || 'عدد'}</span></td>
                            <td className="ict-col-unit ict-cat">{p.unit || 'عدد'}</td>
                            <td><span className={`ict-status ${state}`}>{state === 'ok' ? 'موجود' : state === 'low' ? 'کم' : 'اتمام'}</span></td>
                            <td>
                              <button className={`ict-check ${c ? 'on' : ''}`} title={c ? `تأیید شده · ${faDT(c.updated_at)}` : 'تأیید موجودی فیزیکی'}
                                onClick={() => c ? setVerifyFor(null) : startVerify(p)}>{c ? '✓' : '○'}</button>
                              {invalid && !c && <div className="ict-meta" style={{ color: 'var(--ict-warn)' }}>تأیید قبلی باطل شد</div>}
                              {c && diff !== 0 && <div className="ict-meta" style={{ color: 'var(--ict-bad)' }}>مغایرت {fa(diff)}</div>}
                            </td>
                            <td><div className="ict-ops">
                              <button className="ict-btn sm" onClick={() => { setSaleProd(p.id); setSaleQty('1') }}>فروش</button>
                              <button className="ict-btn sm warn" onClick={() => { setDiscFor(p); setDiscQty(String(p.stock)); setDiscReason('') }}>مغایرت</button>
                            </div></td>
                          </tr>,
                          verifyFor === p.id ? (
                            <tr key={p.id + '-v'} className="ict-verify-row"><td colSpan={6}>
                              <div className="ict-verify-box">
                                <div className="ict-field"><label>موجودی واقعی</label><input className="ict-input ict-num" type="number" min={0} value={verifyQty} onChange={e => setVerifyQty(e.target.value)} /></div>
                                {Number(verifyQty) !== p.stock && (
                                  <div className="ict-field" style={{ flex: '2 1 180px', maxWidth: 'none' }}><label>دلیل مغایرت (الزامی)</label><input className="ict-input" value={verifyReason} onChange={e => setVerifyReason(e.target.value)} placeholder="مثال: شمارش مجدد، کالای آسیب­دیده..." /></div>
                                )}
                                <div className="ict-inline-note">سیستم: <b className="ict-num">{fa(p.stock)}</b> {p.unit || 'عدد'} — موجودی سیستم تغییر نخواهد کرد.</div>
                                <button className="ict-btn primary sm" disabled={busy} onClick={() => doVerify(p)}>ثبت تأیید</button>
                                <button className="ict-btn sm" onClick={() => setVerifyFor(null)}>لغو</button>
                              </div>
                            </td></tr>
                          ) : null,
                        ]
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </section>

          <aside className="ict-side">
            <section className="ict-panel">
              <div className="ict-panel-head"><span className="ict-panel-title">فروش سریع</span><span className="ict-panel-sub">کسر موجودی دقیقاً یک­بار + باطل­سازی تأیید کالا</span></div>
              <div className="ict-panel-body">
                <div className="ict-form">
                  <div className="ict-field"><label>محصول</label>
                    <select className="ict-select" value={saleProd} onChange={e => setSaleProd(e.target.value)}>
                      <option value="">— انتخاب کالا —</option>
                      {active.map(p => <option key={p.id} value={p.id}>{p.name} ({fa(p.stock)} {p.unit || 'عدد'})</option>)}
                    </select>
                  </div>
                  <div className="ict-row2">
                    <div className="ict-field"><label>تعداد</label><input className="ict-input ict-num" type="number" min={1} value={saleQty} onChange={e => setSaleQty(e.target.value)} /></div>
                    <div className="ict-field"><label>پرداخت</label><select className="ict-select" value={saleMode} onChange={e => setSaleMode(e.target.value as PayMode)}>
                      {(Object.keys(PAY_LABEL) as PayMode[]).map(m => <option key={m} value={m}>{PAY_LABEL[m]}</option>)}
                    </select></div>
                  </div>
                  <input className="ict-input" value={salePerson} onChange={e => setSalePerson(e.target.value)} placeholder="نام مشتری (اختیاری / اعتباری الزامی)" />
                  <div className="ict-preview">
                    <span className="ict-hint">قیمت واحد: <b className="ict-num">{fa(products.find(p => p.id === saleProd)?.sell_price || 0)}</b> تومان</span>
                    <b className="ict-num">{fa((Number(saleQty) || 0) * Number(products.find(p => p.id === saleProd)?.sell_price || 0))} ت</b>
                  </div>
                  <button className="ict-btn primary block" disabled={busy} onClick={doSale}>ثبت فروش</button>
                  <div className="ict-hint">هر درخواست با کلید منحصربه­فرد ثبت می­شود؛ کلیک تکراری فروش دوم ایجاد نمی­کند.</div>
                </div>
              </div>
            </section>
            <section className="ict-panel">
              <div className="ict-panel-head"><span className="ict-panel-title">آخرین فروش‌ها</span><span className="ict-panel-sub">بدون ترک داشبورد</span></div>
              <div className="ict-panel-body tight"><div className="ict-list">
                {sales.length === 0 && <div className="ict-empty">فروشی ثبت نشده است.</div>}
                {sales.map(s => (
                  <div className="ict-item" key={s.id}>
                    <div className="ict-item-top"><span className="ict-item-title">{s.person_name || s.cafe_people?.name || 'مشتری ناشناس'}</span><span className="ict-item-val pos ict-num">{fa(s.total)} ت</span></div>
                    <div className="ict-item-meta"><span>{faDT(s.created_at)}</span><span>{s.profiles?.username || '—'}</span>
                      <span>{(s.cafe_sale_items || []).map(i => `${i.product_name}×${fa(i.qty)}`).join('، ') || '—'}</span>
                      {s.status === 'cancelled' && <span className="ict-pill">لغوشده</span>}
                    </div>
                  </div>
                ))}
              </div></div>
            </section>
          </aside>
        </div>
      ) : (
        <section className="ict-panel">
          <div className="ict-panel-head">
            <span className="ict-panel-title">گزارش فعالیت و حسابرسی</span>
            <div className="ict-tabs">
              {([['disc', 'مغایرت‌ها'], ['checks', 'تأییدها'], ['adjust', 'تعدیلات'], ['sessions', 'دورها'], ['resets', 'باطل­شدهها'], ['sales', 'فروش‌ها']] as const).map(([k, l]) =>
                <button key={k} className={`ict-tab ${actTab === k ? 'on' : ''}`} onClick={() => setActTab(k)}>{l}</button>)}
            </div>
            <div className="ict-spacer" /><span className="ict-panel-sub">همه سوابق دائمی و غیرقابل حذف</span>
          </div>
          <div className="ict-panel-body tight">
            {actTab === 'disc' && <div className="ict-list" style={{ maxHeight: 'none' }}>
              {discs.length === 0 && <div className="ict-empty">مغایرتی ثبت نشده است.</div>}
              {discs.map(d => (
                <div className={`ict-disc ${d.status === 'resolved' ? 'resolved' : ''}`} key={d.id}>
                  <div className="ict-disc-top">
                    <span className="ict-item-title">{d.product_name}</span>
                    <span className="ict-diff ict-num">{fa(d.difference)}</span>
                    <span className={`ict-pill ${d.status}`}>{STATUS_LABEL[d.status]}</span>
                  </div>
                  <div className="ict-item-meta"><span>دور {fa(sessionNo(d.session_id) || 0)}</span><span>سیستم: <b className="ict-num">{fa(d.expected_qty)}</b></span>
                    <span>واقعی: <b className="ict-num">{fa(d.actual_qty)}</b></span><span>{faDT(d.reported_at)}</span><span>توسط: {d.profiles?.username || '—'}</span>
                    {d.resolved_at && <span>حل شد: {faDT(d.resolved_at)}</span>}</div>
                  <div className="ict-reason">دلیل: {d.reason}</div>
                  {d.resolution_note && d.status === 'resolved' && <div className="ict-hint">تعدیل/توضیح: {d.resolution_note}</div>}
                  <div className="ict-item-ops">
                    {d.status === 'pending' && <button className="ict-btn sm blue" disabled={busy} onClick={() => doStatus(d, 'investigating')}>شروع بررسی</button>}
                    {d.status !== 'resolved' && <>
                      <button className="ict-btn sm" disabled={busy} onClick={() => { setAdjustFor(d); setAdjustQty(String(d.actual_qty)); setAdjustReason('') }}>تعدیل موجودی</button>
                      <button className="ict-btn sm primary" disabled={busy} onClick={() => doStatus(d, 'resolved')}>حل شد (بدون تعدیل)</button>
                    </>}
                  </div>
                </div>
              ))}
            </div>}
            {actTab === 'checks' && <div className="ict-list" style={{ maxHeight: 'none' }}>
              {checks.length === 0 && <div className="ict-empty">تأییدی در دور جاری ثبت نشده است.</div>}
              {checks.map(c => (
                <div className="ict-item" key={c.id}>
                  <div className="ict-item-top"><span className="ict-item-title">{c.valid ? '✓' : '✕'} {c.product_name}</span><span className="ict-item-val ict-num">{fa(c.actual_qty)} / {fa(c.expected_qty)}</span></div>
                  <div className="ict-item-meta"><span>دور {fa(sessionNo(c.session_id) || 0)}</span><span>{faDT(c.updated_at)}</span><span>تأییدکننده: {c.profiles?.username || '—'}</span>
                    {!c.valid && <span className="ict-pill pending">باطل شده: {c.invalidation_reason}</span>}
                    {c.discrepancy_id && <span className="ict-pill pending">دارای مغایرت</span>}
                  </div>
                </div>
              ))}
            </div>}
            {actTab === 'adjust' && <div className="ict-list" style={{ maxHeight: 'none' }}>
              {adjusts.length === 0 && <div className="ict-empty">تعدیلی ثبت نشده است.</div>}
              {adjusts.map(a => (
                <div className="ict-item" key={a.id}>
                  <div className="ict-item-top"><span className="ict-item-title">{a.product_name}</span><span className="ict-item-val ict-num">{fa(a.previous_qty)} → {fa(a.new_qty)}</span></div>
                  <div className="ict-item-meta"><span>{faDT(a.created_at)}</span><span>توسط: {a.profiles?.username || '—'}</span><span>تفاوت: {fa(a.difference)}</span></div>
                  <div className="ict-reason">دلیل: {a.reason}</div>
                </div>
              ))}
            </div>}
            {actTab === 'sessions' && <div className="ict-panel-body">
              <div className="ict-bar">
                <div className="ict-field" style={{ flex: '1 1 180px' }}><label>مقایسه دور A</label><select className="ict-select" value={cmpA} onChange={e => setCmpA(e.target.value)}>
                  {sessions.map(s => <option key={s.id} value={s.id}>دور {fa(s.session_no)} — {s.check_date}</option>)}
                </select></div>
                <div className="ict-field" style={{ flex: '1 1 180px' }}><label>مقایسه دور B</label><select className="ict-select" value={cmpB} onChange={e => setCmpB(e.target.value)}>
                  {sessions.map(s => <option key={s.id} value={s.id}>دور {fa(s.session_no)} — {s.check_date}</option>)}
                </select></div>
              </div>
              <div className="ict-scroll" style={{ maxHeight: 250 }}>
                <table className="ict-table"><thead><tr><th>دور</th><th>تاریخ</th><th>شروع</th><th>پایان</th><th>ادمین</th><th>وضعیت</th><th>تأیید</th><th>مغایرت</th><th>سوابق</th></tr></thead>
                  <tbody>{sessions.map(s => (
                    <tr key={s.id}>
                      <td><b className="ict-num">{fa(s.session_no)}</b></td><td className="ict-num">{s.check_date}</td>
                      <td className="ict-num">{hhmm(s.started_at)}</td><td className="ict-num">{hhmm(s.ended_at)}</td>
                      <td>{s.profiles?.username || '—'}</td>
                      <td><span className={`ict-pill ${s.status === 'active' ? 'investigating' : s.status === 'archived' ? 'pending' : 'resolved'}`}>{s.status === 'active' ? 'جاری' : s.status === 'archived' ? 'بایگانی (ناتمام)' : 'بسته شده'}</span></td>
                      <td className="ict-num">{fa(s.verified_count ?? 0)}</td><td className="ict-num">{fa(s.discrepancy_count ?? 0)}</td>
                      <td><button className="ict-btn sm" onClick={() => openSession(s)}>سوابق</button></td>
                    </tr>
                  ))}</tbody>
                </table>
              </div>
              <div className="ict-panel-title" style={{ marginTop: 10 }}>مقایسه موجودی دو دور (عکس فوری شروع هر دور)</div>
              <div className="ict-scroll" style={{ maxHeight: 260 }}>
                <table className="ict-table"><thead><tr><th>محصول</th><th>دور A</th><th>دور B</th><th>تفاوت</th></tr></thead>
                  <tbody>{compare.map(r => (
                    <tr key={r.id}><td>{r.name}</td><td className="ict-num">{r.a === null ? '—' : fa(r.a)}</td><td className="ict-num">{r.b === null ? '—' : fa(r.b)}</td>
                      <td className={`ict-num ${r.diff && r.diff > 0 ? 'ict-item-val pos' : ''}`}>{r.diff === null ? '—' : fa(r.diff)}</td></tr>
                  ))}</tbody>
                </table>
              </div>
            </div>}
            {actTab === 'resets' && <div className="ict-list" style={{ maxHeight: 'none' }}>
              {resets.length === 0 && <div className="ict-empty">تأیید باطل­شده­ای وجود ندارد.</div>}
              {resets.map(r => (
                <div className="ict-item" key={r.id}>
                  <div className="ict-item-top"><span className="ict-item-title">✕ {r.product_name}</span><span className="ict-item-val ict-num">{fa(r.previous_qty)} → {fa(r.new_qty)}</span></div>
                  <div className="ict-item-meta"><span>دور {fa(sessionNo(r.session_id) || 0)}</span><span>{faDT(r.reset_at)}</span><span>منبع: {r.source || 'سیستم'}</span></div>
                  <div className="ict-reason">دلیل باطل­شدن: {r.reason}</div>
                </div>
              ))}
            </div>}
            {actTab === 'sales' && <div className="ict-list" style={{ maxHeight: 'none' }}>
              {sales.length === 0 && <div className="ict-empty">فروشی ثبت نشده است.</div>}
              {sales.map(s => (
                <div className="ict-item" key={s.id}>
                  <div className="ict-item-top"><span className="ict-item-title">{s.person_name || 'مشتری ناشناس'}</span><span className="ict-item-val pos ict-num">{fa(s.total)} ت</span></div>
                  <div className="ict-item-meta"><span>{faDT(s.created_at)}</span><span>{s.profiles?.username || '—'}</span>
                    <span>{(s.cafe_sale_items || []).map(i => `${i.product_name}×${fa(i.qty)}`).join('، ')}</span></div>
                </div>
              ))}
            </div>}
          </div>
        </section>
      )}

      {startOpen && (
        <MiniModal title="شروع دور بررسی جدید" onClose={() => setStartOpen(false)}
          foot={<><button className="ict-btn" onClick={() => setStartOpen(false)}>لغو</button>
            <button className="ict-btn primary" disabled={busy} onClick={startSession}>شروع دور</button></>}>
          {session && <div className="ict-warnbox">دور {fa(session.session_no)} بایگانی می­شود (حذف یا ادغام نمیشود) و سوابق آن قابل مشاهده و مقایسه باقی می­ماند.</div>}
          {session && !allVerified && <div className="ict-badbox">دور جاری هنوز نهایی نشده و {fa(active.length - verifiedCount)} کالا تأیید نشده است. در صورت تأیید، به­عنوان دور ناتمام بایگانی می­شود.</div>}
          <div className="ict-field"><label>یادداشت دور (اختیاری)</label><input className="ict-input" placeholder="مثلاً شیفت دوم" value={startNote} onChange={e => setStartNote(e.target.value)} /></div>
          <div className="ict-hint">هر دور شماره منحصربه­فرد، عکس فوری از موجودی و تأییدها و مغایرت­های مستقل خود را دارد.</div>
        </MiniModal>
      )}

      {finalOpen && (
        <MiniModal title="تأیید نهایی انبارگردانی" onClose={() => setFinalOpen(false)}
          foot={<><button className="ict-btn" onClick={() => setFinalOpen(false)}>لغو</button>
            <button className="ict-btn primary" disabled={busy} onClick={doFinal}>ثبت تأیید نهایی</button></>}>
          {!allVerified && <div className="ict-badbox">هنوز {fa(active.length - verifiedCount)} کالا تأیید نشده است. تأیید نهایی تا زمانی که تمام کالاها تک­tک تأیید شوند غیرفعال است.</div>}
          <div className="ict-summary">
            <div><b className="ict-num">{fa(verifiedCount)}</b><span>تأیید شده</span></div>
            <div><b className="ict-num">{fa(openDisc.length)}</b><span>مغایرت باز</span></div>
            <div><b className="ict-num">{fa(active.length - verifiedCount)}</b><span>در انتظار</span></div>
          </div>
          <div className="ict-field"><label>یادداشت نهایی (اختیاری)</label><input className="ict-input" placeholder="یادداشت اختیاری..." value={finalNote} onChange={e => setFinalNote(e.target.value)} /></div>
          <div className="ict-hint">تأیید نهایی فقط روی دور جاری اعمال می­شود و دورهای قبل را تغییر نمیدهد.</div>
        </MiniModal>
      )}

      {discFor && (
        <MiniModal title={`مغایرت موجودی: ${discFor.name}`} onClose={() => setDiscFor(null)}
          foot={<><button className="ict-btn" onClick={() => setDiscFor(null)}>لغو</button>
            <button className="ict-btn warn" disabled={busy} onClick={doDisc}>ثبت مغایرت</button></>}>
          <div className="ict-badbox">موجودی سیستم (<b className="ict-num">{fa(discFor.stock)}</b>) تغییر نخواهد کرد. مغایرت به­عنوان سابقه جدا در دور جاری ثبت می­شود.</div>
          <div className="ict-row2">
            <div className="ict-field"><label>موجودی سیستم</label><input className="ict-input ict-num" value={discFor.stock} readOnly /></div>
            <div className="ict-field"><label>موجودی واقعی</label><input className="ict-input ict-num" type="number" min={0} value={discQty} onChange={e => setDiscQty(e.target.value)} /></div>
          </div>
          <div className="ict-field"><label>دلیل مغایرت (الزامی)</label><input className="ict-input" value={discReason} onChange={e => setDiscReason(e.target.value)} placeholder="دلیل اختلاف موجودی را بنویسید" /></div>
        </MiniModal>
      )}

      {adjustFor && (
        <MiniModal title="تعدیل موجودی (عملیات جداگانه)" onClose={() => setAdjustFor(null)}
          foot={<><button className="ict-btn" onClick={() => setAdjustFor(null)}>لغو</button>
            <button className="ict-btn primary" disabled={busy} onClick={doAdjust}>تأیید و تعدیل</button></>}>
          <div className="ict-warnbox">تعداد {fa(adjustFor.difference)} مغایرت دارد. با تأیید، موجودی سیستم تغییر می­کند و مقدار قبل/بعد همراه با دلیل و ادمین در حسابرسی ذخیره می­شود. تأیید کالای مربوطه در دور جاری خودکار باطل می­شود.</div>
          <div className="ict-row2">
            <div className="ict-field"><label>قبل</label><input className="ict-input ict-num" value={adjustFor.expected_qty} readOnly /></div>
            <div className="ict-field"><label>بعد</label><input className="ict-input ict-num" type="number" min={0} value={adjustQty} onChange={e => setAdjustQty(e.target.value)} /></div>
          </div>
          <div className="ict-field"><label>دلیل تعدیل (الزامی)</label><input className="ict-input" value={adjustReason} onChange={e => setAdjustReason(e.target.value)} placeholder="مثال: شمارش فیزیکی تأیید شد" /></div>
        </MiniModal>
      )}

      {viewSess && (
        <MiniModal title={`سوابق دور ${fa(viewSess.session_no)}`} onClose={() => setViewSess(null)}
          foot={<button className="ict-btn" onClick={() => setViewSess(null)}>بستن</button>}>
          <div className="ict-item-meta"><span>تاریخ: {viewSess.check_date}</span><span>شروع: {faDT(viewSess.started_at)}</span>
            <span>پایان: {viewSess.ended_at ? faDT(viewSess.ended_at) : '—'}</span>
            <span>ادمین: {viewSess.profiles?.username || '—'}</span></div>
          <div className="ict-panel-title">تأییدهای این دور ({fa(viewChecks.length)})</div>
          <div className="ict-list" style={{ maxHeight: 180 }}>
            {viewChecks.length === 0 && <div className="ict-empty">تأییدی ثبت نشده است.</div>}
            {viewChecks.map(c => (
              <div className="ict-item" key={c.id}>
                <div className="ict-item-top"><span className="ict-item-title">{c.valid ? '✓' : '✕'} {c.product_name}</span><span className="ict-item-val ict-num">{fa(c.actual_qty)} / {fa(c.expected_qty)}</span></div>
                <div className="ict-item-meta"><span>{faDT(c.updated_at)}</span><span>{c.profiles?.username || '—'}</span>
                  {!c.valid && <span className="ict-pill pending">باطل: {c.invalidation_reason}</span>}</div>
              </div>
            ))}
          </div>
          <div className="ict-panel-title">مغایرت­های این دور ({fa(viewDiscs.length)})</div>
          <div className="ict-list" style={{ maxHeight: 180 }}>
            {viewDiscs.length === 0 && <div className="ict-empty">مغایرتی ثبت نشده است.</div>}
            {viewDiscs.map(d => (
              <div className="ict-item" key={d.id}>
                <div className="ict-item-top"><span className="ict-item-title">{d.product_name}</span><span className="ict-diff ict-num">{fa(d.difference)}</span></div>
                <div className="ict-item-meta"><span>{STATUS_LABEL[d.status]}</span><span>{faDT(d.reported_at)}</span></div>
                <div className="ict-reason">دلیل: {d.reason}</div>
              </div>
            ))}
          </div>
        </MiniModal>
      )}

      {toast && createPortal(<div className={`ict-toast ${toast.tone === 'ok' ? 'ok' : toast.tone === 'bad' ? 'bad' : ''}`}>{toast.t}</div>, document.body)}
    </div>
  )
}
