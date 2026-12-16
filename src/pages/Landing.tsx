import { useEffect, useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import { useAuth } from '../contexts/AuthContext'
import PageRenderer from '../builder/render'
import { configFromLegacy } from '../builder/defaults'
import { getHomepagePublic, loadBuilder } from '../builder/api'
import type { PageConfig } from '../builder/types'

export default function Landing() {
  const { isAdmin, loading: authLoading } = useAuth()
  const location = useLocation()
  const previewParam = new URLSearchParams(location.search).get('preview')
  const wantDraft = previewParam === 'draft'

  const [config, setConfig] = useState<PageConfig | null>(null)
  const [draftPreview, setDraftPreview] = useState(false)

  useEffect(() => {
    if (wantDraft && authLoading) return
    let alive = true
    ;(async () => {
      let cfg: PageConfig | null = null
      let isDraft = false

      // پیش‌نمایش پیش‌نویس برای ادمین
      if (wantDraft && isAdmin) {
        try {
          const res = await loadBuilder()
          if (res.draft) { cfg = res.draft; isDraft = true }
        } catch {}
      }

      // نسخه منتشرشده
      if (!cfg) {
        try { cfg = await getHomepagePublic() } catch { cfg = null }
      }

      // سازگاری: اگر هنوز چیزی منتشر نشده، از تنظیمات قدیمی سایت ساخته می‌شود
      if (!cfg) {
        try {
          const { data } = await supabase
            .from('site_settings')
            .select('hero,features,gallery,games,contact,widgets')
            .eq('id', 1)
            .maybeSingle()
          cfg = configFromLegacy(data as any)
        } catch {
          cfg = configFromLegacy(null)
        }
      }

      if (!alive) return
      setConfig(cfg)
      setDraftPreview(isDraft)
    })()
    return () => { alive = false }
  }, [wantDraft, authLoading, isAdmin, location.key])

  if (!config) {
    return (
      <div className="container" style={{ padding: '40px 16px', maxWidth: 1100 }}>
        <div className="skeleton" style={{ height: 26, width: 180, marginBottom: 16, borderRadius: 8 }} />
        <div className="skeleton" style={{ height: 46, width: '70%', marginBottom: 12, borderRadius: 10 }} />
        <div className="skeleton" style={{ height: 16, width: '50%', marginBottom: 28, borderRadius: 8 }} />
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3,1fr)', gap: 14 }}>
          {[0, 1, 2].map(i => <div key={i} className="skeleton" style={{ height: 130, borderRadius: 16 }} />)}
        </div>
      </div>
    )
  }

  return (
    <>
      {draftPreview && (
        <div className="pb-draftbar">
          <span>👁 حالت پیش‌نمایش پیش‌نویس — این تغییرات هنوز روی سایت منتشر نشده‌اند</span>
          <Link to="/admin/builder" className="btn btn-primary btn-sm">بازگشت به ویرایشگر</Link>
        </div>
      )}
      <PageRenderer config={config} />
    </>
  )
}
