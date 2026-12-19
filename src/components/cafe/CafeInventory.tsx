import { useEffect, useState } from 'react'
import { supabase } from '../../lib/supabase'
import { useAuth } from '../../contexts/AuthContext'
import { fa, faDT, type CafeProduct, type CafeStockMove } from '../../lib/cafe'
import { Modal, Field, Msg, Empty, Confirm, Loading, useCafeRefresh } from './ui'

const CATS = ['نوشیدنی', 'خوراکی', 'تنقلات', 'عمومی']

export default function CafeInventory(){
  const { isAdmin } = useAuth() as any
  const [products, setProducts] = useState<CafeProduct[]>([])
  const [msg, setMsg] = useState<{ t: string; ok?: boolean } | null>(null)
  const [busy, setBusy] = useState(false)
  const [q, setQ] = useState('')
  const [catFilter, setCatFilter] = useState('همه')
  const [lowOnly, setLowOnly] = useState(false)
  const [openForm, setOpenForm] = useState(false)
  const [editId, setEditId] = useState<string | null>(null)
  const [form, setForm] = useState({ name: '', category: CATS[0], buy_price: '', sell_price: '', stock: '0', low_stock: '5', is_active: true })
  const [stockInId, setStockInId] = useState<string | null>(null)
  const [stockIn, setStockIn] = useState({ qty: '', buy_price: '', note: '', pay_cash: true })
  const [movesFor, setMovesFor] = useState<string | null>(null)
  const [moves, setMoves] = useState<CafeStockMove[]>([])
  const [loading, setLoading] = useState(true)
  const [delProduct, setDelProduct] = useState<CafeProduct | null>(null)
  const [adjustId, setAdjustId] = useState<string | null>(null)
  const [adjust, setAdjust] = useState({ qty: '', reason: '' })

  const load = async () => {
    setLoading(true)
    const { data } = await supabase.from('cafe_products').select('*').order('is_active', { ascending: false }).order('name')
    setLoading(false)
    setProducts((data as CafeProduct[]) || [])
  }
  useEffect(() => { load() }, [])
  useCafeRefresh('stock', load)

  const openNew = () => {
    setEditId(null)
    setForm({ name: '', category: CATS[0], buy_price: '', sell_price: '', stock: '0', low_stock: '5', is_active: true })
    setOpenForm(true)
  }
  const openEdit = (p: CafeProduct) => {
    setEditId(p.id)
    setForm({ name: p.name, category: p.category, buy_price: String(p.buy_price), sell_price: String(p.sell_price), stock: String(p.stock), low_stock: String(p.low_stock), is_active: p.is_active })
    setOpenForm(true)
  }

  const save = async () => {
    setBusy(true)
    const { error } = await supabase.rpc('cafe_save_product', {
      p_id: editId, p_name: form.name, p_category: form.category,
      p_buy_price: Number(form.buy_price) || 0, p_sell_price: Number(form.sell_price) || 0,
      p_stock: editId ? 0 : (Number(form.stock) || 0), p_low_stock: Number(form.low_stock) || 0, p_is_active: form.is_active,
    })
    setBusy(false)
    if (error) { setMsg({ t: error.message, ok: false }); return }
    setOpenForm(false)
    setMsg({ t: editId ? '✅ محصول ویرایش شد' : '✅ محصول اضافه شد', ok: true })
    load()
  }

  const doDelete = async () => {
    if (!delProduct) return
    setBusy(true)
    const { error } = await supabase.rpc('cafe_delete_product', { p_product_id: delProduct.id })
    setBusy(false)
    if (error) setMsg({ t: error.message, ok: false })
    else { setMsg({ t: '⏸ محصول غیرفعال شد (تاریخچه‌اش حفظ می‌شود و از فروش حذف می‌گردد)', ok: true }); load() }
    setDelProduct(null)
  }

  const doAdjust = async () => {
    if (!adjustId) return
    setBusy(true)
    const { error } = await supabase.rpc('cafe_stock_adjust', {
      p_product_id: adjustId, p_new_qty: Number(adjust.qty) || 0, p_reason: adjust.reason || null,
    })
    setBusy(false)
    if (error) { setMsg({ t: error.message, ok: false }); return }
    setAdjustId(null); setAdjust({ qty: '', reason: '' })
    setMsg({ t: '📋 موجودی طبق شمارش واقعی تعدیل شد (اختلاف در گردش کالا ثبت شد)', ok: true })
    load()
  }

  const doStockIn = async () => {
    if (!stockInId) return
    setBusy(true)
    const { error } = await supabase.rpc('cafe_stock_in', {
      p_product_id: stockInId, p_qty: Number(stockIn.qty) || 0,
      p_buy_price: stockIn.buy_price ? Number(stockIn.buy_price) : null,
      p_note: stockIn.note || null, p_pay_cash: stockIn.pay_cash,
    })
    setBusy(false)
    if (error) { setMsg({ t: error.message, ok: false }); return }
    setStockInId(null); setStockIn({ qty: '', buy_price: '', note: '', pay_cash: true })
    setMsg({ t: '📥 ورود کالا ثبت شد' + (stockIn.pay_cash ? ' — وجه خرید از صندوق کسر شد' : ''), ok: true })
    load()
  }

  const showMoves = async (id: string) => {
    if (movesFor === id) { setMovesFor(null); return }
    setMovesFor(id)
    const { data } = await supabase.from('cafe_stock_moves').select('*, profiles(username)').eq('product_id', id).order('created_at', { ascending: false }).limit(10)
    setMoves((data as CafeStockMove[]) || [])
  }

  const cats = Array.from(new Set(products.map(p => p.category).filter(Boolean)))
  const activeProducts = products.filter(p => p.is_active)
  const lowCount = activeProducts.filter(p => p.stock <= p.low_stock).length
  const stockValue = activeProducts.reduce((s, p) => s + Number(p.stock || 0) * Number(p.buy_price || 0), 0)
  const filtered = products.filter(p => {
    if (catFilter !== 'همه' && p.category !== catFilter) return false
    if (lowOnly && !(p.is_active && p.stock <= p.low_stock)) return false
    if (q && !p.name.includes(q) && !p.category.includes(q)) return false
    return true
  })

  if (loading && !products.length) return <Loading rows={4} />

  return (
    <div className="inv-wrap">
      {msg && <Msg text={msg.t} tone={msg.ok ? 'ok' : 'err'} />}

      <div className="inv-stats">
        <div className="card inv-stat">
          <span className="inv-stat-ic">📦</span>
          <div><span>کالاهای فعال</span><b>{fa(activeProducts.length)}</b></div>
        </div>
        <div className={'card inv-stat' + (lowCount ? ' warn' : '')}>
          <span className="inv-stat-ic">⚠️</span>
          <div><span>کمبود موجودی</span><b>{fa(lowCount)}</b></div>
        </div>
        <div className="card inv-stat">
          <span className="inv-stat-ic">💰</span>
          <div><span>ارزش انبار</span><b>{fa(stockValue)} <small style={{ fontSize: 10, fontWeight: 700, color: 'var(--muted)' }}>ت</small></b></div>
        </div>
      </div>

      <div className="inv-toolbar">
        <div className="card cafe-searchbar inv-search">
          <span style={{ fontSize: 16 }}>🔍</span>
          <input placeholder="جستجوی محصول یا دسته…" value={q} onChange={e => setQ(e.target.value)} />
        </div>
        {isAdmin && <button className="btn btn-primary btn-sm inv-add-btn" onClick={openNew}>+ محصول جدید</button>}
      </div>
      {!isAdmin && <div className="cd-note">نمایش فقط‌خواندنی — افزودن/ویرایش محصول فقط توسط مدیر انجام می‌شود.</div>}

      <div className="cafe-chips inv-chips">
        <button type="button" className={'cafe-chip' + (catFilter === 'همه' ? ' on' : '')} onClick={() => setCatFilter('همه')}>همه</button>
        {cats.map(c => (
          <button key={c} type="button" className={'cafe-chip' + (catFilter === c ? ' on' : '')} onClick={() => setCatFilter(c)}>{c}</button>
        ))}
        <button type="button" className={'cafe-chip' + (lowOnly ? ' on' : '')} onClick={() => setLowOnly(v => !v)}>⚠️ کمبود موجودی {fa(lowCount)}</button>
      </div>

      {filtered.length === 0 ? <Empty text="محصولی با این فیلتر پیدا نشد." /> : (
        <div className="inv-list">
          {filtered.map(p => {
            const low = p.stock <= p.low_stock
            const lowTone = p.stock === 0 ? 'zero' : 'low'
            return (
              <div key={p.id} className={'card inv-card' + (low && p.is_active ? ' low' : '')} style={{ opacity: p.is_active ? 1 : .55 }}>
                <div className="inv-main">
                  <div className="inv-info">
                    <div className="inv-name">
                      {p.name}
                      {!p.is_active && <span className="badge" style={{ fontSize: 9.5 }}>غیرفعال</span>}
                      {low && p.is_active && <span className="badge" style={{ fontSize: 9.5, color: p.stock === 0 ? '#ff6b7a' : '#ffb84d' }}>{p.stock === 0 ? 'ناموجود' : 'کمبود موجودی'}</span>}
                    </div>
                    <div className="inv-meta">
                      {p.category} · خرید {fa(p.buy_price)} ت · فروش {fa(p.sell_price)} ت · هشدار زیر {fa(p.low_stock)}
                    </div>
                  </div>
                  <div className="inv-stock">
                    <span>موجودی</span>
                    <b className={low && p.is_active ? lowTone : ''}>{fa(p.stock)}</b>
                  </div>
                </div>
                <div className="inv-actions">
                  <button className="btn btn-ghost btn-sm" onClick={() => showMoves(p.id)}>📜 گردش</button>
                  {isAdmin && (
                    <>
                      <button className="btn btn-ghost btn-sm" onClick={() => { setStockInId(p.id); setStockIn({ qty: '', buy_price: String(p.buy_price), note: '', pay_cash: true }) }}>📥 ورود کالا</button>
                      <button className="btn btn-ghost btn-sm" onClick={() => { setAdjustId(p.id); setAdjust({ qty: String(p.stock), reason: '' }) }}>⚖️ تعدیل موجودی</button>
                      <button className="btn btn-ghost btn-sm" onClick={() => openEdit(p)}>✏️ ویرایش</button>
                      <button className="btn btn-ghost btn-sm" onClick={() => setDelProduct(p)} style={{ color: '#ff6b7a' }}>غیرفعال‌سازی</button>
                    </>
                  )}
                </div>
                {movesFor === p.id && (
                  <div className="inv-moves">
                    {moves.length === 0 ? <div style={{ fontSize: 11, color: 'var(--muted)' }}>گردشی ثبت نشده.</div> : moves.map(m => (
                      <div key={m.id} className="inv-move">
                        <span>
                          <b style={{ color: m.qty > 0 ? 'var(--accent)' : '#ff6b7a' }}>{m.qty > 0 ? '+' : ''}{fa(m.qty)}</b>
                          {' '}{m.reason || '—'}
                        </span>
                        <span style={{ color: 'var(--muted)' }}>{faDT(m.created_at)} · {m.profiles?.username || '—'}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )
          })}
        </div>
      )}

      {/* فرم محصول */}
      <Modal open={openForm} onClose={() => setOpenForm(false)} title={editId ? 'ویرایش محصول' : 'محصول جدید'}>
        <Field label="نام محصول"><input className="input" value={form.name} onChange={e => setForm({ ...form, name: e.target.value })} /></Field>
        <Field label="دسته‌بندی (از لیست انتخاب یا جدید بنویسید)">
          <input className="input" list="cafe-cat-list" value={form.category} onChange={e => setForm({ ...form, category: e.target.value })} placeholder="مثلاً نوشیدنی" />
          <datalist id="cafe-cat-list">
            {Array.from(new Set([...CATS, ...products.map(p => p.category)])).map(c => <option key={c} value={c} />)}
          </datalist>
        </Field>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(140px,1fr))', gap: 8 }}>
          <Field label="قیمت خرید (تومان)"><input className="input" type="number" min={0} value={form.buy_price} onChange={e => setForm({ ...form, buy_price: e.target.value })} /></Field>
          <Field label="قیمت فروش (تومان)"><input className="input" type="number" min={0} value={form.sell_price} onChange={e => setForm({ ...form, sell_price: e.target.value })} /></Field>
          {!editId && <Field label="موجودی اولیه"><input className="input" type="number" min={0} value={form.stock} onChange={e => setForm({ ...form, stock: e.target.value })} /></Field>}
          <Field label="هشدار کمبود (عدد)"><input className="input" type="number" min={0} value={form.low_stock} onChange={e => setForm({ ...form, low_stock: e.target.value })} /></Field>
        </div>
        <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12, marginBottom: 12 }}>
          <input type="checkbox" checked={form.is_active} onChange={e => setForm({ ...form, is_active: e.target.checked })} />
          فعال (در صفحه فروش نمایش داده شود)
        </label>
        {editId && <div style={{ fontSize: 10, color: 'var(--muted)', marginBottom: 10 }}>موجودی فقط از طریق «ورود کالا» یا ثبت فروش تغییر می‌کند.</div>}
        <button className="btn btn-primary" disabled={busy} onClick={save} style={{ width: '100%', minHeight: 46 }}>{busy ? '…' : 'ذخیره'}</button>
      </Modal>

      {/* ورود کالا */}
      <Modal open={!!stockInId} onClose={() => setStockInId(null)} title="ورود کالا به انبار">
        <Field label="تعداد ورودی"><input className="input" type="number" min={1} value={stockIn.qty} onChange={e => setStockIn({ ...stockIn, qty: e.target.value })} /></Field>
        <Field label="قیمت خرید واحد (تومان) — خالی = بدون تغییر"><input className="input" type="number" min={0} value={stockIn.buy_price} onChange={e => setStockIn({ ...stockIn, buy_price: e.target.value })} /></Field>
        <Field label="یادداشت"><input className="input" value={stockIn.note} onChange={e => setStockIn({ ...stockIn, note: e.target.value })} /></Field>
        <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12, marginBottom: 12 }}>
          <input type="checkbox" checked={stockIn.pay_cash} onChange={e => setStockIn({ ...stockIn, pay_cash: e.target.checked })} />
          خرید نقدی است (از صندوق کسر شود)
        </label>
        <button className="btn btn-primary" disabled={busy} onClick={doStockIn} style={{ width: '100%', minHeight: 46 }}>{busy ? '…' : 'ثبت ورود'}</button>
      </Modal>

      {/* تعدیل موجودی (انبارگردانی) */}
      <Modal open={!!adjustId} onClose={() => setAdjustId(null)} title="تعدیل موجودی — انبارگردانی">
        <div style={{ fontSize: 12, color: 'var(--muted)', marginBottom: 10, lineHeight: 1.8 }}>
          تعداد واقعی شمارش‌شده را وارد کنید؛ اختلاف با موجودی سیستم به‌صورت خودکار در گردش کالا ثبت می‌شود.
        </div>
        <Field label="موجودی واقعی (عدد)"><input className="input" type="number" min={0} value={adjust.qty} onChange={e => setAdjust({ ...adjust, qty: e.target.value })} /></Field>
        <Field label="دلیل تعدیل"><input className="input" value={adjust.reason} onChange={e => setAdjust({ ...adjust, reason: e.target.value })} placeholder="مثلاً انبارگردانی پایان هفته / شکستگی" /></Field>
        <button className="btn btn-primary" disabled={busy} onClick={doAdjust} style={{ width: '100%', minHeight: 46 }}>{busy ? '…' : 'ثبت تعدیل'}</button>
      </Modal>

      <Confirm
        open={!!delProduct}
        title="غیرفعال‌سازی محصول"
        text={<>محصول «<b style={{ color: 'var(--text)' }}>{delProduct?.name}</b>» غیرفعال می‌شود و دیگر در صفحه فروش نمایش داده نمی‌شود؛ اما تاریخچه فروش و گردش کالای آن حفظ خواهد شد.</>}
        confirmLabel="بله، غیرفعال شود"
        danger
        busy={busy}
        onCancel={() => setDelProduct(null)}
        onConfirm={doDelete}
      />
    </div>
  )
}
