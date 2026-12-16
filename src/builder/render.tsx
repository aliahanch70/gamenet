import { useEffect, useRef, useState } from 'react'
import { supabase } from '../lib/supabase'
import type { Match } from '../lib/supabase'
import type { PageConfig } from './types'
import { SectionView, type LeaderRow, type ProductItem, type RenderCtx } from './sections'
import { getSectionDef } from './registry'

export type EditorAction = 'up' | 'down' | 'duplicate' | 'toggle' | 'delete'

type Props = {
  config: PageConfig
  editor?: boolean
  selectedId?: string | null
  onSelect?: (id: string) => void
  onAction?: (action: EditorAction, id: string) => void
}

export default function PageRenderer({ config, editor = false, selectedId = null, onSelect, onAction }: Props) {
  const [matches, setMatches] = useState<Match[]>([])
  const [matchesLoading, setMatchesLoading] = useState(true)
  const [products, setProducts] = useState<ProductItem[]>([])
  const [productsLoading, setProductsLoading] = useState(false)
  const [leaderboard, setLeaderboard] = useState<LeaderRow[] | null>(null)
  const aliveRef = useRef(true)

  const considered = editor ? config.sections : config.sections.filter(s => s.enabled)
  const needMatches = considered.some(s => s.type === 'matches' || (s.type === 'hero' && s.props?.showMatches))
  const needProducts = considered.some(s => s.type === 'products' && s.props?.source !== 'manual')
  const needLeaderboard = considered.some(s => s.type === 'leaderboard')

  useEffect(() => {
    aliveRef.current = true
    return () => { aliveRef.current = false }
  }, [])

  useEffect(() => {
    if (!needMatches) { setMatchesLoading(false); return }
    let alive = true
    setMatchesLoading(true)
    supabase
      .from('matches')
      .select('id,title,game,team_a,team_b,status,odds_a,odds_b,starts_at')
      .eq('status', 'upcoming')
      .order('starts_at')
      .limit(12)
      .then(({ data }) => {
        if (!alive) return
        setMatches((data as Match[]) || [])
        setMatchesLoading(false)
      })
    return () => { alive = false }
  }, [needMatches])

  useEffect(() => {
    if (!needProducts) return
    let alive = true
    setProductsLoading(true)
    supabase.rpc('get_public_products', { p_limit: 24 }).then(({ data }) => {
      if (!alive) return
      setProducts(Array.isArray(data) ? (data as ProductItem[]) : [])
      setProductsLoading(false)
    })
    return () => { alive = false }
  }, [needProducts])

  useEffect(() => {
    if (!needLeaderboard) return
    let alive = true
    supabase.rpc('get_public_leaderboard', { p_limit: 20 }).then(({ data }) => {
      if (!alive) return
      setLeaderboard(Array.isArray(data) ? (data as LeaderRow[]) : [])
    })
    return () => { alive = false }
  }, [needLeaderboard])

  const ctx: RenderCtx = {
    editor,
    preview: editor,
    config,
    matches,
    matchesLoading,
    products,
    productsLoading,
    leaderboard: needLeaderboard ? leaderboard : [],
  }

  return (
    <div
      className={`pb-root ${editor ? 'pb-root-editor' : ''}`}
      style={{
        background: config.settings.pageBg || undefined,
        fontFamily: config.settings.fontFamily || undefined,
      }}
    >
      {considered.map(s => {
        if (!editor) return <SectionView key={s.id} s={s} ctx={ctx} />
        const def = getSectionDef(s.type)
        return (
          <div
            key={s.id}
            className={`pb-editwrap ${selectedId === s.id ? 'is-selected' : ''} ${!s.enabled ? 'is-off' : ''}`}
            onClick={e => { e.stopPropagation(); onSelect?.(s.id) }}
          >
            <div className="pb-edittools" onClick={e => e.stopPropagation()}>
              <span className="pb-editlabel">{def.icon} {s.name || def.label}</span>
              <div className="pb-editbtns">
                <button type="button" title="انتقال به بالا" onClick={() => onAction?.('up', s.id)}>↑</button>
                <button type="button" title="انتقال به پایین" onClick={() => onAction?.('down', s.id)}>↓</button>
                <button type="button" title="کپی بخش" onClick={() => onAction?.('duplicate', s.id)}>⧉</button>
                <button type="button" title={s.enabled ? 'مخفی کردن' : 'نمایش'} onClick={() => onAction?.('toggle', s.id)}>{s.enabled ? '👁' : '🚫'}</button>
                <button type="button" title="حذف" className="danger" onClick={() => onAction?.('delete', s.id)}>🗑</button>
              </div>
            </div>
            {!s.enabled && <div className="pb-offbadge">مخفی — در سایت نمایش داده نمی‌شود</div>}
            <SectionView s={s} ctx={ctx} />
          </div>
        )
      })}
      {editor && config.sections.length === 0 && (
        <div className="pb-empty-canvas">
          <div style={{ fontSize: 40 }}>🧩</div>
          <b>هنوز بخشی اضافه نشده است</b>
          <span>از پنل «بخش‌ها» دکمه «افزودن بخش» را بزنید تا صفحه را بسازید.</span>
        </div>
      )}
    </div>
  )
}
