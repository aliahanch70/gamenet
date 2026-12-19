import { useEffect, useMemo, useRef, useState } from 'react'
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

type TabKey = 'pos' | 'daily' | 'accounts' | 'stock' | 'cashbox' | 'reports' | 'history'

type TabDef = { key: TabKey; label: string; icon: string; admin?: boolean }

const ALL_TABS: TabDef[] = [
  { key: 'pos', label: 'فروش سریع', icon: '⚡' },
  { key: 'daily', label: 'خریدهای روزانه', icon: '🧾' },
  { key: 'accounts', label: 'حساب‌ها', icon: '👥' },
  { key: 'stock', label: 'انبار و موجودی', icon: '📦' },
  { key: 'cashbox', label: 'صندوق', icon: '💵', admin: true },
  { key: 'reports', label: 'گزارش‌ها', icon: '📈', admin: true },
  { key: 'history', label: 'تاریخچه', icon: '🕓', admin: true },
]

/** پشتیبانی از هش‌های قبلی صفحه (آکاردئون) و لینک مستقیم به هر تب */
function parseTabHash(): TabKey | null {
  if (typeof window === 'undefined') return null
  const h = window.location.hash.replace(/^#/, '')
  const map: Record<string, TabKey> = {
    pos: 'pos', daily: 'daily', accounts: 'accounts', stock: 'stock', cashbox: 'cashbox', reports: 'reports', history: 'history',
    'cafe-pos': 'pos',
    'sec-daily': 'daily', 'sec-accounts': 'accounts', 'sec-stock': 'stock',
    'sec-cashbox': 'cashbox', 'sec-reports': 'reports', 'sec-history': 'history',
  }
  return map[h] || null
}

export default function AdminCafe(){
  const { isAdmin, loading: authLoading } = useAuth() as any
  const visibleTabs = useMemo(() => ALL_TABS.filter(t => !t.admin || isAdmin), [isAdmin])

  const [tab, setTab] = useState<TabKey>(() => parseTabHash() || 'pos')
  const [visited, setVisited] = useState<Set<TabKey>>(() => new Set<TabKey>([parseTabHash() || 'pos']))
  const [lowStock, setLowStock] = useState(0)
  const [noOpening, setNoOpening] = useState(false)
  const tabsRef = useRef<HTMLDivElement | null>(null)

  const loadAlerts = async () => {
    try {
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
    } catch {
      /* هشدارهای بالای صفحه نباید مانع کار شوند */
    }
  }
  useEffect(() => { if (authLoading) return; loadAlerts() }, [isAdmin, authLoading])

  // اگر تب ذخیره‌شده در هش برای این نقش مجاز نیست، به فروش سریع برگرد
  // (تا وقتی نقش کاربر از سرور نرسیده صبر می‌کنیم تا لینک مستقیم تب‌های مدیریتی از دست نرود)
  useEffect(() => {
    if (authLoading) return
    if (visibleTabs.some(t => t.key === tab)) return
    setTab('pos')
    setVisited(v => (v.has('pos') ? v : new Set(v).add('pos')))
    try { window.history.replaceState(null, '', '#pos') } catch { /* ignore */ }
  }, [authLoading, visibleTabs, tab])

  // تب فعال در نوار موبایل همیشه دیده شود
  useEffect(() => {
    const el = document.getElementById('cafe-tab-' + tab)
    if (el && tabsRef.current && typeof el.scrollIntoView === 'function') {
      el.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'center' })
    }
  }, [tab])

  useEffect(() => {
    const onHash = () => {
      const k = parseTabHash()
      if (!k || k === tab || !visibleTabs.some(t => t.key === k)) return
      const already = visited.has(k)
      setVisited(v => (v.has(k) ? v : new Set(v).add(k)))
      setTab(k)
      if (already) window.setTimeout(() => window.dispatchEvent(new CustomEvent('cafe:refresh', { detail: { topic: k } })), 60)
    }
    window.addEventListener('hashchange', onHash)
    return () => window.removeEventListener('hashchange', onHash)
  }, [tab, visited, visibleTabs])

  const selectTab = (k: TabKey) => {
    if (!visibleTabs.some(t => t.key === k) || k === tab) return
    const already = visited.has(k)
    setVisited(v => (v.has(k) ? v : new Set(v).add(k)))
    setTab(k)
    try { window.history.replaceState(null, '', '#' + k) } catch { /* ignore */ }
    if (already) {
      window.setTimeout(() => window.dispatchEvent(new CustomEvent('cafe:refresh', { detail: { topic: k } })), 60)
    }
    loadAlerts()
  }

  const refreshCurrent = () => {
    loadAlerts()
    window.dispatchEvent(new CustomEvent('cafe:refresh', { detail: { topic: tab } }))
  }

  const moveTab = (current: TabKey, dir: 1 | -1) => {
    const idx = visibleTabs.findIndex(t => t.key === current)
    if (idx < 0) return
    const next = visibleTabs[(idx + dir + visibleTabs.length) % visibleTabs.length]
    selectTab(next.key)
    window.setTimeout(() => document.getElementById('cafe-tab-' + next.key)?.focus(), 0)
  }

  const renderPanel = (k: TabKey) => {
    switch (k) {
      case 'pos': return <CafeSales />
      case 'daily': return <CafeDailyPurchases />
      case 'accounts': return <CafeAccounts />
      case 'stock': return <CafeInventory />
      case 'cashbox': return <CafeCashbox />
      case 'reports': return <CafeReports />
      case 'history': return <CafeHistory />
    }
  }

  const todayFa = new Date().toLocaleDateString('fa-IR', { weekday: 'long', day: 'numeric', month: 'long' })

  return (
    <div className="container cafe-shell cafe-fade">
      {/* هدر فشرده + هشدارها */}
      <header className="cafe-hero">
        <div className="cafe-hero-main">
          <span className="cafe-hero-logo" aria-hidden="true">🍔</span>
          <div style={{ minWidth: 0 }}>
            <h1 className="cafe-hero-title">بوفه و فروشگاه</h1>
            <div className="cafe-hero-sub">{todayFa} · فروش سریع، خریدهای روزانه، حساب‌ها و انبار در یک نگاه</div>
          </div>
        </div>
        <div className="cafe-hero-side">
          {lowStock > 0 && (
            <button
              type="button"
              className="cafe-alert warn"
              title={`${fa(lowStock)} محصول به حد هشدار موجودی رسیده‌اند`}
              onClick={() => selectTab('stock')}
            >
              ⚠️ کمبود {fa(lowStock)} کالا
            </button>
          )}
          {isAdmin && noOpening && (
            <button
              type="button"
              className="cafe-alert danger"
              title="صندوق امروز هنوز افتتاح نشده است"
              onClick={() => selectTab('cashbox')}
            >
              🔓 صندوق باز نشده
            </button>
          )}
          <button
            type="button"
            className="cafe-icon-btn"
            onClick={refreshCurrent}
            title="بروزرسانی این بخش"
            aria-label="بروزرسانی این بخش"
          >↻</button>
        </div>
      </header>

      {/* ناوبری تب‌ها — چسبان و افقی روی موبایل */}
      <nav className="cafe-tabs-wrap" aria-label="بخش‌های بوفه">
        <div className="cafe-tabs" role="tablist" aria-label="بخش‌های بوفه" ref={tabsRef}>
          {visibleTabs.map(t => {
            const active = tab === t.key
            const badge = t.key === 'stock' && lowStock > 0
              ? <span className="cafe-tab-badge warn">{fa(lowStock)}</span>
              : t.key === 'cashbox' && isAdmin && noOpening
                ? <span className="cafe-tab-badge danger">!</span>
                : null
            return (
              <button
                key={t.key}
                type="button"
                role="tab"
                id={'cafe-tab-' + t.key}
                aria-selected={active}
                aria-controls={'cafe-panel-' + t.key}
                tabIndex={active ? 0 : -1}
                className={'cafe-tab' + (active ? ' active' : '')}
                onClick={() => selectTab(t.key)}
                onKeyDown={e => {
                  if (e.key === 'ArrowLeft') { e.preventDefault(); moveTab(t.key, 1) }
                  else if (e.key === 'ArrowRight') { e.preventDefault(); moveTab(t.key, -1) }
                  else if (e.key === 'Home') { e.preventDefault(); selectTab(visibleTabs[0].key) }
                  else if (e.key === 'End') { e.preventDefault(); selectTab(visibleTabs[visibleTabs.length - 1].key) }
                }}
              >
                <span className="cafe-tab-ic" aria-hidden="true">{t.icon}</span>
                <span className="cafe-tab-label">{t.label}</span>
                {badge}
              </button>
            )
          })}
        </div>
      </nav>

      {/* پنل‌ها: هر بخش بعد از اولین باز شدن در حافظه می‌ماند تا وضعیتش از دست نرود */}
      <main className="cafe-panels">
        {visibleTabs.map(t => {
          if (!visited.has(t.key)) return null
          return (
            <section
              key={t.key}
              id={'cafe-panel-' + t.key}
              role="tabpanel"
              aria-labelledby={'cafe-tab-' + t.key}
              className="cafe-panel"
              hidden={tab !== t.key}
            >
              <ErrorBoundary>{renderPanel(t.key)}</ErrorBoundary>
            </section>
          )
        })}
      </main>
    </div>
  )
}
