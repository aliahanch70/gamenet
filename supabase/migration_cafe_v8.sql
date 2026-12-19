-- ═══════════════════════════════════════════════════════════════
-- migration_cafe_v8.sql — رفع خطای «relation "src" does not exist»
-- در تابع cafe_history (تب تاریخچه بوفه)
--
-- مشکل: CTE (with src as ...) در PostgreSQL فقط برای همان یک statement
-- scope دارد. نسخه قبلی دو statement جدا داشت:
--     select count(*) into v_total from src;          ← CTE را داشت
--     select ... from (select * from src ...) t;      ← بدون CTE → خطا
-- راه‌حل: هر دو خروجی (تعداد کل + ردیف‌های صفحه) در یک statement واحد
-- با window function محاسبه می‌شود.
-- کاملاً idempotent است (create or replace) و خروجی/قرارداد قبلی را حفظ می‌کند:
--   { "total": <int>, "rows": [ {kind, at, data}, ... ] }
-- ═══════════════════════════════════════════════════════════════

create or replace function public.cafe_history(
  p_kind   text default 'all',
  p_query  text default null,
  p_limit  int default 15,
  p_offset int default 0
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_q text := coalesce(nullif(trim(p_query),''), '');
  v_result jsonb;
begin
  if not public.is_admin() then raise exception 'دسترسی غیرمجاز'; end if;
  if p_kind not in ('all','sales','people','audit') then raise exception 'نوع تاریخچه نامعتبر است'; end if;
  if p_limit is null or p_limit < 1 or p_limit > 100 then raise exception 'تعداد نامعتبر'; end if;
  if p_offset is null or p_offset < 0 then raise exception 'صفحه نامعتبر'; end if;

  with src as (
    select 'sale'::text as kind, s.created_at as at, s.id::text as sid,
      (row_to_json(s)::jsonb || jsonb_build_object(
        'profiles', jsonb_build_object('username', pr.username),
        'cafe_people', jsonb_build_object('name', cp.name),
        'cafe_sale_items', coalesce((select jsonb_agg(row_to_json(i)) from public.cafe_sale_items i where i.sale_id = s.id), '[]'::jsonb)
      )) as data
    from public.cafe_sales s
    left join public.profiles pr on pr.id = s.created_by
    left join public.cafe_people cp on cp.id = s.person_id
    where p_kind in ('all','sales')
      and (v_q = '' or coalesce(s.person_name,'') ilike '%'||v_q||'%'
        or coalesce(cp.name,'') ilike '%'||v_q||'%'
        or coalesce(s.note,'') ilike '%'||v_q||'%'
        or coalesce(pr.username,'') ilike '%'||v_q||'%'
        or exists(select 1 from public.cafe_sale_items i where i.sale_id = s.id and i.product_name ilike '%'||v_q||'%'))
    union all
    select 'person'::text, l.created_at, l.id::text,
      (row_to_json(l)::jsonb || jsonb_build_object(
        'profiles', jsonb_build_object('username', pr2.username),
        'cafe_people', jsonb_build_object('name', cp2.name)
      ))
    from public.cafe_ledger l
    left join public.profiles pr2 on pr2.id = l.created_by
    left join public.cafe_people cp2 on cp2.id = l.person_id
    where p_kind in ('all','people')
      and (v_q = '' or coalesce(cp2.name,'') ilike '%'||v_q||'%'
        or coalesce(l.note,'') ilike '%'||v_q||'%'
        or coalesce(pr2.username,'') ilike '%'||v_q||'%')
    union all
    select 'audit'::text, a.created_at, a.id::text,
      (row_to_json(a)::jsonb || jsonb_build_object('profiles', jsonb_build_object('username', pr3.username)))
    from public.cafe_audit a
    left join public.profiles pr3 on pr3.id = a.admin_id
    where p_kind in ('all','audit')
      and (v_q = '' or a.table_name ilike '%'||v_q||'%' or a.action ilike '%'||v_q||'%'
        or coalesce(pr3.username,'') ilike '%'||v_q||'%'
        or a.new_data::text ilike '%'||v_q||'%' or a.old_data::text ilike '%'||v_q||'%')
  ),
  numbered as (
    select kind, at, sid, data,
      row_number() over (order by at desc, sid desc) as rn,
      count(*)     over () as total
    from src
  )
  select jsonb_build_object(
    'total', coalesce(max(total), 0),
    'rows',  coalesce(
      jsonb_agg(jsonb_build_object('kind', kind, 'at', at, 'data', data) order by rn)
        filter (where rn > p_offset and rn <= p_offset + p_limit),
      '[]'::jsonb)
  )
  into v_result
  from numbered;

  return v_result;
end;
$$;

grant execute on function public.cafe_history(text, text, int, int) to authenticated;
