import { useEffect, useState } from 'react'
import { supabase } from '../../lib/supabase'
import { fa, faDT, CASH_LABEL, type CafeCashMove, type CafePerson, type CafeDayClose, type CafeDashboardData } from '../../lib/cafe'
import { Modal, Field, Msg, Empty, Loading, useCafeRefresh } from './ui'

export default function CafeCashbox(){
  const [moves, setMoves] = useState<CafeCashMove[]>([])
  const [closes, setCloses] = useState<CafeDayClose[]>([])
  const [people, setPeople] = useState<CafePerson[]>([])
  const [dash, setDash] = useState<CafeDashboardData | null>(null)
  const [msg, setMsg] = useState<{ t: string; ok?: boolean } | null>(null)
  const [busy, setBusy] = useState(false)
  const [openMove, setOpenMove] = useState(false)
  const [move, setMove] = useState({ type: 'income' as 'income' | 'expense' | 'receive' | 'pay', amount: '', note: '', personId: '', method: 'cash' as 'cash' | 'card' })
  const [openClose, setOpenClose] = useState(false)
  const [closeForm, setCloseForm] = useState({ counted: '', note: '' })
  const [closeResult, setCloseResult] = useState<any>(null)
  const [openOpen, setOpenOpen] = useState(false)
  const [openForm, setOpenForm] = useState({ opening: '', note: '' })
  const [loading, setLoading] = useState(true)

  const load = async () => {
    setLoading(true)
    const [{ data: mv }, { data: cl }, { data: ppl }, { data: d }] = await Promise.all([
      supabase.from('cafe_cash_moves').select('*, profiles(username)').order('created_at', { ascending: false }).limit(30),
      supabase.from('cafe_day_close').select('*, profiles(username)').order('closed_at', { ascending: false }).limit(10),
      supabase.from('cafe_people').select('*').eq('is_active', true).order('name'),
      supabase.rpc('cafe_dashboard'),
    ])
    setLoading(false)
    setMoves((mv as CafeCashMove[]) || [])
    setCloses((cl as CafeDayClose[]) || [])
    setPeople((ppl as CafePerson[]) || [])
    if (d) setDash(d as CafeDashboardData)
  }
  useEffect(() => { load() }, [])
  useCafeRefresh('cashbox', load)

  const submitMove = async () => {
    setBusy(true)
    const { error } = await supabase.rpc('cafe_cash_move', {
      p_type: move.type, p_amount: Number(move.amount) || 0,
      p_note: move.note || null, p_person_id: move.type === 'receive' && move.personId ? move.personId : null,
      p_method: move.method,
    })
    setBusy(false)
    if (error) { setMsg({ t: error.message, ok: false }); return }
    setOpenMove(false); setMove({ type: 'income', amount: '', note: '', personId: '', method: 'cash' })
    setMsg({ t: '✅ ثبت شد', ok: true }); load()
  }

  const doClose = async () => {
    setBusy(true)
    const { data, error } = await supabase.rpc('cafe_close_day', { p_counted_cash: Number(closeForm.counted) || 0, p_note: closeForm.note || null })
    setBusy(false)
    if (error) { setMsg({ t: error.message, ok: false }); return }
    setCloseResult(data); setCloseForm({ counted: '', note: '' }); load()
  }

  const doOpen = async () => {
    setBusy(true)
    const { error } = await supabase.rpc('cafe_open_day', { p_opening: Number(openForm.opening) || 0, p_note: openForm.note || null })
    setBusy(false)
    if (error) { setMsg({ t: error.message, ok: false }); return }
    setOpenOpen(false); setOpenForm({ opening: '', note: '' })
    setMsg({ t: '🔓 صندوق امروز با موجودی افتتاحیه ثبت شد — در بستن روز، موجودی مورد انتظار از همین مبنا محاسبه می‌شود', ok: true })
    load()
  }

  const cashNow = dash?.cashOnly ?? dash?.cashbox ?? 0
  const expectedCash = dash?.expectedCash ?? dash?.cashbox ?? 0
  const openLabel = dash?.openingToday != null ? `افتتاحیه امروز: ${fa(dash.openingToday)} ت` : 'بدون افتتاحیه امروز'

  if (loading && !moves.length) return <Loading rows={4} />

  return (
    <div className="cash-wrap">
      {msg && <Msg text={msg.t} tone={msg.ok ? 'ok' : 'err'} />}

      {/* خلاصه وضعیت صندوق */}
      <div className="cash-stats">
        <div className="card cash-kpi green">
          <div className="cash-kpi-ic">💵</div>
          <div className="cash-kpi-body">
            <div className="cash-kpi-label">موجودی نقدی صندوق</div>
            <div className="cash-kpi-val">{fa(cashNow)} <small>تومان</small></div>
            <div className="cash-kpi-sub">{openLabel}</div>
          </div>
        </div>
        <div className="card cash-kpi">
          <div className="cash-kpi-ic">💳</div>
          <div className="cash-kpi-body">
            <div className="cash-kpi-label">موجودی کارت‌خوان (کل)</div>
            <div className="cash-kpi-val">{fa(dash?.cardTotal || 0)} <small>تومان</small></div>
            <div className="cash-kpi-sub">تفکیک‌شده از نقدی</div>
          </div>
        </div>
        <div className="card cash-kpi">
          <div className="cash-kpi-ic">🎯</div>
          <div className="cash-kpi-body">
            <div className="cash-kpi-label">موجودی مورد انتظار امروز</div>
            <div className="cash-kpi-val">{fa(expectedCash)} <small>تومان</small></div>
            <div className="cash-kpi-sub">افتتاحیه + گردش نقدی امروز</div>
          </div>
        </div>
        <div className="card cash-kpi warn">
          <div className="cash-kpi-ic">📤</div>
          <div className="cash-kpi-body">
            <div className="cash-kpi-label">هزینه امروز</div>
            <div className="cash-kpi-val">{fa(dash?.todayExpenses || 0)} <small>تومان</small></div>
          </div>
        </div>
        <div className="card cash-kpi green">
          <div className="cash-kpi-ic">📈</div>
          <div className="cash-kpi-body">
            <div className="cash-kpi-label">سود امروز</div>
            <div className="cash-kpi-val">{fa(dash?.todayProfit || 0)} <small>تومان</small></div>
          </div>
        </div>
        <div className="card cash-kpi">
          <div className="cash-kpi-ic">🛒</div>
          <div className="cash-kpi-body">
            <div className="cash-kpi-label">فروش امروز</div>
            <div className="cash-kpi-val">{fa(dash?.todayIncome || 0)} <small>تومان</small></div>
            <div className="cash-kpi-sub">{fa(dash?.todaySalesCount || 0)} فروش</div>
          </div>
        </div>
      </div>

      {/* اقدام‌های اصلی */}
      <div className="cash-actions">
        {dash?.openingToday == null && (
          <button
            type="button"
            className="cash-action primary"
            onClick={() => { setOpenForm({ opening: String(cashNow), note: '' }); setOpenOpen(true) }}
          >🔓 افتتاح صندوق امروز</button>
        )}
        <button
          type="button"
          className="cash-action"
          onClick={() => { setMove({ type: 'income', amount: '', note: '', personId: '', method: 'cash' }); setOpenMove(true) }}
        >➕ دریافت وجه</button>
        <button
          type="button"
          className="cash-action"
          onClick={() => { setMove({ type: 'expense', amount: '', note: '', personId: '', method: 'cash' }); setOpenMove(true) }}
        >➖ پرداخت وجه</button>
        <button
          type="button"
          className="cash-action warn"
          onClick={() => { setCloseResult(null); setCloseForm({ counted: String(expectedCash || ''), note: '' }); setOpenClose(true) }}
        >🔒 بستن حساب روزانه</button>
      </div>

      {/* گردش صندوق */}
      <div>
        <h3 className="cash-section-title">💵 گردش صندوق (۳۰ مورد اخیر)</h3>
        {moves.length === 0 ? <Empty text="گردشی ثبت نشده." /> : (
          <div className="cash-moves">
            {moves.map(m => (
              <div key={m.id} className="cash-move">
                <div className="cash-move-info">
                  <div className="cash-move-title">
                    {CASH_LABEL[m.type] || m.type}{m.method ? ` (${m.method === 'cash' ? 'نقدی' : m.method === 'card' ? 'کارت‌خوان' : 'نسیه'})` : ''}{m.note ? ` — ${m.note}` : ''}
                  </div>
                  <div className="cash-move-meta">{faDT(m.created_at)} · {m.profiles?.username || '—'}</div>
                </div>
                <div className={'cash-move-amount ' + (m.amount >= 0 ? 'pos' : 'neg')}>{m.amount >= 0 ? '+' : ''}{fa(m.amount)} ت</div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* بسته‌های روزانه: جدول دسکتاپ + کارت موبایل */}
      {closes.length > 0 && (
        <div>
          <h3 className="cash-section-title">📅 بستن حساب‌های قبلی</h3>
          <div className="card table-wrap cash-close-table" style={{ padding: 0 }}>
            <table className="table">
              <thead><tr><th>تاریخ</th><th>فروش کل</th><th>نقدی</th><th>کارت</th><th>نسیه</th><th>هزینه</th><th>سود</th><th>صندوق</th><th>اختلاف</th><th>بستن</th></tr></thead>
              <tbody>
                {closes.map(c => (
                  <tr key={c.id}>
                    <td>{new Date(c.close_date).toLocaleDateString('fa-IR')}</td>
                    <td>{fa(c.sales_total)}</td><td>{fa(c.sales_cash)}</td><td>{fa(c.sales_card)}</td><td>{fa(c.sales_credit)}</td>
                    <td>{fa(c.expenses)}</td><td style={{ color: 'var(--accent)' }}>{fa(c.profit)}</td>
                    <td>{fa(c.counted_cash)}</td>
                    <td style={{ color: c.diff !== 0 ? '#ffb84d' : undefined }}>{fa(c.diff)}</td>
                    <td style={{ fontSize: 11 }}>{c.profiles?.username || '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="cash-close-cards">
            {closes.map(c => (
              <div key={c.id} className="card cash-close-card">
                <div className="cash-close-head">
                  <b>📅 {new Date(c.close_date).toLocaleDateString('fa-IR')}</b>
                  <span className="badge" style={{ fontSize: 10.5, color: c.diff !== 0 ? '#ffb84d' : undefined }}>
                    اختلاف: {fa(c.diff)} ت
                  </span>
                </div>
                <div className="cash-close-grid">
                  <div><span>فروش کل</span><b>{fa(c.sales_total)} ت</b></div>
                  <div><span>سود</span><b style={{ color: 'var(--accent)' }}>{fa(c.profit)} ت</b></div>
                  <div><span>نقدی</span><b>{fa(c.sales_cash)} ت</b></div>
                  <div><span>کارت‌خوان</span><b>{fa(c.sales_card)} ت</b></div>
                  <div><span>نسیه</span><b>{fa(c.sales_credit)} ت</b></div>
                  <div><span>هزینه</span><b>{fa(c.expenses)} ت</b></div>
                  <div><span>صندوق شمارش‌شده</span><b>{fa(c.counted_cash)} ت</b></div>
                </div>
                <div className="cash-close-foot">ثبت‌کننده: {c.profiles?.username || '—'}</div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* مودال دریافت/پرداخت */}
      <Modal open={openMove} onClose={() => setOpenMove(false)} title={move.type === 'income' || move.type === 'receive' ? 'ثبت دریافت وجه' : 'ثبت پرداخت وجه'}>
        <div style={{ display: 'flex', gap: 6, marginBottom: 10, flexWrap: 'wrap' }}>
          {(['income', 'expense', 'receive', 'pay'] as const).map(t => (
            <button key={t} className={move.type === t ? 'btn btn-primary btn-sm' : 'btn btn-ghost btn-sm'} onClick={() => setMove({ ...move, type: t })}>
              {t === 'income' ? 'درآمد' : t === 'expense' ? 'هزینه' : t === 'receive' ? 'دریافت' : 'پرداخت'}
            </button>
          ))}
        </div>
        <Field label="مبلغ (تومان)"><input className="input" type="number" min={1} value={move.amount} onChange={e => setMove({ ...move, amount: e.target.value })} /></Field>
        <Field label="روش وجه">
          <div style={{ display: 'flex', gap: 6 }}>
            <button className={move.method === 'cash' ? 'btn btn-primary btn-sm' : 'btn btn-ghost btn-sm'} onClick={() => setMove({ ...move, method: 'cash' })}>💵 نقدی</button>
            <button className={move.method === 'card' ? 'btn btn-primary btn-sm' : 'btn btn-ghost btn-sm'} onClick={() => setMove({ ...move, method: 'card' })}>💳 کارت‌خوان</button>
          </div>
        </Field>
        {move.type === 'receive' && (
          <Field label="شخص (برای تسویه بدهی — اختیاری)">
            <select className="input" value={move.personId} onChange={e => setMove({ ...move, personId: e.target.value })}>
              <option value="">— بدون اتصال به حساب —</option>
              {people.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          </Field>
        )}
        <Field label="یادداشت"><input className="input" value={move.note} onChange={e => setMove({ ...move, note: e.target.value })} /></Field>
        <button className="btn btn-primary" disabled={busy} onClick={submitMove} style={{ width: '100%', minHeight: 46 }}>{busy ? '…' : 'ثبت'}</button>
      </Modal>

      {/* مودال بستن روز */}
      <Modal open={openClose} onClose={() => setOpenClose(false)} title="بستن حساب روزانه">
        {closeResult ? (
          <div style={{ display: 'grid', gap: 8 }}>
            <div style={{ fontSize: 13, fontWeight: 800, color: 'var(--accent)' }}>✅ حساب {(closeResult.close_date as string).replace(/-/g, '/')} بسته شد</div>
            {[
              ['فروش کل', closeResult.sales_total], ['نقدی', closeResult.sales_cash], ['کارت‌خوان', closeResult.sales_card],
              ['نسیه', closeResult.sales_credit], ['هزینه‌ها', closeResult.expenses], ['سود خالص', closeResult.profit],
              ...(closeResult.opening_cash != null ? [['افتتاحیه صندوق', closeResult.opening_cash]] : []),
              ['موجودی مورد انتظار', closeResult.expected_cash ?? closeResult.system_cash],
              ['صندوق شمارش‌شده', closeResult.counted_cash],
              ['اختلاف', closeResult.diff],
            ].map(([k, v]) => (
              <div key={k as string} style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12 }}>
                <span style={{ color: 'var(--muted)' }}>{k}</span><b>{fa(Number(v))} ت</b>
              </div>
            ))}
            <button className="btn btn-primary btn-sm" onClick={() => setOpenClose(false)} style={{ minHeight: 42 }}>بستن</button>
          </div>
        ) : (
          <>
            <div style={{ fontSize: 12, color: 'var(--muted)', marginBottom: 10, lineHeight: 1.8 }}>
              موجودی مورد انتظار سیستم (نقدی): <b style={{ color: 'var(--text)' }}>{fa(expectedCash)} تومان</b>
              {dash?.openingToday != null && <> · افتتاحیه امروز: {fa(dash.openingToday)} ت</>}
              <br/>مبلغ واقعی داخل صندوق (نقدی) را بشمارید و وارد کنید؛ اختلاف به‌صورت خودکار در صندوق ثبت می‌شود.
            </div>
            <Field label="وجه شمارش‌شده (تومان)"><input className="input" type="number" min={0} value={closeForm.counted} onChange={e => setCloseForm({ ...closeForm, counted: e.target.value })} /></Field>
            <Field label="یادداشت (اختیاری)"><input className="input" value={closeForm.note} onChange={e => setCloseForm({ ...closeForm, note: e.target.value })} /></Field>
            <button className="btn btn-primary" disabled={busy} onClick={doClose} style={{ width: '100%', minHeight: 46 }}>{busy ? '…' : 'بستن حساب امروز'}</button>
          </>
        )}
      </Modal>

      {/* مودال افتتاح صندوق */}
      <Modal open={openOpen} onClose={() => setOpenOpen(false)} title="افتتاح صندوق امروز">
        <div style={{ fontSize: 12, color: 'var(--muted)', marginBottom: 10, lineHeight: 1.8 }}>
          موجودی نقدی ابتدای روز را وارد کنید. هنگام بستن حساب، «مورد انتظار» = افتتاحیه + گردش نقدی امروز خواهد بود.
        </div>
        <Field label="موجودی افتتاحیه (تومان)"><input className="input" type="number" min={0} value={openForm.opening} onChange={e => setOpenForm({ ...openForm, opening: e.target.value })} /></Field>
        <Field label="یادداشت (اختیاری)"><input className="input" value={openForm.note} onChange={e => setOpenForm({ ...openForm, note: e.target.value })} /></Field>
        <button className="btn btn-primary" disabled={busy} onClick={doOpen} style={{ width: '100%', minHeight: 46 }}>{busy ? '…' : 'افتتاح صندوق امروز'}</button>
      </Modal>
    </div>
  )
}
