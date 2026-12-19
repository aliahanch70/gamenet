import { useEffect, useMemo, useRef, useState } from 'react'
import { supabase } from '../../lib/supabase'
import { useAuth } from '../../contexts/AuthContext'
import { fa, type CafeProduct, type CafeSale, type CafeSaleItem } from '../../lib/cafe'
import { Empty, Loading, Msg, useCafeRefresh } from './ui'

type SaleWithItems = CafeSale & { cafe_sale_items?: CafeSaleItem[] }
type Status = 'paid' | 'unpaid'
type StatusInfo = { status: Status; settled: number }
type Draft = { qty: string; price: string }

type DailyItem = { item: CafeSaleItem; sale: SaleWithItems }
type DailyGroup = {
  key: string
  name: string
  personId: string | null
  sales: SaleWithItems[]
  items: DailyItem[]
  total: number
  credit: number
  settled: number
  status: Status
  explicitStatus: boolean
  canToggle: boolean
  latestAt: string
}

const TEHRAN_TZ = 'Asia/Tehran'

/** آفست منطقه زمانی (میلی‌ثانیه) نسبت به UTC در یک لحظه مشخص */
function tzOffsetMs(instant: Date, tz: string): number {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: tz,
    year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(instant)
  const p: Record<string, number> = {}
  for (const part of parts) if (part.type !== 'literal') p[part.type] = Number(part.value)
  const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second)
  return asUtc - instant.getTime()
}

/** تاریخ امروز به وقت تهران (YYYY-MM-DD) */
function tehranDateStr(d = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: TEHRAN_TZ, year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(d)
  const p: Record<string, string> = {}
  for (const part of parts) if (part.type !== 'literal') p[part.type] = part.value
  return `${p.year}-${p.month}-${p.day}`
}

/** لحظه UTC شروع روز به وقت تهران */
function tehranDayStart(dateStr: string): Date {
  const [y, m, d] = dateStr.split('-').map(Number)
  const naive = Date.UTC(y, m - 1, d)
  let ts = naive - tzOffsetMs(new Date(naive), TEHRAN_TZ)
  ts = naive - tzOffsetMs(new Date(ts), TEHRAN_TZ)
  return new Date(ts)
}

/** جابه‌جایی تاریخ میلادی YYYY-MM-DD بدون درگیر شدن با منطقه زمانی مرورگر */
function addDateStr(dateStr: string, days: number): string {
  const [y, m, d] = dateStr.split('-').map(Number)
  const dt = new Date(Date.UTC(y, m - 1, d + days))
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}-${String(dt.getUTCDate()).padStart(2, '0')}`
}

function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean)
  if (!parts.length) return '👤'
  return parts.slice(0, 2).map(w => w[0]).join('')
}

function salePayments(s: CafeSale) {
  let cash = Number(s.cash_amount) || 0
  let card = Number(s.card_amount) || 0
  let credit = Number(s.credit_amount) || 0
  if (cash + card + credit === 0 && Number(s.total) > 0) {
    if (s.method === 'cash') cash = Number(s.total)
    else if (s.method === 'card') card = Number(s.total)
    else credit = Number(s.total)
  }
  return { cash, card, credit }
}

/** تقسیم اختلاف مبلغ فروش بین روش‌های پرداخت موجود بدون منفی شدن هیچ‌کدام */
function adjustPayments(s: CafeSale, delta: number): { cash: number; card: number; credit: number } | null {
  const p = salePayments(s)
  if (delta >= 0) {
    if (p.credit > 0) p.credit += delta
    else if (p.cash > 0) p.cash += delta
    else if (p.card > 0) p.card += delta
    else if (s.person_id) p.credit += delta
    else p.cash += delta
    return p
  }
  let need = -delta
  for (const k of ['credit', 'cash', 'card'] as const) {
    const take = Math.min(p[k], need)
    p[k] -= take
    need -= take
    if (need <= 0) break
  }
  if (need > 0) return null
  return p
}

function rawSaleName(s: SaleWithItems): string {
  return (s.person_name || s.cafe_people?.name || '').trim()
}

function saleDateTime(s: SaleWithItems): string {
  return s.created_at || ''
}

export default function CafeDailyPurchases() {
  const { isAdmin } = useAuth() as any
  const today = useMemo(() => tehranDateStr(), [])
  const [date, setDate] = useState(today)
  const dateRef = useRef(date)
  dateRef.current = date

  const [sales, setSales] = useState<SaleWithItems[]>([])
  const [statuses, setStatuses] = useState<Record<string, StatusInfo>>({})
  const [products, setProducts] = useState<CafeProduct[]>([])
  const [loading, setLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)
  const [saving, setSaving] = useState<string | null>(null)
  const [msg, setMsg] = useState<{ t: string; ok?: boolean } | null>(null)
  const [migrationMissing, setMigrationMissing] = useState(false)

  const [drafts, setDrafts] = useState<Record<string, Draft>>({})
  const [expanded, setExpanded] = useState<Record<string, boolean>>({})
  const [addingKey, setAddingKey] = useState<string | null>(null)
  const [addForm, setAddForm] = useState({ productId: '', qty: '1', price: '' })
  const [statusFilter, setStatusFilter] = useState<'all' | 'paid' | 'unpaid'>('all')
  const [search, setSearch] = useState('')

  /** قفل همزمانی برای جلوگیری از ارسال دو درخواست پشت‌سرهم (مثلاً blur + کلیک) */
  const lockRef = useRef(false)
  const beginSave = (key: string) => {
    if (lockRef.current) return false
    lockRef.current = true
    setSaving(key)
    setMsg(null)
    return true
  }
  const endSave = () => {
    lockRef.current = false
    setSaving(null)
  }

  const load = async (silent = false) => {
    const d = date
    if (!silent) setLoading(true)
    else setRefreshing(true)
    try {
      const start = tehranDayStart(d)
      const end = tehranDayStart(addDateStr(d, 1))
      const [ssRes, stRes, psRes] = await Promise.all([
        supabase
          .from('cafe_sales')
          .select('*, cafe_people(name), cafe_sale_items(*)')
          .gte('created_at', start.toISOString())
          .lt('created_at', end.toISOString())
          .order('created_at', { ascending: true }),
        supabase.from('cafe_daily_status').select('*').eq('tab_date', d),
        supabase.from('cafe_products').select('*').eq('is_active', true).order('name'),
      ])
      if (dateRef.current !== d) return
      if (ssRes.error) {
        setSales([])
        setMsg({ t: 'خطا در بارگذاری خریدها: ' + ssRes.error.message, ok: false })
      } else {
        setSales(((ssRes.data as SaleWithItems[]) || []).filter(s => s.status !== 'cancelled'))
      }
      if (psRes.error) {
        setProducts([])
        setMsg({ t: 'خطا در بارگذاری محصولات: ' + psRes.error.message, ok: false })
      } else {
        setProducts((psRes.data as CafeProduct[]) || [])
      }
      if (stRes.error) {
        setMigrationMissing(true)
        setStatuses({})
      } else {
        setMigrationMissing(false)
        const map: Record<string, StatusInfo> = {}
        for (const row of ((stRes.data as any[]) || [])) {
          if (row?.tab_key && (row.status === 'paid' || row.status === 'unpaid')) {
            map[row.tab_key] = {
              status: row.status,
              settled: Math.max(0, Number(row.settled_amount) || 0),
            }
          }
        }
        setStatuses(map)
      }
      setDrafts({})
      setAddingKey(null)
    } catch (err: any) {
      if (dateRef.current === d) setMsg({ t: 'خطا در بارگذاری: ' + (err?.message || err), ok: false })
    } finally {
      if (dateRef.current === d) {
        setLoading(false)
        setRefreshing(false)
      }
    }
  }

  useEffect(() => {
    setMsg(null)
    setExpanded({})
    load()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [date])
  useCafeRefresh('daily', () => { load(true) })

  const groups = useMemo<DailyGroup[]>(() => {
    const map = new Map<string, {
      key: string; name: string; fallback: string; personId: string | null
      sales: SaleWithItems[]; items: DailyItem[]; latestAt: string
    }>()
    for (const sale of sales) {
      if (sale.status === 'cancelled') continue
      const name = rawSaleName(sale)
      const key = sale.person_id ? 'p:' + sale.person_id : name ? 'n:' + name.toLowerCase() : 'guest'
      const fallback = sale.person_id ? 'مشتری' : 'مشتری مهمان (بدون نام)'
      let g = map.get(key)
      if (!g) {
        g = { key, name: name || fallback, fallback, personId: sale.person_id || null, sales: [], items: [], latestAt: '' }
        map.set(key, g)
      }
      if (name && g.name === g.fallback) g.name = name
      if (!g.personId && sale.person_id) g.personId = sale.person_id
      g.sales.push(sale)
      for (const item of (sale.cafe_sale_items || [])) g.items.push({ item, sale })
      const at = saleDateTime(sale)
      if (at > g.latestAt) g.latestAt = at
    }
    const list: DailyGroup[] = []
    for (const g of map.values()) {
      const total = g.sales.reduce((sum, s) => sum + (Number(s.total) || 0), 0)
      const credit = g.sales.reduce((sum, s) => sum + salePayments(s).credit, 0)
      const explicit = statuses[g.key]
      const status: Status = explicit?.status || (credit > 0 ? 'unpaid' : 'paid')
      list.push({
        key: g.key,
        name: g.name,
        personId: g.personId,
        sales: g.sales,
        items: g.items,
        total,
        credit,
        settled: explicit?.settled || 0,
        status,
        explicitStatus: !!explicit,
        canToggle: g.key !== 'guest',
        latestAt: g.latestAt,
      })
    }
    list.sort((a, b) => a.name.localeCompare(b.name, 'fa'))
    return list
  }, [sales, statuses])

  const totalSales = useMemo(() => groups.reduce((s, g) => s + g.total, 0), [groups])
  const shownGroups = useMemo(() => {
    const needle = search.trim().toLowerCase()
    return groups.filter(g => (
      (statusFilter === 'all' || g.status === statusFilter) &&
      (!needle || g.name.toLowerCase().includes(needle))
    ))
  }, [groups, statusFilter, search])
  /** مبلغ پرداخت‌شده: برای گروه پرداخت‌شده کل مبلغ، و برای گروه بدهی بخش نقدی/کارتی (یا کل مبلغ اگر نسیه‌ای نبوده) */
  const debtAmount = useMemo(() => groups.reduce((s, g) => {
    if (g.status === 'paid') return s
    if (g.credit > 0) return s + Math.max(0, g.credit - g.settled)
    return s + g.total
  }, 0), [groups])
  const paidAmount = useMemo(() => Math.max(0, totalSales - debtAmount), [totalSales, debtAmount])
  const totalItems = useMemo(() => groups.reduce((s, g) => s + g.items.reduce((x, it) => x + it.item.qty, 0), 0), [groups])

  const dateLabel = useMemo(() => {
    try {
      return new Date(date + 'T12:00:00').toLocaleDateString('fa-IR', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })
    } catch { return date }
  }, [date])

  const shiftDate = (days: number) => {
    const next = addDateStr(date, days)
    if (next > today) return
    setDate(next)
  }

  const setDailyStatus = async (g: DailyGroup, paid: boolean) => {
    const { error } = await supabase.rpc('cafe_daily_set_status', {
      p_date: date,
      p_paid: paid,
      p_person_id: g.key.startsWith('p:') ? g.personId : null,
      p_person_name: g.key.startsWith('p:') ? null : g.name,
      p_method: 'cash',
    })
    if (error) throw new Error(error.message)
  }

  const toggleStatus = async (g: DailyGroup, next: Status) => {
    if (next === g.status || lockRef.current) return
    if (!isAdmin) { setMsg({ t: 'تغییر وضعیت پرداخت فقط توسط مدیر انجام می‌شود.', ok: false }); return }
    if (!g.canToggle) { setMsg({ t: 'برای این گروه مشتری ثبت‌نشده امکان تغییر وضعیت وجود ندارد.', ok: false }); return }
    if (!beginSave('status:' + g.key)) return
    try {
      await setDailyStatus(g, next === 'paid')
      await load(true)
      setMsg({
        t: next === 'paid'
          ? `✅ وضعیت «${g.name}» روی «پرداخت‌شده» ثبت شد${g.credit > 0 ? ' و نسیه این روز در حساب شخص تسویه شد' : ''}`
          : `🔴 وضعیت «${g.name}» روی «بدهی / نپرداخته» ثبت شد${g.credit > 0 ? ' و تسویه قبلی برگشت خورد' : ''}`,
        ok: true,
      })
    } catch (err: any) {
      setMsg({ t: 'خطا در تغییر وضعیت: ' + (err?.message || err), ok: false })
    } finally {
      endSave()
    }
  }

  /**
   * بعد از ویرایش اقلام یک مشتریِ «پرداخت‌شده»، سرور مبلغ تسویه فعال را با نسیه جدید
   * مقایسه و در صورت اختلاف، تسویه قبلی را برگشت و مبلغ درست را دوباره تسویه می‌کند.
   */
  const reconcilePaid = async (g: DailyGroup) => {
    if (g.status !== 'paid' || !g.canToggle) return
    await setDailyStatus(g, true)
  }

  const applySaleEdit = async (sale: SaleWithItems, newItems: CafeSaleItem[]) => {
    const subtotal = newItems.reduce((s, it) => s + it.qty * it.unit_price, 0)
    const discount = Math.min(Math.max(0, Number(sale.discount) || 0), subtotal)
    const newTotal = subtotal - discount
    const payments = adjustPayments(sale, newTotal - (Number(sale.total) || 0))
    if (!payments) throw new Error('امکان تنظیم پرداخت‌های این خرید وجود ندارد')
    const { error } = await supabase.rpc('cafe_edit_sale', {
      p_sale_id: sale.id,
      p_items: newItems.map(it => ({
        product_id: it.product_id,
        product_name: it.product_name,
        qty: it.qty,
        unit_price: it.unit_price,
        unit_cost: it.unit_cost,
      })),
      p_payments: payments,
      p_discount: discount,
      p_person_id: sale.person_id || null,
      p_person_name: rawSaleName(sale) || null,
    })
    if (error) throw new Error(error.message)
  }

  const draftOf = (item: CafeSaleItem): Draft => drafts[item.id] || { qty: String(item.qty), price: String(item.unit_price) }

  const setDraft = (itemId: string, patch: Partial<Draft>, item: CafeSaleItem) => {
    setDrafts(prev => ({ ...prev, [itemId]: { ...(prev[itemId] || { qty: String(item.qty), price: String(item.unit_price) }), ...patch } }))
  }

  const commitItem = async (item: CafeSaleItem, sale: SaleWithItems, g: DailyGroup, qtyRaw: string, priceRaw: string) => {
    if (lockRef.current) return
    const qty = Number(qtyRaw)
    const price = Number(priceRaw)
    if (!Number.isFinite(qty) || qty < 1 || !Number.isInteger(qty)) {
      setMsg({ t: 'تعداد باید عدد صحیح بزرگ‌تر از صفر باشد.', ok: false })
      setDraft(item.id, { qty: String(item.qty), price: String(item.unit_price) }, item)
      return
    }
    if (!Number.isFinite(price) || price < 0 || !Number.isInteger(price)) {
      setMsg({ t: 'قیمت واحد باید عدد صحیح و نامنفی باشد.', ok: false })
      setDraft(item.id, { qty: String(item.qty), price: String(item.unit_price) }, item)
      return
    }
    if (qty === item.qty && price === item.unit_price) {
      setDrafts(prev => { const n = { ...prev }; delete n[item.id]; return n })
      return
    }
    if (!beginSave('item:' + item.id)) return
    try {
      const saleItems = sale.cafe_sale_items || []
      const updated = saleItems.map(it => it.id === item.id ? { ...it, qty, unit_price: price } : it)
      await applySaleEdit(sale, updated)
      await reconcilePaid(g)
      await load(true)
      setMsg({ t: `✅ «${item.product_name}» ذخیره شد`, ok: true })
    } catch (err: any) {
      setMsg({ t: 'خطا در ذخیره: ' + (err?.message || err), ok: false })
      await load(true)
    } finally {
      endSave()
    }
  }

  const removeItem = async (item: CafeSaleItem, sale: SaleWithItems, g: DailyGroup) => {
    if (lockRef.current) return
    if (!confirm(`قلم «${item.product_name}» از خرید ${g.name} حذف شود؟ موجودی انبار و جمع حساب اصلاح می‌شود.`)) return
    if (!beginSave('item:' + item.id)) return
    try {
      const saleItems = sale.cafe_sale_items || []
      if (saleItems.length <= 1) {
        const { error } = await supabase.rpc('cafe_cancel_sale', {
          p_sale_id: sale.id,
          p_reason: 'حذف آخرین قلم از خرید روزانه',
        })
        if (error) throw new Error(error.message)
        await reconcilePaid(g)
      } else {
        const updated = saleItems.filter(it => it.id !== item.id)
        await applySaleEdit(sale, updated)
        await reconcilePaid(g)
      }
      await load(true)
      setMsg({ t: `🗑 «${item.product_name}» حذف شد${saleItems.length <= 1 ? ' و خرید خالی لغو شد' : ''} — موجودی و حساب اصلاح شد`, ok: true })
    } catch (err: any) {
      setMsg({ t: 'خطا در حذف: ' + (err?.message || err), ok: false })
      await load(true)
    } finally {
      endSave()
    }
  }

  const openAdd = (g: DailyGroup) => {
    if (!products.length) { setMsg({ t: 'محصول فعالی در انبار ثبت نشده است.', ok: false }); return }
    setAddingKey(g.key)
    setAddForm({ productId: '', qty: '1', price: '' })
    setExpanded(e => ({ ...e, [g.key]: true }))
    setMsg(null)
  }

  const submitAdd = async (g: DailyGroup) => {
    if (lockRef.current) return
    const product = products.find(p => p.id === addForm.productId)
    if (!product) { setMsg({ t: 'محصول را انتخاب کنید.', ok: false }); return }
    const qty = Number(addForm.qty)
    const price = Number(addForm.price)
    if (!Number.isFinite(qty) || qty < 1 || !Number.isInteger(qty)) { setMsg({ t: 'تعداد باید عدد صحیح بزرگ‌تر از صفر باشد.', ok: false }); return }
    if (!Number.isFinite(price) || price < 0 || !Number.isInteger(price)) { setMsg({ t: 'قیمت واحد باید عدد صحیح و نامنفی باشد.', ok: false }); return }

    const target = [...g.sales].sort((a, b) => saleDateTime(b).localeCompare(saleDateTime(a)))[0]
    if (!target) { setMsg({ t: 'خرید پایه برای افزودن قلم پیدا نشد.', ok: false }); return }

    if (!beginSave('add:' + g.key)) return
    try {
      const saleItems = target.cafe_sale_items || []
      const same = saleItems.find(it => it.product_id === product.id && it.unit_price === price)
      const updated = same
        ? saleItems.map(it => it.id === same.id ? { ...it, qty: it.qty + qty } : it)
        : [...saleItems, {
          id: 'new-' + Date.now(),
          product_id: product.id,
          product_name: product.name,
          qty,
          unit_price: price,
          unit_cost: product.buy_price,
        } as CafeSaleItem]
      await applySaleEdit(target, updated)
      await reconcilePaid(g)
      setAddForm({ productId: '', qty: '1', price: '' })
      setAddingKey(null)
      await load(true)
      setMsg({ t: `✅ «${product.name}» × ${fa(qty)} به خرید ${g.name} اضافه شد`, ok: true })
    } catch (err: any) {
      setMsg({ t: 'خطا در افزودن قلم: ' + (err?.message || err), ok: false })
    } finally {
      endSave()
    }
  }

  return (
    <div className="cafe-daily">
      {msg && <Msg text={msg.t} tone={msg.ok ? 'ok' : 'err'} />}

      {/* نوار تاریخ */}
      <div className="cd-toolbar card">
        <div className="cd-date-nav">
          <button type="button" className="cafe-step" onClick={() => shiftDate(-1)} aria-label="روز قبل">›</button>
          <div className="cd-date-box">
            <div className="cd-date-label">{dateLabel}</div>
            <input
              className="input cd-date-input"
              type="date"
              value={date}
              max={today}
              onChange={e => { if (e.target.value) setDate(e.target.value <= today ? e.target.value : today) }}
              aria-label="انتخاب تاریخ"
            />
          </div>
          <button type="button" className="cafe-step" onClick={() => shiftDate(1)} disabled={date >= today} aria-label="روز بعد">‹</button>
        </div>
        <div className="cd-toolbar-side">
          {date !== today && (
            <button type="button" className="cafe-chip" onClick={() => setDate(today)}>📅 امروز</button>
          )}
          <button type="button" className="cafe-chip" onClick={() => load(true)} disabled={refreshing || loading}>
            {refreshing ? '…' : '↻'} بروزرسانی
          </button>
          {saving && <span className="cd-saving">در حال ذخیره…</span>}
        </div>
      </div>

      {migrationMissing && (
        <div className="cd-warn">
          ⚠️ جدول وضعیت خرید روزانه در دیتابیس ساخته نشده است — فایل <b>supabase/migration_cafe_v7.sql</b> را اجرا کنید.
          تا آن زمان وضعیت‌ها به‌صورت خودکار از روش پرداخت محاسبه می‌شود.
        </div>
      )}

      {loading ? <Loading rows={3} /> : (
        <>
          {/* کارت‌های خلاصه — کارت‌های پرداخت‌شده/بدهی فیلتر سریع هستند */}
          <div className="cd-stats">
            <div className="card cd-stat">
              <div className="cd-stat-ic">🧾</div>
              <div className="cd-stat-body">
                <div className="cd-stat-label">فروش کل روز</div>
                <div className="cd-stat-val">{fa(totalSales)} <small>تومان</small></div>
                <div className="cd-stat-sub">{fa(groups.length)} مشتری · {fa(totalItems)} قلم کالا</div>
              </div>
            </div>
            <button
              type="button"
              className={'card cd-stat paid' + (statusFilter === 'paid' ? ' active' : '')}
              title="نمایش فقط پرداخت‌شده‌ها"
              onClick={() => setStatusFilter(f => f === 'paid' ? 'all' : 'paid')}
            >
              <div className="cd-stat-ic">✅</div>
              <div className="cd-stat-body">
                <div className="cd-stat-label">پرداخت‌شده</div>
                <div className="cd-stat-val">{fa(paidAmount)} <small>تومان</small></div>
                <div className="cd-stat-sub">{fa(groups.filter(g => g.status === 'paid').length)} مشتری تسویه‌شده</div>
              </div>
            </button>
            <button
              type="button"
              className={'card cd-stat unpaid' + (statusFilter === 'unpaid' ? ' active' : '')}
              title="نمایش فقط بدهی‌ها"
              onClick={() => setStatusFilter(f => f === 'unpaid' ? 'all' : 'unpaid')}
            >
              <div className="cd-stat-ic">🔴</div>
              <div className="cd-stat-body">
                <div className="cd-stat-label">بدهی / نپرداخته</div>
                <div className="cd-stat-val">{fa(debtAmount)} <small>تومان</small></div>
                <div className="cd-stat-sub">{fa(groups.filter(g => g.status === 'unpaid').length)} مشتری با مانده</div>
              </div>
            </button>
          </div>

          {!isAdmin && (
            <div className="cd-note">
              👁 تغییر وضعیت پرداخت (پرداخت‌شده / بدهی) فقط توسط مدیر انجام می‌شود.
            </div>
          )}

          {groups.length === 0 ? (
            <Empty text="برای این تاریخ خریدی از بوفه ثبت نشده است." />
          ) : (
            <>
              <div className="cd-hint">✍️ ویرایش تعداد و قیمت هر قلم با خروج از کادر یا Enter خودکار ذخیره می‌شود.</div>
              <div className="cd-filters">
                <div className="card cafe-searchbar cd-search">
                  <span style={{ fontSize: 15 }}>🔍</span>
                  <input placeholder="جستجوی مشتری…" value={search} onChange={e => setSearch(e.target.value)} />
                </div>
                <div className="cafe-chips cd-filter-chips">
                  <button type="button" className={'cafe-chip' + (statusFilter === 'all' ? ' on' : '')} onClick={() => setStatusFilter('all')}>همه ({fa(groups.length)})</button>
                  <button type="button" className={'cafe-chip' + (statusFilter === 'paid' ? ' on' : '')} onClick={() => setStatusFilter('paid')}>✅ پرداخت‌شده</button>
                  <button type="button" className={'cafe-chip' + (statusFilter === 'unpaid' ? ' on' : '')} onClick={() => setStatusFilter('unpaid')}>🔴 بدهی</button>
                </div>
              </div>
              {shownGroups.length === 0 ? (
                <Empty text="مشتری‌ای با این فیلتر پیدا نشد." />
              ) : (
              <div className="cd-list">
              {shownGroups.map(g => {
                const isOpen = !!expanded[g.key]
                const isBusy = saving === 'status:' + g.key
                const statusDisabled = isBusy || !!saving || !isAdmin || !g.canToggle
                return (
                  <div key={g.key} className={`card cd-card ${g.status} ${isOpen ? 'open' : ''}`}>
                    <div className="cd-head">
                      <button
                        type="button"
                        className="cd-cust"
                        onClick={() => setExpanded(e => ({ ...e, [g.key]: !e[g.key] }))}
                        aria-expanded={isOpen}
                      >
                        <span className="cd-avatar">{g.key === 'guest' ? '👤' : initials(g.name)}</span>
                        <span className="cd-cust-info">
                          <span className="cd-cust-name">{g.name}</span>
                          <span className="cd-cust-meta">
                            {fa(g.items.length)} قلم · {fa(g.sales.length)} خرید
                            {g.credit > 0 && (
                              <> · نسیه این روز: <b className="cd-credit">{fa(g.credit)} ت</b>
                                {g.status === 'unpaid' && g.settled > 0 && g.credit > g.settled && <> (باقی {fa(g.credit - g.settled)} ت)</>}
                              </>
                            )}
                          </span>
                        </span>
                        <span className="cd-chev" aria-hidden="true">▾</span>
                      </button>
                      <div className="cd-head-side">
                        <div className="cd-sum">
                          <span>جمع خرید</span>
                          <b>{fa(g.total)} <small>تومان</small></b>
                        </div>
                        <div className="cd-status" role="group" aria-label="وضعیت پرداخت مشتری">
                          <button
                            type="button"
                            className={'paid' + (g.status === 'paid' ? ' on' : '')}
                            disabled={statusDisabled}
                            onClick={() => toggleStatus(g, 'paid')}
                            title={!isAdmin ? 'فقط مدیر' : 'پرداخت‌شده'}
                          >✅ پرداخت‌شده</button>
                          <button
                            type="button"
                            className={'unpaid' + (g.status === 'unpaid' ? ' on' : '')}
                            disabled={statusDisabled}
                            onClick={() => toggleStatus(g, 'unpaid')}
                            title={!isAdmin ? 'فقط مدیر' : 'بدهی / نپرداخته'}
                          >🔴 بدهی</button>
                        </div>
                      </div>
                    </div>

                    <div className="cd-body">
                      <div className="cd-items">
                        <div className="cd-row cd-row-head">
                          <span>کالا</span>
                          <span>تعداد</span>
                          <span>قیمت واحد (تومان)</span>
                          <span>جمع</span>
                          <span></span>
                        </div>
                        {g.items.map(({ item, sale }) => {
                          const draft = draftOf(item)
                          const dq = Number(draft.qty)
                          const dp = Number(draft.price)
                          const lineTotal = (Number.isFinite(dq) && Number.isFinite(dp)) ? dq * dp : item.qty * item.unit_price
                          const itemBusy = saving === 'item:' + item.id
                          const locked = !!saving
                          return (
                            <div key={item.id} className="cd-row cd-item-row">
                              <div className="cd-name">
                                <span className="cd-item-name">{item.product_name}</span>
                                {!item.product_id && <span className="cd-deleted">محصول حذف‌شده</span>}
                              </div>
                              <div className="cd-qty">
                                <button
                                  type="button"
                                  className="cafe-step"
                                  disabled={locked || dq <= 1}
                                  onClick={() => commitItem(item, sale, g, String(Math.max(1, (Math.floor(dq) || item.qty) - 1)), draft.price)}
                                  aria-label="کاهش تعداد"
                                >−</button>
                                <input
                                  className="input cd-input cd-qty-input"
                                  type="number"
                                  min={1}
                                  step={1}
                                  inputMode="numeric"
                                  value={draft.qty}
                                  disabled={itemBusy}
                                  onChange={e => setDraft(item.id, { qty: e.target.value }, item)}
                                  onBlur={e => commitItem(item, sale, g, e.target.value, draft.price)}
                                  onKeyDown={e => {
                                    if (e.key === 'Enter') (e.target as HTMLInputElement).blur()
                                    if (e.key === 'Escape') setDraft(item.id, { qty: String(item.qty), price: String(item.unit_price) }, item)
                                  }}
                                  aria-label={`تعداد ${item.product_name}`}
                                />
                                <button
                                  type="button"
                                  className="cafe-step"
                                  disabled={locked}
                                  onClick={() => commitItem(item, sale, g, String((Math.floor(dq) || item.qty) + 1), draft.price)}
                                  aria-label="افزایش تعداد"
                                >+</button>
                              </div>
                              <input
                                className="input cd-input cd-price-input"
                                type="number"
                                min={0}
                                step={1000}
                                inputMode="numeric"
                                value={draft.price}
                                disabled={itemBusy}
                                onChange={e => setDraft(item.id, { price: e.target.value }, item)}
                                onBlur={e => commitItem(item, sale, g, draft.qty, e.target.value)}
                                onKeyDown={e => {
                                  if (e.key === 'Enter') (e.target as HTMLInputElement).blur()
                                  if (e.key === 'Escape') setDraft(item.id, { qty: String(item.qty), price: String(item.unit_price) }, item)
                                }}
                                aria-label={`قیمت واحد ${item.product_name}`}
                              />
                              <div className="cd-total">{fa(lineTotal)} <small>ت</small></div>
                              <button
                                type="button"
                                className="cd-remove"
                                disabled={locked}
                                onClick={() => removeItem(item, sale, g)}
                                aria-label={`حذف ${item.product_name}`}
                                title="حذف قلم"
                              >✕</button>
                            </div>
                          )
                        })}
                      </div>

                      <div className="cd-add-wrap">
                        {addingKey === g.key ? (
                          <form
                            className="cd-add"
                            onSubmit={e => { e.preventDefault(); submitAdd(g) }}
                          >
                            <select
                              className="input cd-add-product"
                              value={addForm.productId}
                              onChange={e => {
                                const p = products.find(x => x.id === e.target.value)
                                setAddForm(f => ({ ...f, productId: e.target.value, price: p ? String(p.sell_price) : '' }))
                              }}
                              disabled={!!saving}
                              aria-label="انتخاب محصول"
                            >
                              <option value="">— انتخاب محصول برای افزودن —</option>
                              {products.map(p => (
                                <option key={p.id} value={p.id} disabled={p.stock <= 0}>
                                  {p.name} — {fa(p.sell_price)} ت (موجودی {fa(p.stock)}{p.stock <= 0 ? ' — ناموجود' : ''})
                                </option>
                              ))}
                            </select>
                            <input
                              className="input cd-add-qty"
                              type="number"
                              min={1}
                              step={1}
                              inputMode="numeric"
                              value={addForm.qty}
                              onChange={e => setAddForm(f => ({ ...f, qty: e.target.value }))}
                              aria-label="تعداد"
                              placeholder="تعداد"
                              disabled={!!saving}
                            />
                            <input
                              className="input cd-add-price"
                              type="number"
                              min={0}
                              step={1000}
                              inputMode="numeric"
                              value={addForm.price}
                              onChange={e => setAddForm(f => ({ ...f, price: e.target.value }))}
                              aria-label="قیمت واحد"
                              placeholder="قیمت واحد"
                              disabled={!!saving}
                            />
                            <button
                              type="submit"
                              className="btn btn-primary btn-sm"
                              disabled={!addForm.productId || !!saving}
                            >{saving === 'add:' + g.key ? '…' : '+ افزودن'}</button>
                            <button
                              type="button"
                              className="btn btn-ghost btn-sm"
                              onClick={() => { setAddingKey(null); setAddForm({ productId: '', qty: '1', price: '' }) }}
                              disabled={!!saving}
                            >انصراف</button>
                          </form>
                        ) : (
                          <button
                            type="button"
                            className="btn btn-ghost btn-sm cd-add-btn"
                            onClick={() => openAdd(g)}
                            disabled={!!saving}
                          >＋ افزودن قلم جدید</button>
                        )}
                      </div>
                    </div>
                  </div>
                )
              })}
              </div>
              )}
            </>
          )}
        </>
      )}
    </div>
  )
}
