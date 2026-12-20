-- ═══════════════════════════════════════════════════════════════════════
-- fix_inventory_control_available_only.sql
--
-- کالاهای ناموجود (stock <= 0) نیازی به تأیید فیزیکی ندارند و در لیست
-- بررسی فیزیکی پنهان میشوند. تابع تأیید نهایی باید فقط کالاهای موجود
-- را بشمارد تا «تأیید نهایی انبار» با کالای ناموجود شکست نخورد.
--
-- قابل اجرای مکرر (idempotent). تنها تابع ict_finalize_session را جایگزین
-- میکند؛ بقیه ساختارها و سوابق دست­نخورده باقی میمانند.
-- ═══════════════════════════════════════════════════════════════════════

create or replace function public.ict_finalize_session(
  p_session_id uuid, p_note text default null
) returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_s public.ict_sessions%rowtype; v_new public.ict_sessions%rowtype;
  v_total int; v_verified int; v_disc int; v_pending int; v_res jsonb;
begin
  if not public.is_admin() then raise exception 'دسترسی غیرمجاز'; end if;
  select * into v_s from public.ict_sessions where id=p_session_id;
  if not found then raise exception 'دور یافت نشد'; end if;
  if v_s.final_confirmed_at is not null then
    return to_jsonb(v_s) || jsonb_build_object('already_confirmed', true);
  end if;
  if v_s.status <> 'active' then raise exception 'فقط دور جاری قابل تأیید نهایی است'; end if;

  -- فقط کالاهای فعال و موجود نیاز به تأیید دارند
  select count(*) into v_total from public.cafe_products where is_active and stock > 0;
  select count(*) into v_verified from public.ict_checks ch
    join public.cafe_products p on p.id = ch.product_id
   where ch.session_id = p_session_id and ch.valid and p.is_active and p.stock > 0;
  select count(*) into v_disc from public.ict_discrepancies where session_id=p_session_id;
  select count(*) into v_pending from public.ict_discrepancies where session_id=p_session_id and status in ('pending','investigating');
  if v_total = 0 then raise exception 'کالای فعالی وجود ندارد'; end if;
  if v_verified < v_total then raise exception 'هنوز % کالا تأیید نشده است', (v_total - v_verified); end if;

  update public.ict_sessions
     set status='completed', ended_at=now(), total_products=v_total, verified_count=v_verified,
         discrepancy_count=v_disc, pending_count=v_pending,
         final_note=p_note, final_confirmed_by=auth.uid(), final_confirmed_at=now(),
         final_snapshot = coalesce((
           select jsonb_agg(jsonb_build_object('id',p.id,'name',p.name,'stock',p.stock,'unit',p.unit))
           from public.cafe_products p where p.is_active), '[]'::jsonb)
   where id=p_session_id
  returning * into v_new;
  v_res := to_jsonb(v_new);

  perform public.ict_audit('ict_sessions', p_session_id, 'update', to_jsonb(v_s), v_res);
  return v_res || jsonb_build_object('already_confirmed', false);
end;
$$;

grant execute on function public.ict_finalize_session(uuid,text) to authenticated;
