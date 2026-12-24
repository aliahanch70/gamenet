-- ═══════════════════════════════════════════════════════════════════════
-- migration_inventory_control_sessions.sql
-- Multiple sessions + automatic verification reset
--
-- Upgrades migration_inventory_control.sql IN PLACE. Idempotent.
--   • ict_sessions becomes the session entity (number, date, start/end,
--     responsible admin, stock snapshot, final confirmation).
--   • ict_checks / ict_discrepancies belong to a session (legacy rows are
--     backfilled into archive sessions; nothing is deleted or merged).
--   • A DEFERRED trigger on cafe_products.stock invalidates only the
--     affected product's verification in the ACTIVE session, with reason
--     and timestamp, and writes an audit row. Completed sessions are never
--     touched (their history stays exactly as it was at confirmation).
--   • All writes go through is_admin()-guarded SECURITY DEFINER RPCs.
-- ═══════════════════════════════════════════════════════════════════════

-- شماره دور
create sequence if not exists public.ict_session_no_seq;

-- ── ارتقای ict_sessions ──────────────────────────────────────────────
alter table public.ict_sessions add column if not exists session_no bigint;
alter table public.ict_sessions add column if not exists started_at timestamptz;
alter table public.ict_sessions add column if not exists ended_at timestamptz;
alter table public.ict_sessions add column if not exists started_by uuid references public.profiles(id) on delete set null;
alter table public.ict_sessions add column if not exists status text not null default 'active';
alter table public.ict_sessions add column if not exists snapshot jsonb;
alter table public.ict_sessions add column if not exists final_snapshot jsonb;
alter table public.ict_sessions add column if not exists final_note text;
alter table public.ict_sessions add column if not exists final_confirmed_by uuid references public.profiles(id) on delete set null;
alter table public.ict_sessions add column if not exists final_confirmed_at timestamptz;

-- این چهار شمارشگر از migration_inventory_control.sql بهصورت NOT NULL ساخته شدهاند،
-- ولی تا «تأیید نهایی» بی­معنی­اند و در آنجا توسط ict_finalize_session پر میشوند.
-- بدون مقدار پیش­فرض، «شروع دور جدید» با خطای not-null روی total_products شکست میخورد.
alter table public.ict_sessions alter column total_products     set default 0;
alter table public.ict_sessions alter column verified_count     set default 0;
alter table public.ict_sessions alter column discrepancy_count  set default 0;
alter table public.ict_sessions alter column pending_count      set default 0;

-- نسخه قبلی تاریخ را UNIQUE میکرد و مانع دورهای متعدد در یک روز میشد
do $$
declare c text;
begin
  for c in
    select conname from pg_constraint
     where conrelid = 'public.ict_sessions'::regclass and contype = 'u'
       and conkey = array[(select attnum from pg_attribute
                            where attrelid='public.ict_sessions'::regclass and attname='check_date')::smallint]
  loop
    execute format('alter table public.ict_sessions drop constraint %I', c);
  end loop;
end $$;

-- رکوردهای قدیمی: بایگانی (دست­نخورده باقی میمانند)
update public.ict_sessions
   set status = 'completed',
       started_at = coalesce(started_at, confirmed_at, now()),
       ended_at = coalesce(ended_at, confirmed_at, now()),
       final_confirmed_at = coalesce(final_confirmed_at, confirmed_at),
       final_confirmed_by = coalesce(final_confirmed_by, confirmed_by)
 where status = 'active' and (confirmed_at is not null or final_confirmed_at is not null);

update public.ict_sessions s
   set session_no = x.n
  from (select id, row_number() over (order by check_date, id) as n
          from public.ict_sessions where session_no is null) x
 where s.id = x.id;

alter table public.ict_sessions alter column session_no set default nextval('public.ict_session_no_seq');
alter table public.ict_sessions alter column session_no set not null;
alter table public.ict_sessions alter column started_at set default now();
alter table public.ict_sessions alter column started_at set not null;
alter table public.ict_sessions alter column status set default 'active';

do $$ begin
  if not exists (select 1 from pg_constraint where conname='ict_sessions_no_key') then
    alter table public.ict_sessions add constraint ict_sessions_no_key unique (session_no);
  end if;
  alter table public.ict_sessions drop constraint if exists ict_sessions_status_chk;
  alter table public.ict_sessions add constraint ict_sessions_status_chk
    check (status in ('active','completed','archived'));
end $$;

-- تنها یک دور میتواند active باشد (جلوگیری از همپوشانی تصادفی)
drop index if exists public.ict_sessions_one_active_idx;
create unique index ict_sessions_one_active_idx on public.ict_sessions(status) where status = 'active';

select setval('public.ict_session_no_seq',
              greatest(coalesce((select max(session_no) from public.ict_sessions), 1), 1));

-- ── ارتقای ict_checks ────────────────────────────────────────────────
alter table public.ict_checks add column if not exists session_id uuid;
alter table public.ict_checks add column if not exists valid boolean not null default true;
alter table public.ict_checks add column if not exists invalidated_at timestamptz;
alter table public.ict_checks add column if not exists invalidated_by uuid references public.profiles(id) on delete set null;
alter table public.ict_checks add column if not exists invalidation_reason text;

-- رکوردهای قدیمی را به دور(های) بایگانی مربوط به همان تاریخ منتقل میکنیم
do $$
declare r record; v_sid uuid;
begin
  for r in select distinct check_date from public.ict_checks where session_id is null loop
    select id into v_sid from public.ict_sessions where check_date = r.check_date order by session_no desc limit 1;
    if v_sid is null then
      insert into public.ict_sessions(check_date, session_no, status, started_at, ended_at)
      values (r.check_date, nextval('public.ict_session_no_seq'), 'completed', r.check_date::timestamptz, r.check_date::timestamptz)
      returning id into v_sid;
    end if;
    update public.ict_checks set session_id = v_sid where check_date = r.check_date and session_id is null;
  end loop;
end $$;

alter table public.ict_checks alter column session_id set not null;
alter table public.ict_checks drop constraint if exists ict_checks_unique;
do $$ begin
  if not exists (select 1 from pg_constraint where conname='ict_checks_session_unique') then
    alter table public.ict_checks add constraint ict_checks_session_unique unique (session_id, product_id);
  end if;
  if not exists (select 1 from pg_constraint where conname='ict_checks_session_fk') then
    alter table public.ict_checks add constraint ict_checks_session_fk
      foreign key (session_id) references public.ict_sessions(id) on delete restrict;
  end if;
end $$;
create index if not exists idx_ict_checks_session on public.ict_checks(session_id, valid);

-- ── ارتقای ict_discrepancies ─────────────────────────────────────────
alter table public.ict_discrepancies add column if not exists session_id uuid;
do $$
declare r record; v_sid uuid;
begin
  for r in select distinct check_date from public.ict_discrepancies where session_id is null loop
    select id into v_sid from public.ict_sessions where check_date = r.check_date order by session_no desc limit 1;
    if v_sid is null then
      insert into public.ict_sessions(check_date, session_no, status, started_at, ended_at)
      values (r.check_date, nextval('public.ict_session_no_seq'), 'completed', r.check_date::timestamptz, r.check_date::timestamptz)
      returning id into v_sid;
    end if;
    update public.ict_discrepancies set session_id = v_sid where check_date = r.check_date and session_id is null;
  end loop;
end $$;
do $$ begin
  if not exists (select 1 from pg_constraint where conname='ict_disc_session_fk') then
    alter table public.ict_discrepancies add constraint ict_disc_session_fk
      foreign key (session_id) references public.ict_sessions(id) on delete restrict;
  end if;
end $$;
create index if not exists idx_ict_disc_session on public.ict_discrepancies(session_id);

-- ── جدول سوابق باطل­شدن تأیید ───────────────────────────────────────
create table if not exists public.ict_resets (
  id            uuid primary key default gen_random_uuid(),
  check_id      uuid not null references public.ict_checks(id) on delete restrict,
  session_id    uuid not null references public.ict_sessions(id) on delete restrict,
  product_id    uuid not null references public.cafe_products(id) on delete restrict,
  product_name  text not null,
  previous_qty  integer not null,
  new_qty       integer not null,
  reason        text not null,
  source        text,
  reset_at      timestamptz not null default now(),
  admin_id      uuid references public.profiles(id) on delete set null
);
create index if not exists idx_ict_resets_at on public.ict_resets(reset_at desc);

alter table public.ict_resets enable row level security;
drop policy if exists "ict admin read" on public.ict_resets;
create policy "ict admin read" on public.ict_resets for select using (public.is_admin());
revoke all on public.ict_resets from anon, authenticated;
grant select on public.ict_resets to authenticated;

-- ── تریگر: باطل­سازی خودکار تأیید کالای تغییریافته ───────────────────
-- DEFERRED تا زمان commit: در آن لحظه حرکت انبار مربوط به همان تراکنش
-- ثبت شده و دلیل دقیق (فروش/ورود/تعدیل) قابل خواندن است.
create or replace function public.ict_stock_reset_trg_fn() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  c record;
  v_before jsonb; v_after jsonb;
  v_reason text; v_move_reason text; v_source text;
begin
  if old.stock = new.stock then return null; end if;

  v_reason := nullif(current_setting('ict.change_reason', true), '');

  -- دلیل را از آخرین حرکت انبار همین تراکنش بگیر
  select m.reason, m.type into v_move_reason, v_source
    from public.cafe_stock_moves m
   where m.product_id = new.id
     and m.xmin::text = pg_current_xact_id()::text
   order by m.created_at desc, m.id desc limit 1;

  v_reason := coalesce(v_reason, nullif(btrim(coalesce(v_move_reason,'')), ''),
                       'تغییر موجودی توسط عملیات بوفه');
  v_source := coalesce(v_source, 'system');

  for c in
    select ch.id, ch.expected_qty, ch.session_id, ch.product_name
      from public.ict_checks ch
      join public.ict_sessions s on s.id = ch.session_id and s.status = 'active'
     where ch.product_id = new.id and ch.valid
  loop
    select to_jsonb(ch) into v_before from public.ict_checks ch where ch.id = c.id;
    update public.ict_checks
       set valid = false, invalidated_at = now(), invalidated_by = auth.uid(),
           invalidation_reason = v_reason
     where id = c.id;
    select to_jsonb(ch) into v_after from public.ict_checks ch where ch.id = c.id;

    insert into public.ict_resets(check_id, session_id, product_id, product_name,
      previous_qty, new_qty, reason, source, admin_id)
    values (c.id, c.session_id, new.id, coalesce(c.product_name, new.name),
            old.stock, new.stock, v_reason, v_source, auth.uid());

    perform public.ict_audit('ict_checks', c.id, 'update', v_before, v_after);
  end loop;
  return null;
end;
$$;

drop trigger if exists ict_stock_reset_trg on public.cafe_products;
create constraint trigger ict_stock_reset_trg
  after update on public.cafe_products
  deferrable initially deferred
  for each row execute function public.ict_stock_reset_trg_fn();

-- ── شروع دور جدید ────────────────────────────────────────────────────
create or replace function public.ict_start_session(p_note text default null)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_old uuid; v_row public.ict_sessions%rowtype;
begin
  if not public.is_admin() then raise exception 'دسترسی غیرمجاز'; end if;

  -- دور قبلی بایگانی میشود؛ نه پاک میشود و نه تغییر میکند
  select id into v_old from public.ict_sessions where status='active' order by session_no desc limit 1;
  if v_old is not null then
    -- دور ناتمام بهعنوان «بایگانی» و دور نهایی­شده بهعنوان «بسته­شده» حفظ می­شود
    update public.ict_sessions
       set status = case when final_confirmed_at is not null then 'completed' else 'archived' end,
           ended_at = coalesce(ended_at, now())
     where id=v_old;
  end if;

  insert into public.ict_sessions(check_date, session_no, started_at, started_by, status, note, snapshot)
  values (current_date, nextval('public.ict_session_no_seq'), now(), auth.uid(), 'active', p_note,
    coalesce((
      select jsonb_agg(jsonb_build_object('id',p.id,'name',p.name,'category',p.category,
                                         'stock',p.stock,'unit',p.unit,'low_stock',p.low_stock)
                       order by p.name)
      from public.cafe_products p where p.is_active
    ), '[]'::jsonb))
  returning * into v_row;

  perform public.ict_audit('ict_sessions', v_row.id, 'insert', null,
    jsonb_build_object('session_no',v_row.session_no,'check_date',v_row.check_date,
                       'started_by',auth.uid(),'snapshot',v_row.snapshot));
  return to_jsonb(v_row);
end;
$$;

-- ── تأیید تک­tک کالا در دور جاری ─────────────────────────────────────
drop function if exists public.ict_verify_product(uuid,integer,text,date);
create or replace function public.ict_verify_product(
  p_product_id uuid, p_actual_qty integer,
  p_reason text default null, p_check_date date default null,
  p_session_id uuid default null
) returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_date date := coalesce(p_check_date, current_date);
  v_sid uuid := p_session_id;
  v_s public.ict_sessions%rowtype;
  v_p public.cafe_products%rowtype;
  v_old jsonb; v_id uuid; v_disc uuid; v_diff integer;
  v_reason text := nullif(btrim(coalesce(p_reason,'')), '');
begin
  if not public.is_admin() then raise exception 'دسترسی غیرمجاز'; end if;
  if p_actual_qty is null or p_actual_qty < 0 then raise exception 'مقدار موجودی نامعتبر است'; end if;
  if v_sid is null then
    select id into v_sid from public.ict_sessions where status='active' order by session_no desc limit 1;
  end if;
  if v_sid is null then raise exception 'دور بررسی فعالی وجود ندارد — ابتدا دور جدید شروع کنید'; end if;
  select * into v_s from public.ict_sessions where id=v_sid;
  if v_s.status <> 'active' then raise exception 'این دور بسته شده است'; end if;

  select * into v_p from public.cafe_products where id = p_product_id;
  if not found then raise exception 'کالا یافت نشد'; end if;
  v_diff := p_actual_qty - v_p.stock;
  if v_diff <> 0 and v_reason is null then raise exception 'برای مغایرت باید دلیل مشخص شود'; end if;

  select to_jsonb(c) into v_old from public.ict_checks c
   where c.session_id = v_sid and c.product_id = p_product_id;
  if v_old is not null then
    update public.ict_checks
       set expected_qty=v_p.stock, actual_qty=p_actual_qty, valid=true,
           invalidated_at=null, invalidated_by=null, invalidation_reason=null,
           admin_id=auth.uid(), updated_at=now()
     where session_id=v_sid and product_id=p_product_id
    returning id into v_id;
    perform public.ict_audit('ict_checks', v_id, 'update', v_old,
      to_jsonb((select c from public.ict_checks c where c.id=v_id)));
  else
    insert into public.ict_checks(check_date, session_id, product_id, product_name, expected_qty, actual_qty, admin_id)
    values (v_date, v_sid, p_product_id, v_p.name, v_p.stock, p_actual_qty, auth.uid())
    returning id into v_id;
    perform public.ict_audit('ict_checks', v_id, 'insert', null,
      to_jsonb((select c from public.ict_checks c where c.id=v_id)));
  end if;

  if v_diff <> 0 then
    select d.id into v_disc from public.ict_discrepancies d
     where d.session_id=v_sid and d.product_id=p_product_id
       and d.expected_qty=v_p.stock and d.actual_qty=p_actual_qty
       and d.status in ('pending','investigating')
     order by d.reported_at desc limit 1;
    if v_disc is null then
      insert into public.ict_discrepancies(check_date, session_id, product_id, product_name,
        expected_qty, actual_qty, difference, reason, reported_by)
      values (v_date, v_sid, p_product_id, v_p.name, v_p.stock, p_actual_qty, v_diff, v_reason, auth.uid())
      returning id into v_disc;
      perform public.ict_audit('ict_discrepancies', v_disc, 'insert', null,
        to_jsonb((select d from public.ict_discrepancies d where d.id=v_disc)));
    end if;
    update public.ict_checks set discrepancy_id=v_disc where id=v_id;
  end if;

  return jsonb_build_object('check_id',v_id,'session_id',v_sid,'session_no',v_s.session_no,
                            'discrepancy_id',v_disc,'difference',v_diff,
                            'expected',v_p.stock,'actual',p_actual_qty);
end;
$$;

-- ── ثبت مغایرت مستقل در دور جاری ─────────────────────────────────────
drop function if exists public.ict_report_discrepancy(uuid,integer,text,date);
create or replace function public.ict_report_discrepancy(
  p_product_id uuid, p_actual_qty integer, p_reason text,
  p_check_date date default null, p_session_id uuid default null
) returns uuid language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_sid uuid := p_session_id; v_s public.ict_sessions%rowtype;
  v_p public.cafe_products%rowtype; v_diff integer;
  v_reason text := nullif(btrim(coalesce(p_reason,'')), ''); v_id uuid;
begin
  if not public.is_admin() then raise exception 'دسترسی غیرمجاز'; end if;
  if v_reason is null then raise exception 'دلیل مغایرت الزامی است'; end if;
  if p_actual_qty is null or p_actual_qty < 0 then raise exception 'مقدار واقعی نامعتبر است'; end if;
  if v_sid is null then select id into v_sid from public.ict_sessions where status='active' order by session_no desc limit 1; end if;
  if v_sid is null then raise exception 'دور بررسی فعالی وجود ندارد'; end if;
  select * into v_s from public.ict_sessions where id=v_sid;
  if v_s.status <> 'active' then raise exception 'این دور بسته شده است'; end if;

  select * into v_p from public.cafe_products where id=p_product_id;
  if not found then raise exception 'کالا یافت نشد'; end if;
  v_diff := p_actual_qty - v_p.stock;
  if v_diff = 0 then raise exception 'مغایرتی وجود ندارد'; end if;

  insert into public.ict_discrepancies(check_date, session_id, product_id, product_name,
    expected_qty, actual_qty, difference, reason, reported_by)
  values (coalesce(p_check_date,current_date), v_sid, p_product_id, v_p.name,
          v_p.stock, p_actual_qty, v_diff, v_reason, auth.uid())
  returning id into v_id;
  perform public.ict_audit('ict_discrepancies', v_id, 'insert', null,
    to_jsonb((select d from public.ict_discrepancies d where d.id=v_id)));
  return v_id;
end;
$$;

-- ── تأیید نهایی فقط برای دور جاری ────────────────────────────────────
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

  -- فقط کالاهای فعال و موجود باید بررسی شوند (بررسی تک­tک با یک کلیک، بدون پاپ­آپ)
  select count(*) into v_total from public.cafe_products where is_active and stock > 0;
  select count(*) into v_verified from public.ict_checks ch
    join public.cafe_products p on p.id = ch.product_id
   where ch.session_id = p_session_id and ch.valid and p.is_active and p.stock > 0;
  select count(*) into v_disc from public.ict_discrepancies where session_id=p_session_id;
  select count(*) into v_pending from public.ict_discrepancies where session_id=p_session_id and status in ('pending','investigating');
  if v_total = 0 then raise exception 'کالای فعالی وجود ندارد'; end if;
  if v_verified < v_total then raise exception 'هنوز % کالا بررسی نشده است', (v_total - v_verified); end if;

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

  perform public.ict_audit('ict_sessions', p_session_id, 'update',
    to_jsonb(v_s), v_res);
  return v_res || jsonb_build_object('already_confirmed', false);
end;
$$;

-- نسخه قدیمی جهت سازگاری: دور جاری را تأیید میکند
create or replace function public.ict_finalize_check(p_check_date date, p_note text default null)
returns jsonb language sql security definer set search_path = public, pg_temp as $$
  select public.ict_finalize_session(
    (select id from public.ict_sessions where status='active' order by session_no desc limit 1), p_note);
$$;

-- ── دلیل تغییر موجودی را به تریگر میرسانیم ───────────────────────────
create or replace function public.ict_record_sale(
  p_items jsonb, p_payments jsonb, p_key text,
  p_person_id uuid default null, p_person_name text default null,
  p_note text default null, p_discount bigint default 0
) returns uuid language plpgsql security definer set search_path = public, pg_temp as $$
declare v_sale uuid;
begin
  if not public.is_admin() then raise exception 'دسترسی غیرمجاز'; end if;
  if p_key is null or btrim(p_key)='' then raise exception 'کلید درخواست نامعتبر است'; end if;
  select sale_id into v_sale from public.ict_sale_keys where key=p_key;
  if v_sale is not null then return v_sale; end if;
  perform set_config('ict.change_reason', 'فروش بوفه', true);
  v_sale := public.cafe_record_sale(p_items:=p_items, p_payments:=p_payments,
    p_person_id:=p_person_id, p_person_name:=p_person_name,
    p_note:=p_note, p_discount:=p_discount);
  insert into public.ict_sale_keys(key,sale_id,admin_id) values (p_key,v_sale,auth.uid());
  perform public.ict_audit('ict_sale_keys', v_sale, 'insert', null,
    jsonb_build_object('key',p_key,'sale_id',v_sale));
  return v_sale;
end;
$$;

create or replace function public.ict_adjust_stock(
  p_discrepancy_id uuid, p_new_qty integer, p_reason text
) returns uuid language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_d public.ict_discrepancies%rowtype; v_p public.cafe_products%rowtype;
  v_reason text := nullif(btrim(coalesce(p_reason,'')), '');
  v_prev integer; v_adj uuid; v_old_d jsonb; v_new_d jsonb;
begin
  if not public.is_admin() then raise exception 'دسترسی غیرمجاز'; end if;
  if v_reason is null then raise exception 'دلیل تعدیل الزامی است'; end if;
  if p_new_qty is null or p_new_qty < 0 then raise exception 'موجودی جدید نامعتبر است'; end if;
  select * into v_d from public.ict_discrepancies where id=p_discrepancy_id;
  if not found then raise exception 'مغایرت یافت نشد'; end if;
  if exists (select 1 from public.ict_adjustments where discrepancy_id=p_discrepancy_id) then
    raise exception 'این مغایرت قبلاً تعدیل شده است'; end if;
  select * into v_p from public.cafe_products where id=v_d.product_id;
  if not found then raise exception 'کالا یافت نشد'; end if;
  v_prev := v_p.stock;
  perform set_config('ict.change_reason', 'تعدیل موجودی: ' || v_reason, true);
  perform public.cafe_stock_adjust(v_d.product_id, p_new_qty, v_reason);
  select to_jsonb(d) into v_old_d from public.ict_discrepancies d where d.id=p_discrepancy_id;
  insert into public.ict_adjustments(discrepancy_id, product_id, product_name, previous_qty,
    new_qty, difference, reason, admin_id)
  values (p_discrepancy_id, v_d.product_id, v_d.product_name, v_prev, p_new_qty,
          p_new_qty-v_prev, v_reason, auth.uid()) returning id into v_adj;
  update public.ict_discrepancies
     set status='resolved', adjustment_id=v_adj, resolution_note=v_reason,
         resolved_by=auth.uid(), resolved_at=now() where id=p_discrepancy_id;
  select to_jsonb(d) into v_new_d from public.ict_discrepancies d where d.id=p_discrepancy_id;
  perform public.ict_audit('ict_adjustments', v_adj, 'insert', null,
    to_jsonb((select a from public.ict_adjustments a where a.id=v_adj)));
  perform public.ict_audit('ict_discrepancies', p_discrepancy_id, 'update', v_old_d, v_new_d);
  return v_adj;
end;
$$;

-- ── مجوزها ───────────────────────────────────────────────────────────
grant execute on function public.ict_start_session(text) to authenticated;
grant execute on function public.ict_verify_product(uuid,integer,text,date,uuid) to authenticated;
grant execute on function public.ict_report_discrepancy(uuid,integer,text,date,uuid) to authenticated;
grant execute on function public.ict_finalize_session(uuid,text) to authenticated;
grant execute on function public.ict_finalize_check(date,text) to authenticated;
grant execute on function public.ict_record_sale(jsonb,jsonb,text,uuid,text,text,bigint) to authenticated;
grant execute on function public.ict_adjust_stock(uuid,integer,text) to authenticated;
grant execute on function public.ict_set_discrepancy_status(uuid,text,text) to authenticated;
