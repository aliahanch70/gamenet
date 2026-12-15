import { useEffect, useMemo, useState } from 'react'
import { supabase } from '../../lib/supabase'
import { fa, faDT, TABLE_LABEL, ACTION_LABEL, LEDGER_LABEL, saleMethodLabel, salePersonLabel, type CafeAudit, type CafeLedger, type CafeSale } from '../../lib/cafe'
import { Empty, Msg, Loading } from './ui'

type Filter = 'all' | 'sales' | 'people' | 'audit'
type Entry =
  | { kind: 'sale'; id: string; at: string; sale: CafeSale }
  | { kind: 'person'; id: string; at: string; led: CafeLedger }
  | { kind: 'audit'; id: string; at: string; aud: CafeAudit }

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
const PER_SOURCE = 150

export default function CafeHistory(){
  const [filter, setFilter] = useState<Filter>('all')
  const [q, setQ] = useState('')
  const [openId, setOpenId] = useState<string | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [page, setPage] = useState(0)
  const [sales, setSales] = useState<CafeSale[]>([])
  const [ledger, setLedger] = useState<CafeLedger[]>([])
  const [audit, setAudit] = useState<CafeAudit[]>([])

  useEffect(() => {
    (async () => {
      setLoading(true)
      const jobs: any[] = []
      if (filter === 'all' || filter === 'sales')
        jobs.push(supabase.from('cafe_sales').select('*, profiles!cafe_sales_created_by_fkey(username), cafe_people(name), cafe_sale_items(*)').order('created_at', { ascending: false }).limit(PER_SOURCE))
      if (filter === 'all' || filter === 'people')
        jobs.push(supabase.from('cafe_ledger').select('*, profiles(username), cafe_people(name)').order('created_at', { ascending: false }).limit(PER_SOURCE))
      if (filter === 'all' || filter === 'audit')
        jobs.push(supabase.from('cafe_audit').select('*, profiles(username)').order('created_at', { ascending: false }).limit(PER_SOURCE))
      const res = await Promise.all(jobs)
      setLoading(false)
      let i = 0
      if (filter === 'all' || filter === 'sales') { const r = res[i++]; if (r.error) setErr(r.error.message); setSales((((r.data as any[]) || []).map((s: any) => ({ ...s, profiles: s.profiles ?? s.cafe_sales_created_by_fkey ?? null })) as CafeSale[]) || []) }
      if (filter === 'all' || filter === 'people') { const r = res[i++]; if (r.error) setErr(r.error.message); setLedger((r.data as CafeLedger[]) || []) }
      if (filter === 'all' || filter === 'audit') { const r = res[i++]; if (r.error) setErr(r.error.message); setAudit((r.data as CafeAudit[]) || []) }
    })()
  }, [filter])
  useEffect(() => { setPage(0) }, [filter, q])

  const entries = useMemo<Entry[]>(() => {
    const all: Entry[] = []
    if (filter === 'all' || filter === 'sales') for (const s of sales) all.push({ kind: 'sale', id: 's:' + s.id, at: s.created_at, sale: s })
    if (filter === 'all' || filter === 'people') for (const l of ledger) all.push({ kind: 'person', id: 'p:' + l.id, at: l.created_at, led: l })
    if (filter === 'all' || filter === 'audit') for (const a of audit) all.push({ kind: 'audit', id: 'a:' + a.id, at: a.created_at, aud: a })
    all.sort((a, b) => +new Date(b.at) - +new Date(a.at))
    return all
  }, [sales, ledger, audit, filter])

  const filtered = useMemo(() => {
    const qq = q.trim()
    if (!qq) return entries
    const hay = (e: Entry) => {
      if (e.kind === 'sale') return `${salePersonLabel(e.sale)} ${fa(e.sale.total)} ${saleMethodLabel(e.sale)} ${e.sale.note || ''} ${e.sale.profiles?.username || ''} ${(e.sale.cafe_sale_items || []).map(i => i.product_name).join(' ')}`
      if (e.kind === 'person') return `${e.led.cafe_people?.name || ''} ${LEDGER_LABEL[e.led.type] || ''} ${e.led.note || ''} ${e.led.profiles?.username || ''}`
      return `${summarize(e.aud.table_name, e.aud.new_data || e.aud.old_data)} ${e.aud.profiles?.username || ''} ${TABLE_LABEL[e.aud.table_name] || ''}`
    }
    return entries.filter(e => hay(e).includes(qq))
  }, [entries, q])

  const pages = Math.max(1, Math.ceil(filtered.length / PAGE))
  const pageRows = filtered.slice(page * PAGE, page * PAGE + PAGE)

  const FILTERS: { k: Filter; label: string; count?: number }[] = [
    { k: 'all', label: 'همه' },
    { k: 'sales', label: '🧾 فروش‌ها', count: sales.length },
    { k: 'people', label: '👤 اشخاص', count: ledger.length },
    { k: 'audit', label: '🛠 تغییرات سیستم', count: audit.length },
  ]

  if (loading && !sales.length && !ledger.length && !audit.length) return <Loading rows={4} />

  return (
    <div style={{ marginTop: 14, display: 'grid', gap: 11 }}>
      {err && <Msg text={'خطا: ' + err} tone="err" />}

      {/* فیلتر + جستجو */}
      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
        {FILTERS.map(f => (
          <button key={f.k} className={'hist-filter' + (filter === f.k ? ' on' : '')} onClick={() => setFilter(f.k)}>
            {f.label}
            {f.count != null && filter === 'all' && f.k !== 'all' && <span style={{ fontSize: 10, opacity: .75 }}>({fa(f.count)})</span>}
          </button>
        ))}
        <input className="input" placeholder="جستجو: نام شخص، محصول، مبلغ، ادمین…" value={q} onChange={e => setQ(e.target.value)} style={{ maxWidth: 260, padding: '7px 12px', fontSize: 12, borderRadius: 999, marginInlineStart: 'auto' }} />
      </div>
      <div style={{ fontSize: 11, color: 'var(--muted)' }}>
        {fa(filtered.length)} مورد · فروش‌ها و گردش حساب اشخاص کامل نمایش داده می‌شوند — روی هر ردیف کلیک کنید تا جزئیات باز شود
      </div>

      {pageRows.length === 0 ? <Empty text={q ? 'موردی با این جستجو نیست.' : 'تراکنشی ثبت نشده.'} /> : (
        <div style={{ display: 'grid', gap: 8 }}>
          {pageRows.map(e => {
            const isOpen = openId === e.id
            const toggle = () => setOpenId(isOpen ? null : e.id)

            if (e.kind === 'sale') {
              const s = e.sale
              const cancelled = s.status === 'cancelled'
              const pl = salePersonLabel(s)
              const items = s.cafe_sale_items || []
              return (
                <div key={e.id} className="hist-row" style={{ opacity: cancelled ? .65 : 1 }}>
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

            if (e.kind === 'person') {
              const l = e.led
              const debt = l.amount > 0
              return (
                <div key={e.id} className="hist-row">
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

            const a = e.aud
            const d = a.new_data || a.old_data
            const ac = a.action === 'delete' ? '#ff6b7a' : a.action === 'update' ? '#ffb84d' : 'var(--accent)'
            return (
              <div key={e.id} className="hist-row">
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
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
        <span style={{ fontSize: 11, color: 'var(--muted)' }}>صفحه {fa(page + 1)} از {fa(pages)}</span>
        <div style={{ display: 'flex', gap: 6 }}>
          <button className="btn btn-ghost btn-sm" disabled={page === 0} onClick={() => setPage(p => p - 1)} style={{ borderRadius: 999 }}>قبلی</button>
          <button className="btn btn-ghost btn-sm" disabled={page + 1 >= pages} onClick={() => setPage(p => p + 1)} style={{ borderRadius: 999 }}>بعدی</button>
        </div>
      </div>
    </div>
  )
}
