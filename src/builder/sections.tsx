import { useEffect, useState } from 'react'
import type { CSSProperties, ReactNode } from 'react'
import { Link } from 'react-router-dom'
import './builder.css'
import type { Match } from '../lib/supabase'
import { fa } from '../lib/cafe'
import type { PageConfig, Section, SectionStyle } from './types'

export type ProductItem = { id?: string; name: string; category?: string; sell_price?: number; in_stock?: boolean }
export type LeaderRow = { username: string; balance: number }

export type RenderCtx = {
  editor: boolean
  preview: boolean
  config: PageConfig
  matches: Match[]
  matchesLoading: boolean
  products: ProductItem[]
  productsLoading: boolean
  leaderboard: LeaderRow[] | null
}

type SectionProps = { s: Section; ctx: RenderCtx }

/* ───────── helpers ───────── */

function SmartA({
  href, editor, className, children, style, target,
}: {
  href?: string; editor: boolean; className?: string; children: ReactNode; style?: CSSProperties; target?: string
}) {
  if (!href) return <span className={className} style={style}>{children}</span>
  const onClick = (e: React.MouseEvent) => {
    if (editor) e.preventDefault()
  }
  if (href.startsWith('/') && !href.startsWith('//')) {
    return <Link to={href} className={className} style={style} onClick={onClick}>{children}</Link>
  }
  const external = href.startsWith('http')
  return (
    <a
      href={href}
      className={className}
      style={style}
      onClick={onClick}
      target={target || (external ? '_blank' : undefined)}
      rel={external ? 'noopener noreferrer' : undefined}
    >
      {children}
    </a>
  )
}

function Caret({ align }: { align?: string }) {
  if (align === 'center') return null
  return <span className="pb-caret">›</span>
}

function Head({ title, subtitle }: { title?: string; subtitle?: string }) {
  if (!title && !subtitle) return null
  return (
    <div className="pb-head pb-align">
      {title && <h2 className="pb-h2">{title}</h2>}
      {subtitle && <p className="pb-sub">{subtitle}</p>}
    </div>
  )
}

function SkeletonRows({ n = 3, h = 50 }: { n?: number; h?: number }) {
  return (
    <div style={{ display: 'grid', gap: 8 }}>
      {Array.from({ length: n }).map((_, i) => (
        <div key={i} className="skeleton" style={{ height: h, borderRadius: 12 }} />
      ))}
    </div>
  )
}

const faDate = (iso: string) => {
  try { return new Date(iso).toLocaleString('fa-IR', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }) }
  catch { return '' }
}

/* ───────── sections ───────── */

function HeroSection({ s, ctx }: SectionProps) {
  const p = s.props
  const centered = p.layout === 'centered'
  const copy = (
    <div className="pb-hero-copy pb-align">
      {p.badge && <span className="badge pb-hero-badge">{p.badge}</span>}
      <h1 className="pb-hero-title">
        {p.title1}
        {p.title2 && (
          <>
            <br />
            <span className="pb-grad-text">{p.title2}</span>
          </>
        )}
      </h1>
      {p.desc && <p className="pb-hero-desc">{p.desc}</p>}
      {Array.isArray(p.buttons) && p.buttons.length > 0 && (
        <div className="pb-btnrow">
          {p.buttons.map((b: any, i: number) => (
            <SmartA
              key={i}
              editor={ctx.editor}
              href={b.link}
              className={`btn ${b.variant === 'primary' ? 'btn-primary' : b.variant === 'outline' ? 'btn-outline-pb' : 'btn-ghost'}`}
            >
              {b.label}
            </SmartA>
          ))}
        </div>
      )}
      {Array.isArray(p.trust) && p.trust.length > 0 && (
        <div className="pb-trust">
          {p.trust.map((t: any, i: number) => (
            <span key={i}>{t.icon} {t.text}</span>
          ))}
        </div>
      )}
    </div>
  )

  const card = p.showMatches ? (
    <div className="card pb-matches-card">
      <div className="pb-matches-head">
        <b>{p.matchesTitle || 'مسابقات پیش‌رو'}</b>
        {p.matchesCtaLabel && (
          <SmartA editor={ctx.editor} href={p.matchesCtaLink || '/betting'} className="pb-link-sm">
            {p.matchesCtaLabel}
          </SmartA>
        )}
      </div>
      {ctx.matchesLoading ? (
        <SkeletonRows n={3} h={52} />
      ) : ctx.matches.length === 0 ? (
        <p className="pb-muted" style={{ fontSize: 13 }}>مسابقه‌ای یافت نشد.</p>
      ) : (
        ctx.matches.slice(0, 3).map(m => (
          <div key={m.id} className="pb-match-row">
            <div style={{ minWidth: 0 }}>
              <div className="pb-match-title">{m.team_a} — {m.team_b}</div>
              <div className="pb-match-sub">{m.game} · {faDate(m.starts_at)}</div>
            </div>
            <span className="odds" style={{ fontSize: 12, flexShrink: 0 }}>
              {Number(m.odds_a).toFixed(2)} / {Number(m.odds_b).toFixed(2)}
            </span>
          </div>
        ))
      )}
      {p.showStats && Array.isArray(p.stats) && p.stats.length > 0 && (
        <>
          <div className="divider" />
          <div className="pb-hero-stats">
            {p.stats.map((st: any, i: number) => (
              <div key={i}>
                <div className="pb-hero-stat-v">{st.value}</div>
                <div className="pb-hero-stat-l">{st.label}</div>
              </div>
            ))}
          </div>
        </>
      )}
    </div>
  ) : null

  if (centered) {
    return (
      <div className="pb-hero-center">
        {copy}
        {card && <div className="pb-hero-center-card">{card}</div>}
      </div>
    )
  }
  return (
    <div className={card ? 'pb-hero-grid' : 'pb-hero-solo'}>
      {copy}
      {card}
    </div>
  )
}

function SliderSection({ s, ctx }: SectionProps) {
  const p = s.props
  const slides: any[] = Array.isArray(p.slides) ? p.slides : []
  const count = slides.length
  const [idx, setIdx] = useState(0)
  const [paused, setPaused] = useState(false)

  useEffect(() => {
    if (idx >= count) setIdx(0)
  }, [count, idx])

  useEffect(() => {
    if (!p.autoplay || count <= 1 || paused) return
    const t = window.setInterval(() => setIdx(i => (i + 1) % count), Math.max(1500, Number(p.interval) || 4500))
    return () => window.clearInterval(t)
  }, [p.autoplay, p.interval, count, paused])

  if (count === 0) {
    return <div className="pb-empty-section">اسلایدی اضافه نشده — از تنظیمات اسلاید اضافه کنید.</div>
  }

  const overlay = Math.max(0, Math.min(90, Number(p.overlay) || 0)) / 100
  const fade = p.transition === 'fade'

  return (
    <div
      className="pb-slider"
      style={{ '--pb-slide-h': `${Number(p.height) || 430}px`, '--pb-slide-h-m': `${Number(p.heightMobile) || Number(p.height) || 320}px` } as CSSProperties}
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
    >
      {slides.map((sl, i) => {
        const active = i === idx
        const hasMobile = !!sl.imageMobile
        const desktopSrc = sl.image || sl.imageMobile || ''
        const align = sl.align || 'right'
        return (
          <div
            key={sl.id || i}
            className={`pb-slide ${active ? 'active' : ''}`}
            style={{
              opacity: active ? 1 : 0,
              transform: active || fade ? 'none' : 'translateX(26px)',
              zIndex: active ? 2 : 1,
              pointerEvents: active ? 'auto' : 'none',
              transition: fade ? 'opacity .6s ease' : 'opacity .55s ease, transform .55s ease',
            }}
          >
            {desktopSrc && (
              <img className={`pb-slide-img pb-slide-img-d ${hasMobile ? 'has-m' : ''}`} src={desktopSrc} alt={sl.title || ''} loading="lazy" decoding="async" />
            )}
            {hasMobile && <img className="pb-slide-img pb-slide-img-m" src={sl.imageMobile} alt={sl.title || ''} loading="lazy" decoding="async" />}
            <div
              className="pb-slide-overlay"
              style={{
                background: `linear-gradient(${align === 'center' ? '180deg' : align === 'left' ? '270deg' : '90deg'}, rgba(0,0,0,${overlay}), rgba(0,0,0,${Math.min(0.9, overlay + 0.22)}))`,
              }}
            />
            <div className={`pb-slide-content pb-slide-${align}`}>
              <div className="pb-slide-box">
                {sl.title && <h2 className="pb-slide-title">{sl.title}</h2>}
                {sl.desc && <p className="pb-slide-desc">{sl.desc}</p>}
                {sl.ctaLabel && (
                  <SmartA editor={ctx.editor} href={sl.ctaLink} className="btn btn-primary">{sl.ctaLabel}</SmartA>
                )}
              </div>
            </div>
          </div>
        )
      })}

      {p.showArrows && count > 1 && (
        <>
          <button
            type="button"
            className="pb-slider-arrow pb-arrow-r"
            aria-label="اسلاید قبلی"
            onClick={e => { e.stopPropagation(); setIdx(i => (i - 1 + count) % count) }}
          >›</button>
          <button
            type="button"
            className="pb-slider-arrow pb-arrow-l"
            aria-label="اسلاید بعدی"
            onClick={e => { e.stopPropagation(); setIdx(i => (i + 1) % count) }}
          >‹</button>
        </>
      )}
      {p.showDots && count > 1 && (
        <div className="pb-slider-dots">
          {slides.map((_, i) => (
            <button
              type="button"
              key={i}
              className={i === idx ? 'on' : ''}
              aria-label={`اسلاید ${i + 1}`}
              onClick={e => { e.stopPropagation(); setIdx(i) }}
            />
          ))}
        </div>
      )}
    </div>
  )
}

function FeaturesSection({ s, ctx }: SectionProps) {
  const p = s.props
  const items: any[] = Array.isArray(p.items) ? p.items : []
  return (
    <>
      <Head title={p.title} subtitle={p.subtitle} />
      <div className="pb-grid">
        {items.map((it, i) => (
          <div key={i} className="card pb-card pb-align">
            <div className="pb-card-icon">{it.icon}</div>
            <div className="pb-card-title">{it.title}</div>
            {it.desc && <div className="pb-card-desc">{it.desc}</div>}
            {it.link && (
              <SmartA editor={ctx.editor} href={it.link} className="pb-more">
                بیشتر بدانید <Caret />
              </SmartA>
            )}
          </div>
        ))}
      </div>
      {items.length === 0 && <div className="pb-empty-section">آیتمی اضافه نشده است.</div>}
    </>
  )
}

function GallerySection({ s, ctx }: SectionProps) {
  const p = s.props
  const items: any[] = Array.isArray(p.items) ? p.items : []
  const badges: any[] = Array.isArray(p.badges) ? p.badges : []
  return (
    <>
      <Head title={p.title} subtitle={p.subtitle} />
      <div className="pb-grid">
        {items.map((it, i) => (
          <div key={i} className="card pb-gal-card">
            <div className="pb-gal-img">
              {it.img
                ? <img src={it.img} alt={it.title || ''} loading="lazy" decoding="async" />
                : <div className="pb-img-ph">🖼️</div>}
            </div>
            <div className="pb-gal-body">
              <b style={{ fontSize: 13 }}>{it.title}</b>
              {it.tag && <span className="badge" style={{ fontSize: 10 }}>{it.tag}</span>}
            </div>
            {it.link && (
              <div className="pb-gal-link">
                <SmartA editor={ctx.editor} href={it.link} className="pb-more">مشاهده <Caret /></SmartA>
              </div>
            )}
          </div>
        ))}
      </div>
      {badges.length > 0 && (
        <div className="pb-badges">
          {badges.map((g, i) => (
            <span key={i} className="badge">{g.icon} {g.name}</span>
          ))}
        </div>
      )}
    </>
  )
}

function BannerSection({ s, ctx }: SectionProps) {
  const p = s.props
  const showImg = !!p.image && p.imagePosition && p.imagePosition !== 'none'
  const imgEl = showImg ? (
    <div className="pb-banner-img">
      <img src={p.image} alt="" loading="lazy" decoding="async" />
    </div>
  ) : null
  const textEl = (
    <div className="pb-banner-text pb-align">
      {p.badge && <span className="pb-chip">{p.badge}</span>}
      {p.title && <div className="pb-banner-title">{p.title}</div>}
      {p.text && <div className="pb-banner-desc">{p.text}</div>}
    </div>
  )
  return (
    <div className={`card pb-banner ${showImg ? 'has-img' : ''}`}>
      {showImg && p.imagePosition === 'start' && imgEl}
      {textEl}
      <div className="pb-banner-cta">
        {p.ctaLabel && (
          <SmartA editor={ctx.editor} href={p.ctaLink} className="btn btn-primary">{p.ctaLabel}</SmartA>
        )}
      </div>
      {showImg && p.imagePosition === 'end' && imgEl}
    </div>
  )
}

function StatsSection({ s }: SectionProps) {
  const p = s.props
  const items: any[] = Array.isArray(p.items) ? p.items : []
  return (
    <>
      <Head title={p.title} subtitle={p.subtitle} />
      <div className="pb-grid">
        {items.map((it, i) => (
          <div key={i} className="card pb-stat-card pb-align">
            <div className="pb-stat-value">{it.value}<span className="pb-stat-suffix">{it.suffix}</span></div>
            <div className="pb-stat-label">{it.label}</div>
          </div>
        ))}
      </div>
    </>
  )
}

function TestimonialsSection({ s }: SectionProps) {
  const p = s.props
  const items: any[] = Array.isArray(p.items) ? p.items : []
  return (
    <>
      <Head title={p.title} subtitle={p.subtitle} />
      <div className="pb-grid">
        {items.map((it, i) => {
          const rating = Math.max(0, Math.min(5, Number(it.rating) || 0))
          return (
            <div key={i} className="card pb-testi pb-align">
              <div className="pb-stars" aria-label={`امتیاز ${rating} از ۵`}>
                {'★'.repeat(rating)}<span className="pb-star-off">{'★'.repeat(5 - rating)}</span>
              </div>
              <p className="pb-testi-text">“{it.text}”</p>
              <div className="pb-testi-user">
                {it.avatar
                  ? <img className="pb-avatar" src={it.avatar} alt={it.name || ''} loading="lazy" />
                  : <span className="pb-avatar pb-avatar-ph">{(it.name || '?').slice(0, 1)}</span>}
                <div>
                  <div className="pb-testi-name">{it.name}</div>
                  {it.role && <div className="pb-testi-role">{it.role}</div>}
                </div>
              </div>
            </div>
          )
        })}
      </div>
    </>
  )
}

function FaqSection({ s }: SectionProps) {
  const p = s.props
  const items: any[] = Array.isArray(p.items) ? p.items : []
  return (
    <>
      <Head title={p.title} subtitle={p.subtitle} />
      <div className="pb-faq-list">
        {items.map((it, i) => (
          <details key={i} className="card pb-faq-item">
            <summary>{it.q}</summary>
            <p>{it.a}</p>
          </details>
        ))}
      </div>
    </>
  )
}

function TextSection({ s, ctx }: SectionProps) {
  const p = s.props
  const paras = String(p.body || '').split('\n').filter(line => line.trim().length > 0)
  const hasImg = !!p.image && p.layout !== 'text'
  const textBlock = (
    <div className="pb-text-body pb-align">
      {p.title && <h2 className="pb-h2">{p.title}</h2>}
      {paras.map((para, i) => <p key={i} className="pb-para">{para}</p>)}
      {p.ctaLabel && (
        <div className="pb-text-cta">
          <SmartA editor={ctx.editor} href={p.ctaLink} className="btn btn-primary">{p.ctaLabel}</SmartA>
        </div>
      )}
    </div>
  )
  if (!hasImg) return <div className="pb-text-solo">{textBlock}</div>
  const imgBlock = (
    <div className="pb-text-img">
      <img src={p.image} alt={p.title || ''} loading="lazy" decoding="async" />
    </div>
  )
  if (p.layout === 'image-top') {
    return (
      <div className="pb-text-top">
        {imgBlock}
        {textBlock}
      </div>
    )
  }
  const imageRight = p.layout === 'image-right'
  return (
    <div className="pb-split pb-split-2">
      {imageRight ? <>{imgBlock}{textBlock}</> : <>{textBlock}{imgBlock}</>}
    </div>
  )
}

function CategoriesSection({ s, ctx }: SectionProps) {
  const p = s.props
  const items: any[] = Array.isArray(p.items) ? p.items : []
  return (
    <>
      <Head title={p.title} subtitle={p.subtitle} />
      <div className="pb-grid">
        {items.map((it, i) => (
          <SmartA key={i} editor={ctx.editor} href={it.link} className="card pb-cat-card">
            <div className="pb-cat-img">
              {it.img ? <img src={it.img} alt={it.title || ''} loading="lazy" decoding="async" /> : <div className="pb-img-ph">🗂️</div>}
            </div>
            <div className="pb-cat-body">
              <div className="pb-cat-title">{it.title}</div>
              {it.count && <div className="pb-cat-count">{it.count}</div>}
            </div>
          </SmartA>
        ))}
      </div>
    </>
  )
}

function ProductsSection({ s, ctx }: SectionProps) {
  const p = s.props
  const limit = Math.max(1, Number(p.limit) || 8)
  const manual: any[] = Array.isArray(p.items) ? p.items.slice(0, limit) : []
  const fromCafe = p.source !== 'manual'
  const list = fromCafe
    ? ctx.products.slice(0, limit).map((it: any) => ({
        name: it.name,
        price: it.sell_price,
        img: '',
        badge: it.in_stock === false ? 'ناموجود' : (it.category || ''),
        link: p.ctaLink || '/cafe',
      }))
    : manual.map((it: any) => ({
        name: it.name,
        price: it.price,
        img: it.img || '',
        badge: it.badge || '',
        link: it.link || p.ctaLink || '/cafe',
      }))

  return (
    <>
      <Head title={p.title} subtitle={p.subtitle} />
      {fromCafe && ctx.productsLoading ? (
        <div className="pb-grid">
          {Array.from({ length: Math.min(limit, 4) }).map((_, i) => (
            <div key={i} className="skeleton" style={{ height: 210, borderRadius: 16 }} />
          ))}
        </div>
      ) : list.length === 0 ? (
        <div className="pb-empty-section">{fromCafe ? 'محصول فعالی در بوفه ثبت نشده است.' : 'محصولی اضافه نشده است.'}</div>
      ) : (
        <div className="pb-grid">
          {list.map((it: any, i: number) => (
            <div key={i} className="card pb-prod-card">
              <div className="pb-prod-img">
                {it.img ? <img src={it.img} alt={it.name} loading="lazy" decoding="async" /> : <div className="pb-img-ph">🛍️</div>}
                {it.badge && <span className="pb-prod-badge">{it.badge}</span>}
              </div>
              <div className="pb-prod-body">
                <div className="pb-prod-name">{it.name}</div>
                {p.showPrice && (
                  <div className="pb-prod-price">
                    {fa(Number(it.price) || 0)} <span>تومان</span>
                  </div>
                )}
                <SmartA editor={ctx.editor} href={it.link} className="pb-more">مشاهده <Caret /></SmartA>
              </div>
            </div>
          ))}
        </div>
      )}
      {p.ctaLabel && (
        <div className="pb-section-cta">
          <SmartA editor={ctx.editor} href={p.ctaLink} className="btn btn-ghost">{p.ctaLabel}</SmartA>
        </div>
      )}
    </>
  )
}

function LeaderboardSection({ s, ctx }: SectionProps) {
  const p = s.props
  const rows = (ctx.leaderboard || []).slice(0, Math.max(1, Number(p.limit) || 3))
  return (
    <>
      <Head title={p.title} subtitle={p.subtitle} />
      {ctx.leaderboard === null ? (
        <SkeletonRows n={3} h={46} />
      ) : rows.length === 0 ? (
        <div className="pb-empty-section">هنوز داده‌ای نیست.</div>
      ) : (
        <div className="pb-lb-list">
          {rows.map((r, i) => (
            <div key={r.username + i} className="card pb-lb-row">
              <span className={`pb-lb-rank ${i === 0 ? 'gold' : i === 1 ? 'silver' : i === 2 ? 'bronze' : ''}`}>#{fa(i + 1)}</span>
              <span className="pb-lb-name">{r.username}</span>
              {p.showBalance && <b className="pb-lb-bal">{fa(Number(r.balance) || 0)} ت</b>}
            </div>
          ))}
        </div>
      )}
    </>
  )
}

function MatchesSection({ s, ctx }: SectionProps) {
  const p = s.props
  const limit = Math.max(1, Number(p.limit) || 4)
  const matches = ctx.matches.slice(0, limit)
  return (
    <>
      <Head title={p.title} subtitle={p.subtitle} />
      {ctx.matchesLoading ? (
        <div className="pb-grid">
          {Array.from({ length: Math.min(limit, 4) }).map((_, i) => (
            <div key={i} className="skeleton" style={{ height: 96, borderRadius: 16 }} />
          ))}
        </div>
      ) : matches.length === 0 ? (
        <div className="pb-empty-section">مسابقه پیش‌رویی ثبت نشده است.</div>
      ) : (
        <div className="pb-grid">
          {matches.map(m => (
            <div key={m.id} className="card pb-match-card">
              <div className="pb-match-teams">{m.team_a} <span>—</span> {m.team_b}</div>
              <div className="pb-match-sub">{m.game} · {faDate(m.starts_at)}</div>
              {p.showOdds && (
                <div className="pb-odds-row">
                  <span className="odds">{Number(m.odds_a).toFixed(2)}</span>
                  {m.odds_draw != null && <span className="odds">{Number(m.odds_draw).toFixed(2)}</span>}
                  <span className="odds">{Number(m.odds_b).toFixed(2)}</span>
                </div>
              )}
            </div>
          ))}
        </div>
      )}
      {p.ctaLabel && (
        <div className="pb-section-cta">
          <SmartA editor={ctx.editor} href={p.ctaLink} className="btn btn-ghost">{p.ctaLabel}</SmartA>
        </div>
      )}
    </>
  )
}

function ContactSection({ s }: SectionProps) {
  const p = s.props
  return (
    <>
      <div className={`pb-contact-grid ${p.showMap ? '' : 'single'}`}>
        <div className="card pb-contact-card">
          <h3 style={{ fontWeight: 800, fontSize: 16 }}>{p.title || 'تماس با ما'}</h3>
          <div className="pb-contact-rows">
            {p.address && <div>📍 {p.address}</div>}
            {(p.phone1 || p.phone2) && <div>📞 {p.phone1}{p.phone2 ? ' · ' + p.phone2 : ''}</div>}
            {p.hours && <div>⏰ {p.hours}</div>}
            {p.email && <div>✉️ {p.email}</div>}
          </div>
        </div>
        {p.showMap && (
          <div className="card pb-map-card">
            <div className="pb-map-head">
              <div className="pb-map-title">
                <span className="pb-map-pin">📍</span>
                <span>موقعیت روی نقشه</span>
              </div>
              {p.mapLink && (
                <a href={p.mapLink} target="_blank" rel="noopener noreferrer" className="pb-map-link">مشاهده در مپ ↗</a>
              )}
            </div>
            <div className="pb-map-wrap" style={{ height: Number(p.mapHeight) || 268 }}>
              {p.mapEmbed
                ? <iframe src={p.mapEmbed} style={{ border: 0 }} loading="lazy" referrerPolicy="no-referrer-when-downgrade" allowFullScreen title={p.title || 'نقشه'} />
                : <div className="pb-empty-section">آدرس Embed نقشه را وارد کنید.</div>}
            </div>
            <div className="pb-map-foot">
              <span>📍 {p.address}</span>
              {p.hours && <><span className="pb-dot">•</span><span>⏰ {p.hours}</span></>}
            </div>
          </div>
        )}
      </div>
    </>
  )
}

function CtaSection({ s, ctx }: SectionProps) {
  const p = s.props
  return (
    <div className="pb-cta pb-align">
      {p.title && <h2 className="pb-cta-title">{p.title}</h2>}
      {p.text && <p className="pb-cta-text">{p.text}</p>}
      <div className="pb-btnrow pb-cta-btns">
        {p.btnLabel && <SmartA editor={ctx.editor} href={p.btnLink} className="btn btn-primary">{p.btnLabel}</SmartA>}
        {p.btn2Label && <SmartA editor={ctx.editor} href={p.btn2Link} className="btn btn-ghost">{p.btn2Label}</SmartA>}
      </div>
    </div>
  )
}

function AnnouncementSection({ s, ctx }: SectionProps) {
  const p = s.props
  return (
    <div className="pb-ann">
      {p.icon && <span className="pb-ann-icon">{p.icon}</span>}
      <span>{p.text}</span>
      {p.link && <SmartA editor={ctx.editor} href={p.link} className="pb-ann-link">مشاهده ↗</SmartA>}
    </div>
  )
}

function SpacerSection({ s }: SectionProps) {
  const h = Math.max(0, Number(s.props.height) || 0)
  return <div style={{ height: h }} aria-hidden="true" />
}

const BODIES: Record<string, (props: SectionProps) => JSX.Element> = {
  hero: HeroSection,
  slider: SliderSection,
  features: FeaturesSection,
  gallery: GallerySection,
  banner: BannerSection,
  stats: StatsSection,
  testimonials: TestimonialsSection,
  faq: FaqSection,
  text: TextSection,
  categories: CategoriesSection,
  products: ProductsSection,
  leaderboard: LeaderboardSection,
  matches: MatchesSection,
  contact: ContactSection,
  cta: CtaSection,
  announcement: AnnouncementSection,
  spacer: SpacerSection,
}

const SHADOWS: Record<string, string | undefined> = {
  none: undefined,
  sm: '0 2px 8px rgba(0,0,0,.12)',
  md: '0 8px 24px rgba(0,0,0,.18)',
  lg: '0 18px 50px rgba(0,0,0,.28)',
}

export function sectionStyleVars(st: SectionStyle): CSSProperties {
  const bg =
    st.bgType === 'color' ? st.bgColor
      : st.bgType === 'gradient' ? `linear-gradient(${st.gradAngle}deg, ${st.gradFrom}, ${st.gradTo})`
        : st.bgType === 'image' && st.bgImage
          ? `linear-gradient(rgba(0,0,0,${st.bgOverlay / 100}), rgba(0,0,0,${st.bgOverlay / 100})), url("${st.bgImage}")`
          : undefined
  const cols = Math.max(1, st.columns || 1)
  const alignM = st.alignMobile || st.align
  const just = (a: string) => (a === 'center' ? 'center' : a === 'left' ? 'flex-start' : 'flex-end')
  return {
    '--pb-pt': `${st.padTop}px`,
    '--pb-pb': `${st.padBottom}px`,
    '--pb-px': `${st.padX}px`,
    '--pb-pt-m': `${st.padTopMobile || st.padTop}px`,
    '--pb-pb-m': `${st.padBottomMobile || st.padBottom}px`,
    '--pb-px-m': `${st.padXMobile || st.padX}px`,
    '--pb-mt': `${st.marginTop}px`,
    '--pb-mb': `${st.marginBottom}px`,
    '--pb-maxw': `${st.maxWidth}px`,
    '--pb-cols': cols,
    '--pb-cols-t': st.columnsTablet || Math.min(cols, 2),
    '--pb-cols-m': st.columnsMobile || 1,
    '--pb-gap': `${st.gap}px`,
    '--pb-align': st.align,
    '--pb-align-m': alignM,
    '--pb-justify': just(st.align),
    '--pb-justify-m': just(alignM),
    '--pb-fs': st.fontSize ? `${st.fontSize}px` : '1em',
    '--pb-fs-m': st.fontSizeMobile ? `${st.fontSizeMobile}px` : (st.fontSize ? `${st.fontSize}px` : '1em'),
    '--pb-accent': st.accent || 'var(--accent)',
    background: bg,
    backgroundSize: st.bgType === 'image' ? st.bgSize : undefined,
    backgroundPosition: st.bgType === 'image' ? 'center' : undefined,
    backgroundRepeat: 'no-repeat',
    color: st.textColor || undefined,
    borderRadius: st.radius ? `${st.radius}px` : undefined,
    border: st.borderW ? `${st.borderW}px solid ${st.borderColor}` : undefined,
    boxShadow: SHADOWS[st.shadow],
    minHeight: st.minHeight ? `${st.minHeight}px` : undefined,
    fontFamily: st.fontFamily || undefined,
  } as CSSProperties
}

export function SectionView({ s, ctx }: { s: Section; ctx: RenderCtx }) {
  const Body = BODIES[s.type] || TextSection
  const cls = [
    'pb-section',
    `pb-sec-${s.type}`,
    s.style.hideTablet ? 'pb-hide-tablet' : '',
    s.style.hideMobile ? 'pb-hide-mobile' : '',
  ].filter(Boolean).join(' ')
  return (
    <section
      id={s.type === 'contact' ? 'contact' : undefined}
      className={cls}
      style={sectionStyleVars(s.style)}
      data-section-id={s.id}
      data-section-type={s.type}
    >
      <div className="pb-container">
        <div className="pb-content" style={{ fontFamily: s.style.fontFamily || undefined }}>
          <Body s={s} ctx={ctx} />
        </div>
      </div>
    </section>
  )
}
