import { useEffect, useState } from 'react'
import type { ReactNode } from 'react'
import { supabase } from '../lib/supabase'
import { useAuth } from '../contexts/AuthContext'
import { fa } from '../lib/cafe'
import CafeSales from '../components/cafe/CafeSales'
import CafeInventory from '../components/cafe/CafeInventory'
import CafeAccounts from '../components/cafe/CafeAccounts'
import CafeDailyPurchases from '../components/cafe/CafeDailyPurchases'
import CafeCashbox from '../components/cafe/CafeCashbox'
import CafeReports from '../components/cafe/CafeReports'
import CafeHistory from '../components/cafe/CafeHistory'
import { ErrorBoundary } from '../components/cafe/ui'

/** بخش آکاردئونی مدیریت — محتوا فقط بعد از اولین باز شدن رندر می‌شود */
function Section({ id, title, sub, icon, children, open, onToggle }:{
  id:string; title:string; sub:string; icon:string; children:ReactNode; open:boolean; onToggle:(o:boolean)=>void
}){
  return (
    <details id={id} className="card cafe-acc" onToggle={e => onToggle((e.target as HTMLDetailsElement).open)}>
      <summary>
        <span className="ic">{icon}</span>
        <span>
          <span style={{ display: 'block', fontWeight: 900, fontSize: 14.5 }}>{title}</span>
          <span style={{ display: 'block', fontSize: 11, color: 'var(--muted)', fontWeight: 400, marginTop: 1 }}>{sub}</span>
        </span>
        <span className="chev">▾</span>
      </summary>
      <div className="body">
        {open && <ErrorBoundary>{children}</ErrorBoundary>}
      </div>
    </details>
  )
}

export default function AdminCafe(){
  const { isAdmin } = useAuth() as any
  const [open, setOpen] = useState<Record<string, boolean>>({})
  const [lowStock, setLowStock] = useState(0)
  const [noOpening, setNoOpening] = useState(false)

  const loadAlerts = async () => {
    const { data: ps } = await supabase.from('cafe_products').select('stock,low_stock').eq('is_active', true)
    setLowStock(((ps as any[]) || []).filter(p => p.stock <= p.low_stock).length)
    if (isAdmin) {
      const t = new Date()
      const pad = (n: number) => String(n).padStart(2, '0')
      const today = `${t.getFullYear()}-${pad(t.getMonth() + 1)}-${pad(t.getDate())}`
      const { data: o } = await supabase.from('cafe_day_open').select('id').eq('open_date', today).maybeSingle()
      setNoOpening(!o)
    } else {
      setNoOpening(false)
    }
  }
  useEffect(() => { loadAlerts() }, [isAdmin])

  const toggle = (k: string, o: boolean) => setOpen(s => ({ ...s, [k]: o }))

  const goTo = (key: string) => {
    if (key === 'pos') {
      document.getElementById('cafe-pos')?.scrollIntoView({ behavior: 'smooth', block: 'start' })
      return
    }
    setOpen(s => ({ ...s, [key]: true }))
    window.setTimeout(() => {
      const el = document.getElementById('sec-' + key) as HTMLDetailsElement | null
      if (el) el.open = true
      el?.scrollIntoView({ behavior: 'smooth', block: 'start' })
    }, 70)
  }

  const todayFa = new Date().toLocaleDateString('fa-IR', { weekday: 'long', day: 'numeric', month: 'long' })

  return (
    <div className="container" style={{ padding: '18px 14px 30px', display: 'grid', gap: 13 }}>
      {/* هدر + هشدارها */}
      <div className="cafe-hero cafe-fade">
        <div style={{ minWidth: 0 }}>
          <div className="cafe-hero-title">🍔 حساب‌ها و بوفه</div>
          <div className="cafe-hero-sub">{todayFa} · فروش سریع بالا، مدیریت پایین صفحه</div>
        </div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          {lowStock > 0 && (
            <button className="cafe-action" style={{ color: '#ffb84d', borderColor: 'rgba(245,166,35,.4)', background: 'rgba(245,166,35,.08)' }} onClick={() => goTo('stock')}>
              ⚠️ کمبود موجودی: {fa(lowStock)} محصول
            </button>
          )}
          {isAdmin && noOpening && (
            <button className="cafe-action" style={{ color: '#ff6b7a', borderColor: 'rgba(255,60,90,.4)', background: 'rgba(255,60,90,.08)' }} onClick={() => goTo('cashbox')}>
              🔓 صندوق امروز افتتاح نشده
            </button>
          )}
        </div>
      </div>

      {/* اکشن‌های سریع */}
      <div className="cafe-actions cafe-fade" style={{ animationDelay: '.1s' }}>
        <button className="cafe-action primary" onClick={() => goTo('pos')}>⚡ فروش سریع</button>
        <button className="cafe-action" onClick={() => goTo('stock')}>📦 انبار</button>
        <button className="cafe-action" onClick={() => goTo('accounts')}>👥 حساب‌ها</button>
        <button className="cafe-action" onClick={() => goTo('daily')}>🧾 خریدهای روزانه</button>
        {isAdmin && <button className="cafe-action" onClick={() => goTo('cashbox')}>💵 صندوق</button>}
        {isAdmin && <button className="cafe-action" onClick={() => goTo('reports')}>📈 گزارش‌ها</button>}
        {isAdmin && <button className="cafe-action" onClick={() => goTo('history')}>🕓 تاریخچه</button>}
      </div>

      {/* فروش سریع */}
      <div id="cafe-pos" style={{ scrollMarginTop: 'calc(var(--nav-h) + 12px)' }}>
        <ErrorBoundary><CafeSales /></ErrorBoundary>
      </div>

      {/* مدیریت — آکاردئونی */}
      <div style={{ display: 'grid', gap: 10, marginTop: 2 }}>
        <Section id="sec-stock" title="انبار و موجودی" sub="محصولات، ورود کالا، تعدیل و هشدار کمبود" icon="📦" open={!!open.stock} onToggle={o => toggle('stock', o)}>
          <CafeInventory />
        </Section>
        <Section id="sec-accounts" title="حساب مشتریان و کارکنان" sub="بدهی، تسویه و گردش حساب هر شخص" icon="👥" open={!!open.accounts} onToggle={o => toggle('accounts', o)}>
          <CafeAccounts />
        </Section>
        <Section id="sec-daily" title="خریدهای روزانه مشتریان" sub="خرید هر مشتری در روز، وضعیت پرداخت، ویرایش اقلام و جمع روزانه" icon="🧾" open={!!open.daily} onToggle={o => toggle('daily', o)}>
          <CafeDailyPurchases />
        </Section>
        {isAdmin && (
          <>
            <Section id="sec-cashbox" title="صندوق و بستن روز" sub="افتتاح صندوق، دریافت و پرداخت، بستن حساب روزانه" icon="💵" open={!!open.cashbox} onToggle={o => toggle('cashbox', o)}>
              <CafeCashbox />
            </Section>
            <Section id="sec-reports" title="گزارش‌ها و خروجی اکسل" sub="فروش روزانه و ماهانه، سود محصولات، هزینه و بدهی" icon="📈" open={!!open.reports} onToggle={o => toggle('reports', o)}>
              <CafeReports />
            </Section>
            <Section id="sec-history" title="تاریخچه و تراکنش‌ها" sub="فروش‌ها، بدهی و تسویه اشخاص و همه تغییرات سیستم" icon="🕓" open={!!open.history} onToggle={o => toggle('history', o)}>
              <CafeHistory />
            </Section>
          </>
        )}
      </div>
    </div>
  )
}
