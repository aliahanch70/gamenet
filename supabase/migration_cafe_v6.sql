-- ============================================================
-- migration_cafe_v6.sql — نقش پرسنل فروشنده + برگشت تسویه + تاریخچه سروری
-- Run AFTER migration_cafe_v5.sql. Idempotent.
-- Staff (can_cafe=true, non-admin): record/edit/cancel OWN sales only,
-- create new customers, read products/people/sales. Everything else admin-only.
-- ============================================================

-- ── پرچم دسترسی بوفه روی پروفایل ──
alter table public.profiles add column if not exists can_cafe boolean not null default false;

create or replace function public.cafe_access()
returns boolean
language sql
security definer
set search_path = public, pg_temp
stable
as $$
  select public.is_admin() or coalesce((select can_cafe from public.profiles where id = auth.uid()), false);
$$;
grant execute on function public.cafe_access() to authenticated;

-- ── خواندن برای پرسنل فروشنده (نوشتن مستقیم همچنان فقط با RPCهای ادمین/مجاز) ──
do $$
declare t text;
begin
  foreach t in array array['cafe_products','cafe_people','cafe_sales','cafe_sale_items','cafe_stock_moves','cafe_ledger','cafe_day_open','cafe_day_close'] loop
    execute format('drop policy if exists "cafe staff read" on public.%I', t);
    execute format('create policy "cafe staff read" on public.%I for select using (public.cafe_access())', t);
  end loop;
end $$;

-- ── ثبت فروش: ادمین یا پرسنل فروشنده ──
drop function if exists public.cafe_record_sale(jsonb, jsonb, uuid, text, bigint, text);
create or replace function public.cafe_record_sale(
  p_items       jsonb,
  p_payments    jsonb,
  p_person_id   uuid default null,
  p_note        text default null,
  p_discount    bigint default 0,
  p_person_name text default null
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
  v_person_name text := nullif(trim(coalesce(p_person_name,'')), '');
begin
  if not public.cafe_access() then raise exception 'دسترسی غیرمجاز'; end if;
  if p_items is null or jsonb_array_length(p_items) = 0 then raise exception 'سبد فروش خالی است'; end if;
  if v_credit > 0 and p_person_id is null then raise exception 'برای بخش نسیه، انتخاب مشتری الزامی است'; end if;
  if p_person_id is not null then
    select name into v_person_name from public.cafe_people where id = p_person_id;
    if v_person_name is null and (p_person_name is null or trim(p_person_name) = '') then
      raise exception 'شخص انتخاب‌شده یافت نشد';
    end if;
    v_person_name := coalesce(nullif(trim(coalesce(p_person_name,'')), ''), v_person_name);
  end if;

  insert into public.cafe_sales (subtotal, discount, total, cost_total, method, cash_amount, card_amount, credit_amount, person_id, person_name, note, created_by)
  values (0, 0, 0, 0, 'cash', 0, 0, 0, p_person_id, v_person_name, p_note, v_user)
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
grant execute on function public.cafe_record_sale(jsonb, jsonb, uuid, text, bigint, text) to authenticated;

-- ── ثبت شخص: ادمین کامل؛ پرسنل فقط ساخت شخص جدید (برای فروش نسیه) ──
drop function if exists public.cafe_person_save(uuid, text, text, text, boolean, text);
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
  if not public.cafe_access() then raise exception 'دسترسی غیرمجاز'; end if;
  if not public.is_admin() and p_id is not null then
    raise exception 'پرسنل فروش فقط می‌تواند مشتری جدید ثبت کند';
  end if;
  if p_name is null or length(trim(p_name)) < 2 then raise exception 'نام حداقل ۲ حرف باشد'; end if;
  if p_kind not in ('customer','employee') then raise exception 'نوع شخص نامعتبر است'; end if;
  if p_id is null then
    insert into public.cafe_people (name, phone, note, is_active, kind)
    values (trim(p_name), p_phone, p_note, true, p_kind) returning id into v_id;
  else
    update public.cafe_people set name = trim(p_name), phone = p_phone, note = p_note, is_active = p_is_active, kind = p_kind where id = p_id;
    if not found then raise exception 'شخص یافت نشد'; end if;
    v_id := p_id;
  end if;
  return v_id;
end;
$$;
grant execute on function public.cafe_person_save(uuid, text, text, text, boolean, text) to authenticated;

-- ── لغو فروش: ادمین همه؛ پرسنل فقط فروش‌های خودش ──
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
  if not public.cafe_access() then raise exception 'دسترسی غیرمجاز'; end if;

  select * into v_sale from public.cafe_sales where id = p_sale_id for update;
  if not found then raise exception 'فروش یافت نشد'; end if;
  if not public.is_admin() and v_sale.created_by is distinct from auth.uid() then
    raise exception 'پرسنل فقط می‌تواند فروش‌های خودش را لغو کند';
  end if;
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
grant execute on function public.cafe_cancel_sale(uuid, text) to authenticated;

-- ── ویرایش فروش: ادمین همه؛ پرسنل فقط فروش‌های خودش ──
create or replace function public.cafe_edit_sale(
  p_sale_id     uuid,
  p_items       jsonb,
  p_payments    jsonb,
  p_discount    bigint default 0,
  p_person_id   uuid default null,
  p_person_name text default null
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_sale public.cafe_sales%rowtype;
  v_old_item public.cafe_sale_items%rowtype;
  v_item jsonb;
  v_prod public.cafe_products%rowtype;
  v_qty int; v_price bigint; v_cost bigint; v_name text;
  v_subtotal bigint := 0; v_cost_total bigint := 0;
  v_total bigint; v_discount bigint := greatest(coalesce(p_discount,0), 0);
  v_cash bigint := greatest(coalesce((p_payments->>'cash')::bigint, 0), 0);
  v_card bigint := greatest(coalesce((p_payments->>'card')::bigint, 0), 0);
  v_credit bigint := greatest(coalesce((p_payments->>'credit')::bigint, 0), 0);
  v_old_cash bigint; v_old_card bigint; v_old_credit bigint;
  v_method public.cafe_pay_method;
  v_person_name text := nullif(trim(coalesce(p_person_name,'')), '');
  v_db_name text;
begin
  if not public.cafe_access() then raise exception 'دسترسی غیرمجاز'; end if;
  if p_items is null or jsonb_array_length(p_items) = 0 then raise exception 'سبد فروش خالی است'; end if;

  select * into v_sale from public.cafe_sales where id = p_sale_id for update;
  if not found then raise exception 'فروش یافت نشد'; end if;
  if not public.is_admin() and v_sale.created_by is distinct from auth.uid() then
    raise exception 'پرسنل فقط می‌تواند فروش‌های خودش را ویرایش کند';
  end if;
  if v_sale.status != 'completed' then raise exception 'فقط فروش‌های تکمیل‌شده قابل ویرایش‌اند'; end if;

  if p_person_id is not null then
    select name into v_db_name from public.cafe_people where id = p_person_id;
    if v_db_name is null and v_person_name is null then raise exception 'شخص انتخاب‌شده یافت نشد'; end if;
    v_person_name := coalesce(v_person_name, v_db_name);
  end if;
  if v_credit > 0 and p_person_id is null then raise exception 'برای بخش نسیه، انتخاب مشتری الزامی است'; end if;

  v_old_cash := v_sale.cash_amount; v_old_card := v_sale.card_amount; v_old_credit := v_sale.credit_amount;
  if v_old_cash + v_old_card + v_old_credit = 0 and v_sale.total > 0 then
    if v_sale.method = 'cash' then v_old_cash := v_sale.total;
    elsif v_sale.method = 'card' then v_old_card := v_sale.total;
    else v_old_credit := v_sale.total; end if;
  end if;

  if v_old_cash > 0 then
    insert into public.cafe_cash_moves (amount, type, method, note, ref_sale_id, created_by)
    values (-v_old_cash, 'sale', 'cash', 'اصلاح فروش — برگشت مبلغ قبلی', p_sale_id, auth.uid());
  end if;
  if v_old_card > 0 then
    insert into public.cafe_cash_moves (amount, type, method, note, ref_sale_id, created_by)
    values (-v_old_card, 'sale', 'card', 'اصلاح فروش — برگشت مبلغ قبلی', p_sale_id, auth.uid());
  end if;
  if v_old_credit > 0 and v_sale.person_id is not null then
    insert into public.cafe_ledger (person_id, amount, type, note, ref_sale_id, created_by)
    values (v_sale.person_id, -v_old_credit, 'reversal', 'اصلاح فروش — برگشت بدهی قبلی', p_sale_id, auth.uid());
  end if;

  for v_old_item in select * from public.cafe_sale_items where sale_id = p_sale_id loop
    if v_old_item.product_id is not null then
      update public.cafe_products set stock = stock + v_old_item.qty where id = v_old_item.product_id;
      insert into public.cafe_stock_moves (product_id, qty, type, reason, ref_sale_id, created_by)
      values (v_old_item.product_id, v_old_item.qty, 'in', 'اصلاح فروش — برگشت موجودی قبلی', p_sale_id, auth.uid());
    end if;
  end loop;
  delete from public.cafe_sale_items where sale_id = p_sale_id;

  for v_item in select je from jsonb_array_elements(p_items) je loop
    v_qty := (v_item->>'qty')::int;
    if v_qty is null or v_qty < 1 then raise exception 'تعداد نامعتبر'; end if;

    if coalesce(nullif(trim(v_item->>'product_id'),''), null) is not null then
      select * into v_prod from public.cafe_products where id = (v_item->>'product_id')::uuid for update;
      if not found then raise exception 'محصول یافت نشد'; end if;
      if not v_prod.is_active then raise exception 'محصول «%» غیرفعال است', v_prod.name; end if;
      if v_prod.stock < v_qty then raise exception 'موجودی «%» کافی نیست (موجودی: %)', v_prod.name, v_prod.stock; end if;
      v_price := coalesce((v_item->>'unit_price')::bigint, v_prod.sell_price);
      v_cost := v_prod.buy_price; v_name := v_prod.name;
      if v_price < 0 then raise exception 'قیمت نامعتبر'; end if;

      update public.cafe_products set stock = stock - v_qty where id = v_prod.id;
      insert into public.cafe_stock_moves (product_id, qty, type, reason, ref_sale_id, created_by)
      values (v_prod.id, -v_qty, 'out', 'اصلاح فروش', p_sale_id, auth.uid());
      insert into public.cafe_sale_items (sale_id, product_id, product_name, qty, unit_price, unit_cost)
      values (p_sale_id, v_prod.id, v_name, v_qty, v_price, v_cost);
    else
      v_price := coalesce((v_item->>'unit_price')::bigint, 0);
      v_cost := coalesce((v_item->>'unit_cost')::bigint, 0);
      v_name := coalesce(nullif(trim(v_item->>'product_name'),''), 'محصول حذف‌شده');
      if v_price < 0 then raise exception 'قیمت نامعتبر'; end if;
      insert into public.cafe_sale_items (sale_id, product_id, product_name, qty, unit_price, unit_cost)
      values (p_sale_id, null, v_name, v_qty, v_price, v_cost);
    end if;

    v_subtotal := v_subtotal + v_price * v_qty;
    v_cost_total := v_cost_total + v_cost * v_qty;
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

  if v_cash > 0 then
    insert into public.cafe_cash_moves (amount, type, method, note, ref_sale_id, created_by)
    values (v_cash, 'sale', 'cash', 'فروش بوفه — نقدی (ویرایش‌شده)', p_sale_id, auth.uid());
  end if;
  if v_card > 0 then
    insert into public.cafe_cash_moves (amount, type, method, note, ref_sale_id, created_by)
    values (v_card, 'sale', 'card', 'فروش بوفه — کارت‌خوان (ویرایش‌شده)', p_sale_id, auth.uid());
  end if;
  if v_credit > 0 then
    insert into public.cafe_ledger (person_id, amount, type, note, ref_sale_id, created_by)
    values (p_person_id, v_credit, 'debt', 'خرید نسیه بوفه (ویرایش‌شده)', p_sale_id, auth.uid());
  end if;

  update public.cafe_sales
  set subtotal = v_subtotal, discount = v_discount, total = v_total, cost_total = v_cost_total,
      method = v_method, cash_amount = v_cash, card_amount = v_card, credit_amount = v_credit,
      person_id = p_person_id, person_name = v_person_name
  where id = p_sale_id;

  return p_sale_id;
end;
$$;
grant execute on function public.cafe_edit_sale(uuid, jsonb, jsonb, bigint, uuid, text) to authenticated;

-- ── برگشت قلم: بدهی دستی یا تسویه اشتباه (ادمین) ──
create or replace function public.cafe_reverse_ledger(p_entry_id uuid)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_entry public.cafe_ledger%rowtype;
  v_method public.cafe_pay_method;
begin
  if not public.is_admin() then raise exception 'دسترسی غیرمجاز'; end if;

  select * into v_entry from public.cafe_ledger where id = p_entry_id for update;
  if not found then raise exception 'قلم یافت نشد'; end if;
  if v_entry.type not in ('debt','settle') then raise exception 'فقط قلم بدهی یا تسویه قابل برگشت است'; end if;
  if v_entry.type = 'debt' and v_entry.ref_sale_id is not null then
    raise exception 'این خرید از بوفه ثبت شده — برای لغو آن از بخش فروش (لغو فروش) اقدام کنید';
  end if;
  if exists(select 1 from public.cafe_ledger where reversed_of = p_entry_id) then
    raise exception 'این مورد قبلاً برگشت خورده است';
  end if;

  insert into public.cafe_ledger (person_id, amount, type, note, reversed_of, created_by)
  values (v_entry.person_id, -v_entry.amount, 'reversal',
          case when v_entry.type = 'debt' then 'برگشت خرید/بدهی' else 'برگشت تسویه' end
          || case when v_entry.note is not null and v_entry.note <> '' then ': ' || v_entry.note else '' end,
          p_entry_id, auth.uid());

  -- برگشت تسویه یعنی وجه از صندوق برمی‌گردد
  if v_entry.type = 'settle' then
    select method into v_method from public.cafe_cash_moves
    where person_id = v_entry.person_id and type = 'receive' and amount = abs(v_entry.amount)
    order by created_at desc limit 1;
    insert into public.cafe_cash_moves (amount, type, method, note, person_id, created_by)
    values (-abs(v_entry.amount), 'pay', coalesce(v_method, 'cash'),
            'برگشت تسویه: ' || coalesce(v_entry.note, ''), v_entry.person_id, auth.uid());
  end if;
end;
$$;
grant execute on function public.cafe_reverse_ledger(uuid) to authenticated;

-- ── تاریخچه یکپارچه سمت سرور (بدون سقف ۱۵۰تایی) ──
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
  v_total bigint;
  v_rows jsonb;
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
  )
  select count(*) into v_total from src;

  select coalesce(jsonb_agg(jsonb_build_object('kind', kind, 'at', at, 'data', data) order by at desc, sid desc), '[]'::jsonb)
  into v_rows
  from (select * from src order by at desc, sid desc limit p_limit offset p_offset) t;

  return jsonb_build_object('total', v_total, 'rows', v_rows);
end;
$$;
grant execute on function public.cafe_history(text, text, int, int) to authenticated;
