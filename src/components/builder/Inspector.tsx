import { useState } from 'react'
import type { PageConfig, Section, SectionStyle } from '../../builder/types'
import { getSectionDef, ALIGN_OPTIONS, FONT_OPTIONS } from '../../builder/registry'
import {
  FieldControl, TColor, TNum, TToggle, TSelect, TSegmented, TImage,
  type PickImage,
} from './controls'

type Props = {
  section: Section | null
  pageSettings: PageConfig['settings']
  onPageSettings: (patch: Partial<PageConfig['settings']>) => void
  onProps: (patch: Record<string, any>) => void
  onStyle: (patch: Partial<SectionStyle>) => void
  onRename: (name: string) => void
  onDuplicate: () => void
  onDelete: () => void
  onToggle: () => void
  onPickImage: PickImage
}

type TabKey = 'content' | 'style' | 'responsive'

const BG_TYPES = [
  { value: 'none', label: 'بدون' },
  { value: 'color', label: 'رنگ' },
  { value: 'gradient', label: 'گرادیان' },
  { value: 'image', label: 'تصویر' },
]

const SHADOW_OPTIONS = [
  { value: 'none', label: 'بدون' },
  { value: 'sm', label: 'کم' },
  { value: 'md', label: 'متوسط' },
  { value: 'lg', label: 'قوی' },
]

const MOBILE_ALIGN = [{ value: '', label: 'مثل دسکتاپ' }, ...ALIGN_OPTIONS]

export default function Inspector({
  section, pageSettings, onPageSettings, onProps, onStyle, onRename, onDuplicate, onDelete, onToggle, onPickImage,
}: Props) {
  const [tab, setTab] = useState<TabKey>('content')

  if (!section) {
    return (
      <div className="b-inspector-inner">
        <div className="b-insp-head">
          <div>
            <div className="b-insp-title">⚙️ تنظیمات صفحه</div>
            <div className="b-insp-sub">برای ویرایش محتوا و استایل، یک بخش را انتخاب کنید</div>
          </div>
        </div>
        <div className="b-insp-body">
          <div className="bf-group">
            <div className="bf-group-title">پس‌زمینه و فونت کل صفحه</div>
            <TColor
              label="پس‌زمینه کل صفحه"
              value={pageSettings.pageBg}
              onChange={v => onPageSettings({ pageBg: v })}
              hint="خالی = رنگ پیش‌فرض قالب سایت"
            />
            <TSelect
              label="فونت پیش‌فرض صفحه"
              value={pageSettings.fontFamily}
              onChange={v => onPageSettings({ fontFamily: v })}
              options={FONT_OPTIONS}
              hint="هر بخش می‌تواند فونت اختصاصی خودش را داشته باشد"
            />
          </div>
          <div className="b-insp-help">
            💡 روی هر بخش در پیش‌نمایش کلیک کنید تا انتخاب شود. می‌توانید از پنل «بخش‌ها» ترتیب بخش‌ها را با کشیدن و رها کردن تغییر دهید.
          </div>
        </div>
      </div>
    )
  }

  const def = getSectionDef(section.type)
  const st = section.style

  return (
    <div className="b-inspector-inner">
      <div className="b-insp-head">
        <div style={{ minWidth: 0, flex: 1 }}>
          <div className="b-insp-title">{def.icon} {def.label}</div>
          <input
            className="input bf-input b-insp-name"
            value={section.name}
            onChange={e => onRename(e.target.value)}
            placeholder="نام بخش (فقط برای خودت)"
            title="نام دلخواه این بخش"
          />
        </div>
        <div className="b-insp-actions">
          <button type="button" title={section.enabled ? 'مخفی کردن در سایت' : 'نمایش در سایت'} onClick={onToggle}>
            {section.enabled ? '👁' : '🚫'}
          </button>
          <button type="button" title="کپی بخش" onClick={onDuplicate}>⧉</button>
          <button type="button" title="حذف بخش" className="danger" onClick={onDelete}>🗑</button>
        </div>
      </div>

      <div className="b-tabs">
        <button type="button" className={tab === 'content' ? 'on' : ''} onClick={() => setTab('content')}>📝 محتوا</button>
        <button type="button" className={tab === 'style' ? 'on' : ''} onClick={() => setTab('style')}>🎨 استایل</button>
        <button type="button" className={tab === 'responsive' ? 'on' : ''} onClick={() => setTab('responsive')}>📱 واکنش‌گرا</button>
      </div>

      <div className="b-insp-body">
        {tab === 'content' && (
          <div className="bf-fields">
            {def.fields.map(f => (
              <FieldControl
                key={f.key}
                def={f}
                value={section.props?.[f.key]}
                onChange={v => onProps({ [f.key]: v })}
                onPick={onPickImage}
              />
            ))}
            {def.fields.length === 0 && <div className="b-insp-help">این بخش تنظیمات محتوایی ندارد.</div>}
          </div>
        )}

        {tab === 'style' && (
          <div className="bf-fields">
            <div className="bf-group">
              <div className="bf-group-title">پس‌زمینه</div>
              <TSegmented label="نوع پس‌زمینه" value={st.bgType} onChange={v => onStyle({ bgType: v as any })} options={BG_TYPES} />
              {st.bgType === 'color' && (
                <TColor label="رنگ پس‌زمینه" value={st.bgColor} onChange={v => onStyle({ bgColor: v })} allowEmpty={false} />
              )}
              {st.bgType === 'gradient' && (
                <>
                  <div className="bf-two">
                    <TColor label="رنگ شروع" value={st.gradFrom} onChange={v => onStyle({ gradFrom: v })} allowEmpty={false} />
                    <TColor label="رنگ پایان" value={st.gradTo} onChange={v => onStyle({ gradTo: v })} allowEmpty={false} />
                  </div>
                  <TNum label="زاویه گرادیان" value={st.gradAngle} onChange={v => onStyle({ gradAngle: v })} min={0} max={360} step={5} unit="°" />
                </>
              )}
              {st.bgType === 'image' && (
                <>
                  <TImage label="تصویر پس‌زمینه" value={st.bgImage} onChange={v => onStyle({ bgImage: v })} onPick={onPickImage} />
                  <TNum label="تیرگی روی تصویر" value={st.bgOverlay} onChange={v => onStyle({ bgOverlay: v })} min={0} max={90} step={5} unit="٪" />
                  <TSegmented
                    label="نحوه قرارگیری تصویر"
                    value={st.bgSize}
                    onChange={v => onStyle({ bgSize: v as any })}
                    options={[{ value: 'cover', label: 'پوشاندن کامل' }, { value: 'contain', label: 'داخل کادر' }]}
                  />
                </>
              )}
            </div>

            <div className="bf-group">
              <div className="bf-group-title">رنگ و تایپوگرافی</div>
              <TColor label="رنگ متن (خالی = پیش‌فرض قالب)" value={st.textColor} onChange={v => onStyle({ textColor: v })} />
              <TColor label="رنگ تأکیدی (دکمه، آیکون، اعداد)" value={st.accent} onChange={v => onStyle({ accent: v })} />
              <TSelect label="فونت بخش" value={st.fontFamily} onChange={v => onStyle({ fontFamily: v })} options={FONT_OPTIONS} />
              <TNum label="اندازه متن پایه (۰ = پیش‌فرض)" value={st.fontSize} onChange={v => onStyle({ fontSize: v })} min={0} max={40} step={1} unit="px" />
              <TSegmented label="ترازبندی افقی" value={st.align} onChange={v => onStyle({ align: v as any })} options={ALIGN_OPTIONS} />
            </div>

            <div className="bf-group">
              <div className="bf-group-title">فاصله‌ها (دسکتاپ)</div>
              <TNum label="فاصله داخلی بالا" value={st.padTop} onChange={v => onStyle({ padTop: v })} min={0} max={160} step={2} />
              <TNum label="فاصله داخلی پایین" value={st.padBottom} onChange={v => onStyle({ padBottom: v })} min={0} max={160} step={2} />
              <TNum label="فاصله داخلی چپ و راست" value={st.padX} onChange={v => onStyle({ padX: v })} min={0} max={120} step={2} />
              <TNum label="فاصله از بخش بالا" value={st.marginTop} onChange={v => onStyle({ marginTop: v })} min={0} max={120} step={2} />
              <TNum label="فاصله از بخش پایین" value={st.marginBottom} onChange={v => onStyle({ marginBottom: v })} min={0} max={120} step={2} />
            </div>

            <div className="bf-group">
              <div className="bf-group-title">چیدمان و اندازه</div>
              <TNum label="تعداد ستون‌ها (گرید)" value={st.columns} onChange={v => onStyle({ columns: Math.max(1, v) })} min={1} max={6} step={1} unit="" hint="روی بخش‌هایی که آیتم شبکه‌ای دارند اثر می‌گذارد" />
              <TNum label="فاصله بین ستون‌ها" value={st.gap} onChange={v => onStyle({ gap: v })} min={0} max={64} step={2} />
              <TNum label="حداکثر عرض محتوا" value={st.maxWidth} onChange={v => onStyle({ maxWidth: v })} min={400} max={1600} step={10} />
              <TNum label="حداقل ارتفاع بخش" value={st.minHeight} onChange={v => onStyle({ minHeight: v })} min={0} max={900} step={10} />
            </div>

            <div className="bf-group">
              <div className="bf-group-title">ظاهر و لبه‌ها</div>
              <TNum label="گردی گوشه‌ها" value={st.radius} onChange={v => onStyle({ radius: v })} min={0} max={64} step={1} />
              <TNum label="ضخامت حاشیه" value={st.borderW} onChange={v => onStyle({ borderW: v })} min={0} max={12} step={1} />
              {st.borderW > 0 && (
                <TColor label="رنگ حاشیه" value={st.borderColor} onChange={v => onStyle({ borderColor: v })} allowEmpty={false} />
              )}
              <TSegmented label="سایه" value={st.shadow} onChange={v => onStyle({ shadow: v as any })} options={SHADOW_OPTIONS} />
            </div>
          </div>
        )}

        {tab === 'responsive' && (
          <div className="bf-fields">
            <div className="bf-group">
              <div className="bf-group-title">نمایش در دستگاه‌ها</div>
              <TToggle label="مخفی در تبلت" value={st.hideTablet} onChange={v => onStyle({ hideTablet: v })} hint="عرض کمتر از ۹۰۰ پیکسل" />
              <TToggle label="مخفی در موبایل" value={st.hideMobile} onChange={v => onStyle({ hideMobile: v })} hint="عرض کمتر از ۶۰۰ پیکسل" />
            </div>
            <div className="bf-group">
              <div className="bf-group-title">چیدمان موبایل و تبلت</div>
              <TNum label="ستون‌ها در تبلت (۰ = خودکار)" value={st.columnsTablet} onChange={v => onStyle({ columnsTablet: Math.max(0, v) })} min={0} max={6} step={1} unit="" />
              <TNum label="ستون‌ها در موبایل (۰ = خودکار)" value={st.columnsMobile} onChange={v => onStyle({ columnsMobile: Math.max(0, v) })} min={0} max={6} step={1} unit="" />
            </div>
            <div className="bf-group">
              <div className="bf-group-title">فاصله‌ها و فونت موبایل</div>
              <TNum label="فاصله داخلی بالای موبایل" value={st.padTopMobile} onChange={v => onStyle({ padTopMobile: v })} min={0} max={160} step={2} hint="۰ = مثل دسکتاپ" />
              <TNum label="فاصله داخلی پایین موبایل" value={st.padBottomMobile} onChange={v => onStyle({ padBottomMobile: v })} min={0} max={160} step={2} hint="۰ = مثل دسکتاپ" />
              <TNum label="فاصله چپ و راست موبایل" value={st.padXMobile} onChange={v => onStyle({ padXMobile: v })} min={0} max={120} step={2} hint="۰ = مثل دسکتاپ" />
              <TNum label="اندازه متن پایه موبایل" value={st.fontSizeMobile} onChange={v => onStyle({ fontSizeMobile: v })} min={0} max={40} step={1} unit="px" hint="۰ = مثل دسکتاپ" />
              <TSegmented label="ترازبندی در موبایل" value={st.alignMobile || ''} onChange={v => onStyle({ alignMobile: v as any })} options={MOBILE_ALIGN} />
            </div>
            <div className="b-insp-help">
              📱 برای دیدن نتیجه، از نوار بالا حالت «تبلت» یا «موبایل» را انتخاب کنید.
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
