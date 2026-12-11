import { useEffect, useState } from 'react'
import type { ReactNode } from 'react'
import { supabase } from '../lib/supabase'
import { fa, type CafeDashboardData } from '../lib/cafe'
import CafeSales from '../components/cafe/CafeSales'
import CafeInventory from '../components/cafe/CafeInventory'
import CafeAccounts from '../components/cafe/CafeAccounts'
import CafeCashbox from '../components/cafe/CafeCashbox'
import CafeReports from '../components/cafe/CafeReports'
import CafeHistory from '../components/cafe/CafeHistory'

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
        {open && children}
      </div>
    </details>
  )
}

export default function AdminCafe(){
  const [stats, setStats] = useState<CafeDashboardData | null>(null)
  const [open, setOpen] = useState<Record<string, boolean>>({})

  const loadStats = async () => {
    const { data } = await supabase.rpc('cafe_dashboard')
    if (data) setStats(data as CafeDashboardData)
  }
  useEffect(() => { loadStats() }, [])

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

  const money = (n?: number) => fa(n || 0) + ' ت'
  const todayFa = new Date().toLocaleDateString('fa-IR', { weekday: 'long', day: 'numeric', month: 'long' })

  const tiles: { icon: string; label: string; value: string; color?: string }[] = [
    { icon: '💰', label: 'فروش امروز', value: money(stats?.todayIncome) },
    { icon: '📈', label: 'سود امروز', value: money(stats?.todayProfit), color: 'var(--accent)' },
    { icon: '💸', label: 'هزینه امروز', value: money(stats?.todayExpenses), color: '#ffb84d' },
    { icon: '👥', label: 'بدهی افراد', value: money(stats?.debts), color: '#ff6b7a' },
    { icon: '📦', label: 'ارزش انبار', value: money(stats?.inventoryValue) },
    { icon: '⚠️', label: 'هشدار موجودی', value: stats ? `${fa(stats.lowStockCount || 0)} محصول` : '—', color: (stats?.lowStockCount || 0) > 0 ? '#ffb84d' : undefined },
  ]

  return (
    <div className="container" style={{ padding: '18px 14px 30px', display: 'grid', gap: 13 }}>
      {/* هدر */}
      <div className="cafe-hero cafe-fade">
        <div>
          <div className="cafe-hero-title">🍔 حساب‌ها و بوفه</div>
          <div className="cafe-hero-sub">{todayFa} · فروش سریع بالا، مدیریت پایین صفحه</div>
        </div>
        <div className="cafe-hero-cash">
          <div className="l">موجودی نقدی صندوق</div>
          <div className="v">{money(stats?.cashOnly ?? stats?.cashbox)}</div>
          <div className="l">کارت‌خوان کل: {money(stats?.cardTotal)}</div>
        </div>
      </div>

      {/* تایال‌های آمار */}
      <div className="cafe-tiles cafe-fade" style={{ animationDelay: '.05s' }}>
        {tiles.map(t => (
          <div key={t.label} className="cafe-tile">
            <span className="ic">{t.icon}</span>
            <span>
              <span className="l" style={{ display: 'block' }}>{t.label}</span>
              <span className="v" style={{ display: 'block', color: t.color }}>{t.value}</span>
            </span>
          </div>
        ))}
      </div>

      {/* اکشن‌های سریع */}
      <div className="cafe-actions cafe-fade" style={{ animationDelay: '.1s' }}>
        <button className="cafe-action primary" onClick={() => goTo('pos')}>⚡ فروش سریع</button>
        <button className="cafe-action" onClick={() => goTo('stock')}>📦 انبار</button>
        <button className="cafe-action" onClick={() => goTo('accounts')}>👥 حساب‌ها</button>
        <button className="cafe-action" onClick={() => goTo('cashbox')}>💵 صندوق</button>
        <button className="cafe-action" onClick={() => goTo('reports')}>📈 گزارش‌ها</button>
        <button className="cafe-action" onClick={() => goTo('history')}>🕓 تاریخچه</button>
      </div>

      {/* فروش سریع */}
      <div id="cafe-pos" style={{ scrollMarginTop: 'calc(var(--nav-h) + 12px)' }}>
        <CafeSales onSold={loadStats} />
      </div>

      {/* مدیریت — آکاردئونی */}
      <div style={{ display: 'grid', gap: 10, marginTop: 2 }}>
        <Section id="sec-stock" title="انبار و موجودی" sub="محصولات، ورود کالا، تعدیل و هشدار کمبود" icon="📦" open={!!open.stock} onToggle={o => toggle('stock', o)}>
          <CafeInventory />
        </Section>
        <Section id="sec-accounts" title="حساب مشتریان و کارکنان" sub="بدهی، تسویه و گردش حساب هر شخص" icon="👥" open={!!open.accounts} onToggle={o => toggle('accounts', o)}>
          <CafeAccounts />
        </Section>
        <Section id="sec-cashbox" title="صندوق و بستن روز" sub="افتتاح صندوق، دریافت و پرداخت، بستن حساب روزانه" icon="💵" open={!!open.cashbox} onToggle={o => toggle('cashbox', o)}>
          <CafeCashbox />
        </Section>
        <Section id="sec-reports" title="گزارش‌ها و خروجی اکسل" sub="فروش روزانه و ماهانه، سود محصولات، هزینه و بدهی" icon="📈" open={!!open.reports} onToggle={o => toggle('reports', o)}>
          <CafeReports />
        </Section>
        <Section id="sec-history" title="تاریخچه و تراکنش‌ها" sub="فروش‌ها، بدهی و تسویه اشخاص و همه تغییرات سیستم" icon="🕓" open={!!open.history} onToggle={o => toggle('history', o)}>
          <CafeHistory />
        </Section>
      </div>
    </div>
  )
}
