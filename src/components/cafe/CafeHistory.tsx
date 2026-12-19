import { useEffect, useMemo, useRef, useState } from 'react'
import { supabase } from '../../lib/supabase'
import { fa, faDT, TABLE_LABEL, ACTION_LABEL, LEDGER_LABEL, saleMethodLabel, salePersonLabel, type CafeSale, type CafeLedger, type CafeAudit } from '../../lib/cafe'
import { Empty, Msg, Loading, useCafeRefresh } from './ui'

type Filter = 'all' | 'sales' | 'people' | 'audit'
type HRow = { kind: 'sale' | 'person' | 'audit'; at: string; data: any }

/** خلاصه خوانا برای یک رکورد audit */
function summarize(t: string, d: any): string {
  if (!d) return '—'
  switch (t) {
    case 'cafe_products': return `${d.name} (موجودی ${fa(d.stock)})`
    case 'cafe_people': return `${d.name}${d.kind === 'employee' ? ' (کارمند)' : ''}`
    case 'cafe_sales': return `فروش ${fa(d.total)} ت${d.person_name ? ' — ' + d.person_name : ''}${d.status === 'cancelled' ? ' (لغوشده)' : ''}`
    case 'cafe_stock_moves': return `${d.qty > 0 ? 'ورود' : 'خروج'} ${fa(Math.abs(d.qty))} — ${d.reason || ''}`
    case 'cafe_cash_moves': return `${d.amount >= 0 ? 'دریافت' : 'پرداخت'} ${fa(Math.abs(d.amount))} ت — ${d.note || ''}`
    case 'cafe_ledger': return `${d.amount >= 0 ? 'بدهی' : 'تسویه'} ${fa(Math.abs(d.amount))} ت — ${d.note || ''}`
    case 'cafe_day_close': return `بستن روز ${d.close_date} — فروش ${fa(d.sales_total)} ت`
    case 'cafe_day_open': return `افتتاح صندوق — ${fa(d.opening_cash)} ت`
    default: return ''
  }
}

const PAGE = 15

export default function CafeHistory(){
  const [filter, setFilter] = useState<Filter>('all')
  const [q, setQ] = useState('')
  const [openId, setOpenId] = useState<string | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [page, setPage] = useState(0)
  const [total, setTotal] = useState(0)
  const [rows, setRows] = useState<HRow[]>([])
  const reqId = useRef(0)

  const load = async (kind: Filter, query: string, p: number) => {
    const id = ++reqId.current
    setLoading(true)
    const { data, error } = await supabase.rpc('cafe_history', { p_kind: kind, p_query: query || null, p_limit: PAGE, p_offset: p * PAGE })
    if (id !== reqId.current) return
    setLoading(false)
    if (error) { setErr(error.message); setRows([]); setTotal(0); return }
    setErr(null)
    const res = data as { total: number; rows: HRow[] } | null
    setRows(res?.rows || [])
    setTotal(res?.total || 0)
  }
  useEffect(() => { load(filter, q, page) }, [filter, page])
  // جستجو با تاخیر کوتاه (debounce)
  useEffect(() => {
    const t = window.setTimeout(() => { if (page === 0) load(filter, q, 0); else setPage(0) }, 450)
    return () => window.clearTimeout(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q])

  const pages = Math.max(1, Math.ceil(total / PAGE))
  useCafeRefresh('history', () => { load(filter, q, page) })
  const filterKey = (r: HRow) => r.kind === 'sale' ? 's' + r.data.id : r.kind === 'person' ? 'p' + r.data.id : 'a' + r.data.id

  const FILTERS: { k: Filter; label: string }[] = [
    { k: 'all', label: 'همه' },
    { k: 'sales', label: '🧾 فروش‌ها' },
    { k: 'people', label: '👤 اشخاص' },
    { k: 'audit', label: '🛠 تغییرات سیستم' },
  ]

  if (loading && !rows.length) return <Loading rows={4} />

  return (
    <div className="hist-wrap">
      {err && <Msg text={'خطا: ' + err} tone="err" />}

      {/* فیلتر + جستجو */}
      <div className="card hist-toolbar">
        <div className="card cafe-searchbar hist-search">
          <span style={{ fontSize: 15 }}>🔍</span>
          <input placeholder="جستجو: نام شخص، محصول، مبلغ، ادمین…" value={q} onChange={e => setQ(e.target.value)} />
        </div>
        <div className="hist-filters" role="tablist" aria-label="فیلتر تاریخچه">
          {FILTERS.map(f => (
            <button key={f.k} type="button" className={'hist-filter' + (filter === f.k ? ' on' : '')} onClick={() => { setFilter(f.k); setPage(0) }}>
              {f.label}
            </button>
          ))}
        </div>
      </div>
      <div className="hist-info">
        {fa(total)} مورد · جستجو و صفحه‌بندی سمت سرور انجام می‌شود — روی هر ردیف کلیک کنید تا جزئیات باز شود
      </div>

      {rows.length === 0 ? <Empty text={q ? 'موردی با این جستجو نیست.' : 'تراکنشی ثبت نشده.'} /> : (
        <div style={{ display: 'grid', gap: 8 }}>
          {rows.map(r => {
            const id = filterKey(r)
            const isOpen = openId === id
            const toggle = () => setOpenId(isOpen ? null : id)

            if (r.kind === 'sale') {
              const s = r.data as CafeSale
              const cancelled = s.status === 'cancelled'
              const pl = salePersonLabel(s)
              const items = s.cafe_sale_items || []
              return (
                <div key={id} className="hist-row" style={{ opacity: cancelled ? .65 : 1 }}>
                  <span className="hist-ic sale">🧾</span>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap', cursor: 'pointer' }} onClick={toggle}>
                      <b style={{ fontSize: 13.5 }}>فروش {fa(s.total)} ت</b>
                      <span className="hist-pill">{saleMethodLabel(s)}</span>
                      {Number(s.discount) > 0 && <span className="hist-pill" style={{ color: '#ffb84d' }}>تخفیف {fa(s.discount)} ت</span>}
                      {pl && <span className="hist-pill" style={{ color: 'var(--accent)' }}>👤 {pl}</span>}
                      {cancelled && <span className="hist-pill" style={{ color: '#ff6b7a' }}>لغوشده</span>}
                      <span style={{ fontSize: 11, color: 'var(--muted)' }}>{faDT(s.created_at)}</span>
                    </div>
                    <div className="hist-meta">
                      {items.length ? `${fa(items.length)} قلم: ${items.slice(0, 3).map(i => `${i.product_name} ×${fa(i.qty)}`).join('، ')}${items.length > 3 ? '…' : ''} · ` : ''}
                      سود {fa(s.total - s.cost_total)} ت · ثبت‌کننده: {s.profiles?.username || '—'}{s.note ? ` · ${s.note}` : ''}{cancelled && s.cancel_reason ? ` · دلیل لغو: ${s.cancel_reason}` : ''}
                    </div>
                    {isOpen && (
                      <div style={{ marginTop: 8, borderTop: '1px solid var(--line)', paddingTop: 8, display: 'grid', gap: 4 }}>
                        {items.map(it => (
                          <div key={it.id} style={{ display: 'flex', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap', fontSize: 11.5 }}>
                            <span>{it.product_name} × {fa(it.qty)} <span style={{ color: 'var(--muted)' }}>(واحدی {fa(it.unit_price)} ت)</span></span>
                            <span>{fa(it.qty * it.unit_price)} ت · سود {fa(it.qty * (it.unit_price - it.unit_cost))} ت</span>
                          </div>
                        ))}
                        <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 6, fontSize: 11.5, borderTop: '1px dashed var(--line)', paddingTop: 6, marginTop: 2 }}>
                          <span style={{ color: 'var(--muted)' }}>
                            جمع اقلام {fa(s.subtotal ?? s.total)} ت{Number(s.discount) > 0 ? ` − تخفیف ${fa(s.discount)} ت` : ''} · بهای تمام‌شده {fa(s.cost_total)} ت
                            {(Number(s.cash_amount) > 0 || Number(s.card_amount) > 0 || Number(s.credit_amount) > 0)
                              ? ` · پرداخت: ${Number(s.cash_amount) > 0 ? `نقدی ${fa(s.cash_amount)} ت ` : ''}${Number(s.card_amount) > 0 ? `کارت‌خوان ${fa(s.card_amount)} ت ` : ''}${Number(s.credit_amount) > 0 ? `نسیه ${fa(s.credit_amount)} ت` : ''}` : ''}
                          </span>
                          <b style={{ color: 'var(--accent)' }}>سود فروش: {fa(s.total - s.cost_total)} ت</b>
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              )
            }

            if (r.kind === 'person') {
              const l = r.data as CafeLedger
              const debt = l.amount > 0
              return (
                <div key={id} className="hist-row">
                  <span className="hist-ic person">👤</span>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap', cursor: 'pointer' }} onClick={toggle}>
                      <b style={{ fontSize: 13.5 }}>{l.cafe_people?.name || 'شخص'}</b>
                      <span className="hist-pill" style={{ color: debt ? '#ff6b7a' : 'var(--accent)' }}>{LEDGER_LABEL[l.type] || l.type}</span>
                      <b style={{ fontSize: 13.5, color: debt ? '#ff6b7a' : 'var(--accent)' }}>{debt ? '+' : ''}{fa(l.amount)} ت</b>
                      <span style={{ fontSize: 11, color: 'var(--muted)' }}>{faDT(l.created_at)}</span>
                    </div>
                    <div className="hist-meta">
                      {l.note || '—'} · ثبت‌کننده: {l.profiles?.username || '—'}
                      {l.ref_sale_id ? ' · مرتبط با فروش بوفه' : ''}
                    </div>
                    {isOpen && (
                      <div style={{ marginTop: 8, borderTop: '1px solid var(--line)', paddingTop: 8, fontSize: 11.5, color: 'var(--muted)', lineHeight: 2 }}>
                        نوع تراکنش: {LEDGER_LABEL[l.type] || l.type}<br />
                        مبلغ: <b style={{ color: debt ? '#ff6b7a' : 'var(--accent)' }}>{fa(Math.abs(l.amount))} تومان</b> {debt ? '(به بدهی شخص اضافه شد)' : '(از بدهی شخص کم شد)'}<br />
                        یادداشت: {l.note || '—'}<br />
                        ثبت‌کننده: {l.profiles?.username || '—'} · {faDT(l.created_at)}
                      </div>
                    )}
                  </div>
                </div>
              )
            }

            const a = r.data as CafeAudit
            const d = a.new_data || a.old_data
            const ac = a.action === 'delete' ? '#ff6b7a' : a.action === 'update' ? '#ffb84d' : 'var(--accent)'
            return (
              <div key={id} className="hist-row">
                <span className="hist-ic audit">🛠</span>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap', cursor: 'pointer' }} onClick={toggle}>
                    <b style={{ fontSize: 12.5, color: ac }}>{ACTION_LABEL[a.action] || a.action}</b>
                    <span style={{ fontSize: 12.5, fontWeight: 700 }}>{TABLE_LABEL[a.table_name] || a.table_name}</span>
                    {d ? <span style={{ fontSize: 12, color: 'var(--muted)' }}>{summarize(a.table_name, d)}</span> : null}
                    <span style={{ fontSize: 11, color: 'var(--muted)' }}>{faDT(a.created_at)}</span>
                  </div>
                  <div className="hist-meta">ادمین: {a.profiles?.username || '—'}</div>
                  {isOpen && (
                    <pre dir="ltr" style={{ marginTop: 8, fontSize: 10, background: 'var(--surface2)', border: '1px solid var(--line)', borderRadius: 10, padding: 10, overflow: 'auto', maxHeight: 220 }}>
                      {JSON.stringify({ old: a.old_data, new: a.new_data }, null, 2)}
                    </pre>
                  )}
                </div>
              </div>
            )
          })}
        </div>
      )}

      {/* صفحه‌بندی */}
      <div className="hist-pager">
        <span style={{ fontSize: 11, color: 'var(--muted)' }}>صفحه {fa(page + 1)} از {fa(pages)}</span>
        <div style={{ display: 'flex', gap: 6 }}>
          <button className="btn btn-ghost btn-sm" disabled={page === 0 || loading} onClick={() => setPage(p => p - 1)} style={{ borderRadius: 999 }}>قبلی</button>
          <button className="btn btn-ghost btn-sm" disabled={page + 1 >= pages || loading} onClick={() => setPage(p => p + 1)} style={{ borderRadius: 999 }}>بعدی</button>
        </div>
      </div>
    </div>
  )
}
