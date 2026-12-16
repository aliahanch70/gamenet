import type { SectionStyle } from './types'

export type SimpleFieldType = 'text' | 'textarea' | 'color' | 'image' | 'link' | 'toggle' | 'select' | 'range' | 'font'

export type FieldDef =
  | {
      key: string
      label: string
      type: SimpleFieldType
      placeholder?: string
      options?: { value: string; label: string }[]
      min?: number
      max?: number
      step?: number
      hint?: string
      rows?: number
    }
  | {
      key: string
      label: string
      type: 'list'
      itemLabel?: string
      addLabel?: string
      fields: FieldDef[]
      defaultItem: Record<string, any>
      max?: number
      hint?: string
    }

export type SectionCategory = 'hero' | 'content' | 'commerce' | 'social' | 'dynamic' | 'layout'

export type SectionDef = {
  type: string
  label: string
  icon: string
  category: SectionCategory
  desc: string
  defaults: Record<string, any>
  fields: FieldDef[]
  style?: Partial<SectionStyle>
}

export const SECTION_CATEGORIES: { id: SectionCategory; label: string }[] = [
  { id: 'hero', label: 'هدر و اسلایدر' },
  { id: 'content', label: 'محتوا و معرفی' },
  { id: 'commerce', label: 'فروشگاه و بوفه' },
  { id: 'social', label: 'نظرات و پرسش' },
  { id: 'dynamic', label: 'داینامیک و تماس' },
  { id: 'layout', label: 'اعلان و چیدمان' },
]

export const FONT_OPTIONS: { value: string; label: string }[] = [
  { value: '', label: 'پیش‌فرض سایت' },
  { value: "'Vazirmatn',sans-serif", label: 'وزیرمتن (Vazirmatn)' },
  { value: "'Samim',sans-serif", label: 'صمیم (Samim)' },
  { value: 'Tahoma,sans-serif', label: 'Tahoma' },
  { value: "'Segoe UI',sans-serif", label: 'Segoe UI' },
  { value: "'Courier New',monospace", label: 'Mono' },
]

export const ALIGN_OPTIONS: { value: string; label: string }[] = [
  { value: 'right', label: 'راست‌چین' },
  { value: 'center', label: 'وسط‌چین' },
  { value: 'left', label: 'چپ‌چین' },
]

const BUTTON_OPTIONS = [
  { value: 'primary', label: 'اصلی' },
  { value: 'ghost', label: 'شیشه‌ای' },
  { value: 'outline', label: 'خط‌دار' },
]

export const SECTION_DEFS: Record<string, SectionDef> = {
  /* ══════════ هیرو ══════════ */
  hero: {
    type: 'hero',
    label: 'بخش هیرو',
    icon: '🚀',
    category: 'hero',
    desc: 'عنوان بزرگ، توضیح، دکمه‌ها و کارت مسابقات پیش‌رو',
    style: { padTop: 56, padBottom: 40, padX: 24, padTopMobile: 36, padBottomMobile: 28 },
    defaults: {
      badge: 'گیم‌نت حرفه‌ای · تهران',
      title1: 'بازی کن، رقابت کن،',
      title2: 'برنده شو.',
      desc: 'GAMEVERSE — ۲۰ سیستم RTX 4070، سالن VIP، مسابقات هفتگی با جایزه نقدی. پیش‌بینی امن روی مسابقات داخلی با کیف پول تومانی و تسویه آنی.',
      layout: 'split',
      buttons: [
        { label: 'ورود به پیش‌بینی →', link: '/betting', variant: 'primary' },
        { label: 'رزرو جایگاه', link: '#contact', variant: 'ghost' },
      ],
      trust: [
        { icon: '⏱', text: '۲۴/۷ باز' },
        { icon: '📍', text: 'مجیدیه جنوبی' },
        { icon: '⭐', text: '۴.۸ / ۵۰۰+ نظر' },
      ],
      showMatches: true,
      matchesTitle: 'مسابقات پیش‌رو',
      matchesCtaLabel: 'همه →',
      matchesCtaLink: '/betting',
      showStats: true,
      stats: [
        { label: 'سیستم گیمینگ', value: '۲۰' },
        { label: 'مانیتور', value: '144Hz' },
        { label: 'اینترنت', value: '۱Gbps' },
      ],
    },
    fields: [
      { key: 'badge', label: 'نشان کوچک بالای عنوان', type: 'text' },
      { key: 'title1', label: 'عنوان خط اول', type: 'text' },
      { key: 'title2', label: 'عنوان رنگی خط دوم', type: 'text' },
      { key: 'desc', label: 'توضیحات', type: 'textarea', rows: 3 },
      {
        key: 'layout', label: 'چیدمان', type: 'select',
        options: [{ value: 'split', label: 'دو ستونه (متن + کارت)' }, { value: 'centered', label: 'وسط‌چین' }],
      },
      {
        key: 'buttons', label: 'دکمه‌ها', type: 'list', itemLabel: 'دکمه', addLabel: '+ افزودن دکمه',
        defaultItem: { label: 'دکمه جدید', link: '/', variant: 'primary' },
        fields: [
          { key: 'label', label: 'متن دکمه', type: 'text' },
          { key: 'link', label: 'لینک', type: 'link' },
          { key: 'variant', label: 'ظاهر', type: 'select', options: BUTTON_OPTIONS },
        ],
      },
      {
        key: 'trust', label: 'نشان‌های اعتماد (زیر دکمه‌ها)', type: 'list', itemLabel: 'نشان', addLabel: '+ افزودن نشان',
        defaultItem: { icon: '⭐', text: 'ویژگی' },
        fields: [
          { key: 'icon', label: 'آیکون', type: 'text' },
          { key: 'text', label: 'متن', type: 'text' },
        ],
      },
      { key: 'showMatches', label: 'نمایش کارت مسابقات پیش‌رو', type: 'toggle' },
      { key: 'matchesTitle', label: 'عنوان کارت مسابقات', type: 'text' },
      { key: 'matchesCtaLabel', label: 'متن لینک بالای کارت', type: 'text' },
      { key: 'matchesCtaLink', label: 'لینک بالای کارت', type: 'link' },
      { key: 'showStats', label: 'نمایش آمار زیر کارت', type: 'toggle' },
      {
        key: 'stats', label: 'آمارها', type: 'list', itemLabel: 'آمار', addLabel: '+ افزودن آمار',
        defaultItem: { label: 'برچسب', value: '۰' },
        fields: [
          { key: 'value', label: 'مقدار', type: 'text' },
          { key: 'label', label: 'برچسب', type: 'text' },
        ],
      },
    ],
  },

  /* ══════════ اسلایدر ══════════ */
  slider: {
    type: 'slider',
    label: 'اسلایدر تصاویر',
    icon: '🎠',
    category: 'hero',
    desc: 'چند اسلاید تصویری با عنوان، توضیح، دکمه، تصویر موبایل و پخش خودکار',
    style: { padTop: 0, padBottom: 0, padX: 0, maxWidth: 1400 },
    defaults: {
      slides: [
        {
          id: 'sl1', title: 'تجربه گیمینگ حرفه‌ای', desc: '۲۰ سیستم قدرتمند RTX 4070 با اینترنت پرسرعت و صندلی‌های راحت',
          ctaLabel: 'رزرو جایگاه', ctaLink: '/betting', align: 'right',
          image: 'https://images.unsplash.com/photo-1542751371-adc38448a05e?w=1600&q=80', imageMobile: '',
        },
        {
          id: 'sl2', title: 'مسابقات هفتگی با جایزه نقدی', desc: 'در تورنمنت‌های FC 25 و Valorant شرکت کن و جایزه ببر',
          ctaLabel: 'مشاهده مسابقات', ctaLink: '/betting', align: 'center',
          image: 'https://images.unsplash.com/photo-1511512578047-dfb367046420?w=1600&q=80', imageMobile: '',
        },
      ],
      autoplay: true,
      interval: 4500,
      transition: 'slide',
      showArrows: true,
      showDots: true,
      height: 430,
      heightMobile: 320,
      overlay: 55,
    },
    fields: [
      {
        key: 'slides', label: 'اسلایدها', type: 'list', itemLabel: 'اسلاید', addLabel: '+ افزودن اسلاید',
        defaultItem: {
          id: '', title: 'عنوان اسلاید', desc: 'توضیح کوتاه اسلاید', ctaLabel: 'بیشتر بدانید', ctaLink: '/',
          align: 'right', image: '', imageMobile: '',
        },
        fields: [
          { key: 'image', label: 'تصویر دسکتاپ', type: 'image' },
          { key: 'imageMobile', label: 'تصویر موبایل (اختیاری)', type: 'image' },
          { key: 'title', label: 'عنوان', type: 'text' },
          { key: 'desc', label: 'توضیحات', type: 'textarea', rows: 2 },
          { key: 'ctaLabel', label: 'متن دکمه', type: 'text' },
          { key: 'ctaLink', label: 'لینک دکمه', type: 'link' },
          { key: 'align', label: 'تراز متن', type: 'select', options: ALIGN_OPTIONS },
        ],
      },
      { key: 'autoplay', label: 'پخش خودکار', type: 'toggle' },
      { key: 'interval', label: 'فاصله تعویض اسلاید (میلی‌ثانیه)', type: 'range', min: 1500, max: 12000, step: 500 },
      {
        key: 'transition', label: 'نوع انتقال', type: 'select',
        options: [{ value: 'slide', label: 'لغزشی' }, { value: 'fade', label: 'محو شدن' }],
      },
      { key: 'showArrows', label: 'نمایش فلش‌های قبلی/بعدی', type: 'toggle' },
      { key: 'showDots', label: 'نمایش نقطه‌های پایین', type: 'toggle' },
      { key: 'height', label: 'ارتفاع دسکتاپ (px)', type: 'range', min: 240, max: 800, step: 10 },
      { key: 'heightMobile', label: 'ارتفاع موبایل (px)', type: 'range', min: 200, max: 700, step: 10 },
      { key: 'overlay', label: 'تیرگی روی تصویر (٪)', type: 'range', min: 0, max: 90, step: 5 },
    ],
  },

  /* ══════════ ویژگی‌ها ══════════ */
  features: {
    type: 'features',
    label: 'کارت‌های ویژگی',
    icon: '✨',
    category: 'content',
    desc: 'شبکه‌ای از کارت‌ها با آیکون، عنوان و توضیح',
    style: { padTop: 32, padBottom: 32 },
    defaults: {
      title: 'ویژگی‌ها',
      subtitle: '',
      items: [
        { icon: '🖥️', title: 'سیستم‌های حرفه‌ای', desc: 'RTX 4070 · i7-13700 · 32GB RAM · SSD NVMe', link: '' },
        { icon: '🏆', title: 'مسابقات و شرط‌بندی', desc: 'هر هفته تورنمنت با ضرایب زنده و کیف پول تومانی', link: '' },
        { icon: '☕', title: 'کافه و لانژ', desc: 'نوشیدنی گرم/سرد، اسنک، فضای کار اشتراکی', link: '' },
      ],
    },
    fields: [
      { key: 'title', label: 'عنوان بخش', type: 'text' },
      { key: 'subtitle', label: 'توضیح زیر عنوان', type: 'text' },
      {
        key: 'items', label: 'آیتم‌ها', type: 'list', itemLabel: 'کارت', addLabel: '+ افزودن کارت',
        defaultItem: { icon: '✨', title: 'عنوان ویژگی', desc: 'توضیح ویژگی', link: '' },
        fields: [
          { key: 'icon', label: 'آیکون (ایموجی)', type: 'text' },
          { key: 'title', label: 'عنوان', type: 'text' },
          { key: 'desc', label: 'توضیح', type: 'textarea', rows: 2 },
          { key: 'link', label: 'لینک (اختیاری)', type: 'link' },
        ],
      },
    ],
  },

  /* ══════════ گالری ══════════ */
  gallery: {
    type: 'gallery',
    label: 'گالری تصاویر / بازی‌ها',
    icon: '🖼️',
    category: 'content',
    desc: 'شبکه تصاویر با عنوان و برچسب + نشان‌های اختیاری',
    style: { padTop: 32, padBottom: 32 },
    defaults: {
      title: 'گالری بازی‌ها',
      subtitle: 'روی تمام عناوین روز — از FC 25 تا Valorant — با اکانت پرمیوم بازی کنید.',
      items: [
        { title: 'FC 25', tag: 'فوتبال', img: 'https://images.unsplash.com/photo-1493711662062-fa541adb3fc8?w=600&q=80', link: '' },
        { title: 'Valorant', tag: 'شوتر', img: 'https://images.unsplash.com/photo-1511512578047-dfb367046420?w=600&q=80', link: '' },
        { title: 'Call of Duty', tag: 'شوتر', img: 'https://images.unsplash.com/photo-1542751371-adc38448a05e?w=600&q=80', link: '' },
        { title: 'League of Legends', tag: 'MOBA', img: 'https://images.unsplash.com/photo-1538481199705-c710c4e965fc?w=600&q=80', link: '' },
        { title: 'FIFA Online', tag: 'ورزشی', img: 'https://images.unsplash.com/photo-1574629810360-214f3774381b?w=600&q=80', link: '' },
        { title: 'DOTA 2', tag: 'MOBA', img: 'https://images.unsplash.com/photo-1518709268805-4e9042af9f23?w=600&q=80', link: '' },
      ],
      badges: [
        { icon: '⚽', name: 'FC 25' }, { icon: '🎯', name: 'Valorant' }, { icon: '⚔️', name: 'DOTA 2' },
        { icon: '🏰', name: 'LoL' }, { icon: '🔫', name: 'CoD' },
      ],
    },
    fields: [
      { key: 'title', label: 'عنوان بخش', type: 'text' },
      { key: 'subtitle', label: 'توضیح زیر عنوان', type: 'textarea', rows: 2 },
      {
        key: 'items', label: 'تصاویر', type: 'list', itemLabel: 'تصویر', addLabel: '+ افزودن تصویر',
        defaultItem: { title: 'عنوان', tag: 'برچسب', img: '', link: '' },
        fields: [
          { key: 'img', label: 'تصویر', type: 'image' },
          { key: 'title', label: 'عنوان', type: 'text' },
          { key: 'tag', label: 'برچسب', type: 'text' },
          { key: 'link', label: 'لینک (اختیاری)', type: 'link' },
        ],
      },
      {
        key: 'badges', label: 'نشان‌های پایین گالری', type: 'list', itemLabel: 'نشان', addLabel: '+ افزودن نشان',
        defaultItem: { icon: '🎮', name: 'بازی' },
        fields: [
          { key: 'icon', label: 'آیکون', type: 'text' },
          { key: 'name', label: 'نام', type: 'text' },
        ],
      },
    ],
  },

  /* ══════════ بنر تبلیغاتی ══════════ */
  banner: {
    type: 'banner',
    label: 'بنر تبلیغاتی',
    icon: '📣',
    category: 'commerce',
    desc: 'بنر دعوت به اقدام با تصویر اختیاری و دکمه',
    style: { padTop: 18, padBottom: 18 },
    defaults: {
      badge: '🔥 پیشنهاد ویژه',
      title: 'این هفته ۲۰٪ شارژ هدیه — فقط تا جمعه',
      text: 'کیف پولت را شارژ کن و از شرط‌بندی روی مسابقات داخلی لذت ببر.',
      ctaLabel: 'شارژ کن', ctaLink: '/wallet',
      image: '', imagePosition: 'none',
    },
    fields: [
      { key: 'badge', label: 'نشان کوچک', type: 'text' },
      { key: 'title', label: 'عنوان', type: 'text' },
      { key: 'text', label: 'توضیح', type: 'textarea', rows: 2 },
      { key: 'ctaLabel', label: 'متن دکمه', type: 'text' },
      { key: 'ctaLink', label: 'لینک دکمه', type: 'link' },
      { key: 'image', label: 'تصویر (اختیاری)', type: 'image' },
      {
        key: 'imagePosition', label: 'جای تصویر', type: 'select',
        options: [{ value: 'none', label: 'بدون تصویر' }, { value: 'end', label: 'سمت چپ' }, { value: 'start', label: 'سمت راست' }],
      },
    ],
  },

  /* ══════════ آمار ══════════ */
  stats: {
    type: 'stats',
    label: 'آمار و اعداد',
    icon: '📊',
    category: 'content',
    desc: 'چند عدد کلیدی با برچسب',
    style: { padTop: 28, padBottom: 28 },
    defaults: {
      title: '',
      subtitle: '',
      items: [
        { label: 'کاربر فعال', value: '۳۴۰', suffix: '' },
        { label: 'مسابقه امروز', value: '۱۲', suffix: '' },
        { label: 'جایزه ماه', value: '۵۰', suffix: 'M' },
      ],
    },
    fields: [
      { key: 'title', label: 'عنوان بخش (اختیاری)', type: 'text' },
      { key: 'subtitle', label: 'توضیح', type: 'text' },
      {
        key: 'items', label: 'آمارها', type: 'list', itemLabel: 'عدد', addLabel: '+ افزودن عدد',
        defaultItem: { label: 'برچسب', value: '۰', suffix: '' },
        fields: [
          { key: 'value', label: 'مقدار', type: 'text' },
          { key: 'label', label: 'برچسب', type: 'text' },
          { key: 'suffix', label: 'پسوند (مثلاً M یا +)', type: 'text' },
        ],
      },
    ],
  },

  /* ══════════ نظرات مشتریان ══════════ */
  testimonials: {
    type: 'testimonials',
    label: 'نظرات مشتریان',
    icon: '💬',
    category: 'social',
    desc: 'کارت‌های نظرات با نام، نقش، امتیاز و تصویر',
    style: { padTop: 36, padBottom: 36 },
    defaults: {
      title: 'نظرات مشتریان',
      subtitle: '',
      items: [
        { name: 'علی', role: 'بازیکن حرفه‌ای', text: 'بهترین گیم‌نت تهران، سیستم‌ها عالیه', avatar: '', rating: 5 },
        { name: 'سارا', role: 'کاربر وفادار', text: 'شرط‌بندی امن و تسویه سریع', avatar: '', rating: 5 },
        { name: 'رضا', role: 'مهمان', text: 'پرسنل حرفه‌ای و محیط تمیز', avatar: '', rating: 4 },
      ],
    },
    fields: [
      { key: 'title', label: 'عنوان بخش', type: 'text' },
      { key: 'subtitle', label: 'توضیح زیر عنوان', type: 'text' },
      {
        key: 'items', label: 'نظرات', type: 'list', itemLabel: 'نظر', addLabel: '+ افزودن نظر',
        defaultItem: { name: 'نام مشتری', role: 'کاربر', text: 'متن نظر', avatar: '', rating: 5 },
        fields: [
          { key: 'name', label: 'نام', type: 'text' },
          { key: 'role', label: 'نقش / توضیح کوتاه', type: 'text' },
          { key: 'text', label: 'متن نظر', type: 'textarea', rows: 3 },
          { key: 'avatar', label: 'تصویر پروفایل', type: 'image' },
          { key: 'rating', label: 'امتیاز (۰ تا ۵)', type: 'range', min: 0, max: 5, step: 1 },
        ],
      },
    ],
  },

  /* ══════════ سوالات متداول ══════════ */
  faq: {
    type: 'faq',
    label: 'سوالات متداول',
    icon: '❓',
    category: 'social',
    desc: 'آکاردئون پرسش و پاسخ',
    style: { padTop: 32, padBottom: 32 },
    defaults: {
      title: 'سوالات متداول',
      subtitle: '',
      items: [
        { q: 'چطور شرط ببندم؟', a: 'وارد بخش شرط‌بندی شو، مسابقه را انتخاب کن و مبلغ را تایید کن.' },
        { q: 'تسویه چقدر طول می‌کشد؟', a: 'بلافاصله پس از اعلام برنده، خودکار واریز می‌شود.' },
      ],
    },
    fields: [
      { key: 'title', label: 'عنوان بخش', type: 'text' },
      { key: 'subtitle', label: 'توضیح زیر عنوان', type: 'text' },
      {
        key: 'items', label: 'پرسش و پاسخ‌ها', type: 'list', itemLabel: 'پرسش', addLabel: '+ افزودن پرسش',
        defaultItem: { q: 'پرسش جدید', a: 'پاسخ' },
        fields: [
          { key: 'q', label: 'پرسش', type: 'text' },
          { key: 'a', label: 'پاسخ', type: 'textarea', rows: 3 },
        ],
      },
    ],
  },

  /* ══════════ متن و تصویر ══════════ */
  text: {
    type: 'text',
    label: 'متن و تصویر',
    icon: '📝',
    category: 'content',
    desc: 'بلوک متنی با تصویر کنار یا بالا و دکمه',
    style: { padTop: 32, padBottom: 32, columns: 2 },
    defaults: {
      title: 'درباره ما',
      body: 'ما یک گیم‌نت حرفه‌ای با سیستم‌های قدرتمند، اینترنت پرسرعت و فضای صمیمی هستیم.\nاینجا می‌توانی بازی کنی، در مسابقات شرکت کنی و از بوفه‌ی ما لذت ببری.',
      layout: 'image-left',
      image: 'https://images.unsplash.com/photo-1593305841991-05c297ba4575?w=1000&q=80',
      ctaLabel: 'بیشتر بدانید', ctaLink: '/betting',
    },
    fields: [
      { key: 'title', label: 'عنوان', type: 'text' },
      { key: 'body', label: 'متن (هر خط یک پاراگراف)', type: 'textarea', rows: 5 },
      {
        key: 'layout', label: 'چیدمان', type: 'select',
        options: [
          { value: 'image-left', label: 'تصویر سمت چپ' },
          { value: 'image-right', label: 'تصویر سمت راست' },
          { value: 'image-top', label: 'تصویر بالا' },
          { value: 'text', label: 'فقط متن' },
        ],
      },
      { key: 'image', label: 'تصویر', type: 'image' },
      { key: 'ctaLabel', label: 'متن دکمه', type: 'text' },
      { key: 'ctaLink', label: 'لینک دکمه', type: 'link' },
    ],
  },

  /* ══════════ دسته‌بندی‌ها ══════════ */
  categories: {
    type: 'categories',
    label: 'دسته‌بندی‌ها',
    icon: '🗂️',
    category: 'commerce',
    desc: 'کاشی‌های دسته‌بندی با تصویر، عنوان و تعداد',
    style: { padTop: 36, padBottom: 36, columns: 4 },
    defaults: {
      title: 'دسته‌بندی‌ها',
      subtitle: 'محصولات و خدمات ما را مرور کنید',
      items: [
        { title: 'نوشیدنی‌ها', count: '۱۲ محصول', img: 'https://images.unsplash.com/photo-1544145945-f90425340c7e?w=600&q=80', link: '/cafe' },
        { title: 'خوراکی‌ها', count: '۸ محصول', img: 'https://images.unsplash.com/photo-1561758033-d89a9ad46330?w=600&q=80', link: '/cafe' },
        { title: 'تنقلات', count: '۱۵ محصول', img: 'https://images.unsplash.com/photo-1599490659213-e2b9527bd087?w=600&q=80', link: '/cafe' },
        { title: 'بازی‌ها', count: '۲۴ عنوان', img: 'https://images.unsplash.com/photo-1493711662062-fa541adb3fc8?w=600&q=80', link: '/betting' },
      ],
    },
    fields: [
      { key: 'title', label: 'عنوان بخش', type: 'text' },
      { key: 'subtitle', label: 'توضیح زیر عنوان', type: 'text' },
      {
        key: 'items', label: 'دسته‌ها', type: 'list', itemLabel: 'دسته', addLabel: '+ افزودن دسته',
        defaultItem: { title: 'دسته جدید', count: '', img: '', link: '' },
        fields: [
          { key: 'img', label: 'تصویر', type: 'image' },
          { key: 'title', label: 'عنوان', type: 'text' },
          { key: 'count', label: 'متن کوچک (مثلاً ۱۲ محصول)', type: 'text' },
          { key: 'link', label: 'لینک', type: 'link' },
        ],
      },
    ],
  },

  /* ══════════ محصولات ══════════ */
  products: {
    type: 'products',
    label: 'محصولات ویژه / پرفروش‌ها',
    icon: '🛍️',
    category: 'commerce',
    desc: 'محصولات بوفه (داینامیک) یا محصولات دستی',
    style: { padTop: 36, padBottom: 36, columns: 4 },
    defaults: {
      title: 'پرفروش‌های بوفه',
      subtitle: 'نوشیدنی‌ها و خوراکی‌های محبوب مشتریان',
      source: 'cafe',
      limit: 8,
      showPrice: true,
      items: [
        { name: 'محصول نمونه', price: '50000', img: '', badge: 'ویژه', link: '/cafe' },
      ],
      ctaLabel: 'مشاهده همه', ctaLink: '/cafe',
    },
    fields: [
      { key: 'title', label: 'عنوان بخش', type: 'text' },
      { key: 'subtitle', label: 'توضیح زیر عنوان', type: 'text' },
      {
        key: 'source', label: 'منبع محصولات', type: 'select',
        options: [{ value: 'cafe', label: 'محصولات بوفه (داینامیک)' }, { value: 'manual', label: 'محصولات دستی' }],
      },
      { key: 'limit', label: 'حداکثر تعداد نمایش', type: 'range', min: 1, max: 24, step: 1 },
      { key: 'showPrice', label: 'نمایش قیمت', type: 'toggle' },
      {
        key: 'items', label: 'محصولات دستی', type: 'list', itemLabel: 'محصول', addLabel: '+ افزودن محصول',
        defaultItem: { name: 'محصول جدید', price: '0', img: '', badge: '', link: '/cafe' },
        fields: [
          { key: 'img', label: 'تصویر', type: 'image' },
          { key: 'name', label: 'نام محصول', type: 'text' },
          { key: 'price', label: 'قیمت (تومان)', type: 'text' },
          { key: 'badge', label: 'برچسب (اختیاری)', type: 'text' },
          { key: 'link', label: 'لینک', type: 'link' },
        ],
      },
      { key: 'ctaLabel', label: 'متن لینک پایین بخش', type: 'text' },
      { key: 'ctaLink', label: 'لینک پایین بخش', type: 'link' },
    ],
  },

  /* ══════════ تابلوی برترین‌ها ══════════ */
  leaderboard: {
    type: 'leaderboard',
    label: 'تابلوی برترین‌ها',
    icon: '🏆',
    category: 'dynamic',
    desc: 'نمایش داینامیک کاربران برتر بر اساس موجودی',
    style: { padTop: 32, padBottom: 32 },
    defaults: {
      title: 'برترین‌های این ماه',
      subtitle: '',
      limit: 3,
      showBalance: true,
    },
    fields: [
      { key: 'title', label: 'عنوان بخش', type: 'text' },
      { key: 'subtitle', label: 'توضیح زیر عنوان', type: 'text' },
      { key: 'limit', label: 'تعداد نمایش', type: 'range', min: 1, max: 20, step: 1 },
      { key: 'showBalance', label: 'نمایش موجودی', type: 'toggle' },
    ],
  },

  /* ══════════ مسابقات پیش‌رو ══════════ */
  matches: {
    type: 'matches',
    label: 'مسابقات پیش‌رو',
    icon: '🎯',
    category: 'dynamic',
    desc: 'لیست داینامیک مسابقات در انتظار شروع از پایگاه داده',
    style: { padTop: 32, padBottom: 32, columns: 2 },
    defaults: {
      title: 'مسابقات پیش‌رو',
      subtitle: 'روی مسابقات داخلی پیش‌بینی کن',
      limit: 4,
      showOdds: true,
      ctaLabel: 'همه مسابقات →',
      ctaLink: '/betting',
    },
    fields: [
      { key: 'title', label: 'عنوان بخش', type: 'text' },
      { key: 'subtitle', label: 'توضیح زیر عنوان', type: 'text' },
      { key: 'limit', label: 'حداکثر تعداد', type: 'range', min: 1, max: 12, step: 1 },
      { key: 'showOdds', label: 'نمایش ضرایب', type: 'toggle' },
      { key: 'ctaLabel', label: 'متن دکمه', type: 'text' },
      { key: 'ctaLink', label: 'لینک دکمه', type: 'link' },
    ],
  },

  /* ══════════ تماس با ما ══════════ */
  contact: {
    type: 'contact',
    label: 'تماس با ما و نقشه',
    icon: '📍',
    category: 'dynamic',
    desc: 'کارت اطلاعات تماس کنار نقشه گوگل',
    style: { padTop: 20, padBottom: 48, columns: 2 },
    defaults: {
      title: 'تماس با ما',
      address: 'تهران، میدان ولیعصر، خیابان کریم‌خان، پلاک ۱۲۳',
      phone1: '۰۲۱-۸۸۸۸۱۲۳۴',
      phone2: '۰۹۱۲-۳۴۵۶۷۸۹',
      hours: 'هر روز ۱۰:۰۰ تا ۰۲:۰۰ بامداد',
      email: 'info@gamenet.ir',
      showMap: true,
      mapHeight: 268,
      mapEmbed: 'https://www.google.com/maps/embed?pb=!1m18!1m12!1m3!1d239.8251956527834!2d51.46632408617925!3d35.74021545044254!2m3!1f0!2f0!3f0!3m2!1i1024!2i768!4f13.1!3m3!1m2!1s0x3f8e03004545b533%3A0x77082a3fbb4c68ff!2z2YbbjNqp2KfZhiDahtmI2Kg!5e1!3m2!1sfa!2s!4v1789294194579!5m2!1sfa!2s',
      mapLink: 'https://www.google.com/maps/search/?api=1&query=35.7402155,51.466324',
    },
    fields: [
      { key: 'title', label: 'عنوان کارت تماس', type: 'text' },
      { key: 'address', label: 'آدرس', type: 'text' },
      { key: 'phone1', label: 'تلفن ۱', type: 'text' },
      { key: 'phone2', label: 'تلفن ۲', type: 'text' },
      { key: 'hours', label: 'ساعات کاری', type: 'text' },
      { key: 'email', label: 'ایمیل', type: 'text' },
      { key: 'showMap', label: 'نمایش نقشه', type: 'toggle' },
      { key: 'mapHeight', label: 'ارتفاع نقشه (px)', type: 'range', min: 160, max: 600, step: 4 },
      { key: 'mapEmbed', label: 'آدرس Embed نقشه (iframe src)', type: 'textarea', rows: 3, placeholder: 'https://www.google.com/maps/embed?...' },
      { key: 'mapLink', label: 'لینک باز کردن در نقشه', type: 'link' },
    ],
  },

  /* ══════════ دعوت به اقدام ══════════ */
  cta: {
    type: 'cta',
    label: 'دعوت به اقدام (CTA)',
    icon: '📌',
    category: 'content',
    desc: 'بخش برجسته با عنوان، متن و یک یا دو دکمه',
    style: {
      padTop: 48, padBottom: 48, align: 'center', bgType: 'gradient',
      gradFrom: 'rgba(34,197,94,.18)', gradTo: 'rgba(14,165,233,.08)', radius: 24, marginTop: 12, marginBottom: 12,
    },
    defaults: {
      title: 'آماده‌ای وارد بازی بشی؟',
      text: 'همین حالا ثبت‌نام کن، کیف پولت را شارژ کن و روی مسابقات مورد علاقه‌ات شرط ببند.',
      btnLabel: 'شروع کن', btnLink: '/auth',
      btn2Label: 'مشاهده مسابقات', btn2Link: '/betting',
    },
    fields: [
      { key: 'title', label: 'عنوان', type: 'text' },
      { key: 'text', label: 'متن', type: 'textarea', rows: 2 },
      { key: 'btnLabel', label: 'متن دکمه اول', type: 'text' },
      { key: 'btnLink', label: 'لینک دکمه اول', type: 'link' },
      { key: 'btn2Label', label: 'متن دکمه دوم (اختیاری)', type: 'text' },
      { key: 'btn2Link', label: 'لینک دکمه دوم', type: 'link' },
    ],
  },

  /* ══════════ نوار اطلاعیه ══════════ */
  announcement: {
    type: 'announcement',
    label: 'نوار اطلاعیه',
    icon: '📢',
    category: 'layout',
    desc: 'نوار باریک پیام در بالای صفحه',
    style: {
      padTop: 10, padBottom: 10, padX: 16, maxWidth: 1600, align: 'center',
      bgType: 'color', bgColor: 'rgba(0,229,160,.12)', borderW: 0,
    },
    defaults: {
      icon: '📢',
      text: '🎉 تورنمنت جمعه — جایزه ۱۰ میلیون تومان',
      link: '/betting',
    },
    fields: [
      { key: 'icon', label: 'آیکون', type: 'text' },
      { key: 'text', label: 'متن اطلاعیه', type: 'textarea', rows: 2 },
      { key: 'link', label: 'لینک (اختیاری)', type: 'link' },
    ],
  },

  /* ══════════ فاصله‌گذار ══════════ */
  spacer: {
    type: 'spacer',
    label: 'فاصله‌گذار',
    icon: '↕️',
    category: 'layout',
    desc: 'فضای خالی با ارتفاع دلخواه',
    style: { padTop: 0, padBottom: 0, padX: 0 },
    defaults: { height: 48 },
    fields: [
      { key: 'height', label: 'ارتفاع (px)', type: 'range', min: 8, max: 240, step: 4 },
    ],
  },
}

export const SECTION_LIST = Object.values(SECTION_DEFS)

export const getSectionDef = (type: string): SectionDef => SECTION_DEFS[type] || SECTION_DEFS.text
