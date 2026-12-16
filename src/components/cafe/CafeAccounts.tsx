import { useEffect, useState } from 'react'
import { supabase } from '../../lib/supabase'
import { useAuth } from '../../contexts/AuthContext'
import { fa, faDT, LEDGER_LABEL, saleMethodLabel, type CafePerson, type CafeLedger, type CafeSale, type CafeProduct } from '../../lib/cafe'
import { Modal, Field, Msg, Empty, Loading, Confirm } from './ui'
import SaleEditModal from './SaleEditModal'

function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean)
  if (!parts.length) return '👤'
  return parts.slice(0, 2).map(w => w[0]).join('')
}

type PayMode = 'cash' | 'card' | 'credit' | 'mixed'
type PayField = 'cash' | 'card' | 'credit'
type BuyLine = { qty: number; price: number }
type ProfileTab = 'buy' | 'sales' | 'ledger'

function amountsFor(mode: PayMode, manual: Record<PayField, string>, payable: number): Record<PayField, number> {
  if (mode === 'mixed') return { cash: Number(manual.cash) || 0, card: Number(manual.card) || 0, credit: Number(manual.credit) || 0 }
  if (mode === 'cash') return { cash: payable, card: 0, credit: 0 }
  if (mode === 'card') return { cash: 0, card: payable, credit: 0 }
  return { cash: 0, card: 0, credit: payable }
}

export default function CafeAccounts(){
  const [people, setPeople] = useState<CafePerson[]>([])
  const [ledger, setLedger] = useState<CafeLedger[]>([])
  const [sales, setSales] = useState<CafeSale[]>([])
  const [products, setProducts] = useState<CafeProduct[]>([])
  const [msg, setMsg] = useState<{ t: string; ok?: boolean } | null>(null)
  const [busy, setBusy] = useState(false)
  const [q, setQ] = useState('')
  const [openPerson, setOpenPerson] = useState(false)
  const [editId, setEditId] = useState<string | null>(null)
  const [form, setForm] = useState({ name: '', phone: '', note: '', kind: 'customer' as 'customer' | 'employee' })
  const [detailId, setDetailId] = useState<string | null>(null)
  const [profileTab, setProfileTab] = useState<ProfileTab>('buy')
  const [entry, setEntry] = useState({ type: 'debt' as 'debt' | 'settle', amount: '', note: '' })
  const [settleMethod, setSettleMethod] = useState<'cash' | 'card'>('cash')
  const [kindFilter, setKindFilter] = useState<'all' | 'customer' | 'employee'>('all')
  const [loading, setLoading] = useState(true)
  // سبد خرید سریع داخل پروفایل
  const [buyCart, setBuyCart] = useState<Record<string, BuyLine>>({})
  const [buySearch, setBuySearch] = useState('')
  const [buyMode, setBuyMode] = useState<PayMode>('credit')
  const [buyManual, setBuyManual] = useState<Record<PayField, string>>({ cash: '', card: '', credit: '' })
  const [activeBuyField, setActiveBuyField] = useState<PayField>('cash')
  const [buyDiscount, setBuyDiscount] = useState('')
  // ویرایش فروش (مودال مشترک)
  const [editSale, setEditSale] = useState<CafeSale | null>(null)
  const [cancelTarget, setCancelTarget] = useState<CafeSale | null>(null)
  const [reverseTarget, setReverseTarget] = useState<CafeLedger | null>(null)
  const { isAdmin } = useAuth() as any

  const load = async () => {
    setLoading(true)
    try {
      const [{ data: ppl }, { data: lg }, { data: ss }, { data: ps }] = await Promise.all([
        supabase.from('cafe_people').select('*').order('is_active', { ascending: false }).order('name'),
        supabase.from('cafe_ledger').select('*, profiles(username)').order('created_at', { ascending: false }).limit(500),
        supabase.from('cafe_sales').select('*, profiles!cafe_sales_created_by_fkey(username), cafe_people(name), cafe_sale_items(*)').order('created_at', { ascending: false }).limit(500),
        supabase.from('cafe_products').select('*').eq('is_active', true).order('name'),
      ])
      setPeople((ppl as CafePerson[]) || [])
      setLedger((lg as CafeLedger[]) || [])
      setSales((ss as CafeSale[]) || [])
      setProducts((ps as CafeProduct[]) || [])
    } catch (err: any) {
      setMsg({ t: 'خطا در بارگذاری: ' + (err?.message || err), ok: false })
    } finally {
      setLoading(false)
    }
  }
  useEffect(() => { load() }, [])

  const balanceOf = (id: string) => ledger.filter(l => l.person_id === id).reduce((s, l) => s + Number(l.amount), 0)
  const salesOf = (p: CafePerson) => sales.filter(s => s.person_id === p.id || (!!s.person_name && s.person_name.trim() === p.name.trim()))

  const savePerson = async () => {
    setBusy(true)
    const { error } = await supabase.rpc('cafe_person_save', { p_id: editId, p_name: form.name, p_phone: form.phone || null, p_note: form.note || null, p_is_active: true, p_kind: form.kind })
    setBusy(false)
    if (error) { setMsg({ t: error.message, ok: false }); return }
    setOpenPerson(false); setEditId(null); setForm({ name: '', phone: '', note: '', kind: 'customer' })
    setMsg({ t: '✅ ذخیره شد', ok: true }); load()
  }
  const delPerson = async (p: CafePerson) => {
    if (!confirm(`حذف «${p.name}»؟`)) return
    const { error } = await supabase.rpc('cafe_person_delete', { p_person_id: p.id })
    if (error) setMsg({ t: error.message, ok: false })
    else { setMsg({ t: '🗑 حذف شد', ok: true }); load() }
  }
  const submitEntry = async () => {
    if (!detailId) return
    setBusy(true)
    const { error } = await supabase.rpc('cafe_ledger_entry', { p_person_id: detailId, p_type: entry.type, p_amount: Number(entry.amount) || 0, p_note: entry.note || null, p_method: entry.type === 'settle' ? settleMethod : 'cash' })
    setBusy(false)
    if (error) { setMsg({ t: error.message, ok: false }); return }
    setEntry({ type: 'debt', amount: '', note: '' })
    setMsg({ t: '✅ ثبت شد', ok: true }); load()
  }

  const openProfile = (p: CafePerson) => {
    setDetailId(p.id)
    setProfileTab('buy')
    setEntry({ type: 'debt', amount: '', note: '' })
    setBuyCart({}); setBuySearch(''); setBuyDiscount(''); setBuyManual({ cash: '', card: '', credit: '' }); setBuyMode('credit')
  }
  const goSettle = () => {
    setProfileTab('ledger')
    setEntry(e => ({ ...e, type: 'settle' }))
  }

  // ── خرید سریع چندمحصولی برای شخص ──
  const buySubtotal = Object.entries(buyCart).reduce((s, [, r]) => s + r.qty * r.price, 0)
  const buyDisc = Math.min(Number(buyDiscount) || 0, buySubtotal)
  const buyPayable = buySubtotal - buyDisc
  const buyPay = amountsFor(buyMode, buyManual, buyPayable)
  const buyRemainder = buyPayable - (buyPay.cash + buyPay.card + buyPay.credit)
  const buyFiltered = buySearch ? products.filter(p => p.name.includes(buySearch)) : products

  const addBuy = (p: CafeProduct) => {
    const cur = buyCart[p.id]?.qty || 0
    if (cur >= p.stock) { setMsg({ t: `موجودی «${p.name}» تمام شده`, ok: false }); return }
    setMsg(null)
    setBuyCart(c => ({ ...c, [p.id]: { qty: cur + 1, price: c[p.id]?.price ?? p.sell_price } }))
  }
  const setBuyQty = (id: string, qn: number) => setBuyCart(c => { const n = { ...c }; if (qn < 1) delete n[id]; else n[id] = { ...n[id], qty: qn }; return n })
  const setBuyPrice = (id: string, v: number) => setBuyCart(c => ({ ...c, [id]: { ...c[id], price: Math.max(0, v) } }))

  const keyPressBuy = (k: string) => {
    setBuyManual(prev => {
      const cur = prev[activeBuyField]
      if (k === 'del') return { ...prev, [activeBuyField]: cur.slice(0, -1) }
      if (k === 'clear') return { ...prev, [activeBuyField]: '' }
      if (k === 'fill') {
        const others = (activeBuyField === 'cash' ? 0 : Number(prev.cash) || 0) + (activeBuyField === 'card' ? 0 : Number(prev.card) || 0) + (activeBuyField === 'credit' ? 0 : Number(prev.credit) || 0)
        return { ...prev, [activeBuyField]: String(Math.max(0, buyPayable - others)) }
      }
      if (cur.replace(/\D/g, '').length >= 12) return prev
      return { ...prev, [activeBuyField]: (cur === '0' ? '' : cur) + k }
    })
  }

  const submitBuy = async () => {
    if (!detailId) return
    const items = Object.entries(buyCart).map(([product_id, r]) => ({ product_id, qty: r.qty, unit_price: r.price }))
    if (!items.length) { setMsg({ t: 'محصولی انتخاب نشده', ok: false }); return }
    if (buyRemainder !== 0) { setMsg({ t: buyRemainder > 0 ? `پرداخت ناقص است — ${fa(buyRemainder)} ت مانده` : 'مجموع پرداخت بیش از مبلغ است', ok: false }); return }
    setBusy(true)
    const { error } = await supabase.rpc('cafe_record_sale', {
      p_items: items,
      p_payments: { cash: buyPay.cash, card: buyPay.card, credit: buyPay.credit },
      p_person_id: detailId,
      p_person_name: null,
      p_note: 'خرید از پروفایل شخص',
      p_discount: buyDisc,
    })
    setBusy(false)
    if (error) { setMsg({ t: error.message, ok: false }); return }
    setBuyCart({}); setBuyDiscount(''); setBuyManual({ cash: '', card: '', credit: '' }); setBuyMode('credit')
    setMsg({ t: '🛒 خرید برای این شخص ثبت شد', ok: true })
    load()
  }

  // ── ویرایش فروش ثبت‌شده (مودال مشترک SaleEditModal) ──
  const openEditSale = (s: CafeSale) => setEditSale(s)

  const doCancelSale = async () => {
    if (!cancelTarget) return
    setBusy(true)
    const { error } = await supabase.rpc('cafe_cancel_sale', { p_sale_id: cancelTarget.id, p_reason: 'لغو از پروفایل شخص' })
    setBusy(false)
    if (error) { setMsg({ t: error.message, ok: false }); return }
    setCancelTarget(null)
    setMsg({ t: '↩️ خرید لغو شد — موجودی برگشت خورد و بدهی اصلاح شد', ok: true })
    load()
  }

  const doReverse = async () => {
    if (!reverseTarget) return
    setBusy(true)
    const { error } = await supabase.rpc('cafe_reverse_ledger', { p_entry_id: reverseTarget.id })
    setBusy(false)
    if (error) { setMsg({ t: error.message, ok: false }); return }
    setReverseTarget(null)
    setMsg({ t: '↩️ قلم برگشت خورد — بدهی شخص اصلاح شد (در گردش حساب می‌ماند)', ok: true })
    load()
  }

  const detail = people.find(p => p.id === detailId)
  const detailRows = detail ? ledger.filter(l => l.person_id === detail.id) : []
  const detailBalance = detailId ? balanceOf(detailId) : 0
  const detailSales = detail ? salesOf(detail) : []
  const reversedIds = new Set(ledger.filter(l => (l as any).reversed_of).map(l => (l as any).reversed_of as string))
  const debtSum = detailRows.filter(l => l.amount > 0).reduce((s, l) => s + Number(l.amount), 0)
  const settleSum = Math.abs(detailRows.filter(l => l.type === 'settle').reduce((s, l) => s + Number(l.amount), 0))
  const filtered = people
    .filter(p => kindFilter === 'all' || (p.kind || 'customer') === kindFilter)
    .filter(p => !q || p.name.includes(q) || (p.phone || '').includes(q))

  const segRow = (mode: PayMode, setMode: (m: PayMode) => void) => (
    <div className="cafe-seg">
      {([['cash', '💵\nنقدی'], ['card', '💳\nکارت‌خوان'], ['credit', '📒\nنسیه'], ['mixed', '◐\nترکیبی']] as [PayMode, string][]).map(([m, label]) => (
        <button key={m} className={mode === m ? 'on' : ''} onClick={() => setMode(m)}>{label}</button>
      ))}
    </div>
  )

  if (loading && !people.length) return <Loading rows={4} />

  return (
    <div style={{ marginTop: 14, display: 'grid', gap: 12 }}>
      {msg && <Msg text={msg.t} tone={msg.ok ? 'ok' : 'err'} />}
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
        <input className="input" placeholder="جستجو…" value={q} onChange={e => setQ(e.target.value)} style={{ maxWidth: 200, padding: '8px 12px', fontSize: 12.5, borderRadius: 999 }} />
        <button className="btn btn-primary btn-sm" onClick={() => { setEditId(null); setForm({ name: '', phone: '', note: '', kind: 'customer' }); setOpenPerson(true) }}>+ شخص جدید</button>
        <span style={{ marginInlineStart: 'auto', display: 'flex', gap: 6, flexWrap: 'wrap' }}>
          {([['all', 'همه'], ['customer', 'مشتریان'], ['employee', 'کارکنان']] as const).map(([k, label]) => (
            <button key={k} className={kindFilter === k ? 'btn btn-primary btn-sm' : 'btn btn-ghost btn-sm'} onClick={() => setKindFilter(k)}>{label}</button>
          ))}
        </span>
      </div>

      {filtered.length === 0 ? <Empty text="شخصی ثبت نشده." /> : (
        <div style={{ display: 'grid', gap: 8 }}>
          {filtered.map(p => {
            const b = balanceOf(p.id)
            return (
              <div key={p.id} className="card" style={{ padding: '11px 13px', opacity: p.is_active ? 1 : .55 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0, cursor: 'pointer', flex: 1 }} onClick={() => openProfile(p)}>
                    <span style={{ width: 42, height: 42, flexShrink: 0, borderRadius: 13, display: 'grid', placeItems: 'center', fontWeight: 950, fontSize: 14, background: 'color-mix(in srgb,var(--accent) 14%, transparent)', border: '1px solid color-mix(in srgb,var(--accent) 25%, transparent)', color: 'var(--accent)' }}>
                      {initials(p.name)}
                    </span>
                    <div style={{ minWidth: 0 }}>
                      <div style={{ fontWeight: 900, fontSize: 14.5, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{p.name}</div>
                      <div style={{ fontSize: 11, color: 'var(--muted)', marginTop: 1 }}>
                        <span className="badge" style={{ fontSize: 9.5 }}>{p.kind === 'employee' ? 'کارمند' : 'مشتری'}</span>
                        {!p.is_active && <span className="badge" style={{ fontSize: 9.5, color: '#ffb84d' }}>غیرفعال</span>}
                        {p.phone && <span dir="ltr" style={{ marginInlineStart: 6 }}>{p.phone}</span>}
                      </div>
                    </div>
                  </div>
                  <div style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
                    <span className="badge" style={{ fontSize: 12, fontWeight: 800, padding: '5px 11px', color: b > 0 ? '#ff6b7a' : b < 0 ? 'var(--accent)' : undefined }}>
                      {b > 0 ? `بدهکار: ${fa(b)} ت` : b < 0 ? `بستانکار: ${fa(-b)} ت` : 'تسویه ✅'}
                    </span>
                    <button className="btn btn-primary btn-sm" onClick={() => openProfile(p)}>پروفایل</button>
                    {isAdmin && (
                      <>
                        <button className="btn btn-ghost btn-sm" onClick={() => { setEditId(p.id); setForm({ name: p.name, phone: p.phone || '', note: p.note || '', kind: (p.kind as any) || 'customer' }); setOpenPerson(true) }}>ویرایش</button>
                        <button className="btn btn-ghost btn-sm" onClick={() => delPerson(p)} style={{ color: '#ff6b7a' }}>حذف</button>
                      </>
                    )}
                  </div>
                </div>
              </div>
            )
          })}
        </div>
      )}

      {/* فرم شخص */}
      <Modal open={openPerson} onClose={() => setOpenPerson(false)} title={editId ? 'ویرایش شخص' : 'شخص جدید'}>
        <Field label="نام"><input className="input" value={form.name} onChange={e => setForm({ ...form, name: e.target.value })} autoFocus /></Field>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(150px,1fr))', gap: 8 }}>
          <Field label="نوع شخص">
            <select className="input" value={form.kind} onChange={e => setForm({ ...form, kind: e.target.value as 'customer' | 'employee' })}>
              <option value="customer">مشتری</option>
              <option value="employee">کارمند / پرسنل</option>
            </select>
          </Field>
          <Field label="تلفن (اختیاری)"><input className="input" dir="ltr" value={form.phone} onChange={e => setForm({ ...form, phone: e.target.value })} /></Field>
        </div>
        <Field label="یادداشت (اختیاری)"><input className="input" value={form.note} onChange={e => setForm({ ...form, note: e.target.value })} /></Field>
        <button className="btn btn-primary" disabled={busy} onClick={savePerson} style={{ width: '100%', minHeight: 44 }}>{busy ? '…' : 'ذخیره'}</button>
      </Modal>

      {/* پروفایل شخص — تب‌دار و مرتب */}
      <Modal open={!!detailId} onClose={() => setDetailId(null)} title="پروفایل شخص" wide>
        {detail && (
          <>
            {/* هدر فشرده: آواتار + نام | مانده */}
            <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
              <span style={{ width: 52, height: 52, flexShrink: 0, borderRadius: 16, display: 'grid', placeItems: 'center', fontWeight: 950, fontSize: 18, background: 'color-mix(in srgb,var(--accent) 14%, transparent)', border: '1px solid color-mix(in srgb,var(--accent) 28%, transparent)', color: 'var(--accent)' }}>
                {initials(detail.name)}
              </span>
              <div style={{ minWidth: 0, flex: 1 }}>
                <div style={{ fontSize: 19, fontWeight: 950, lineHeight: 1.4, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{detail.name}</div>
                <div style={{ fontSize: 11.5, color: 'var(--muted)', marginTop: 1 }}>
                  <span className="badge" style={{ fontSize: 10 }}>{detail.kind === 'employee' ? 'کارمند' : 'مشتری'}</span>
                  {detail.phone && <span dir="ltr" style={{ marginInlineStart: 6 }}>{detail.phone}</span>}
                  {detail.note && <span style={{ marginInlineStart: 6 }}>· {detail.note}</span>}
                </div>
              </div>
              <div style={{ textAlign: 'left', flexShrink: 0 }}>
                <div style={{ fontSize: 10.5, color: 'var(--muted)' }}>مانده حساب</div>
                <div style={{ fontWeight: 950, fontSize: 17, color: detailBalance > 0 ? '#ff6b7a' : detailBalance < 0 ? 'var(--accent)' : 'var(--text)' }}>
                  {detailBalance > 0 ? `بدهکار ${fa(detailBalance)} ت` : detailBalance < 0 ? `بستانکار ${fa(-detailBalance)} ت` : 'تسویه کامل ✅'}
                </div>
                {detailBalance > 0 && (
                  <button className="btn btn-ghost btn-sm" style={{ color: 'var(--accent)', padding: '3px 10px', marginTop: 3 }} onClick={goSettle}>💵 تسویه سریع</button>
                )}
              </div>
            </div>

            {/* آمار در یک خط */}
            <div style={{ borderTop: '1px solid var(--line)', marginTop: 12, paddingTop: 9, fontSize: 11.5, color: 'var(--muted)', lineHeight: 1.9 }}>
              جمع بدهی و خریدها: <b style={{ color: 'var(--text)' }}>{fa(debtSum)} ت</b>
              {' · '}جمع پرداختی‌ها: <b style={{ color: 'var(--accent)' }}>{fa(settleSum)} ت</b>
              {' · '}خرید از بوفه: <b style={{ color: 'var(--text)' }}>{fa(detailSales.filter(s => s.status !== 'cancelled').length)} بار</b>
            </div>

            {/* تب‌های پروفایل */}
            <div className="cafe-seg" style={{ gridTemplateColumns: 'repeat(3,1fr)', marginTop: 12 }}>
              <button className={profileTab === 'buy' ? 'on' : ''} onClick={() => setProfileTab('buy')}>🛒 خرید جدید</button>
              <button className={profileTab === 'sales' ? 'on' : ''} onClick={() => setProfileTab('sales')}>🧾 خریدها ({fa(detailSales.length)})</button>
              <button className={profileTab === 'ledger' ? 'on' : ''} onClick={() => setProfileTab('ledger')}>📜 گردش حساب ({fa(detailRows.length)})</button>
            </div>

            {/* تب خرید جدید */}
            {profileTab === 'buy' && (
              <div style={{ marginTop: 12 }}>
                <input className="input" placeholder="جستجوی محصول…" value={buySearch} onChange={e => setBuySearch(e.target.value)} style={{ padding: '8px 12px', fontSize: 13, marginBottom: 8 }} />
                {buyFiltered.length === 0 ? <Empty text="محصولی پیدا نشد." /> : (
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill,minmax(118px,1fr))', gap: 7, maxHeight: 190, overflowY: 'auto', paddingInlineEnd: 2 }}>
                    {buyFiltered.map(p => {
                      const inCart = buyCart[p.id]?.qty || 0
                      const out = p.stock <= 0
                      return (
                        <button key={p.id} className={'cafe-prod' + (out ? ' out' : '')} style={{ minHeight: 60, padding: 9 }} onClick={() => addBuy(p)}>
                          {inCart > 0 && <span className="cafe-prod-qty cafe-pop" key={inCart}>×{fa(inCart)}</span>}
                          <span>
                            <span className="nm" style={{ display: 'block', fontSize: 12 }}>{p.name}</span>
                            <span className="ct">{fa(p.sell_price)} ت · موجودی {fa(p.stock)}</span>
                          </span>
                        </button>
                      )
                    })}
                  </div>
                )}

                {Object.keys(buyCart).length > 0 && (
                  <div style={{ display: 'grid', gap: 6, marginTop: 10 }}>
                    {Object.entries(buyCart).map(([id, r]) => {
                      const p = products.find(x => x.id === id)
                      return (
                        <div key={id} className="cafe-line">
                          <div className="nm">
                            <div style={{ fontWeight: 900, fontSize: 12.5 }}>{p?.name || 'محصول'}</div>
                            <div style={{ fontSize: 10, color: 'var(--muted)' }}>موجودی: {fa(p?.stock || 0)}</div>
                          </div>
                          <button className="cafe-step" onClick={() => setBuyQty(id, r.qty - 1)}>−</button>
                          <span style={{ fontWeight: 950, minWidth: 20, textAlign: 'center' }}>{fa(r.qty)}</span>
                          <button className="cafe-step" onClick={() => setBuyQty(id, r.qty + 1)}>+</button>
                          <input className="input" type="number" min={0} value={r.price} onChange={e => setBuyPrice(id, Number(e.target.value))} style={{ width: 72, minWidth: 0, flexShrink: 1, padding: '5px 8px', fontSize: 12 }} aria-label="قیمت واحد" />
                          <span className="tot" style={{ fontWeight: 900, fontSize: 12.5, textAlign: 'left', color: 'var(--accent)' }}>{fa(r.qty * r.price)} ت</span>
                        </div>
                      )
                    })}
                  </div>
                )}

                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(150px,1fr))', gap: 8, marginTop: 10 }}>
                  <Field label="تخفیف (تومان)"><input className="input" type="number" min={0} value={buyDiscount} onChange={e => setBuyDiscount(e.target.value)} placeholder="۰" /></Field>
                </div>
                {buySubtotal > 0 && (
                  <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                    {[10, 20, 50].map(pct => (
                      <button key={pct} className="cafe-chip" style={{ minHeight: 30, padding: '4px 10px', fontSize: 11 }} onClick={() => setBuyDiscount(String(Math.floor(buySubtotal * pct / 100)))}>{fa(pct)}٪</button>
                    ))}
                  </div>
                )}
                {segRow(buyMode, setBuyMode)}
                {buyMode === 'mixed' && (
                  <div style={{ marginTop: 8, display: 'grid', gap: 8 }}>
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3,1fr)', gap: 6 }}>
                      {([['cash', '💵 نقدی'], ['card', '💳 کارت'], ['credit', '📒 نسیه']] as [PayField, string][]).map(([f, label]) => (
                        <label key={f} style={{ display: 'block' }}>
                          <div style={{ fontSize: 10.5, color: 'var(--muted)', marginBottom: 3 }}>{label}</div>
                          <input
                            className={'input cafe-pay-field' + (activeBuyField === f ? ' active' : '')}
                            type="number" min={0} inputMode="numeric" value={buyManual[f]}
                            onFocus={() => setActiveBuyField(f)}
                            onChange={e => setBuyManual({ ...buyManual, [f]: e.target.value })}
                            placeholder="۰" style={{ padding: '8px 10px', fontSize: 13 }}
                          />
                        </label>
                      ))}
                    </div>
                    <div className="cafe-keypad">
                      {['1','2','3','4','5','6','7','8','9'].map(k => (
                        <button key={k} className="cafe-key" onClick={() => keyPressBuy(k)}>{k}</button>
                      ))}
                      <button className="cafe-key" onClick={() => keyPressBuy('clear')} style={{ fontSize: 13 }}>پاک</button>
                      <button className="cafe-key" onClick={() => keyPressBuy('0')}>0</button>
                      <button className="cafe-key" onClick={() => keyPressBuy('del')}>⌫</button>
                    </div>
                    <button className="btn btn-ghost btn-sm" onClick={() => keyPressBuy('fill')}>باقی‌مانده را در فیلد انتخاب‌شده پر کن</button>
                  </div>
                )}
                {buyMode === 'mixed' && buyRemainder !== 0 && (
                  <div style={{ fontSize: 12, color: buyRemainder > 0 ? '#ffb84d' : '#ff6b7a', fontWeight: 800, marginTop: 6 }}>
                    {buyRemainder > 0 ? `${fa(buyRemainder)} تومان مانده` : `${fa(-buyRemainder)} تومان اضافه`}
                  </div>
                )}
                <div className="cafe-total">
                  <span style={{ fontSize: 12, color: 'var(--muted)' }}>{buyMode === 'credit' ? 'مبلغ خرید (نسیه روی حساب این شخص)' : 'مبلغ خرید'}</span>
                  <span className="v">{fa(buyPayable)} <span style={{ fontSize: 13 }}>تومان</span></span>
                </div>
                <button className="btn btn-primary" disabled={busy || !Object.keys(buyCart).length || buyRemainder !== 0} onClick={submitBuy} style={{ width: '100%', minHeight: 50, fontSize: 15, fontWeight: 900, marginTop: 8 }}>
                  {busy ? '…' : 'ثبت خرید'}
                </button>
              </div>
            )}

            {/* تب خریدها */}
            {profileTab === 'sales' && (
              <div style={{ marginTop: 12 }}>
                {detailSales.length === 0 ? <Empty text="خریدی از بوفه ثبت نشده." /> : (
                  <div style={{ display: 'grid', gap: 6 }}>
                    {detailSales.map(s => {
                      const cancelled = s.status === 'cancelled'
                      const items = s.cafe_sale_items || []
                      return (
                        <div key={s.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap', background: 'var(--surface2)', border: '1px solid var(--line)', borderRadius: 11, padding: '8px 11px', opacity: cancelled ? .6 : 1 }}>
                          <div style={{ minWidth: 0, flex: 1 }}>
                            <div style={{ fontSize: 12.5, fontWeight: 800 }}>
                              {fa(s.total)} ت <span className="badge" style={{ fontSize: 9.5 }}>{saleMethodLabel(s)}</span>
                              {cancelled && <span style={{ color: '#ff6b7a', fontSize: 10.5 }}> · لغوشده</span>}
                            </div>
                            <div style={{ fontSize: 10.5, color: 'var(--muted)', marginTop: 2 }}>
                              {items.slice(0, 3).map(i => `${i.product_name} ×${fa(i.qty)}`).join('، ')}{items.length > 3 ? '…' : ''} · {faDT(s.created_at)}
                            </div>
                          </div>
                          {!cancelled && (
                            <span style={{ display: 'flex', gap: 6 }}>
                              <button className="btn btn-primary btn-sm" onClick={() => openEditSale(s)}>ویرایش خرید</button>
                              <button className="btn btn-ghost btn-sm" style={{ color: '#ff6b7a' }} onClick={() => setCancelTarget(s)}>لغو</button>
                            </span>
                          )}
                        </div>
                      )
                    })}
                  </div>
                )}
              </div>
            )}

            {/* تب گردش حساب + بدهی/تسویه دستی */}
            {profileTab === 'ledger' && (
              <div style={{ marginTop: 12 }}>
                {isAdmin && (
                  <>
                    <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 8 }}>
                      <button className={entry.type === 'debt' ? 'btn btn-primary btn-sm' : 'btn btn-ghost btn-sm'} onClick={() => setEntry({ ...entry, type: 'debt' })}>+ بدهی / خرید دستی</button>
                      <button className={entry.type === 'settle' ? 'btn btn-primary btn-sm' : 'btn btn-ghost btn-sm'} onClick={() => setEntry({ ...entry, type: 'settle' })}>💵 تسویه (کم کردن بدهی)</button>
                      {entry.type === 'settle' && detailBalance > 0 && (
                        <button className="btn btn-ghost btn-sm" style={{ color: 'var(--accent)' }} onClick={() => setEntry({ ...entry, amount: String(detailBalance) })}>
                          تسویه کامل ({fa(detailBalance)} ت)
                        </button>
                      )}
                    </div>
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(150px,1fr))', gap: 8 }}>
                      <Field label="مبلغ (تومان)"><input className="input" type="number" min={1} value={entry.amount} onChange={e => setEntry({ ...entry, amount: e.target.value })} /></Field>
                      <Field label="یادداشت"><input className="input" value={entry.note} onChange={e => setEntry({ ...entry, note: e.target.value })} /></Field>
                    </div>
                    {entry.type === 'settle' && (
                      <Field label="روش دریافت تسویه">
                        <div style={{ display: 'flex', gap: 6 }}>
                          <button className={settleMethod === 'cash' ? 'btn btn-primary btn-sm' : 'btn btn-ghost btn-sm'} onClick={() => setSettleMethod('cash')}>💵 نقدی</button>
                          <button className={settleMethod === 'card' ? 'btn btn-primary btn-sm' : 'btn btn-ghost btn-sm'} onClick={() => setSettleMethod('card')}>💳 کارت‌خوان</button>
                        </div>
                      </Field>
                    )}
                    <button className="btn btn-primary" disabled={busy} onClick={submitEntry} style={{ width: '100%', minHeight: 46, fontWeight: 900 }}>
                      {busy ? '…' : entry.type === 'debt' ? 'ثبت بدهی' : 'ثبت تسویه (به صندوق اضافه می‌شود)'}
                    </button>
                  </>
                )}
                {!isAdmin && <div style={{ fontSize: 12, color: 'var(--muted)', marginBottom: 10 }}>ثبت بدهی/تسویه فقط توسط مدیر انجام می‌شود — نمایش برای پرسنل فقط خواندنی است.</div>}

                <div style={{ borderTop: '1px solid var(--line)', marginTop: 14, paddingTop: 12 }}>
                  {detailRows.length === 0 ? <div style={{ fontSize: 12, color: 'var(--muted)' }}>گردشی ثبت نشده.</div> : (
                    <div style={{ display: 'grid', gap: 6 }}>
                      {detailRows.map(l => {
                        const isReversed = reversedIds.has(l.id)
                        const canReverse = l.type === 'debt' && !l.ref_sale_id && !isReversed
                        return (
                          <div key={l.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, background: 'var(--surface2)', border: '1px solid var(--line)', borderRadius: 11, padding: '8px 11px', flexWrap: 'wrap', opacity: isReversed ? .6 : 1 }}>
                            <div style={{ minWidth: 0, flex: 1 }}>
                              <div style={{ fontSize: 12.5, fontWeight: 800 }}>
                                <span style={{ color: l.amount > 0 ? '#ff6b7a' : 'var(--accent)' }}>{l.amount > 0 ? '+' : ''}{fa(l.amount)} ت</span>
                                {' '}· {LEDGER_LABEL[l.type] || l.type}{l.note ? ` — ${l.note}` : ''}
                                {isReversed && <span className="badge" style={{ fontSize: 9, color: '#ffb84d', marginInlineStart: 6 }}>برگشت خورده</span>}
                                {(l as any).reversed_of && <span className="badge" style={{ fontSize: 9, marginInlineStart: 6 }}>برگشتِ یک قلم</span>}
                              </div>
                              <div style={{ fontSize: 10.5, color: 'var(--muted)', marginTop: 2 }}>{faDT(l.created_at)} · ثبت‌کننده: {l.profiles?.username || '—'}{l.ref_sale_id ? ' · خرید بوفه' : ''}</div>
                            </div>
                            {isAdmin && canReverse && <button className="btn btn-ghost btn-sm" style={{ color: '#ffb84d' }} onClick={() => setReverseTarget(l)}>برگشت این خرید</button>}
                          </div>
                        )
                      })}
                    </div>
                  )}
                </div>
              </div>
            )}
          </>
        )}
      </Modal>

      {/* ویرایش فروش (مودال مشترک) */}
      <SaleEditModal sale={editSale} personName={detail?.name} onClose={() => setEditSale(null)} onSaved={() => { setEditSale(null); setMsg({ t: '✅ فروش ویرایش شد — موجودی و بدهی/صندوق اصلاح شد', ok: true }); load() }} />

      {/* تأییدها */}
      <Confirm
        open={!!cancelTarget}
        title="لغو خرید بوفه"
        text={<>خرید <b style={{ color: 'var(--text)' }}>{cancelTarget ? fa(cancelTarget.total) : 0} تومان</b> این شخص لغو شود؟ موجودی انبار برمی‌گردد و بدهی/صندوق اصلاح می‌شود؛ رکورد در تاریخچه می‌ماند.</>}
        confirmLabel="بله، لغو شود"
        danger
        busy={busy}
        onCancel={() => setCancelTarget(null)}
        onConfirm={doCancelSale}
      />
      <Confirm
        open={!!reverseTarget}
        title="برگشت خرید دستی"
        text={<>قلم <b style={{ color: 'var(--text)' }}>{reverseTarget ? fa(Math.abs(reverseTarget.amount)) : 0} تومان</b> برگشت خورده و از بدهی شخص کم می‌شود؛ قلم اصلی و قلم برگشت هر دو در گردش حساب می‌مانند.</>}
        confirmLabel="بله، برگشت شود"
        danger
        busy={busy}
        onCancel={() => setReverseTarget(null)}
        onConfirm={doReverse}
      />
    </div>
  )
}
