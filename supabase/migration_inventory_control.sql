-- ═══════════════════════════════════════════════════════════════════════
-- migration_inventory_control.sql
-- "Buffet & Inventory Control" — dedicated admin terminal
--
-- REUSE, NOT DUPLICATION:
--   • Products stay in public.cafe_products (only an additive `unit` column).
--   • Sales go through the EXISTING public.cafe_record_sale() RPC, which
--     already decrements stock exactly once, writes cafe_sale_items,
--     cafe_cash_moves, cafe_ledger and a cafe_stock_moves('out') row.
--   • Stock adjustments go through the EXISTING public.cafe_stock_adjust()
--     RPC, which writes a signed cafe_stock_moves row and fires the
--     cafe_audit trigger on cafe_products (old_data/new_data preserved).
--   • Every new operation additionally writes an explicit cafe_audit row.
--
-- RULES ENFORCED HERE:
--   • Only public.is_admin() may call any ict_* RPC (SELECT via RLS only).
--   • Verification NEVER changes stock.
--   • Discrepancy requires a reason, is immutable except its status, and
--     is never deleted. Adjustment is a separate, explicitly confirmed op.
--   • Sales are idempotent by key: no duplicate sale / double deduction.
--   • Resolving keeps the full history.
-- Idempotent: safe to re-run.
-- ═══════════════════════════════════════════════════════════════════════

-- واحد کالا (فقط ستون اضافی؛ جایگزین هیچ ساختار موجودی نمی‌شود)
alter table public.cafe_products add column if not exists unit text not null default 'عدد';

-- ── جداول اختصاصی kontrol ────────────────────────────────────────────
create table if not exists public.ict_checks (
  id             uuid primary key default gen_random_uuid(),
  check_date     date not null,
  product_id     uuid not null references public.cafe_products(id) on delete restrict,
  product_name   text not null,
  expected_qty   integer not null,
  actual_qty     integer not null,
  discrepancy_id uuid,
  admin_id       uuid references public.profiles(id) on delete set null,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  constraint ict_checks_qty_chk check (expected_qty >= 0 and actual_qty >= 0),
  constraint ict_checks_unique unique (check_date, product_id)
);
create index if not exists idx_ict_checks_date on public.ict_checks(check_date desc);

create table if not exists public.ict_discrepancies (
  id            uuid primary key default gen_random_uuid(),
  check_date    date not null,
  product_id    uuid not null references public.cafe_products(id) on delete restrict,
  product_name  text not null,
  expected_qty  integer not null,
  actual_qty    integer not null,
  difference    integer not null,
  reason        text not null,
  status        text not null default 'pending'
                check (status in ('pending','investigating','resolved')),
  reported_by   uuid references public.profiles(id) on delete set null,
  reported_at   timestamptz not null default now(),
  resolved_by   uuid references public.profiles(id) on delete set null,
  resolved_at   timestamptz,
  resolution_note text,
  adjustment_id uuid
);
create index if not exists idx_ict_disc_date on public.ict_discrepancies(check_date desc, reported_at desc);
create index if not exists idx_ict_disc_status on public.ict_discrepancies(status);

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'ict_checks_discrepancy_fk') then
    alter table public.ict_checks
      add constraint ict_checks_discrepancy_fk
      foreign key (discrepancy_id) references public.ict_discrepancies(id) on delete restrict;
  end if;
end $$;

create table if not exists public.ict_adjustments (
  id            uuid primary key default gen_random_uuid(),
  discrepancy_id uuid references public.ict_discrepancies(id) on delete restrict,
  product_id    uuid not null references public.cafe_products(id) on delete restrict,
  product_name  text not null,
  previous_qty  integer not null,
  new_qty       integer not null,
  difference    integer not null,
  reason        text not null,
  admin_id      uuid references public.profiles(id) on delete set null,
  created_at    timestamptz not null default now(),
  constraint ict_adjust_unique_disc unique (discrepancy_id)
);
create index if not exists idx_ict_adjust_created on public.ict_adjustments(created_at desc);

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'ict_disc_adjustment_fk') then
    alter table public.ict_discrepancies
      add constraint ict_disc_adjustment_fk
      foreign key (adjustment_id) references public.ict_adjustments(id) on delete restrict;
  end if;
end $$;

create table if not exists public.ict_sessions (
  id            uuid primary key default gen_random_uuid(),
  check_date    date not null unique,
  total_products integer not null,
  verified_count integer not null,
  discrepancy_count integer not null,
  pending_count integer not null,
  note          text,
  confirmed_by  uuid references public.profiles(id) on delete set null,
  confirmed_at  timestamptz not null default now()
);

create table if not exists public.ict_sale_keys (
  key           text primary key,
  sale_id       uuid not null references public.cafe_sales(id) on delete restrict,
  admin_id      uuid references public.profiles(id) on delete set null,
  created_at    timestamptz not null default now()
);

-- ── RLS: فقط ادمین می‌تواند بخواند؛ نوشتن فقط از طریق RPC ────────────
alter table public.ict_checks enable row level security;
alter table public.ict_discrepancies enable row level security;
alter table public.ict_adjustments enable row level security;
alter table public.ict_sessions enable row level security;
alter table public.ict_sale_keys enable row level security;

drop policy if exists "ict admin read" on public.ict_checks;
drop policy if exists "ict admin read" on public.ict_discrepancies;
drop policy if exists "ict admin read" on public.ict_adjustments;
drop policy if exists "ict admin read" on public.ict_sessions;
drop policy if exists "ict admin read" on public.ict_sale_keys;
create policy "ict admin read" on public.ict_checks        for select using (public.is_admin());
create policy "ict admin read" on public.ict_discrepancies for select using (public.is_admin());
create policy "ict admin read" on public.ict_adjustments   for select using (public.is_admin());
create policy "ict admin read" on public.ict_sessions      for select using (public.is_admin());
create policy "ict admin read" on public.ict_sale_keys     for select using (public.is_admin());

revoke all on public.ict_checks, public.ict_discrepancies, public.ict_adjustments,
             public.ict_sessions, public.ict_sale_keys from anon, authenticated;
grant select on public.ict_checks, public.ict_discrepancies, public.ict_adjustments,
              public.ict_sessions, public.ict_sale_keys to authenticated;

-- ── کمک­کننده ثبت حسابرسی (همه عملیات مهم) ───────────────────────────
create or replace function public.ict_audit(
  p_table text, p_row uuid, p_action text, p_old jsonb, p_new jsonb
) returns void language plpgsql security definer set search_path = public, pg_temp as $$
begin
  insert into public.cafe_audit(table_name, row_id, action, old_data, new_data, admin_id)
  values (p_table, p_row, p_action, p_old, p_new, auth.uid());
end;
$$;
revoke all on function public.ict_audit(text,uuid,text,jsonb,jsonb) from public, anon, authenticated;

-- ── ۱. تأیید تک­tک کالا (موجودی را تغییر نمی­دهد) ─────────────────────
create or replace function public.ict_verify_product(
  p_product_id uuid,
  p_actual_qty integer,
  p_reason text default null,
  p_check_date date default null
) returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_date date := coalesce(p_check_date, current_date);
  v_p public.cafe_products%rowtype;
  v_old jsonb;
  v_id uuid;
  v_disc uuid;
  v_diff integer;
  v_reason text := nullif(btrim(coalesce(p_reason,'')), '');
begin
  if not public.is_admin() then raise exception 'دسترسی غیرمجاز'; end if;
  if p_actual_qty is null or p_actual_qty < 0 then raise exception 'مقدار موجودی نامعتبر است'; end if;

  select * into v_p from public.cafe_products where id = p_product_id;
  if not found then raise exception 'کالا یافت نشد'; end if;
  v_diff := p_actual_qty - v_p.stock;

  if v_diff <> 0 and v_reason is null then
    raise exception 'برای مغایرت باید دلیل مشخص شود';
  end if;

  select to_jsonb(c) into v_old from public.ict_checks c
    where c.check_date = v_date and c.product_id = p_product_id;

  if v_old is not null then
    update public.ict_checks
       set expected_qty = v_p.stock, actual_qty = p_actual_qty,
           admin_id = auth.uid(), updated_at = now(),
           discrepancy_id = case when v_diff <> 0 then coalesce(discrepancy_id, v_disc) else discrepancy_id end
     where check_date = v_date and product_id = p_product_id
    returning id into v_id;
    perform public.ict_audit('ict_checks', v_id, 'update', v_old,
      to_jsonb((select c from public.ict_checks c where c.id = v_id)));
  else
    insert into public.ict_checks(check_date, product_id, product_name, expected_qty, actual_qty, admin_id)
    values (v_date, p_product_id, v_p.name, v_p.stock, p_actual_qty, auth.uid())
    returning id into v_id;
    perform public.ict_audit('ict_checks', v_id, 'insert', null,
      to_jsonb((select c from public.ict_checks c where c.id = v_id)));
  end if;

  -- مغایرت: سابقه­ای جدا، بدون تغییر موجودی ثبت شده
  if v_diff <> 0 then
    select d.id into v_disc from public.ict_discrepancies d
     where d.product_id = p_product_id and d.check_date = v_date
       and d.expected_qty = v_p.stock and d.actual_qty = p_actual_qty
       and d.status in ('pending','investigating')
     order by d.reported_at desc limit 1;

    if v_disc is null then
      insert into public.ict_discrepancies(check_date, product_id, product_name,
        expected_qty, actual_qty, difference, reason, reported_by)
      values (v_date, p_product_id, v_p.name, v_p.stock, p_actual_qty, v_diff, v_reason, auth.uid())
      returning id into v_disc;
      perform public.ict_audit('ict_discrepancies', v_disc, 'insert', null,
        to_jsonb((select d from public.ict_discrepancies d where d.id = v_disc)));
    end if;

    update public.ict_checks set discrepancy_id = v_disc where id = v_id;
  end if;

  return jsonb_build_object('check_id', v_id, 'discrepancy_id', v_disc,
                            'difference', v_diff, 'expected', v_p.stock, 'actual', p_actual_qty);
end;
$$;

-- ── ۲. ثبت مستقل مغایرت (بدون هیچ تغییری در موجودی) ──────────────────
create or replace function public.ict_report_discrepancy(
  p_product_id uuid,
  p_actual_qty integer,
  p_reason text,
  p_check_date date default null
) returns uuid language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_date date := coalesce(p_check_date, current_date);
  v_p public.cafe_products%rowtype;
  v_diff integer;
  v_reason text := nullif(btrim(coalesce(p_reason,'')), '');
  v_id uuid;
begin
  if not public.is_admin() then raise exception 'دسترسی غیرمجاز'; end if;
  if v_reason is null then raise exception 'دلیل مغایرت الزامی است'; end if;
  if p_actual_qty is null or p_actual_qty < 0 then raise exception 'مقدار واقعی نامعتبر است'; end if;
  select * into v_p from public.cafe_products where id = p_product_id;
  if not found then raise exception 'کالا یافت نشد'; end if;
  v_diff := p_actual_qty - v_p.stock;
  if v_diff = 0 then raise exception 'مغایرتی بین موجودی سیستم و موجودی واقعی وجود ندارد'; end if;

  insert into public.ict_discrepancies(check_date, product_id, product_name,
    expected_qty, actual_qty, difference, reason, reported_by)
  values (v_date, p_product_id, v_p.name, v_p.stock, p_actual_qty, v_diff, v_reason, auth.uid())
  returning id into v_id;
  perform public.ict_audit('ict_discrepancies', v_id, 'insert', null,
    to_jsonb((select d from public.ict_discrepancies d where d.id = v_id)));
  return v_id;
end;
$$;

-- ── ۳. تغییر وضعیت مغایرت (تاریخ حذف نمی‌شود) ────────────────────────
create or replace function public.ict_set_discrepancy_status(
  p_id uuid, p_status text, p_note text default null
) returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_old jsonb; v_new jsonb;
begin
  if not public.is_admin() then raise exception 'دسترسی غیرمجاز'; end if;
  if p_status not in ('pending','investigating','resolved') then raise exception 'وضعیت نامعتبر است'; end if;
  select to_jsonb(d) into v_old from public.ict_discrepancies d where d.id = p_id;
  if v_old is null then raise exception 'مغایرت یافت نشد'; end if;

  update public.ict_discrepancies
     set status = p_status,
         resolution_note = case when p_status = 'resolved' then coalesce(p_note, resolution_note) else resolution_note end,
         resolved_by = case when p_status = 'resolved' then auth.uid() else resolved_by end,
         resolved_at = case when p_status = 'resolved' then now() else resolved_at end
   where id = p_id;
  select to_jsonb(d) into v_new from public.ict_discrepancies d where d.id = p_id;
  perform public.ict_audit('ict_discrepancies', p_id, 'update', v_old, v_new);
end;
$$;

-- ── ۴. تعدیل موجودی: عملیات جداگانه با تأیید صریح + ثبت قبل/بعد ──────
create or replace function public.ict_adjust_stock(
  p_discrepancy_id uuid,
  p_new_qty integer,
  p_reason text
) returns uuid language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_d public.ict_discrepancies%rowtype;
  v_p public.cafe_products%rowtype;
  v_reason text := nullif(btrim(coalesce(p_reason,'')), '');
  v_prev integer;
  v_adj uuid;
  v_old_d jsonb; v_new_d jsonb;
begin
  if not public.is_admin() then raise exception 'دسترسی غیرمجاز'; end if;
  if v_reason is null then raise exception 'دلیل تعدیل الزامی است'; end if;
  if p_new_qty is null or p_new_qty < 0 then raise exception 'موجودی جدید نامعتبر است'; end if;

  select * into v_d from public.ict_discrepancies where id = p_discrepancy_id;
  if not found then raise exception 'مغایرت یافت نشد'; end if;
  if exists (select 1 from public.ict_adjustments where discrepancy_id = p_discrepancy_id) then
    raise exception 'این مغایرت قبلاً تعدیل شده است';
  end if;
  select * into v_p from public.cafe_products where id = v_d.product_id;
  if not found then raise exception 'کالا یافت نشد'; end if;
  v_prev := v_p.stock;

  -- منطق موجود و آزمایش‌شده تعدیل موجودی (حركة انبار + حسابرسی کالا)
  perform public.cafe_stock_adjust(v_d.product_id, p_new_qty, v_reason);

  select to_jsonb(d) into v_old_d from public.ict_discrepancies d where d.id = p_discrepancy_id;
  insert into public.ict_adjustments(discrepancy_id, product_id, product_name,
    previous_qty, new_qty, difference, reason, admin_id)
  values (p_discrepancy_id, v_d.product_id, v_d.product_name, v_prev, p_new_qty,
          p_new_qty - v_prev, v_reason, auth.uid())
  returning id into v_adj;

  update public.ict_discrepancies
     set status = 'resolved', adjustment_id = v_adj,
         resolution_note = v_reason, resolved_by = auth.uid(), resolved_at = now()
   where id = p_discrepancy_id;
  select to_jsonb(d) into v_new_d from public.ict_discrepancies d where d.id = p_discrepancy_id;

  perform public.ict_audit('ict_adjustments', v_adj, 'insert', null,
    to_jsonb((select a from public.ict_adjustments a where a.id = v_adj)));
  perform public.ict_audit('ict_discrepancies', p_discrepancy_id, 'update', v_old_d, v_new_d);
  return v_adj;
end;
$$;

-- ── ۵. تأیید نهایی انبارگردانی (همه کالاها باید تأیید شده باشند) ─────
create or replace function public.ict_finalize_check(
  p_check_date date,
  p_note text default null
) returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_total int; v_verified int; v_disc int; v_pending int; v_id uuid; v_old jsonb;
begin
  if not public.is_admin() then raise exception 'دسترسی غیرمجاز'; end if;
  select count(*) into v_total from public.cafe_products where is_active;
  select count(*) into v_verified from public.ict_checks where check_date = p_check_date;
  select count(*) into v_disc from public.ict_discrepancies where check_date = p_check_date;
  select count(*) into v_pending from public.ict_discrepancies
   where check_date = p_check_date and status in ('pending','investigating');

  if v_total = 0 then raise exception 'کالای فعالی برای تأیید وجود ندارد'; end if;
  if v_verified < v_total then
    raise exception 'هنوز % کالا تأیید نشده است', (v_total - v_verified);
  end if;

  select to_jsonb(s) into v_old from public.ict_sessions s where s.check_date = p_check_date;
  if v_old is not null then
    return v_old || jsonb_build_object('already_confirmed', true);
  end if;

  insert into public.ict_sessions(check_date, total_products, verified_count,
    discrepancy_count, pending_count, note, confirmed_by)
  values (p_check_date, v_total, v_verified, v_disc, v_pending, p_note, auth.uid())
  returning id into v_id;
  perform public.ict_audit('ict_sessions', v_id, 'insert', null,
    to_jsonb((select s from public.ict_sessions s where s.id = v_id)));

  return to_jsonb((select s from public.ict_sessions s where s.id = v_id)) || jsonb_build_object('already_confirmed', false);
end;
$$;

-- ── ۶. فروش سریع: پوشش ایدمپوتنتی روی cafe_record_sale موجود ─────────
create or replace function public.ict_record_sale(
  p_items jsonb,
  p_payments jsonb,
  p_key text,
  p_person_id uuid default null,
  p_person_name text default null,
  p_note text default null,
  p_discount bigint default 0
) returns uuid language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_sale uuid;
begin
  if not public.is_admin() then raise exception 'دسترسی غیرمجاز'; end if;
  if p_key is null or btrim(p_key) = '' then raise exception 'کلید درخواست نامعتبر است'; end if;

  -- درخواست تکراری (کلیک دوباره / تأخیر شبکه) هیچ فروش دیگری ایجاد نمی­کند
  select sale_id into v_sale from public.ict_sale_keys where key = p_key;
  if v_sale is not null then return v_sale; end if;

  v_sale := public.cafe_record_sale(
    p_items := p_items,
    p_payments := p_payments,
    p_person_id := p_person_id,
    p_person_name := p_person_name,
    p_note := p_note,
    p_discount := p_discount
  );

  insert into public.ict_sale_keys(key, sale_id, admin_id) values (p_key, v_sale, auth.uid());
  perform public.ict_audit('ict_sale_keys', v_sale, 'insert', null,
    jsonb_build_object('key', p_key, 'sale_id', v_sale));
  return v_sale;
end;
$$;

-- ── دسترسی­ها ────────────────────────────────────────────────────────
grant execute on function public.ict_verify_product(uuid,integer,text,date) to authenticated;
grant execute on function public.ict_report_discrepancy(uuid,integer,text,date) to authenticated;
grant execute on function public.ict_set_discrepancy_status(uuid,text,text) to authenticated;
grant execute on function public.ict_adjust_stock(uuid,integer,text) to authenticated;
grant execute on function public.ict_finalize_check(date,text) to authenticated;
grant execute on function public.ict_record_sale(jsonb,jsonb,text,uuid,text,text,bigint) to authenticated;
