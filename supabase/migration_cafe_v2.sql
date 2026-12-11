-- ============================================================
-- migration_cafe_v2.sql — ارتقای بوفه (v2)
-- Run AFTER migration_cafe.sql in Supabase SQL Editor. Idempotent.
-- Changes: mixed payments, discount, cancel/refund (no hard delete),
-- stock adjustment, customer/employee kinds, daily opening,
-- dashboard range + chart series, inventory value.
-- ============================================================

-- ── ستون‌های جدید فروش ──
alter table public.cafe_sales add column if not exists subtotal     bigint not null default 0;
alter table public.cafe_sales add column if not exists discount     bigint not null default 0;
alter table public.cafe_sales add column if not exists cash_amount  bigint not null default 0;
alter table public.cafe_sales add column if not exists card_amount  bigint not null default 0;
alter table public.cafe_sales add column if not exists credit_amount bigint not null default 0;
alter table public.cafe_sales add column if not exists status       text not null default 'completed';
alter table public.cafe_sales add column if not exists cancel_reason text;
alter table public.cafe_sales add column if not exists cancelled_at timestamptz;
alter table public.cafe_sales add column if not exists cancelled_by uuid references public.profiles(id) on delete set null;

do $$ begin
  if not exists(select 1 from pg_constraint where conname = 'cafe_sales_status_chk') then
    alter table public.cafe_sales add constraint cafe_sales_status_chk check (status in ('completed','cancelled'));
  end if;
end $$;

-- Backfill ردیف‌های قدیمی (v1)
update public.cafe_sales set subtotal = total where subtotal = 0 and total > 0;
update public.cafe_sales set
  cash_amount   = case when cash_amount + card_amount + credit_amount = 0 and method = 'cash'   then total else cash_amount end,
  card_amount   = case when cash_amount + card_amount + credit_amount = 0 and method = 'card'   then total else card_amount end,
  credit_amount = case when cash_amount + card_amount + credit_amount = 0 and method = 'credit' then total else credit_amount end
where cash_amount + card_amount + credit_amount = 0;

-- ── نوع شخص: مشتری / کارمند ──
alter table public.cafe_people add column if not exists kind text not null default 'customer';
do $$ begin
  if not exists(select 1 from pg_constraint where conname = 'cafe_people_kind_chk') then
    alter table public.cafe_people add constraint cafe_people_kind_chk check (kind in ('customer','employee'));
  end if;
end $$;

-- ── افتتاح صندوق روزانه ──
create table if not exists public.cafe_day_open (
  id          uuid primary key default gen_random_uuid(),
  open_date   date not null unique,
  opening_cash bigint not null default 0 check (opening_cash >= 0),
  note        text,
  opened_by   uuid references public.profiles(id) on delete set null,
  opened_at   timestamptz not null default now()
);
alter table public.cafe_day_open enable row level security;
drop policy if exists "cafe admin all" on public.cafe_day_open;
create policy "cafe admin all" on public.cafe_day_open for all using (public.is_admin()) with check (public.is_admin());
revoke all on public.cafe_day_open from anon, authenticated;
grant select on public.cafe_day_open to authenticated;
drop trigger if exists trg_cafe_audit_day_open on public.cafe_day_open;
create trigger trg_cafe_audit_day_open after insert or update or delete on public.cafe_day_open
  for each row execute function public.cafe_audit_trg();

-- ============================================================
-- توابع جدید (امضاهای قدیمی v1 حذف می‌شوند)
-- ============================================================
drop function if exists public.cafe_record_sale(jsonb, public.cafe_pay_method, uuid, text);
drop function if exists public.cafe_ledger_entry(uuid, public.cafe_ledger_type, bigint, text);
drop function if exists public.cafe_cash_move(public.cafe_cash_type, bigint, text, uuid);
drop function if exists public.cafe_person_save(uuid, text, text, text, boolean);
drop function if exists public.cafe_delete_sale(uuid);

-- ── ثبت فروش v2: پرداخت ترکیبی + تخفیف ──
create or replace function public.cafe_record_sale(
  p_items     jsonb,  -- [{product_id, qty, unit_price?}]
  p_payments  jsonb,  -- {cash, card, credit}
  p_person_id uuid default null,
  p_note      text default null,
  p_discount  bigint default 0
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_user uuid := auth.uid();
  v_sale uuid;
  v_item jsonb;
  v_prod public.cafe_products%rowtype;
  v_qty int; v_price bigint;
  v_subtotal bigint := 0; v_cost_total bigint := 0;
  v_total bigint; v_discount bigint := greatest(coalesce(p_discount,0), 0);
  v_cash bigint := greatest(coalesce((p_payments->>'cash')::bigint, 0), 0);
  v_card bigint := greatest(coalesce((p_payments->>'card')::bigint, 0), 0);
  v_credit bigint := greatest(coalesce((p_payments->>'credit')::bigint, 0), 0);
  v_method public.cafe_pay_method;
begin
  if not public.is_admin() then raise exception 'دسترسی غیرمجاز'; end if;
  if p_items is null or jsonb_array_length(p_items) = 0 then raise exception 'سبد فروش خالی است'; end if;
  if v_credit > 0 and p_person_id is null then raise exception 'برای بخش نسیه، انتخاب مشتری الزامی است'; end if;

  -- درج موقت فروش؛ جمع‌ها بعد از پردازش اقلام پر می‌شود (در صورت خطا کل تراکنش rollback می‌شود)
  insert into public.cafe_sales (subtotal, discount, total, cost_total, method, cash_amount, card_amount, credit_amount, person_id, note, created_by)
  values (0, 0, 0, 0, 'cash', 0, 0, 0, p_person_id, p_note, v_user)
  returning id into v_sale;

  for v_item in select je from jsonb_array_elements(p_items) je loop
    select * into v_prod from public.cafe_products where id = (v_item->>'product_id')::uuid for update;
    if not found then raise exception 'محصول یافت نشد'; end if;
    if not v_prod.is_active then raise exception 'محصول «%» غیرفعال است', v_prod.name; end if;
    v_qty := (v_item->>'qty')::int;
    if v_qty is null or v_qty < 1 then raise exception 'تعداد نامعتبر'; end if;
    if v_prod.stock < v_qty then raise exception 'موجودی «%» کافی نیست (موجودی: %)', v_prod.name, v_prod.stock; end if;
    v_price := coalesce((v_item->>'unit_price')::bigint, v_prod.sell_price);
    if v_price < 0 then raise exception 'قیمت نامعتبر'; end if;

    update public.cafe_products set stock = stock - v_qty where id = v_prod.id;
    insert into public.cafe_stock_moves (product_id, qty, type, reason, ref_sale_id, created_by)
    values (v_prod.id, -v_qty, 'out', 'فروش بوفه', v_sale, v_user);
    insert into public.cafe_sale_items (sale_id, product_id, product_name, qty, unit_price, unit_cost)
    values (v_sale, v_prod.id, v_prod.name, v_qty, v_price, v_prod.buy_price);

    v_subtotal := v_subtotal + v_price * v_qty;
    v_cost_total := v_cost_total + v_prod.buy_price * v_qty;
  end loop;

  if v_discount > v_subtotal then raise exception 'تخفیف بیشتر از جمع فروش است'; end if;
  v_total := v_subtotal - v_discount;
  if v_cash + v_card + v_credit <> v_total then
    raise exception 'مجموع پرداخت‌ها (%) باید برابر مبلغ قابل پرداخت باشد (%)', v_cash + v_card + v_credit, v_total;
  end if;

  v_method := case
    when v_credit > 0 and v_cash = 0 and v_card = 0 then 'credit'::public.cafe_pay_method
    when v_card > 0 and v_cash = 0 and v_credit = 0 then 'card'::public.cafe_pay_method
    else 'cash'::public.cafe_pay_method end;

  update public.cafe_sales
  set subtotal = v_subtotal, discount = v_discount, total = v_total, cost_total = v_cost_total,
      method = v_method, cash_amount = v_cash, card_amount = v_card, credit_amount = v_credit
  where id = v_sale;

  if v_cash > 0 then
    insert into public.cafe_cash_moves (amount, type, method, note, ref_sale_id, created_by)
    values (v_cash, 'sale', 'cash', 'فروش بوفه — نقدی', v_sale, v_user);
  end if;
  if v_card > 0 then
    insert into public.cafe_cash_moves (amount, type, method, note, ref_sale_id, created_by)
    values (v_card, 'sale', 'card', 'فروش بوفه — کارت‌خوان', v_sale, v_user);
  end if;
  if v_credit > 0 then
    insert into public.cafe_ledger (person_id, amount, type, note, ref_sale_id, created_by)
    values (p_person_id, v_credit, 'debt', 'خرید نسیه بوفه', v_sale, v_user);
  end if;

  return v_sale;
end;
$$;

-- ── لغو / برگشت فروش (بدون حذف فیزیکی رکورد) ──
create or replace function public.cafe_cancel_sale(p_sale_id uuid, p_reason text default null)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_sale public.cafe_sales%rowtype;
  v_it public.cafe_sale_items%rowtype;
  v_cash bigint; v_card bigint; v_credit bigint;
begin
  if not public.is_admin() then raise exception 'دسترسی غیرمجاز'; end if;

  select * into v_sale from public.cafe_sales where id = p_sale_id for update;
  if not found then raise exception 'فروش یافت نشد'; end if;
  if v_sale.status != 'completed' then raise exception 'این فروش قبلاً لغو شده است'; end if;

  v_cash := v_sale.cash_amount; v_card := v_sale.card_amount; v_credit := v_sale.credit_amount;
  if v_cash + v_card + v_credit = 0 and v_sale.total > 0 then
    if v_sale.method = 'cash' then v_cash := v_sale.total;
    elsif v_sale.method = 'card' then v_card := v_sale.total;
    else v_credit := v_sale.total; end if;
  end if;

  for v_it in select * from public.cafe_sale_items where sale_id = p_sale_id loop
    if v_it.product_id is not null then
      update public.cafe_products set stock = stock + v_it.qty where id = v_it.product_id;
      insert into public.cafe_stock_moves (product_id, qty, type, reason, ref_sale_id, created_by)
      values (v_it.product_id, v_it.qty, 'in', 'لغو فروش — برگشت به انبار', p_sale_id, auth.uid());
    end if;
  end loop;

  if v_cash > 0 then
    insert into public.cafe_cash_moves (amount, type, method, note, ref_sale_id, created_by)
    values (-v_cash, 'sale', 'cash', 'برگشت فروش لغوشده (نقدی)', p_sale_id, auth.uid());
  end if;
  if v_card > 0 then
    insert into public.cafe_cash_moves (amount, type, method, note, ref_sale_id, created_by)
    values (-v_card, 'sale', 'card', 'برگشت فروش لغوشده (کارت‌خوان)', p_sale_id, auth.uid());
  end if;
  if v_credit > 0 and v_sale.person_id is not null then
    insert into public.cafe_ledger (person_id, amount, type, note, ref_sale_id, created_by)
    values (v_sale.person_id, -v_credit, 'reversal', 'لغو فروش نسیه — برگشت بدهی', p_sale_id, auth.uid());
  end if;

  update public.cafe_sales
  set status = 'cancelled', cancel_reason = p_reason, cancelled_at = now(), cancelled_by = auth.uid()
  where id = p_sale_id;
end;
$$;

-- ── حذف محصول = غیرفعال‌سازی نرم (حفظ تاریخچه) ──
create or replace function public.cafe_delete_product(p_product_id uuid)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if not public.is_admin() then raise exception 'دسترسی غیرمجاز'; end if;
  update public.cafe_products set is_active = false where id = p_product_id;
  if not found then raise exception 'محصول یافت نشد'; end if;
end;
$$;

-- ── تعدیل موجودی (انبارگردانی): موجودی واقعی - موجودی سیستم ──
create or replace function public.cafe_stock_adjust(
  p_product_id uuid,
  p_new_qty int,
  p_reason text default null
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_prod public.cafe_products%rowtype;
  v_delta int;
begin
  if not public.is_admin() then raise exception 'دسترسی غیرمجاز'; end if;
  if p_new_qty is null or p_new_qty < 0 then raise exception 'موجودی واقعی نامعتبر است'; end if;

  select * into v_prod from public.cafe_products where id = p_product_id for update;
  if not found then raise exception 'محصول یافت نشد'; end if;

  v_delta := p_new_qty - v_prod.stock;
  if v_delta = 0 then raise exception 'موجودی واقعی با سیستم برابر است — تعدیلی لازم نیست'; end if;

  update public.cafe_products set stock = p_new_qty where id = p_product_id;
  insert into public.cafe_stock_moves (product_id, qty, type, reason, created_by)
  values (p_product_id, v_delta, case when v_delta > 0 then 'in'::public.cafe_stock_type else 'out'::public.cafe_stock_type end,
          coalesce(p_reason, 'تعدیل انبارگردانی'), auth.uid());
end;
$$;

-- ── ثبت/ویرایش شخص v2 (با نوع مشتری/کارمند) ──
create or replace function public.cafe_person_save(
  p_id uuid,
  p_name text,
  p_phone text default null,
  p_note text default null,
  p_is_active boolean default true,
  p_kind text default 'customer'
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare v_id uuid;
begin
  if not public.is_admin() then raise exception 'دسترسی غیرمجاز'; end if;
  if p_name is null or length(trim(p_name)) < 2 then raise exception 'نام حداقل ۲ حرف باشد'; end if;
  if p_kind not in ('customer','employee') then raise exception 'نوع شخص نامعتبر است'; end if;
  if p_id is null then
    insert into public.cafe_people (name, phone, note, is_active, kind)
    values (trim(p_name), p_phone, p_note, p_is_active, p_kind) returning id into v_id;
  else
    update public.cafe_people set name = trim(p_name), phone = p_phone, note = p_note, is_active = p_is_active, kind = p_kind where id = p_id;
    if not found then raise exception 'شخص یافت نشد'; end if;
    v_id := p_id;
  end if;
  return v_id;
end;
$$;

-- ── حذف شخص: اگر گردش دارد فقط غیرفعال می‌شود ──
create or replace function public.cafe_person_delete(p_person_id uuid)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if not public.is_admin() then raise exception 'دسترسی غیرمجاز'; end if;
  if exists(select 1 from public.cafe_ledger where person_id = p_person_id) then
    update public.cafe_people set is_active = false where id = p_person_id;
    if not found then raise exception 'شخص یافت نشد'; end if;
    return;
  end if;
  delete from public.cafe_people where id = p_person_id;
  if not found then raise exception 'شخص یافت نشد'; end if;
end;
$$;

-- ── ثبت بدهی/تسویه v2 (روش تسویه: نقدی یا کارت) ──
create or replace function public.cafe_ledger_entry(
  p_person_id uuid,
  p_type public.cafe_ledger_type,
  p_amount bigint,
  p_note text default null,
  p_method public.cafe_pay_method default 'cash'
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if not public.is_admin() then raise exception 'دسترسی غیرمجاز'; end if;
  if p_amount is null or p_amount < 1 then raise exception 'مبلغ نامعتبر'; end if;
  if not exists(select 1 from public.cafe_people where id = p_person_id) then raise exception 'شخص یافت نشد'; end if;

  if p_type = 'debt' then
    insert into public.cafe_ledger (person_id, amount, type, note, created_by)
    values (p_person_id, p_amount, 'debt', coalesce(p_note, 'ثبت بدهی'), auth.uid());
  elsif p_type = 'settle' then
    if p_method = 'credit' then raise exception 'تسویه نمی‌تواند نسیه باشد'; end if;
    insert into public.cafe_ledger (person_id, amount, type, note, created_by)
    values (p_person_id, -p_amount, 'settle', coalesce(p_note, 'تسویه حساب'), auth.uid());
    insert into public.cafe_cash_moves (amount, type, method, note, person_id, created_by)
    values (p_amount, 'receive', p_method, 'تسویه حساب: ' || (select name from public.cafe_people where id = p_person_id), p_person_id, auth.uid());
  else
    raise exception 'نوع نامعتبر';
  end if;
end;
$$;

-- ── دریافت/پرداخت صندوق v2 (روش نقدی/کارت) ──
create or replace function public.cafe_cash_move(
  p_type public.cafe_cash_type,
  p_amount bigint,
  p_note text default null,
  p_person_id uuid default null,
  p_method public.cafe_pay_method default 'cash'
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare v_amt bigint;
begin
  if not public.is_admin() then raise exception 'دسترسی غیرمجاز'; end if;
  if p_type not in ('income','expense','receive','pay') then raise exception 'نوع نامعتبر'; end if;
  if p_method not in ('cash','card') then raise exception 'روش وجه باید نقدی یا کارت‌خوان باشد'; end if;
  if p_amount is null or p_amount < 1 then raise exception 'مبلغ نامعتبر'; end if;

  v_amt := case when p_type in ('expense','pay') then -p_amount else p_amount end;

  insert into public.cafe_cash_moves (amount, type, method, note, person_id, created_by)
  values (v_amt, p_type, p_method, p_note, p_person_id, auth.uid());

  if p_type = 'receive' and p_person_id is not null then
    insert into public.cafe_ledger (person_id, amount, type, note, created_by)
    values (p_person_id, -p_amount, 'settle', coalesce(p_note, 'دریافت وجه'), auth.uid());
  end if;
end;
$$;

-- ── افتتاح صندوق روزانه ──
create or replace function public.cafe_open_day(p_opening bigint, p_note text default null)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_today date := (now() at time zone 'Asia/Tehran')::date;
begin
  if not public.is_admin() then raise exception 'دسترسی غیرمجاز'; end if;
  if p_opening is null or p_opening < 0 then raise exception 'موجودی افتتاحیه نامعتبر است'; end if;
  if exists(select 1 from public.cafe_day_open where open_date = v_today) then
    raise exception 'صندوق امروز قبلاً افتتاح شده است';
  end if;
  if exists(select 1 from public.cafe_day_close where close_date = v_today) then
    raise exception 'حساب امروز قبلاً بسته شده است';
  end if;
  insert into public.cafe_day_open (open_date, opening_cash, note, opened_by)
  values (v_today, p_opening, p_note, auth.uid());
  return jsonb_build_object('open_date', v_today, 'opening_cash', p_opening);
end;
$$;

-- ── بستن حساب روزانه v2 (مبنای افتتاحیه + تفکیک نقدی/کارت/نسیه) ──
create or replace function public.cafe_close_day(p_counted_cash bigint, p_note text default null)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_today date := (now() at time zone 'Asia/Tehran')::date;
  v_opening bigint;
  v_today_cash bigint;
  v_expected bigint;
  v_diff bigint;
  v_sales_total bigint; v_sales_cash bigint; v_sales_card bigint; v_sales_credit bigint;
  v_expenses bigint; v_profit bigint;
begin
  if not public.is_admin() then raise exception 'دسترسی غیرمجاز'; end if;
  if exists(select 1 from public.cafe_day_close where close_date = v_today) then
    raise exception 'حساب امروز قبلاً بسته شده است';
  end if;

  select opening_cash into v_opening from public.cafe_day_open where open_date = v_today;
  select coalesce(sum(amount),0) into v_today_cash from public.cafe_cash_moves
   where coalesce(method,'cash') = 'cash' and (created_at at time zone 'Asia/Tehran')::date = v_today;

  if v_opening is not null then
    v_expected := v_opening + v_today_cash;
  else
    select coalesce(sum(amount),0) into v_expected from public.cafe_cash_moves where coalesce(method,'cash') = 'cash';
  end if;
  v_diff := p_counted_cash - v_expected;

  select coalesce(sum(total),0) into v_sales_total from public.cafe_sales
   where status='completed' and (created_at at time zone 'Asia/Tehran')::date = v_today;
  select coalesce(sum(cash_amount),0) into v_sales_cash from public.cafe_sales
   where status='completed' and (created_at at time zone 'Asia/Tehran')::date = v_today;
  select coalesce(sum(card_amount),0) into v_sales_card from public.cafe_sales
   where status='completed' and (created_at at time zone 'Asia/Tehran')::date = v_today;
  select coalesce(sum(credit_amount),0) into v_sales_credit from public.cafe_sales
   where status='completed' and (created_at at time zone 'Asia/Tehran')::date = v_today;
  select coalesce(sum(abs(amount)),0) into v_expenses from public.cafe_cash_moves
   where amount < 0 and type in ('expense','pay','stock') and (created_at at time zone 'Asia/Tehran')::date = v_today;
  select coalesce(sum(total - cost_total),0) into v_profit from public.cafe_sales
   where status='completed' and (created_at at time zone 'Asia/Tehran')::date = v_today;

  if v_diff <> 0 then
    insert into public.cafe_cash_moves (amount, type, method, note, created_by)
    values (v_diff, 'close', 'cash', 'اختلاف شمارش صندوق در بستن روز', auth.uid());
  end if;

  insert into public.cafe_day_close
    (close_date, system_cash, counted_cash, diff, sales_total, sales_cash, sales_card, sales_credit, expenses, profit, note, closed_by)
  values
    (v_today, v_expected, p_counted_cash, v_diff, v_sales_total, v_sales_cash, v_sales_card, v_sales_credit, v_expenses, v_profit, p_note, auth.uid());

  return jsonb_build_object(
    'close_date', v_today, 'opening_cash', v_opening, 'expected_cash', v_expected,
    'system_cash', v_expected, 'counted_cash', p_counted_cash, 'diff', v_diff,
    'sales_total', v_sales_total, 'sales_cash', v_sales_cash, 'sales_card', v_sales_card,
    'sales_credit', v_sales_credit, 'expenses', v_expenses, 'profit', v_profit
  );
end;
$$;

-- ── داشبورد v2 (ارزش انبار + تفکیک صندوق + افتتاحیه) ──
create or replace function public.cafe_dashboard()
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_today date := (now() at time zone 'Asia/Tehran')::date;
  v_month timestamptz := date_trunc('month', now() at time zone 'Asia/Tehran') at time zone 'Asia/Tehran';
  v_opening bigint;
  v_cash bigint; v_card bigint;
  r jsonb;
begin
  if not public.is_admin() then raise exception 'دسترسی غیرمجاز'; end if;

  select opening_cash into v_opening from public.cafe_day_open where open_date = v_today;
  select coalesce(sum(amount),0) into v_cash from public.cafe_cash_moves where coalesce(method,'cash') = 'cash';
  select coalesce(sum(amount),0) into v_card from public.cafe_cash_moves where method = 'card';

  select jsonb_build_object(
    'todayIncome',   (select coalesce(sum(total),0) from public.cafe_sales where status='completed' and (created_at at time zone 'Asia/Tehran')::date = v_today),
    'todayProfit',   (select coalesce(sum(total - cost_total),0) from public.cafe_sales where status='completed' and (created_at at time zone 'Asia/Tehran')::date = v_today),
    'todayExpenses', (select coalesce(sum(abs(amount)),0) from public.cafe_cash_moves where amount < 0 and type in ('expense','pay','stock') and (created_at at time zone 'Asia/Tehran')::date = v_today),
    'todaySalesCount', (select count(*) from public.cafe_sales where status='completed' and (created_at at time zone 'Asia/Tehran')::date = v_today),
    'monthIncome',   (select coalesce(sum(total),0) from public.cafe_sales where status='completed' and created_at >= v_month),
    'monthProfit',   (select coalesce(sum(total - cost_total),0) from public.cafe_sales where status='completed' and created_at >= v_month),
    'monthExpenses', (select coalesce(sum(abs(amount)),0) from public.cafe_cash_moves where amount < 0 and type in ('expense','pay','stock') and created_at >= v_month),
    'monthSalesCount', (select count(*) from public.cafe_sales where status='completed' and created_at >= v_month),
    'cashbox',       v_cash,
    'cashOnly',      v_cash,
    'cardTotal',     v_card,
    'totalCashbox',  v_cash + v_card,
    'debts',         (select coalesce(sum(amount),0) from public.cafe_ledger),
    'lowStockCount', (select count(*) from public.cafe_products where is_active and stock <= low_stock),
    'inventoryValue',(select coalesce(sum(stock::bigint * buy_price),0) from public.cafe_products where is_active),
    'openingToday',  v_opening,
    'expectedCash',  case when v_opening is not null
                          then v_opening + (select coalesce(sum(amount),0) from public.cafe_cash_moves where coalesce(method,'cash')='cash' and (created_at at time zone 'Asia/Tehran')::date = v_today)
                          else v_cash end
  ) into r;
  return r;
end;
$$;

-- ── داشبورد با بازه تاریخ + سری نمودار ──
create or replace function public.cafe_dashboard_range(p_from date, p_to date)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_dash jsonb;
  v_series jsonb;
begin
  if not public.is_admin() then raise exception 'دسترسی غیرمجاز'; end if;
  if p_to < p_from then raise exception 'بازه تاریخ نامعتبر است'; end if;
  if p_to - p_from > 92 then raise exception 'بازه حداکثر ۹۲ روز است'; end if;

  select public.cafe_dashboard() into v_dash;

  with days as (
    select generate_series(p_from, p_to, interval '1 day')::date as d
  ),
  agg as (
    select (created_at at time zone 'Asia/Tehran')::date as d,
           coalesce(sum(total),0) as inc,
           coalesce(sum(total - cost_total),0) as prof,
           count(*) as cnt
    from public.cafe_sales
    where status='completed' and (created_at at time zone 'Asia/Tehran')::date between p_from and p_to
    group by 1
  ),
  exp as (
    select (created_at at time zone 'Asia/Tehran')::date as d,
           coalesce(sum(abs(amount)),0) as e
    from public.cafe_cash_moves
    where amount < 0 and type in ('expense','pay','stock') and (created_at at time zone 'Asia/Tehran')::date between p_from and p_to
    group by 1
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'date', to_char(days.d, 'YYYY-MM-DD'),
    'income', coalesce(agg.inc,0),
    'profit', coalesce(agg.prof,0),
    'expenses', coalesce(exp.e,0),
    'count', coalesce(agg.cnt,0)
  ) order by days.d), '[]'::jsonb) into v_series
  from days
  left join agg on agg.d = days.d
  left join exp on exp.d = days.d;

  return v_dash || jsonb_build_object(
    'fromDate', p_from,
    'toDate', p_to,
    'rangeIncome', (select coalesce(sum(total),0) from public.cafe_sales where status='completed' and (created_at at time zone 'Asia/Tehran')::date between p_from and p_to),
    'rangeProfit', (select coalesce(sum(total - cost_total),0) from public.cafe_sales where status='completed' and (created_at at time zone 'Asia/Tehran')::date between p_from and p_to),
    'rangeExpenses', (select coalesce(sum(abs(amount)),0) from public.cafe_cash_moves where amount < 0 and type in ('expense','pay','stock') and (created_at at time zone 'Asia/Tehran')::date between p_from and p_to),
    'rangeSalesCount', (select count(*) from public.cafe_sales where status='completed' and (created_at at time zone 'Asia/Tehran')::date between p_from and p_to),
    'series', v_series
  );
end;
$$;

-- ── Grants ──
grant execute on function public.cafe_record_sale(jsonb, jsonb, uuid, text, bigint) to authenticated;
grant execute on function public.cafe_cancel_sale(uuid, text) to authenticated;
grant execute on function public.cafe_stock_adjust(uuid, int, text) to authenticated;
grant execute on function public.cafe_open_day(bigint, text) to authenticated;
grant execute on function public.cafe_ledger_entry(uuid, public.cafe_ledger_type, bigint, text, public.cafe_pay_method) to authenticated;
grant execute on function public.cafe_cash_move(public.cafe_cash_type, bigint, text, uuid, public.cafe_pay_method) to authenticated;
grant execute on function public.cafe_person_save(uuid, text, text, text, boolean, text) to authenticated;
grant execute on function public.cafe_dashboard_range(date, date) to authenticated;
-- cafe_delete_sale در v2 حذف شده — لغو از طریق cafe_cancel_sale انجام می‌شود
