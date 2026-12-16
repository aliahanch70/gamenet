import { newSectionId, type PageConfig, type Section, type SectionStyle } from './types'
import { SECTION_DEFS, getSectionDef } from './registry'

const clone = <T,>(v: T): T => JSON.parse(JSON.stringify(v))

export function baseStyle(patch: Partial<SectionStyle> = {}): SectionStyle {
  return {
    bgType: 'none',
    bgColor: '#0f172a',
    gradFrom: '#111c33',
    gradTo: '#0a1022',
    gradAngle: 135,
    bgImage: '',
    bgOverlay: 45,
    bgSize: 'cover',
    textColor: '',
    accent: '',
    padTop: 36,
    padBottom: 36,
    padX: 24,
    marginTop: 0,
    marginBottom: 0,
    maxWidth: 1100,
    minHeight: 0,
    radius: 0,
    borderW: 0,
    borderColor: 'rgba(255,255,255,.10)',
    shadow: 'none',
    align: 'right',
    columns: 3,
    gap: 16,
    fontFamily: '',
    fontSize: 0,
    hideTablet: false,
    hideMobile: false,
    columnsTablet: 0,
    columnsMobile: 0,
    padTopMobile: 0,
    padBottomMobile: 0,
    padXMobile: 0,
    fontSizeMobile: 0,
    alignMobile: '',
    ...patch,
  }
}

export function makeSection(type: string, opts: Partial<Section> & { stylePatch?: Partial<SectionStyle> } = {}): Section {
  const def = getSectionDef(type)
  const { stylePatch, ...rest } = opts
  return {
    id: newSectionId(),
    type: def.type,
    name: def.label,
    enabled: true,
    props: clone(def.defaults),
    style: baseStyle({ ...(def.style || {}), ...(stylePatch || {}) }),
    ...rest,
  }
}

export function defaultPageConfig(): PageConfig {
  return {
    version: 1,
    settings: { pageBg: '', fontFamily: '' },
    sections: [
      makeSection('hero'),
      makeSection('features'),
      makeSection('gallery'),
      makeSection('contact'),
    ],
  }
}

/** اطمینان از سالم بودن کانفیگ بارگذاری‌شده از دیتابیس */
export function normalizeConfig(raw: any): PageConfig | null {
  if (!raw || typeof raw !== 'object' || !Array.isArray(raw.sections)) return null
  const sections: Section[] = raw.sections.map((s: any) => {
    const def = getSectionDef(String(s?.type || 'text'))
    const props = (s?.props && typeof s.props === 'object') ? s.props : clone(def.defaults)
    return {
      id: String(s?.id || newSectionId()),
      type: def.type,
      name: String(s?.name || def.label),
      enabled: s?.enabled !== false,
      props,
      style: baseStyle({ ...(def.style || {}), ...(s?.style || {}) }),
    }
  })
  return {
    version: 1,
    settings: {
      pageBg: String(raw?.settings?.pageBg || ''),
      fontFamily: String(raw?.settings?.fontFamily || ''),
    },
    sections,
  }
}

type LegacyData = {
  hero?: any
  features?: any[]
  gallery?: any[]
  games?: { name: string; icon: string }[]
  contact?: any
  widgets?: any[]
}

/** تبدیل تنظیمات قدیمی site_settings به کانفیگ صفحه‌ساز (برای شروع و سازگاری) */
export function configFromLegacy(data: LegacyData | null | undefined): PageConfig {
  const d = data || {}
  const sections: Section[] = []

  // ── هیرو ──
  const heroDef = SECTION_DEFS.hero.defaults
  const heroSrc = (d.hero && typeof d.hero === 'object') ? d.hero : {}
  const hero = makeSection('hero')
  hero.props = {
    ...hero.props,
    badge: heroSrc.badge ?? heroDef.badge,
    title1: heroSrc.title1 ?? heroDef.title1,
    title2: heroSrc.title2 ?? heroDef.title2,
    desc: heroSrc.desc ?? heroDef.desc,
    stats: Array.isArray(heroSrc.stats) && heroSrc.stats.length ? heroSrc.stats : heroDef.stats,
  }
  sections.push(hero)

  // ── ویژگی‌ها ──
  const featDef = SECTION_DEFS.features.defaults
  const features = makeSection('features')
  features.props.items = Array.isArray(d.features) && d.features.length
    ? d.features.map((f: any) => ({ icon: f.icon || '✨', title: f.title || '', desc: f.desc || '', link: '' }))
    : featDef.items
  sections.push(features)

  // ── گالری ──
  const galDef = SECTION_DEFS.gallery.defaults
  const gallery = makeSection('gallery')
  gallery.props.items = Array.isArray(d.gallery) && d.gallery.length
    ? d.gallery.map((g: any) => ({ img: g.img || '', title: g.title || '', tag: g.tag || '', link: '' }))
    : galDef.items
  gallery.props.badges = Array.isArray(d.games) && d.games.length
    ? d.games.map((g: any) => ({ icon: g.icon || '🎮', name: g.name || '' }))
    : galDef.badges
  sections.push(gallery)

  // ── ویجت‌های قدیمی ──
  const widgets = Array.isArray(d.widgets) ? d.widgets.filter((w: any) => w && w.enabled) : []
  for (const w of widgets) {
    const p = w.props || {}
    if (w.type === 'announcement') {
      sections.push(makeSection('announcement', { props: { icon: '📢', text: p.text || '', link: '' } }))
    } else if (w.type === 'stats') {
      const s = makeSection('stats')
      s.props.title = w.title || ''
      s.props.items = Array.isArray(p.items) && p.items.length ? p.items : s.props.items
      sections.push(s)
    } else if (w.type === 'promo') {
      const b = makeSection('banner')
      b.props.badge = ''
      b.props.title = p.text || b.props.title
      b.props.text = ''
      b.props.ctaLabel = p.cta || 'بیشتر'
      b.props.ctaLink = p.link || '/'
      b.props.image = ''
      b.props.imagePosition = 'none'
      sections.push(b)
    } else if (w.type === 'leaderboard') {
      const l = makeSection('leaderboard')
      l.props.title = w.title || l.props.title
      sections.push(l)
    } else if (w.type === 'faq') {
      const f = makeSection('faq')
      f.props.title = w.title || f.props.title
      f.props.items = Array.isArray(p.items) && p.items.length ? p.items : f.props.items
      sections.push(f)
    } else if (w.type === 'testimonials') {
      const t = makeSection('testimonials')
      t.props.title = w.title || t.props.title
      t.props.items = Array.isArray(p.items) && p.items.length
        ? p.items.map((it: any) => ({ name: it.name || '', role: '', text: it.text || '', avatar: '', rating: 5 }))
        : t.props.items
      sections.push(t)
    }
  }

  // ── تماس ──
  const contactDef = SECTION_DEFS.contact.defaults
  const cSrc = (d.contact && typeof d.contact === 'object') ? d.contact : {}
  const contact = makeSection('contact')
  contact.props = {
    ...contact.props,
    address: cSrc.address ?? contactDef.address,
    phone1: cSrc.phone1 ?? contactDef.phone1,
    phone2: cSrc.phone2 ?? contactDef.phone2,
    hours: cSrc.hours ?? contactDef.hours,
    email: cSrc.email ?? contactDef.email,
  }
  sections.push(contact)

  return {
    version: 1,
    settings: { pageBg: '', fontFamily: '' },
    sections,
  }
}
