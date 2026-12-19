import { useEffect, useMemo, useState } from 'react'
import { supabase } from '../../lib/supabase'
import { fa, faDT, saleMethodLabel, salePersonLabel, type CafeProduct, type CafePerson, type CafeSale } from '../../lib/cafe'
import { Field, Msg, Empty, Modal, Loading, useCafeRefresh } from './ui'
import SaleEditModal from './SaleEditModal'

type CartRow = { qty: number; price: number }
type PayMode = 'cash' | 'card' | 'credit' | 'mixed'
type PayField = 'cash' | 'card' | 'credit'
type Receipt = { at: string; items: { name: string; qty: number; price: number }[]; subtotal: number; discount: number; total: number; method: string; person: string }

function amountsFor(mode: PayMode, manual: Record<PayField, string>, payable: number): Record<PayField, number> {
  if (mode === 'mixed') return { cash: Number(manual.cash) || 0, card: Number(manual.card) || 0, credit: Number(manual.credit) || 0 }
  if (mode === 'cash') return { cash: payable, card: 0, credit: 0 }
  if (mode === 'card') return { cash: 0, card: payable, credit: 0 }
  return { cash: 0, card: 0, credit: payable }
}

/** رسید قابل چاپ/ارسال */
function ReceiptView({ r, onClose }:{ r: Receipt; onClose: () => void }){
  const text =
    `🧾 رسید گیم‌نت\n${faDT(r.at)}\n` +
    r.items.map(i => `• ${i.name} × ${fa(i.qty)} = ${fa(i.qty * i.price)} ت`).join('\n') +
    `\nجمع: ${fa(r.subtotal)} ت` + (r.discount ? `\nتخفیف: ${fa(r.discount)} ت` : '') +
    `\nقابل پرداخت: ${fa(r.total)} ت` +
    `\nپرداخت: ${r.method}` + (r.person ? `\nمشتری: ${r.person}` : '')

  return (
    <Modal open onClose={onClose} title="رسید فروش">
      <div className="receipt-print" style={{ background: '#fff', color: '#111', borderRadius: 14, padding: '16px 18px', direction: 'rtl', fontFamily: 'var(--site-font)' }}>
        <div style={{ textAlign: 'center', borderBottom: '1px dashed #999', paddingBottom: 10, marginBottom: 10 }}>
          <div style={{ fontWeight: 950, fontSize: 17 }}>🧾 گیم‌نت — بوفه</div>
          <div style={{ fontSize: 12, marginTop: 4 }}>{faDT(r.at)}</div>
        </div>
        {r.items.map((i, idx) => (
          <div key={idx} style={{ display: 'flex', justifyContent: 'space-between', fontSize: 13, padding: '3px 0' }}>
            <span>{i.name} × {fa(i.qty)}</span>
            <b>{fa(i.qty * i.price)} ت</b>
          </div>
        ))}
        <div style={{ borderTop: '1px dashed #999', marginTop: 10, paddingTop: 8, fontSize: 13 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between' }}><span>جمع اقلام</span><b>{fa(r.subtotal)} ت</b></div>
          {!!r.discount && <div style={{ display: 'flex', justifyContent: 'space-between' }}><span>تخفیف</span><b>−{fa(r.discount)} ت</b></div>}
          <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 15, marginTop: 4 }}><span>قابل پرداخت</span><b>{fa(r.total)} ت</b></div>
          <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: 2 }}><span>روش پرداخت</span><b>{r.method}</b></div>
          {!!r.person && <div style={{ display: 'flex', justifyContent: 'space-between' }}><span>مشتری</span><b>{r.person}</b></div>}
        </div>
        <div style={{ textAlign: 'center', fontSize: 11, marginTop: 12, color: '#555' }}>با تشکر از خرید شما 🌸</div>
      </div>
      <div style={{ display: 'flex', gap: 8, marginTop: 12, flexWrap: 'wrap' }}>
        <button className="btn btn-primary btn-sm" style={{ flex: 1, minHeight: 44 }} onClick={() => window.print()}>🖨 چاپ رسید</button>
        <a className="btn btn-ghost btn-sm" style={{ flex: 1, minHeight: 44, textDecoration: 'none' }} href={`https://wa.me/?text=${encodeURIComponent(text)}`} target="_blank" rel="noreferrer">📲 ارسال واتساپ</a>
      </div>
    </Modal>
  )
}

export default function CafeSales(){
  const [products, setProducts] = useState<CafeProduct[]>([])
  const [people, setPeople] = useState<CafePerson[]>([])
  const [sales, setSales] = useState<CafeSale[]>([])
  const [loading, setLoading] = useState(true)
  const [q, setQ] = useState('')
  const [cat, setCat] = useState('همه')
  const [cart, setCart] = useState<Record<string, CartRow>>({})
  const [payMode, setPayMode] = useState<PayMode>('cash')
  const [manual, setManual] = useState<Record<PayField, string>>({ cash: '', card: '', credit: '' })
  const [activeField, setActiveField] = useState<PayField>('cash')
  const [discount, setDiscount] = useState('')
  const [personId, setPersonId] = useState('')
  const [personName, setPersonName] = useState('')
  const [personPhone, setPersonPhone] = useState('')
  const [autoRegister, setAutoRegister] = useState(false)
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<{ t: string; ok?: boolean } | null>(null)
  const [expanded, setExpanded] = useState<string | null>(null)
  const [limit, setLimit] = useState(10)
  const [cancelSale, setCancelSale] = useState<CafeSale | null>(null)
  const [cancelReason, setCancelReason] = useState('')
  const [cancelBusy, setCancelBusy] = useState(false)
  const [editSale, setEditSale] = useState<CafeSale | null>(null)
  const [receipt, setReceipt] = useState<Receipt | null>(null)
  const [cartOpen, setCartOpen] = useState(false)
  // فیلتر فروش‌های اخیر
  const [fQ, setFQ] = useState('')
  const [fMethod, setFMethod] = useState<'all' | 'cash' | 'card' | 'credit'>('all')
  const [fToday, setFToday] = useState(false)

  const load = async (lim = limit) => {
    setLoading(true)
    try {
      const [{ data: ps, error: e1 }, { data: ppl, error: e2 }, { data: ss, error: e3 }] = await Promise.all([
        supabase.from('cafe_products').select('*').eq('is_active', true).order('name'),
        supabase.from('cafe_people').select('*').eq('is_active', true).order('name'),
        supabase.from('cafe_sales').select('*, profiles!cafe_sales_created_by_fkey(username), cafe_people(name), cafe_sale_items(*)').order('created_at', { ascending: false }).limit(lim),
      ])
      const firstErr = e1 || e2 || e3
      if (firstErr) setMsg({ t: 'خطا در بارگذاری داده‌ها: ' + firstErr.message, ok: false })
      setProducts((ps as CafeProduct[]) || [])
      setPeople((ppl as CafePerson[]) || [])
      setSales(((((ss as any[]) || []).map(s => ({ ...s, profiles: s.profiles ?? s.cafe_sales_created_by_fkey ?? null })) as CafeSale[])) || [])
    } catch (err: any) {
      console.error('[cafe sales load]', err)
      setMsg({ t: 'خطا در بارگذاری داده‌ها: ' + (err?.message || err), ok: false })
    } finally {
      setLoading(false)
    }
  }
  useEffect(() => { load(limit) }, [limit])
  useCafeRefresh('pos', () => load(limit))

  const cats = useMemo(() => ['همه', ...Array.from(new Set(products.map(p => p.category)))], [products])
  const filtered = products.filter(p =>
    (cat === 'همه' || p.category === cat) && (!q || p.name.includes(q) || p.category.includes(q)),
  )

  const subtotal = Object.entries(cart).reduce((s, [, r]) => s + r.qty * r.price, 0)
  const disc = Math.min(Number(discount) || 0, subtotal)
  const payable = subtotal - disc
  const cartCount = Object.values(cart).reduce((s, r) => s + r.qty, 0)
  const pay = amountsFor(payMode, manual, payable)
  const paidSum = pay.cash + pay.card + pay.credit
  const remainder = payable - paidSum
  const filteredProducts = q ? products.filter(p => p.name.includes(q) || p.category.includes(q)) : products

  // شیت سبد در موبایل: قفل اسکرول صفحه و بستن با Esc
  useEffect(() => {
    if (!cartOpen) return
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setCartOpen(false) }
    window.addEventListener('keydown', onKey)
    return () => {
      document.body.style.overflow = prev
      window.removeEventListener('keydown', onKey)
    }
  }, [cartOpen])

  // اگر سبد خالی شد، شیت موبایل بسته شود
  useEffect(() => {
    if (cartCount === 0 && cartOpen) setCartOpen(false)
  }, [cartCount, cartOpen])

  /** تخفیف درصدی سریع */
  const setPercent = (pct: number) => setDiscount(String(Math.floor(subtotal * pct / 100)))

  const payAll = (m: PayMode) => {
    if (m === 'mixed') { setManual({ cash: '', card: '', credit: '' }) }
    setPayMode(m)
  }
  const presetActive = (m: PayMode) => payable > 0 && paidSum === payable && (m === 'mixed' ? payMode === 'mixed' : payMode === m)

  const addToCart = (p: CafeProduct) => {
    setMsg(null)
    const cur = cart[p.id]?.qty || 0
    if (cur >= p.stock) { setMsg({ t: `موجودی «${p.name}» تمام شده (${fa(p.stock)} عدد)`, ok: false }); return }
    setCart(c => ({ ...c, [p.id]: { qty: cur + 1, price: c[p.id]?.price ?? p.sell_price } }))
  }
  const setQty = (id: string, qn: number) => setCart(c => { const n = { ...c }; if (qn < 1) delete n[id]; else n[id] = { ...n[id], qty: qn }; return n })
  const setPrice = (id: string, v: number) => setCart(c => ({ ...c, [id]: { ...c[id], price: Math.max(0, v) } }))

  const switchMode = (m: PayMode) => {
    if (m === 'mixed' && payMode !== 'mixed') {
      setManual({ cash: String(pay.cash || ''), card: String(pay.card || ''), credit: String(pay.credit || '') })
    }
    setPayMode(m)
  }

  const keyPress = (k: string) => {
    setManual(prev => {
      const cur = prev[activeField]
      if (k === 'del') return { ...prev, [activeField]: cur.slice(0, -1) }
      if (k === 'clear') return { ...prev, [activeField]: '' }
      if (k === 'fill') {
        const others = (activeField === 'cash' ? 0 : Number(prev.cash) || 0) + (activeField === 'card' ? 0 : Number(prev.card) || 0) + (activeField === 'credit' ? 0 : Number(prev.credit) || 0)
        return { ...prev, [activeField]: String(Math.max(0, payable - others)) }
      }
      if (cur.replace(/\D/g, '').length >= 12) return prev
      return { ...prev, [activeField]: (cur === '0' ? '' : cur) + k }
    })
  }

  /** هشدار نام تکراری مشتری */
  const manualName = personName.trim()
  const duplicatePerson = manualName && !personId ? people.find(p => p.name.trim() === manualName) : undefined

  const submit = async () => {
    const items = Object.entries(cart).map(([product_id, r]) => ({ product_id, qty: r.qty, unit_price: r.price }))
    if (!items.length) { setMsg({ t: 'سبد فروش خالی است', ok: false }); return }
    if (remainder !== 0) { setMsg({ t: remainder > 0 ? `مبلغ پرداخت ناقص است — ${fa(remainder)} تومان باقی مانده` : 'مجموع پرداخت‌ها بیش از مبلغ قابل پرداخت است', ok: false }); return }
    if (pay.credit > 0 && !personId && !manualName) { setMsg({ t: 'برای بخش نسیه، مشتری را انتخاب کنید یا نامش را دستی بنویسید', ok: false }); return }
    setBusy(true)
    let pid: string | null = personId || null
    if (manualName && !pid && (pay.credit > 0 || autoRegister)) {
      const { data: newId, error: pErr } = await supabase.rpc('cafe_person_save', { p_id: null, p_name: manualName, p_phone: personPhone.trim() || null, p_note: null, p_is_active: true, p_kind: 'customer' })
      if (pErr) { setBusy(false); setMsg({ t: pErr.message, ok: false }); return }
      pid = newId as string
    }
    const { error } = await supabase.rpc('cafe_record_sale', {
      p_items: items,
      p_payments: { cash: pay.cash, card: pay.card, credit: pay.credit },
      p_person_id: pid,
      p_person_name: manualName || null,
      p_note: note || null,
      p_discount: disc,
    })
    setBusy(false)
    if (error) { setMsg({ t: error.message, ok: false }); return }
    const r: Receipt = {
      at: new Date().toISOString(),
      items: items.map(i => ({ name: products.find(p => p.id === i.product_id)?.name || 'محصول', qty: i.qty, price: i.unit_price })),
      subtotal, discount: disc, total: payable,
      method: payMode === 'mixed' ? 'ترکیبی' : payMode === 'cash' ? 'نقدی' : payMode === 'card' ? 'کارت‌خوان' : 'نسیه',
      person: manualName || people.find(p => p.id === (pid || ''))?.name || '',
    }
    setCart({}); setNote(''); setDiscount(''); setPersonId(''); setPersonName(''); setPersonPhone(''); setAutoRegister(false)
    setManual({ cash: '', card: '', credit: '' }); setPayMode('cash'); setCartOpen(false)
    setMsg({ t: '✅ فروش ثبت شد', ok: true })
    setReceipt(r)
    load(limit)
  }

  const doCancel = async () => {
    if (!cancelSale) return
    setCancelBusy(true)
    const { error } = await supabase.rpc('cafe_cancel_sale', { p_sale_id: cancelSale.id, p_reason: cancelReason || null })
    setCancelBusy(false)
    if (error) { setMsg({ t: error.message, ok: false }); return }
    setCancelSale(null); setCancelReason('')
    setMsg({ t: '↩️ فروش لغو شد — موجودی برگشت خورد و صندوق/بدهی اصلاح شد (رکورد در تاریخچه می‌ماند)', ok: true })
    load(limit)
  }

  const saleReceipt = (s: CafeSale) => setReceipt({
    at: s.created_at,
    items: (s.cafe_sale_items || []).map(i => ({ name: i.product_name, qty: i.qty, price: i.unit_price })),
    subtotal: s.subtotal ?? s.total, discount: Number(s.discount) || 0, total: s.total,
    method: saleMethodLabel(s), person: salePersonLabel(s),
  })

  // فیلتر فروش‌های اخیر
  const shownSales = sales.filter(s => {
    if (fToday && new Date(s.created_at).toDateString() !== new Date().toDateString()) return false
    if (fMethod !== 'all') {
      const c = Number(s.cash_amount) || 0, d = Number(s.card_amount) || 0, cr = Number(s.credit_amount) || 0
      const has = fMethod === 'cash' ? c > 0 : fMethod === 'card' ? d > 0 : cr > 0
      if (!has && s.method !== fMethod) return false
    }
    if (fQ.trim()) {
      const qq = fQ.trim()
      const hay = `${salePersonLabel(s)} ${s.note || ''} ${s.profiles?.username || ''} ${(s.cafe_sale_items || []).map(i => i.product_name).join(' ')}`
      if (!hay.includes(qq)) return false
    }
    return true
  })

  if (loading && !products.length && !sales.length) return <Loading rows={4} />

  const segBtn = (m: PayMode, label: string) => (
    <button key={m} className={payMode === m ? 'on' : ''} onClick={() => switchMode(m)}>{label}</button>
  )

  return (
    <div className="cafe-sales">
      {msg && <Msg text={msg.t} tone={msg.ok ? 'ok' : 'err'} />}

      <div className="card" style={{ padding: 12 }}>
      <div className="cafe-pos">
        {/* ── کاتالوگ محصولات ── */}
        <section className="cafe-catalog">
          <div className="card cafe-searchbar">
            <span style={{ fontSize: 17 }}>🔍</span>
            <input placeholder="جستجوی محصول…" value={q} onChange={e => setQ(e.target.value)} inputMode="search" />
            {cartCount > 0 && <span className="badge cafe-pop" key={cartCount} style={{ color: 'var(--accent)', fontWeight: 900 }}>{fa(cartCount)} قلم در سبد</span>}
          </div>

          <div className="cafe-chips">
            {cats.map(c => (
              <button key={c} className={'cafe-chip' + (cat === c ? ' on' : '')} onClick={() => setCat(c)}>{c}</button>
            ))}
          </div>

          {filtered.length === 0
            ? <div style={{ marginTop: 10 }}><Empty text={q || cat !== 'همه' ? 'محصولی پیدا نشد.' : 'هنوز محصولی ثبت نشده — از بخش «انبار و موجودی» پایین صفحه اضافه کنید.'} /></div>
            : (
              <div className="cafe-grid">
                {filtered.map(p => {
                  const inCart = cart[p.id]?.qty || 0
                  const out = p.stock <= 0
                  return (
                    <button key={p.id} className={'cafe-prod' + (out ? ' out' : '')} onClick={() => addToCart(p)}>
                      {inCart > 0 && <span className="cafe-prod-qty cafe-pop" key={inCart}>×{fa(inCart)}</span>}
                      <span>
                        <span className="nm" style={{ display: 'block' }}>{p.name}</span>
                        <span className="ct">{p.category}</span>
                      </span>
                      <span className="row">
                        <span className="pr">{fa(p.sell_price)} ت</span>
                        <span className={'st' + (out ? ' zero' : p.stock <= p.low_stock ? ' low' : '')}>{out ? 'ناموجود' : `${fa(p.stock)} عدد`}</span>
                      </span>
                    </button>
                  )
                })}
              </div>
            )}
        </section>

        {/* ── سبد + پرداخت ── */}
        <div
          className={'cafe-cart-backdrop' + (cartOpen ? ' open' : '')}
          onClick={() => setCartOpen(false)}
          aria-hidden="true"
        />
        <aside id="cafe-cart-box" className={'card cafe-cart' + (cartOpen ? ' open' : '')}>
          <div className="cafe-cart-head">
            <span style={{ fontSize: 18 }}>🛒</span>
            <h3>سبد فروش</h3>
            {cartCount > 0 && (
              <button className="btn btn-ghost btn-sm" style={{ color: '#ff6b7a' }} onClick={() => { setCart({}); setDiscount('') }}>پاک‌کردن</button>
            )}
            <button type="button" className="cafe-cart-close" onClick={() => setCartOpen(false)} aria-label="بستن سبد">✕</button>
          </div>

          <div className="cafe-cart-scroll">
          {Object.keys(cart).length === 0 ? (
            <div style={{ textAlign: 'center', padding: '22px 8px', color: 'var(--muted)', fontSize: 12.5, lineHeight: 2 }}>
              <div style={{ fontSize: 34 }}>🧺</div>
              روی محصول کلیک کنید تا به سبد اضافه شود
            </div>
          ) : (
            <div style={{ display: 'grid', gap: 7 }}>
              {Object.entries(cart).map(([id, r]) => {
                const p = products.find(x => x.id === id)
                return (
                  <div key={id} className="cafe-line">
                    <div className="nm">
                      <div style={{ fontWeight: 900, fontSize: 12.5 }}>{p?.name || 'محصول'}</div>
                      <div style={{ fontSize: 10, color: 'var(--muted)' }}>موجودی: {fa(p?.stock || 0)}</div>
                    </div>
                    <button className="cafe-step qty-dec" onClick={() => setQty(id, r.qty - 1)} aria-label="کم">−</button>
                    <span className="qty-val">{fa(r.qty)}</span>
                    <button className="cafe-step qty-inc" onClick={() => setQty(id, r.qty + 1)} aria-label="زیاد">+</button>
                    <input className="input qty-price" type="number" min={0} value={r.price} onChange={e => setPrice(id, Number(e.target.value))} aria-label="قیمت واحد" />
                    <span className="tot">{fa(r.qty * r.price)} ت</span>
                  </div>
                )
              })}
            </div>
          )}

          {/* تخفیف + یادداشت */}
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8, marginTop: 12 }}>
            <Field label="تخفیف (تومان)">
              <input className="input" type="number" min={0} value={discount} onChange={e => setDiscount(e.target.value)} placeholder="۰" />
            </Field>
            <Field label="یادداشت"><input className="input" value={note} onChange={e => setNote(e.target.value)} placeholder="میز ۳…" /></Field>
          </div>
          {subtotal > 0 && (
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 4 }}>
              {[10, 20, 50].map(pct => (
                <button key={pct} className="cafe-chip cafe-chip-sm" onClick={() => setPercent(pct)}>{fa(pct)}٪</button>
              ))}
            </div>
          )}

          {/* روش پرداخت */}
          <div style={{ fontSize: 11, color: 'var(--muted)', margin: '4px 0 7px' }}>روش پرداخت</div>
          <div className="cafe-seg">
            {segBtn('cash', '💵\nنقدی')}
            {segBtn('card', '💳\nکارت‌خوان')}
            {segBtn('credit', '📒\nنسیه')}
            {segBtn('mixed', '◐\nترکیبی')}
          </div>

          {payMode === 'mixed' && (
            <div style={{ marginTop: 10, display: 'grid', gap: 8 }}>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3,1fr)', gap: 6 }}>
                {([['cash', '💵 نقدی'], ['card', '💳 کارت'], ['credit', '📒 نسیه']] as [PayField, string][]).map(([f, label]) => (
                  <label key={f} style={{ display: 'block' }}>
                    <div style={{ fontSize: 10.5, color: 'var(--muted)', marginBottom: 3 }}>{label}</div>
                    <input
                      className={'input cafe-pay-field' + (activeField === f ? ' active' : '')}
                      type="number" min={0} inputMode="numeric" value={manual[f]}
                      onFocus={() => setActiveField(f)}
                      onChange={e => setManual({ ...manual, [f]: e.target.value })}
                      placeholder="۰" style={{ padding: '8px 10px', fontSize: 13 }}
                    />
                  </label>
                ))}
              </div>
              <div className="cafe-keypad">
                {['1','2','3','4','5','6','7','8','9'].map(k => (
                  <button key={k} className="cafe-key" onClick={() => keyPress(k)}>{k}</button>
                ))}
                <button className="cafe-key" onClick={() => keyPress('clear')} style={{ fontSize: 13 }}>پاک</button>
                <button className="cafe-key" onClick={() => keyPress('0')}>0</button>
                <button className="cafe-key" onClick={() => keyPress('del')}>⌫</button>
              </div>
              <button className="btn btn-ghost btn-sm" onClick={() => keyPress('fill')}>باقی‌مانده را در فیلد انتخاب‌شده پر کن</button>
              {remainder !== 0 && (
                <div style={{ fontSize: 12, color: remainder > 0 ? '#ffb84d' : '#ff6b7a', fontWeight: 800 }}>
                  {remainder > 0 ? `${fa(remainder)} تومان مانده` : `${fa(-remainder)} تومان اضافه`}
                </div>
              )}
            </div>
          )}

          {/* مشتری — برای همه روش‌های پرداخت */}
          <div style={{ marginTop: 10, display: 'grid', gap: 6 }}>
            <div style={{ fontSize: 11, color: 'var(--muted)' }}>👤 مشتری (اختیاری — نقدی، کارت‌خوان یا نسیه)</div>
            <select className="input" value={personId} onChange={e => setPersonId(e.target.value)} style={{ padding: '8px 12px', fontSize: 13 }}>
              <option value="">— بدون مشتری / انتخاب از اشخاص —</option>
              {people.map(p => <option key={p.id} value={p.id}>{p.name}{p.kind === 'employee' ? ' (کارمند)' : ''}</option>)}
            </select>
            <input className="input" value={personName} onChange={e => setPersonName(e.target.value)} placeholder="یا نام دلخواه بنویسید… (مثلاً آقای رضایی)" style={{ padding: '8px 12px', fontSize: 13 }} />
            {duplicatePerson && (
              <div style={{ fontSize: 11.5, color: '#ffb84d', fontWeight: 700 }}>
                ⚠️ مشتری «{duplicatePerson.name}» از قبل وجود دارد — بهتر است از لیست بالا انتخاب شود تا حساب‌ها قاطی نشوند.
              </div>
            )}
            {manualName && !personId && (
              <>
                <label style={{ display: 'flex', alignItems: 'center', gap: 7, fontSize: 12, color: 'var(--muted)' }}>
                  <input type="checkbox" checked={autoRegister} onChange={e => setAutoRegister(e.target.checked)} />
                  این نام به‌عنوان شخص جدید در «حساب اشخاص» ثبت شود
                </label>
                {(autoRegister || pay.credit > 0) && (
                  <>
                    <input className="input" dir="ltr" value={personPhone} onChange={e => setPersonPhone(e.target.value)} placeholder="تلفن (اختیاری)" style={{ padding: '8px 12px', fontSize: 13 }} />
                    {pay.credit > 0 && <div style={{ fontSize: 11, color: '#ffb84d' }}>برای فروش نسیه، این نام به‌عنوان مشتری جدید ثبت و بدهی برایش ثبت می‌شود.</div>}
                  </>
                )}
              </>
            )}
          </div>

          <div style={{ height: 6 }} />
          </div>

          <div className="cafe-cart-foot">
          <div className="cafe-total">
            <div>
              <div style={{ fontSize: 11, color: 'var(--muted)' }}>
                جمع اقلام: {fa(subtotal)} ت{disc > 0 && <> · تخفیف: <span style={{ color: '#ffb84d' }}>−{fa(disc)} ت</span></>}
              </div>
              <div style={{ fontSize: 11, color: 'var(--muted)' }}>قابل پرداخت</div>
            </div>
            <div className="v">{fa(payable)} <span style={{ fontSize: 13 }}>تومان</span></div>
          </div>

          <button className="btn btn-primary cafe-submit" disabled={busy || cartCount === 0} onClick={submit}>
            {busy ? '…' : cartCount === 0 ? 'سبد خالی است' : 'ثبت فروش'}
          </button>
          </div>
        </aside>
      </div>
      </div>

      {/* ── فروش‌های اخیر ── */}
      <section className="cafe-recent">
        <div className="cafe-recent-head">
          <h3>📋 فروش‌های اخیر</h3>
          <input className="input cafe-recent-search" placeholder="جستجو: مشتری، محصول، ادمین…" value={fQ} onChange={e => setFQ(e.target.value)} />
        </div>
        <div className="cafe-recent-filters">
          <button className={'cafe-chip cafe-chip-sm' + (fMethod === 'all' ? ' on' : '')} onClick={() => setFMethod('all')}>همه</button>
          <button className={'cafe-chip cafe-chip-sm' + (fMethod === 'cash' ? ' on' : '')} onClick={() => setFMethod('cash')}>نقدی</button>
          <button className={'cafe-chip cafe-chip-sm' + (fMethod === 'card' ? ' on' : '')} onClick={() => setFMethod('card')}>کارت‌خوان</button>
          <button className={'cafe-chip cafe-chip-sm' + (fMethod === 'credit' ? ' on' : '')} onClick={() => setFMethod('credit')}>نسیه</button>
          <button className={'cafe-chip cafe-chip-sm' + (fToday ? ' on' : '')} onClick={() => setFToday(v => !v)}>فقط امروز</button>
        </div>
        {sales.length === 0 ? <Empty text="فروشی ثبت نشده." /> : shownSales.length === 0 ? <Empty text="با این فیلترها فروشی نیست." /> : (
          <>
            <div style={{ display: 'grid', gap: 7 }}>
              {shownSales.map(s => {
                const cancelled = s.status === 'cancelled'
                const pl = salePersonLabel(s)
                return (
                  <div key={s.id} className={'cafe-sale-row' + (cancelled ? ' cancelled' : '')}>
                    <div className="cafe-sale-main" onClick={() => setExpanded(expanded === s.id ? null : s.id)}>
                      {pl ? (
                        <div className="cafe-sale-person">👤 {pl}</div>
                      ) : (
                        <div className="cafe-sale-noperson">بدون نام مشتری</div>
                      )}
                      <div className="cafe-sale-amount">
                        <b>{fa(s.total)} ت</b> <span className="badge" style={{ fontSize: 10 }}>{saleMethodLabel(s)}</span>
                        {Number(s.discount) > 0 && <span style={{ color: '#ffb84d', fontSize: 11 }}> · تخفیف {fa(s.discount)} ت</span>}
                        {cancelled && <span className="badge" style={{ fontSize: 10, color: '#ff6b7a' }}>لغوشده</span>}
                      </div>
                      <div className="cafe-sale-meta">
                        {faDT(s.created_at)} · ادمین: {s.profiles?.username || '—'}{s.note ? ` · ${s.note}` : ''}{cancelled && s.cancel_reason ? ` · دلیل لغو: ${s.cancel_reason}` : ''}
                      </div>
                    </div>
                    <div className="cafe-sale-actions">
                      <button className="btn btn-ghost btn-sm" onClick={() => setExpanded(expanded === s.id ? null : s.id)}>جزئیات</button>
                      <button className="btn btn-ghost btn-sm" onClick={() => saleReceipt(s)}>رسید</button>
                      {!cancelled && <button className="btn btn-primary btn-sm" onClick={() => setEditSale(s)}>ویرایش</button>}
                      {!cancelled && <button className="btn btn-ghost btn-sm" onClick={() => { setCancelSale(s); setCancelReason('') }} style={{ color: '#ff6b7a' }}>لغو</button>}
                    </div>
                    {expanded === s.id && (
                      <div className="cafe-sale-detail">
                        {((s as any).cafe_sale_items || []).map((it: any) => (
                          <div key={it.id} className="cafe-sale-detail-row">
                            <span>{it.product_name} × {fa(it.qty)}</span>
                            <span>{fa(it.qty * it.unit_price)} ت</span>
                          </div>
                        ))}
                        <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 6, fontSize: 11, color: 'var(--muted)', marginTop: 2 }}>
                          <span>جمع اقلام: {fa(s.subtotal ?? s.total)} ت{Number(s.discount) > 0 ? ` · تخفیف: ${fa(Number(s.discount) || 0)} ت` : ''} · بهای تمام‌شده: {fa(s.cost_total)} ت</span>
                        </div>
                      </div>
                    )}
                  </div>
                )
              })}
            </div>
            {sales.length >= limit && (
              <button className="btn btn-ghost btn-sm" style={{ marginTop: 10, width: '100%' }} onClick={() => setLimit(l => l + 10)}>نمایش فروش‌های بیشتر</button>
            )}
          </>
        )}
      </section>

      {/* نوار ثابت سبد در موبایل/تبلت */}
      {cartCount > 0 && (
        <div className="cafe-mobilebar">
          <div className="cafe-mobilebar-info">
            <span>🛒 {fa(cartCount)} قلم در سبد</span>
            <b>{fa(payable)} ت</b>
          </div>
          <button type="button" onClick={() => setCartOpen(true)}>مشاهده و پرداخت</button>
        </div>
      )}

      {/* مودال لغو فروش */}
      <Modal open={!!cancelSale} onClose={() => setCancelSale(null)} title="لغو فروش و برگشت وجه">
        <div style={{ fontSize: 12.5, color: 'var(--muted)', lineHeight: 1.9, marginBottom: 10 }}>
          فروش <b style={{ color: 'var(--text)' }}>{cancelSale ? fa(cancelSale.total) : 0} تومان</b> لغو می‌شود: موجودی کالا برمی‌گردد،
          مبالغ نقدی/کارت‌خوان از صندوق برگشت داده می‌شود و بدهی نسیه اصلاح می‌گردد. رکورد فروش حذف نمی‌شود و در تاریخچه باقی می‌ماند.
        </div>
        <Field label="دلیل لغو (اختیاری)">
          <input className="input" value={cancelReason} onChange={e => setCancelReason(e.target.value)} placeholder="مثلاً اشتباه ثبت یا برگشت مشتری" />
        </Field>
        <button className="btn btn-primary" disabled={cancelBusy} onClick={doCancel} style={{ width: '100%', background: '#dc2626', borderColor: 'transparent', color: '#fff', minHeight: 48 }}>
          {cancelBusy ? '…' : 'بله، فروش لغو شود'}
        </button>
      </Modal>

      {/* ویرایش فروش */}
      <SaleEditModal sale={editSale} onClose={() => setEditSale(null)} onSaved={() => { setEditSale(null); setMsg({ t: '✅ فروش ویرایش شد', ok: true }); load(limit) }} />

      {/* رسید */}
      {receipt && <ReceiptView r={receipt} onClose={() => setReceipt(null)} />}
    </div>
  )
}
