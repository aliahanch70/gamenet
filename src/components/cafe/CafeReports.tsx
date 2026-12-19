import { useEffect, useState } from 'react'
import { supabase } from '../../lib/supabase'
import { fa, faDT, dayKey, monthKey, exportExcel, type CafeSale, type CafeProduct, type CafePerson } from '../../lib/cafe'
import { Empty, Msg, Loading, useCafeRefresh } from './ui'

type Range = 'today' | 'month' | 'all'
type Tab = 'daily' | 'monthly' | 'product' | 'expenses' | 'stock' | 'debts'

export default function CafeReports(){
  const [tab, setTab] = useState<Tab>('daily')
  const [range, setRange] = useState<Range>('month')
  const [sales, setSales] = useState<CafeSale[]>([])
  const [products, setProducts] = useState<CafeProduct[]>([])
  const [expenses, setExpenses] = useState<{ type: string; amount: number; created_at: string }[]>([])
  const [people, setPeople] = useState<CafePerson[]>([])
  const [ledgerRows, setLedgerRows] = useState<{ person_id: string; amount: number; created_at: string }[]>([])
  const [items, setItems] = useState<any[]>([])
  const [loading, setLoading] = useState(true)
  const [err, setErr] = useState<string | null>(null)

  const load = async () => {
    setLoading(true)
    // فروش‌های تکمیل‌شده (لغوشده‌ها در گزارش مالی حساب نمی‌شوند)؛ fallback برای DB بدون ستون status
    let q1: any = supabase.from('cafe_sales').select('id,total,cost_total,method,status,created_at').order('created_at', { ascending: false }).limit(2000)
    let r1: any = await q1.eq('status', 'completed')
    if (r1.error) r1 = await supabase.from('cafe_sales').select('id,total,cost_total,method,created_at').order('created_at', { ascending: false }).limit(2000)
    const [{ data: ps }, { data: cm }, { data: pp }, { data: lg }, { data: its }] = await Promise.all([
      supabase.from('cafe_products').select('*').order('name'),
      supabase.from('cafe_cash_moves').select('type,amount,created_at').lt('amount', 0).order('created_at', { ascending: false }).limit(2000),
      supabase.from('cafe_people').select('*').order('name'),
      supabase.from('cafe_ledger').select('person_id,amount,created_at').order('created_at', { ascending: true }).limit(5000),
      supabase.from('cafe_sale_items').select('sale_id,product_name,qty,unit_price,unit_cost').limit(5000),
    ])
    setLoading(false)
    setErr(r1.error ? r1.error.message : null)
    setSales((r1.data as CafeSale[]) || [])
    setProducts((ps as CafeProduct[]) || [])
    setExpenses((cm as any[]) || [])
    setPeople((pp as CafePerson[]) || [])
    setLedgerRows((lg as any[]) || [])
    setItems((its as any[]) || [])
  }
  useEffect(() => { load() }, [])
  useCafeRefresh('reports', load)
  if (err) return <Msg text={'خطا: ' + err} tone="err" />

  // بازه زمانی (مبنا: تهران)
  const now = new Date()
  const todayStr = now.toLocaleDateString('fa-IR')
  const monthStr = now.toLocaleDateString('fa-IR', { year: 'numeric', month: 'long' })
  const inRange = (iso: string) => {
    if (range === 'all') return true
    if (range === 'today') return dayKey(iso) === todayStr
    return monthKey(iso) === monthStr
  }
  const rs = sales.filter(s => inRange(s.created_at))
  const rExp = expenses.filter(e => inRange(e.created_at))

  // گزارش‌ها
  const dailyMap: Record<string, { count: number; total: number; cost: number }> = {}
  for (const s of rs) {
    const k = dayKey(s.created_at)
    dailyMap[k] = dailyMap[k] || { count: 0, total: 0, cost: 0 }
    dailyMap[k].count++; dailyMap[k].total += Number(s.total); dailyMap[k].cost += Number(s.cost_total)
  }
  const dailyRows = Object.entries(dailyMap).sort().reverse().map(([d, v]) => ({
    'تاریخ': d, 'تعداد فروش': fa(v.count), 'فروش کل (تومان)': fa(v.total),
    'بهای تمام‌شده': fa(v.cost), 'سود (تومان)': fa(v.total - v.cost),
  }))

  const monthlyMap: Record<string, { count: number; total: number; cost: number }> = {}
  for (const s of rs) {
    const k = monthKey(s.created_at)
    monthlyMap[k] = monthlyMap[k] || { count: 0, total: 0, cost: 0 }
    monthlyMap[k].count++; monthlyMap[k].total += Number(s.total); monthlyMap[k].cost += Number(s.cost_total)
  }
  const monthlyRows = Object.entries(monthlyMap).sort().reverse().map(([m, v]) => ({
    'ماه': m, 'تعداد فروش': fa(v.count), 'فروش کل (تومان)': fa(v.total),
    'بهای تمام‌شده': fa(v.cost), 'سود (تومان)': fa(v.total - v.cost),
  }))

  const saleIdsInRange = new Set(rs.map(s => s.id))
  const prodMap: Record<string, { qty: number; rev: number; cost: number }> = {}
  for (const it of items) {
    if (!saleIdsInRange.has(it.sale_id)) continue
    const k = it.product_name || '—'
    prodMap[k] = prodMap[k] || { qty: 0, rev: 0, cost: 0 }
    prodMap[k].qty += Number(it.qty); prodMap[k].rev += Number(it.qty) * Number(it.unit_price); prodMap[k].cost += Number(it.qty) * Number(it.unit_cost)
  }
  const productRows = Object.entries(prodMap).sort((a, b) => b[1].rev - a[1].rev).map(([n, v]) => ({
    'محصول': n, 'تعداد فروخته‌شده': fa(v.qty), 'فروش (تومان)': fa(v.rev), 'بهای تمام‌شده': fa(v.cost), 'سود (تومان)': fa(v.rev - v.cost),
  }))

  const expMap: Record<string, { count: number; total: number }> = {}
  for (const e of rExp) {
    const k = e.type
    expMap[k] = expMap[k] || { count: 0, total: 0 }
    expMap[k].count++; expMap[k].total += Math.abs(Number(e.amount))
  }
  const expLabels: Record<string, string> = { stock: 'خرید کالا', expense: 'هزینه', pay: 'پرداخت وجه', close: 'تعدیل صندوق', sale: 'فروش', income: 'درآمد', receive: 'دریافت' }
  const expenseRows = Object.entries(expMap).map(([k, v]) => ({ 'نوع هزینه': expLabels[k] || k, 'تعداد': fa(v.count), 'مجموع (تومان)': fa(v.total) }))

  const stockRows = products.map(p => ({
    'محصول': p.name, 'دسته': p.category, 'موجودی': fa(p.stock), 'قیمت خرید': fa(p.buy_price),
    'قیمت فروش': fa(p.sell_price), 'ارزش انبار (تومان)': fa(p.stock * p.buy_price), 'وضعیت': p.stock <= p.low_stock ? 'کمبود' : 'کافی',
  }))

  // گزارش بدهی‌ها: مانده هر شخص (بدهی − تسویه)
  const debtRows = people.map(p => {
    const rows = ledgerRows.filter(l => l.person_id === p.id)
    const balance = rows.reduce((s, l) => s + Number(l.amount), 0)
    return {
      'نام': p.name, 'نوع': p.kind === 'employee' ? 'کارمند' : 'مشتری', 'تلفن': p.phone || '—',
      'جمع بدهی (تومان)': fa(rows.filter(l => l.amount > 0).reduce((s, l) => s + Number(l.amount), 0)),
      'جمع تسویه (تومان)': fa(Math.abs(rows.filter(l => l.amount < 0).reduce((s, l) => s + Number(l.amount), 0))),
      'مانده (تومان)': fa(balance),
      'وضعیت': balance > 0 ? 'بدهکار' : balance < 0 ? 'بستانکار' : 'تسویه',
      'آخرین فعالیت': rows.length ? faDT(rows[rows.length - 1].created_at) : '—',
    }
  }).sort((a, b) => Number(String(b['مانده (تومان)']).replace(/[۰-۹,]/g, d => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)))) - Number(String(a['مانده (تومان)']).replace(/[۰-۹,]/g, d => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)))))

  const RANGES: { k: Range; label: string }[] = [{ k: 'today', label: 'امروز' }, { k: 'month', label: 'این ماه' }, { k: 'all', label: 'همه' }]
  const TABS: { k: Tab; label: string }[] = [
    { k: 'daily', label: 'فروش روزانه' }, { k: 'monthly', label: 'فروش ماهانه' },
    { k: 'product', label: 'سود هر محصول' }, { k: 'expenses', label: 'هزینه‌ها' }, { k: 'stock', label: 'موجودی انبار' }, { k: 'debts', label: 'بدهی‌ها' },
  ]
  const data: Record<Tab, { rows: any[]; file: string }> = {
    daily: { rows: dailyRows, file: 'گزارش-فروش-روزانه' },
    monthly: { rows: monthlyRows, file: 'گزارش-فروش-ماهانه' },
    product: { rows: productRows, file: 'گزارش-سود-محصولات' },
    expenses: { rows: expenseRows, file: 'گزارش-هزینه‌ها' },
    stock: { rows: stockRows, file: 'گزارش-انبار' },
    debts: { rows: debtRows, file: 'گزارش-بدهی‌ها' },
  }
  const cur = data[tab]

  const rangeTotal = rs.reduce((s, x) => s + Number(x.total || 0), 0)
  const rangeCost = rs.reduce((s, x) => s + Number(x.cost_total || 0), 0)
  const rangeProfit = rangeTotal - rangeCost
  const showKpis = tab === 'daily' || tab === 'monthly' || tab === 'product' || tab === 'expenses'

  if (loading && !sales.length && !products.length) return <Loading rows={4} />

  return (
    <div className="rep-wrap">
      <div className="card rep-toolbar">
        <div className="rep-tabs" role="tablist" aria-label="نوع گزارش">
          {TABS.map(t => (
            <button key={t.k} type="button" role="tab" aria-selected={tab === t.k} className={'cafe-chip' + (tab === t.k ? ' on' : '')} onClick={() => setTab(t.k)}>{t.label}</button>
          ))}
        </div>
        <div className="rep-toolbar-side">
          {tab !== 'stock' && tab !== 'debts' && (
            <div className="rep-ranges" role="group" aria-label="بازه زمانی">
              {RANGES.map(r => (
                <button key={r.k} type="button" className={'rep-range' + (range === r.k ? ' on' : '')} onClick={() => setRange(r.k)}>{r.label}</button>
              ))}
            </div>
          )}
          <button type="button" className="btn btn-primary btn-sm rep-export" onClick={() => exportExcel(cur.rows, cur.file)}>⬇️ خروجی Excel</button>
        </div>
      </div>

      {showKpis && (
        <div className="rep-kpis">
          <div className="card rep-kpi"><span>فروش کل</span><b>{fa(rangeTotal)} <small>تومان</small></b></div>
          <div className="card rep-kpi ok"><span>سود</span><b>{fa(rangeProfit)} <small>تومان</small></b></div>
          <div className="card rep-kpi"><span>بهای تمام‌شده</span><b>{fa(rangeCost)} <small>تومان</small></b></div>
          <div className="card rep-kpi"><span>تعداد فروش</span><b>{fa(rs.length)} فروش</b></div>
        </div>
      )}

      {cur.rows.length === 0 ? <Empty text="داده‌ای در این بازه نیست." /> : (
        <>
          <div className="card table-wrap rep-table-wrap" style={{ padding: 0 }}>
            <table className="table">
              <thead><tr>{Object.keys(cur.rows[0]).map(h => <th key={h}>{h}</th>)}</tr></thead>
              <tbody>
                {cur.rows.map((r, i) => (
                  <tr key={i}>{Object.keys(cur.rows[0]).map(h => <td key={h}>{r[h]}</td>)}</tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="rep-cards">
            {cur.rows.map((r, i) => {
              const keys = Object.keys(cur.rows[0])
              const [first, ...rest] = keys
              return (
                <div key={i} className="card rep-card">
                  <div className="rep-card-title">{r[first]}</div>
                  <div className="rep-card-grid">
                    {rest.map(k => (
                      <div key={k} className="rep-card-row"><span>{k}</span><b>{r[k]}</b></div>
                    ))}
                  </div>
                </div>
              )
            })}
          </div>
        </>
      )}
    </div>
  )
}
