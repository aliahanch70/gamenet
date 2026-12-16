import { useEffect, useState } from 'react'
import { supabase } from '../../lib/supabase'
import { fa, type CafeSale, type CafeProduct } from '../../lib/cafe'
import { Modal, Field, Msg, Empty } from './ui'

type PayMode = 'cash' | 'card' | 'credit' | 'mixed'
type PayField = 'cash' | 'card' | 'credit'
type EditLine = { key: string; product_id: string | null; name: string; qty: number; price: number; cost: number }

function amountsFor(mode: PayMode, manual: Record<PayField, string>, payable: number): Record<PayField, number> {
  if (mode === 'mixed') return { cash: Number(manual.cash) || 0, card: Number(manual.card) || 0, credit: Number(manual.credit) || 0 }
  if (mode === 'cash') return { cash: payable, card: 0, credit: 0 }
  if (mode === 'card') return { cash: 0, card: payable, credit: 0 }
  return { cash: 0, card: 0, credit: payable }
}

/** مودال ویرایش فروش ثبت‌شده — مشترک بین «فروش‌های اخیر» و «پروفایل شخص» */
export default function SaleEditModal({ sale, personName, onClose, onSaved }:{
  sale: CafeSale | null
  personName?: string
  onClose: () => void
  onSaved: () => void
}){
  const [products, setProducts] = useState<CafeProduct[]>([])
  const [lines, setLines] = useState<EditLine[]>([])
  const [mode, setMode] = useState<PayMode>('credit')
  const [manual, setManual] = useState<Record<PayField, string>>({ cash: '', card: '', credit: '' })
  const [discount, setDiscount] = useState('')
  const [addId, setAddId] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)

  useEffect(() => {
    if (!sale) return
    setLines((sale.cafe_sale_items || []).map(it => ({
      key: it.product_id || ('legacy-' + it.id), product_id: it.product_id, name: it.product_name,
      qty: it.qty, price: it.unit_price, cost: it.unit_cost,
    })))
    let c = Number(sale.cash_amount) || 0, d = Number(sale.card_amount) || 0, cr = Number(sale.credit_amount) || 0
    if (c + d + cr === 0 && Number(sale.total) > 0) {
      if (sale.method === 'cash') c = Number(sale.total); else if (sale.method === 'card') d = Number(sale.total); else cr = Number(sale.total)
    }
    const active = [c > 0, d > 0, cr > 0].filter(Boolean).length
    setMode(active > 1 ? 'mixed' : cr > 0 ? 'credit' : d > 0 ? 'card' : 'cash')
    setManual({ cash: String(c || ''), card: String(d || ''), credit: String(cr || '') })
    setDiscount(String(sale.discount || 0) === '0' ? '' : String(sale.discount || 0))
    setAddId(''); setErr(null)
  }, [sale])

  useEffect(() => {
    if (!sale) return
    supabase.from('cafe_products').select('*').eq('is_active', true).order('name')
      .then(({ data }) => setProducts((data as CafeProduct[]) || []))
  }, [sale])

  const subtotal = lines.reduce((s, l) => s + l.qty * l.price, 0)
  const disc = Math.min(Number(discount) || 0, subtotal)
  const payable = subtotal - disc
  const pay = amountsFor(mode, manual, payable)
  const remainder = payable - (pay.cash + pay.card + pay.credit)

  const setLineQty = (key: string, qn: number) => setLines(ls => qn < 1 ? ls.filter(l => l.key !== key) : ls.map(l => l.key === key ? { ...l, qty: qn } : l))
  const setLinePrice = (key: string, v: number) => setLines(ls => ls.map(l => l.key === key ? { ...l, price: Math.max(0, v) } : l))

  const addLine = () => {
    const p = products.find(x => x.id === addId)
    if (!p) return
    setLines(ls => {
      const ex = ls.find(l => l.product_id === p.id)
      if (ex) return ls.map(l => l.product_id === p.id ? { ...l, qty: l.qty + 1 } : l)
      return [...ls, { key: p.id, product_id: p.id, name: p.name, qty: 1, price: p.sell_price, cost: p.buy_price }]
    })
    setAddId('')
  }

  const submit = async () => {
    if (!sale) return
    if (!lines.length) { setErr('فروش باید حداقل یک قلم داشته باشد'); return }
    if (remainder !== 0) { setErr(remainder > 0 ? `پرداخت ناقص است — ${fa(remainder)} ت مانده` : 'مجموع پرداخت بیش از مبلغ است'); return }
    setBusy(true); setErr(null)
    const { error } = await supabase.rpc('cafe_edit_sale', {
      p_sale_id: sale.id,
      p_items: lines.map(l => ({ product_id: l.product_id, product_name: l.name, qty: l.qty, unit_price: l.price, unit_cost: l.cost })),
      p_payments: { cash: pay.cash, card: pay.card, credit: pay.credit },
      p_discount: disc,
      p_person_id: sale.person_id || null,
      p_person_name: sale.person_name || null,
    })
    setBusy(false)
    if (error) { setErr(error.message); return }
    onSaved()
  }

  const segRow = (
    <div className="cafe-seg">
      {([['cash', '💵\nنقدی'], ['card', '💳\nکارت‌خوان'], ['credit', '📒\nنسیه'], ['mixed', '◐\nترکیبی']] as [PayMode, string][]).map(([m, label]) => (
        <button key={m} className={mode === m ? 'on' : ''} onClick={() => setMode(m)}>{label}</button>
      ))}
    </div>
  )

  return (
    <Modal open={!!sale} onClose={onClose} title={sale ? `ویرایش خرید — ${fa(sale.total)} تومان` : 'ویرایش خرید'} wide>
      {sale && (
        <>
          <div style={{ fontSize: 12, color: 'var(--muted)', marginBottom: 10, lineHeight: 1.9 }}>
            مشتری: <b style={{ color: 'var(--text)' }}>{personName || sale.person_name || sale.cafe_people?.name || '—'}</b> · اقلام، تعداد، قیمت یا روش پرداخت را عوض کنید؛ موجودی انبار و بدهی/صندوق در همان لحظه اصلاح می‌شود.
          </div>
          {err && <Msg text={err} tone="err" />}

          <div style={{ display: 'grid', gap: 7 }}>
            {lines.map(l => (
              <div key={l.key} className="cafe-line">
                <div className="nm">
                  <div style={{ fontWeight: 900, fontSize: 12.5 }}>{l.name}</div>
                  {!l.product_id && <div style={{ fontSize: 10, color: '#ffb84d' }}>محصول حذف‌شده — بدون اثر انبار</div>}
                </div>
                <button className="cafe-step" onClick={() => setLineQty(l.key, l.qty - 1)}>−</button>
                <span style={{ fontWeight: 950, minWidth: 20, textAlign: 'center' }}>{fa(l.qty)}</span>
                <button className="cafe-step" onClick={() => setLineQty(l.key, l.qty + 1)}>+</button>
                <input className="input" type="number" min={0} value={l.price} onChange={e => setLinePrice(l.key, Number(e.target.value))} style={{ width: 72, minWidth: 0, flexShrink: 1, padding: '5px 8px', fontSize: 12 }} aria-label="قیمت واحد" />
                <span className="tot" style={{ fontWeight: 900, fontSize: 12.5, textAlign: 'left', color: 'var(--accent)' }}>{fa(l.qty * l.price)} ت</span>
                <button className="btn btn-ghost btn-sm" style={{ color: '#ff6b7a', padding: '4px 8px' }} onClick={() => setLines(ls => ls.filter(x => x.key !== l.key))} aria-label="حذف قلم">✕</button>
              </div>
            ))}
            {lines.length === 0 && <Empty text="همه اقلام حذف شده‌اند — محصول اضافه کنید یا فروش را لغو کنید." />}
          </div>

          <div style={{ display: 'flex', gap: 8, marginTop: 10, flexWrap: 'wrap' }}>
            <select className="input" value={addId} onChange={e => setAddId(e.target.value)} style={{ flex: '1 1 200px', padding: '8px 12px', fontSize: 13 }}>
              <option value="">— افزودن محصول —</option>
              {products.map(p => <option key={p.id} value={p.id}>{p.name} — {fa(p.sell_price)} ت (موجودی {fa(p.stock)})</option>)}
            </select>
            <button className="btn btn-ghost btn-sm" disabled={!addId} onClick={addLine} style={{ minHeight: 40 }}>+ افزودن</button>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(150px,1fr))', gap: 8, marginTop: 10 }}>
            <Field label="تخفیف (تومان)">
              <input className="input" type="number" min={0} value={discount} onChange={e => setDiscount(e.target.value)} placeholder="۰" />
            </Field>
          </div>
          <div style={{ fontSize: 11, color: 'var(--muted)', margin: '4px 0 7px' }}>روش پرداخت</div>
          {segRow}
          {mode === 'mixed' && (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3,1fr)', gap: 6, marginTop: 8 }}>
              {([['cash', '💵 نقدی'], ['card', '💳 کارت'], ['credit', '📒 نسیه']] as [PayField, string][]).map(([f, label]) => (
                <label key={f} style={{ display: 'block' }}>
                  <div style={{ fontSize: 10.5, color: 'var(--muted)', marginBottom: 3 }}>{label}</div>
                  <input className="input" type="number" min={0} inputMode="numeric" value={manual[f]} onChange={e => setManual({ ...manual, [f]: e.target.value })} placeholder="۰" style={{ padding: '8px 10px', fontSize: 13 }} />
                </label>
              ))}
            </div>
          )}
          {mode === 'mixed' && remainder !== 0 && (
            <div style={{ fontSize: 12, color: remainder > 0 ? '#ffb84d' : '#ff6b7a', fontWeight: 800, marginTop: 6 }}>
              {remainder > 0 ? `${fa(remainder)} تومان مانده` : `${fa(-remainder)} تومان اضافه`}
            </div>
          )}

          <div className="cafe-total">
            <span style={{ fontSize: 12, color: 'var(--muted)' }}>مبلغ جدید خرید{payable !== sale.total ? ` (قبلی: ${fa(sale.total)} ت)` : ''}</span>
            <span className="v">{fa(payable)} <span style={{ fontSize: 13 }}>تومان</span></span>
          </div>
          <button className="btn btn-primary" disabled={busy || !lines.length || remainder !== 0} onClick={submit} style={{ width: '100%', minHeight: 50, fontSize: 15, fontWeight: 900, marginTop: 10 }}>
            {busy ? '…' : 'ذخیره تغییرات فروش'}
          </button>
        </>
      )}
    </Modal>
  )
}
