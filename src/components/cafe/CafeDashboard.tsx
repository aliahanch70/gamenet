import { useEffect, useMemo, useState } from 'react'
import { supabase } from '../../lib/supabase'
import { fa, faDT, isoDate, todayLocal, addDays, CASH_LABEL, type CafeDashboardData, type CafeProduct, type CafePerson, type CafeCashMove } from '../../lib/cafe'
import { Stat, Empty, Msg, Loading } from './ui'

type Preset = 'today' | 'week' | 'month' | 'custom'

/** نمودار میله‌ای تعاملی (SVG خالص، بدون کتابخانه خارجی) */
function DiffChart({ series }: { series: NonNullable<CafeDashboardData['series']> }) {
  const [hover, setHover] = useState<number | null>(null)
  const W = 640, H = 190, PAD = 8
  const max = Math.max(1, ...series.flatMap(s => [s.income, s.expenses]))
  const n = Math.max(series.length, 1)
  const step = (W - PAD * 2) / n
  const bw = Math.max(2, Math.min(18, (step * 0.62) / 2 - 2))
  const y = (v: number) => Math.round(H - PAD - (v / max) * (H - PAD * 2))
  const dayLabel = (iso: string) => new Date(iso + 'T12:00:00').toLocaleDateString('fa-IR', { day: 'numeric', month: 'short' })

  return (
    <div>
      <div style={{ position: 'relative' }}>
        <svg viewBox={`0 0 ${W} ${H}`} style={{ width: '100%', height: 'auto', display: 'block' }} role="img" aria-label="نمودار فروش و هزینه">
          {[0.25, 0.5, 0.75, 1].map(f => (
            <line key={f} x1={PAD} x2={W - PAD} y1={H - PAD - f * (H - PAD * 2)} y2={H - PAD - f * (H - PAD * 2)} stroke="var(--line)" strokeDasharray="3 4" />
          ))}
          {series.map((s, i) => {
            const cx = PAD + step * i + step / 2
            const isH = hover === i
            return (
              <g key={s.date} onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)} style={{ cursor: 'pointer' }}>
                <rect x={PAD + step * i} y={0} width={step} height={H} fill={isH ? 'rgba(255,255,255,.06)' : 'transparent'} />
                <rect x={cx - bw - 1} y={y(s.income)} width={bw} height={Math.max(s.income ? 2 : 0, H - PAD - y(s.income))} rx={3} fill="var(--accent)" opacity={isH ? 1 : .82}>
                  <title>{`${dayLabel(s.date)} — فروش: ${fa(s.income)} تومان`}</title>
                </rect>
                <rect x={cx + 1} y={y(s.expenses)} width={bw} height={Math.max(s.expenses ? 2 : 0, H - PAD - y(s.expenses))} rx={3} fill="#f59e0b" opacity={isH ? 1 : .82}>
                  <title>{`${dayLabel(s.date)} — هزینه: ${fa(s.expenses)} تومان`}</title>
                </rect>
                {i % Math.ceil(n / 8 || 1) === 0 && (
                  <text x={cx} y={H + 12} textAnchor="middle" fontSize="10" fill="var(--muted)">{dayLabel(s.date)}</text>
                )}
              </g>
            )
          })}
        </svg>
        {hover !== null && series[hover] && (
          <div style={{ position: 'absolute', top: 0, insetInlineStart: 8, background: 'var(--surface2)', border: '1px solid var(--line)', borderRadius: 10, padding: '8px 10px', fontSize: 11, lineHeight: 1.9, pointerEvents: 'none' }}>
            <div style={{ fontWeight: 800 }}>{dayLabel(series[hover].date)}</div>
            <div>فروش: <b style={{ color: 'var(--accent)' }}>{fa(series[hover].income)} ت</b> · {fa(series[hover].count)} فروش</div>
            <div>هزینه: <b style={{ color: '#ffb84d' }}>{fa(series[hover].expenses)} ت</b></div>
            <div>سود: <b style={{ color: series[hover].profit >= 0 ? 'var(--accent)' : '#ff6b7a' }}>{fa(series[hover].profit)} ت</b></div>
          </div>
        )}
      </div>
      <div style={{ display: 'flex', gap: 12, fontSize: 11, color: 'var(--muted)', marginTop: 4 }}>
        <span>■ <span style={{ color: 'var(--accent)' }}>فروش</span></span>
        <span>■ <span style={{ color: '#f59e0b' }}>هزینه</span></span>
        <span style={{ marginInlineStart: 'auto' }}>با بردن موس روی میله‌ها جزئیات هر روز دیده می‌شود</span>
      </div>
    </div>
  )
}

export default function CafeDashboard(){
  const [d, setD] = useState<CafeDashboardData | null>(null)
  const [low, setLow] = useState<CafeProduct[]>([])
  const [debtors, setDebtors] = useState<{ person: CafePerson; debt: number }[]>([])
  const [recent, setRecent] = useState<CafeCashMove[]>([])
  const [err, setErr] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [preset, setPreset] = useState<Preset>('week')
  const [from, setFrom] = useState(() => isoDate(addDays(todayLocal(), -6)))
  const [to, setTo] = useState(() => isoDate(todayLocal()))

  const applyPreset = (p: Preset) => {
    setPreset(p)
    const t = todayLocal()
    if (p === 'today') { setFrom(isoDate(t)); setTo(isoDate(t)) }
    if (p === 'week') { setFrom(isoDate(addDays(t, -6))); setTo(isoDate(t)) }
    if (p === 'month') { setFrom(isoDate(addDays(t, -29))); setTo(isoDate(t)) }
  }

  const load = async () => {
    setLoading(true)
    const { data, error } = await supabase.rpc('cafe_dashboard_range', { p_from: from, p_to: to })
    setLoading(false)
    if (error) { setErr(error.message); return }
    setErr(null)
    setD(data as CafeDashboardData)

    const { data: ps } = await supabase.from('cafe_products').select('id,name,category,stock,low_stock,is_active').eq('is_active', true).order('stock')
    setLow((((ps as any[]) || []) as CafeProduct[]).filter(p => p.stock <= p.low_stock))

    const [{ data: ppl }, { data: lg }, { data: mv }] = await Promise.all([
      supabase.from('cafe_people').select('*').eq('is_active', true),
      supabase.from('cafe_ledger').select('person_id,amount'),
      supabase.from('cafe_cash_moves').select('*, profiles(username)').order('created_at', { ascending: false }).limit(12),
    ])
    const byP: Record<string, number> = {}
    for (const r of (lg as any[]) || []) byP[r.person_id] = (byP[r.person_id] || 0) + Number(r.amount)
    setDebtors(
      ((ppl as CafePerson[]) || [])
        .map(p => ({ person: p, debt: byP[p.id] || 0 }))
        .filter(x => x.debt > 0)
        .sort((a, b) => b.debt - a.debt),
    )
    setRecent((mv as CafeCashMove[]) || [])
  }
  useEffect(() => { load() }, [from, to])

  const series = useMemo(() => d?.series || [], [d])
  const money = (n?: number) => fa(n || 0) + ' ت'

  if (err) return <Msg text={'خطا: ' + err} tone="err" />
  if (loading && !d) return <Loading rows={4} />

  return (
    <div style={{ marginTop: 14 }}>
      {/* فیلتر بازه تاریخ */}
      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center', marginBottom: 10 }}>
        {([['today', 'امروز'], ['week', '۷ روز اخیر'], ['month', '۳۰ روز اخیر'], ['custom', 'بازه دلخواه']] as [Preset, string][]).map(([k, label]) => (
          <button key={k} className={preset === k ? 'btn btn-primary btn-sm' : 'btn btn-ghost btn-sm'} onClick={() => applyPreset(k)}>{label}</button>
        ))}
        <span style={{ display: 'flex', gap: 6, alignItems: 'center', marginInlineStart: 'auto', flexWrap: 'wrap' }}>
          <input type="date" className="input" value={from} max={to} onChange={e => { setPreset('custom'); setFrom(e.target.value) }} style={{ width: 150, padding: '6px 10px', fontSize: 12 }} />
          <span style={{ color: 'var(--muted)', fontSize: 12 }}>تا</span>
          <input type="date" className="input" value={to} min={from} onChange={e => { setPreset('custom'); setTo(e.target.value) }} style={{ width: 150, padding: '6px 10px', fontSize: 12 }} />
        </span>
      </div>

      {/* آمار بازه انتخاب‌شده */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill,minmax(150px,1fr))', gap: 10 }}>
        <Stat label="فروش در بازه" value={money(d?.rangeIncome)} sub={`${fa(d?.rangeSalesCount || 0)} فروش`} bg="rgba(34,197,94,.07)" />
        <Stat label="سود خالص بازه" value={money(d?.rangeProfit)} color="var(--accent)" bg="rgba(34,197,94,.07)" />
        <Stat label="هزینه بازه" value={money(d?.rangeExpenses)} color="#ffb84d" bg="rgba(245,166,35,.07)" />
        <Stat label="ارزش انبار" value={money(d?.inventoryValue)} sub="موجودی × قیمت خرید" />
        <Stat label="موجودی نقدی صندوق" value={money(d?.cashOnly)} sub={`کارت‌خوان: ${money(d?.cardTotal)}`} />
        <Stat label="بدهی افراد" value={money(d?.debts)} color="#ff6b7a" sub="مجموع مانده نسیه" bg="rgba(255,60,90,.06)" />
        <Stat label="درآمد امروز" value={money(d?.todayIncome)} sub={`${fa(d?.todaySalesCount || 0)} فروش`} />
        <Stat label="سود خالص ماه" value={money(d?.monthProfit)} color="var(--accent)" />
      </div>

      {/* نمودار */}
      <div className="card" style={{ marginTop: 12, padding: '14px 12px 10px' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 6, marginBottom: 8 }}>
          <h3 style={{ fontWeight: 800, fontSize: 13 }}>📈 روند فروش و هزینه</h3>
          <span style={{ fontSize: 11, color: 'var(--muted)' }}>
            {from && new Date(from + 'T12:00:00').toLocaleDateString('fa-IR')} تا {to && new Date(to + 'T12:00:00').toLocaleDateString('fa-IR')} · سود بازه: <b style={{ color: 'var(--accent)' }}>{money(d?.rangeProfit)}</b>
          </span>
        </div>
        {loading ? <div className="skeleton" style={{ height: 190 }} /> : series.length ? <DiffChart series={series} /> : <Empty text="داده‌ای در این بازه نیست." />}
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(280px,1fr))', gap: 12, marginTop: 12 }}>
        {/* تراکنش‌های اخیر */}
        <div>
          <h3 style={{ fontWeight: 800, fontSize: 13, marginBottom: 8 }}>🕓 تراکنش‌های اخیر صندوق</h3>
          {recent.length === 0 ? <Empty text="تراکنشی ثبت نشده." /> : (
            <div style={{ display: 'grid', gap: 6 }}>
              {recent.map(m => (
                <div key={m.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, background: 'rgba(255,255,255,.04)', border: '1px solid var(--line)', borderRadius: 10, padding: '8px 10px' }}>
                  <div style={{ minWidth: 0 }}>
                    <div style={{ fontSize: 11, fontWeight: 700, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                      {CASH_LABEL[m.type] || m.type}{m.note ? ` — ${m.note}` : ''}
                    </div>
                    <div style={{ fontSize: 10, color: 'var(--muted)' }}>{faDT(m.created_at)} · {m.profiles?.username || '—'}{m.method ? ` · ${m.method === 'cash' ? 'نقدی' : m.method === 'card' ? 'کارت‌خوان' : 'نسیه'}` : ''}</div>
                  </div>
                  <div style={{ fontWeight: 900, fontSize: 12, color: m.amount >= 0 ? 'var(--accent)' : '#ff6b7a', flexShrink: 0 }}>{m.amount >= 0 ? '+' : ''}{fa(m.amount)} ت</div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div>
          {/* هشدار انبار */}
          <h3 style={{ fontWeight: 800, fontSize: 13, marginBottom: 8 }}>
            ⚠️ هشدار کمبود موجودی {low.length > 0 ? <span className="badge" style={{ color: '#ffb84d' }}>{fa(low.length)} مورد</span> : null}
          </h3>
          {low.length === 0
            ? <Empty text="موجودی همه محصولات کافی است ✅" />
            : (
              <div style={{ display: 'grid', gap: 6 }}>
                {low.map(p => (
                  <div key={p.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, background: 'rgba(245,166,35,.06)', border: '1px solid rgba(245,166,35,.22)', borderRadius: 10, padding: '9px 12px', flexWrap: 'wrap' }}>
                    <div style={{ fontWeight: 800, fontSize: 12 }}>{p.name} <span style={{ color: 'var(--muted)', fontWeight: 400 }}>· {p.category}</span></div>
                    <div style={{ fontSize: 12, color: p.stock === 0 ? '#ff6b7a' : '#ffb84d', fontWeight: 800 }}>
                      {p.stock === 0 ? 'ناموجود!' : `${fa(p.stock)} عدد باقی مانده`}
                    </div>
                  </div>
                ))}
              </div>
            )}

          {/* بدهکاران */}
          <h3 style={{ fontWeight: 800, fontSize: 13, marginTop: 16, marginBottom: 8 }}>👥 بدهکاران (نسیه)</h3>
          {debtors.length === 0
            ? <Empty text="هیچ بدهی بازی نداریم ✅" />
            : (
              <div style={{ display: 'grid', gap: 6 }}>
                {debtors.map(x => (
                  <div key={x.person.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, background: 'rgba(255,60,90,.05)', border: '1px solid rgba(255,60,90,.18)', borderRadius: 10, padding: '9px 12px', flexWrap: 'wrap' }}>
                    <div>
                      <div style={{ fontWeight: 800, fontSize: 12 }}>{x.person.name} {x.person.kind === 'employee' && <span className="badge" style={{ fontSize: 9 }}>کارمند</span>}</div>
                      {x.person.phone && <div style={{ fontSize: 11, color: 'var(--muted)' }} dir="ltr">{x.person.phone}</div>}
                    </div>
                    <div style={{ fontWeight: 900, fontSize: 13, color: '#ff6b7a' }}>{fa(x.debt)} ت</div>
                  </div>
                ))}
              </div>
            )}
        </div>
      </div>
    </div>
  )
}
