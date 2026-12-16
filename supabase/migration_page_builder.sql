-- ============================================================
--  Page Builder (Homepage Visual Editor)
--  Idempotent — safe to run multiple times.
--  Tables: site_pages (draft/published), page_versions, media_library
--  Storage bucket: media
--  RPCs: get_homepage, get_homepage_admin, builder_publish, get_public_products
-- ============================================================

-- 1) صفحه اصلی: پیش‌نویس و نسخه منتشرشده (تک‌ردیفی id=1)
create table if not exists public.site_pages (
  id                integer primary key default 1,
  draft             jsonb,
  published         jsonb,
  published_at      timestamptz,
  published_version integer not null default 0,
  draft_updated_at  timestamptz,
  updated_by        uuid,
  updated_at        timestamptz not null default now()
);
insert into public.site_pages (id) values (1) on conflict (id) do nothing;

alter table public.site_pages enable row level security;
drop policy if exists "pages admin all" on public.site_pages;
create policy "pages admin all" on public.site_pages
  for all using (public.is_admin()) with check (public.is_admin());

grant select, insert, update, delete on public.site_pages to authenticated;

-- 2) تاریخچه نسخه‌های منتشرشده
create table if not exists public.page_versions (
  id          uuid primary key default gen_random_uuid(),
  version     integer not null,
  config      jsonb not null,
  label       text,
  created_by  uuid,
  created_at  timestamptz not null default now()
);
create index if not exists idx_page_versions_version on public.page_versions (version desc);

alter table public.page_versions enable row level security;
drop policy if exists "page versions admin all" on public.page_versions;
create policy "page versions admin all" on public.page_versions
  for all using (public.is_admin()) with check (public.is_admin());

grant select, insert, update, delete on public.page_versions to authenticated;

-- 3) کتابخانه رسانه
create table if not exists public.media_library (
  id         uuid primary key default gen_random_uuid(),
  name       text not null default 'image',
  url        text not null,
  path       text,
  mime       text,
  size       bigint,
  width      integer,
  height     integer,
  created_by uuid,
  created_at timestamptz not null default now()
);
create index if not exists idx_media_library_created on public.media_library (created_at desc);

alter table public.media_library enable row level security;
drop policy if exists "media public read" on public.media_library;
create policy "media public read" on public.media_library for select using (true);
drop policy if exists "media admin write" on public.media_library;
create policy "media admin write" on public.media_library
  for all using (public.is_admin()) with check (public.is_admin());

grant select on public.media_library to anon, authenticated;
grant insert, update, delete on public.media_library to authenticated;

-- 4) باکت استوریج رسانه (عمومی برای خواندن، آپلود فقط ادمین)
insert into storage.buckets (id, name, public)
values ('media', 'media', true)
on conflict (id) do update set public = true;

drop policy if exists "media bucket public read" on storage.objects;
create policy "media bucket public read" on storage.objects
  for select using (bucket_id = 'media');

drop policy if exists "media bucket admin insert" on storage.objects;
create policy "media bucket admin insert" on storage.objects
  for insert to authenticated with check (bucket_id = 'media' and public.is_admin());

drop policy if exists "media bucket admin update" on storage.objects;
create policy "media bucket admin update" on storage.objects
  for update to authenticated using (bucket_id = 'media' and public.is_admin());

drop policy if exists "media bucket admin delete" on storage.objects;
create policy "media bucket admin delete" on storage.objects
  for delete to authenticated using (bucket_id = 'media' and public.is_admin());

-- 5) RPC: دریافت نسخه منتشرشده برای همه (عمومی)
create or replace function public.get_homepage()
returns jsonb
language sql
security definer
stable
set search_path = public
as $$
  select published from public.site_pages where id = 1;
$$;
grant execute on function public.get_homepage() to anon, authenticated;

-- 6) RPC: دریافت پیش‌نویس + نسخه منتشرشده برای ادمین
create or replace function public.get_homepage_admin()
returns jsonb
language sql
security definer
stable
set search_path = public
as $$
  select case when public.is_admin() then jsonb_build_object(
    'draft', draft,
    'published', published,
    'published_at', published_at,
    'published_version', published_version,
    'draft_updated_at', draft_updated_at
  ) else null end
  from public.site_pages where id = 1;
$$;
grant execute on function public.get_homepage_admin() to authenticated;

-- 7) RPC: انتشار اتمیک پیش‌نویس + ثبت نسخه
create or replace function public.builder_publish(p_label text default null)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_cfg jsonb;
  v_ver integer;
  v_now timestamptz := now();
begin
  if not public.is_admin() then
    raise exception 'دسترسی مجاز نیست';
  end if;

  select draft into v_cfg from public.site_pages where id = 1 for update;
  if v_cfg is null then
    raise exception 'پیش‌نویسی برای انتشار وجود ندارد';
  end if;

  select coalesce(max(version), 0) + 1 into v_ver from public.page_versions;

  update public.site_pages
     set published = v_cfg,
         published_at = v_now,
         published_version = v_ver,
         updated_by = auth.uid(),
         updated_at = v_now
   where id = 1;

  insert into public.page_versions (version, config, label, created_by)
  values (v_ver, v_cfg, coalesce(nullif(trim(p_label), ''), 'انتشار نسخه ' || v_ver), auth.uid());

  return jsonb_build_object('version', v_ver, 'published_at', v_now);
end;
$$;
grant execute on function public.builder_publish(text) to authenticated;

-- 8) RPC: فهرست امن محصولات فعال بوفه برای نمایش عمومی در صفحه اصلی
create or replace function public.get_public_products(p_limit integer default 8)
returns jsonb
language plpgsql
security definer
stable
set search_path = public
as $$
declare
  v jsonb;
begin
  if to_regclass('public.cafe_products') is null then
    return '[]'::jsonb;
  end if;

  select coalesce(jsonb_agg(to_jsonb(t)), '[]'::jsonb) into v
  from (
    select id, name, category, sell_price, (stock > 0) as in_stock
    from public.cafe_products
    where is_active = true
    order by name asc
    limit greatest(1, least(coalesce(p_limit, 8), 60))
  ) t;

  return coalesce(v, '[]'::jsonb);
end;
$$;
grant execute on function public.get_public_products(integer) to anon, authenticated;

-- 9) RPC: فهرست امن برترین‌ها برای صفحه اصلی (با محدودیت تعداد)
create or replace function public.get_public_leaderboard(p_limit integer default 3)
returns table (username text, balance bigint)
language sql
security definer
stable
set search_path = public
as $$
  select username, balance
  from public.profiles
  order by balance desc
  limit greatest(1, least(coalesce(p_limit, 3), 20));
$$;
grant execute on function public.get_public_leaderboard(integer) to anon, authenticated;
