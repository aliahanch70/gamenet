import { supabase } from '../lib/supabase'
import type { PageConfig } from './types'
import { normalizeConfig } from './defaults'

export type BuilderLoad = {
  draft: PageConfig | null
  published: PageConfig | null
  published_at: string | null
  published_version: number | null
  draft_updated_at: string | null
}

export async function loadBuilder(): Promise<BuilderLoad> {
  const { data, error } = await supabase.rpc('get_homepage_admin')
  if (error) throw new Error(error.message)
  const raw: any = data || {}
  return {
    draft: normalizeConfig(raw.draft),
    published: normalizeConfig(raw.published),
    published_at: raw.published_at || null,
    published_version: raw.published_version ?? null,
    draft_updated_at: raw.draft_updated_at || null,
  }
}

export async function getHomepagePublic(): Promise<PageConfig | null> {
  const { data, error } = await supabase.rpc('get_homepage')
  if (error) throw new Error(error.message)
  return normalizeConfig(data)
}

export async function saveDraft(config: PageConfig): Promise<void> {
  const now = new Date().toISOString()
  const { error } = await supabase.from('site_pages').upsert(
    { id: 1, draft: config, draft_updated_at: now, updated_at: now } as any,
    { onConflict: 'id' }
  )
  if (error) throw new Error(error.message)
}

export async function publishDraft(label?: string): Promise<{ version: number; published_at: string }> {
  const { data, error } = await supabase.rpc('builder_publish', { p_label: label || null })
  if (error) throw new Error(error.message)
  return data as any
}

export type PageVersion = {
  id: string
  version: number
  label: string | null
  created_at: string
}

export async function listVersions(): Promise<PageVersion[]> {
  const { data, error } = await supabase
    .from('page_versions')
    .select('id,version,label,created_at')
    .order('version', { ascending: false })
    .limit(50)
  if (error) throw new Error(error.message)
  return (data as PageVersion[]) || []
}

export async function fetchVersionConfig(id: string): Promise<PageConfig> {
  const { data, error } = await supabase.from('page_versions').select('config').eq('id', id).single()
  if (error) throw new Error(error.message)
  const cfg = normalizeConfig((data as any)?.config)
  if (!cfg) throw new Error('نسخه نامعتبر است')
  return cfg
}

/* ───────────── کتابخانه رسانه ───────────── */

export type MediaItem = {
  id: string
  name: string
  url: string
  path: string | null
  mime: string | null
  size: number | null
  width: number | null
  height: number | null
  created_at: string
}

export async function listMedia(): Promise<MediaItem[]> {
  const { data, error } = await supabase
    .from('media_library')
    .select('*')
    .order('created_at', { ascending: false })
    .limit(300)
  if (error) throw new Error(error.message)
  return (data as MediaItem[]) || []
}

function imageSize(url: string): Promise<{ width: number; height: number }> {
  return new Promise(resolve => {
    const img = new Image()
    img.onload = () => resolve({ width: img.naturalWidth || 0, height: img.naturalHeight || 0 })
    img.onerror = () => resolve({ width: 0, height: 0 })
    img.src = url
  })
}

export async function uploadMedia(file: File): Promise<MediaItem> {
  if (!file.type.startsWith('image/')) throw new Error('فقط فایل تصویری مجاز است')
  if (file.size > 15 * 1024 * 1024) throw new Error('حجم تصویر نباید بیشتر از ۱۵ مگابایت باشد')
  const extRaw = (file.name.split('.').pop() || 'png').toLowerCase().replace(/[^a-z0-9]/g, '')
  const ext = extRaw || 'png'
  const path = `library/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${ext}`
  const { error: upErr } = await supabase.storage
    .from('media')
    .upload(path, file, { cacheControl: '3600', upsert: false, contentType: file.type })
  if (upErr) throw new Error(upErr.message)
  const { data: pub } = supabase.storage.from('media').getPublicUrl(path)
  const url = pub.publicUrl
  const dims = await imageSize(url)
  const row = {
    name: file.name || 'image',
    url,
    path,
    mime: file.type,
    size: file.size,
    width: dims.width,
    height: dims.height,
  }
  const { data, error } = await supabase.from('media_library').insert(row as any).select('*').single()
  if (error) {
    // اگر ثبت ردیف شکست خورد، فایل آپلودشده را پاک کن
    await supabase.storage.from('media').remove([path]).catch(() => {})
    throw new Error(error.message)
  }
  return data as MediaItem
}

export async function deleteMedia(item: MediaItem): Promise<void> {
  if (item.path) {
    await supabase.storage.from('media').remove([item.path]).catch(() => {})
  }
  const { error } = await supabase.from('media_library').delete().eq('id', item.id)
  if (error) throw new Error(error.message)
}

export async function replaceMediaFile(item: MediaItem, file: File): Promise<MediaItem> {
  if (!file.type.startsWith('image/')) throw new Error('فقط فایل تصویری مجاز است')
  if (file.size > 15 * 1024 * 1024) throw new Error('حجم تصویر نباید بیشتر از ۱۵ مگابایت باشد')
  const extRaw = (file.name.split('.').pop() || 'png').toLowerCase().replace(/[^a-z0-9]/g, '')
  const ext = extRaw || 'png'
  const path = `library/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${ext}`
  const { error: upErr } = await supabase.storage
    .from('media')
    .upload(path, file, { cacheControl: '3600', upsert: false, contentType: file.type })
  if (upErr) throw new Error(upErr.message)
  const { data: pub } = supabase.storage.from('media').getPublicUrl(path)
  const url = pub.publicUrl
  const dims = await imageSize(url)
  const { data, error } = await supabase
    .from('media_library')
    .update({ name: file.name || item.name, url, path, mime: file.type, size: file.size, width: dims.width, height: dims.height })
    .eq('id', item.id)
    .select('*')
    .single()
  if (error) {
    await supabase.storage.from('media').remove([path]).catch(() => {})
    throw new Error(error.message)
  }
  if (item.path) await supabase.storage.from('media').remove([item.path]).catch(() => {})
  return data as MediaItem
}
