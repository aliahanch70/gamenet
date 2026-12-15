-- ============================================================
-- migration_cafe_v5.sql — ویرایش فروش (اصلاح اقلام/پرداخت/تخفیف)
-- Run AFTER migration_cafe_v4.sql. Idempotent.
-- Old effects are reversed with compensating entries (never deleted):
-- stock restored, old cash/credit reversed, new ones applied,
-- all in one transaction. Sale row is updated (audit trigger logs it).
-- ============================================================

create or replace function public.cafe_edit_sale(
  p_sale_id     uuid,
  p_items       jsonb,  -- [{product_id?, product_name?, qty, unit_price?, unit_cost?}]
  p_payments    jsonb,  -- {cash, card, credit}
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
  if not public.is_admin() then raise exception 'دسترسی غیرمجاز'; end if;
  if p_items is null or jsonb_array_length(p_items) = 0 then raise exception 'سبد فروش خالی است'; end if;

  select * into v_sale from public.cafe_sales where id = p_sale_id for update;
  if not found then raise exception 'فروش یافت نشد'; end if;
  if v_sale.status != 'completed' then raise exception 'فقط فروش‌های تکمیل‌شده قابل ویرایش‌اند'; end if;

  -- شخص جدید فروش
  if p_person_id is not null then
    select name into v_db_name from public.cafe_people where id = p_person_id;
    if v_db_name is null and v_person_name is null then raise exception 'شخص انتخاب‌شده یافت نشد'; end if;
    v_person_name := coalesce(v_person_name, v_db_name);
  end if;
  if v_credit > 0 and p_person_id is null then raise exception 'برای بخش نسیه، انتخاب مشتری الزامی است'; end if;

  -- مبالغ قبلی (با fallback برای رکوردهای قدیمی)
  v_old_cash := v_sale.cash_amount; v_old_card := v_sale.card_amount; v_old_credit := v_sale.credit_amount;
  if v_old_cash + v_old_card + v_old_credit = 0 and v_sale.total > 0 then
    if v_sale.method = 'cash' then v_old_cash := v_sale.total;
    elsif v_sale.method = 'card' then v_old_card := v_sale.total;
    else v_old_credit := v_sale.total; end if;
  end if;

  -- ۱) برگشت اثر مالی قبلی با قلم معکوس (حذف نمی‌شود)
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

  -- ۲) برگشت موجودی اقلام قبلی
  for v_old_item in select * from public.cafe_sale_items where sale_id = p_sale_id loop
    if v_old_item.product_id is not null then
      update public.cafe_products set stock = stock + v_old_item.qty where id = v_old_item.product_id;
      insert into public.cafe_stock_moves (product_id, qty, type, reason, ref_sale_id, created_by)
      values (v_old_item.product_id, v_old_item.qty, 'in', 'اصلاح فروش — برگشت موجودی قبلی', p_sale_id, auth.uid());
    end if;
  end loop;
  delete from public.cafe_sale_items where sale_id = p_sale_id;

  -- ۳) اقلام جدید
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
      -- قلم قدیمیِ محصول حذف‌شده: بدون اثر انبار، با نام/قیمت قبلی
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

  -- ۴) اثر مالی جدید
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

  -- ۵) به‌روزرسانی رکورد فروش (تریگر audit تغییرات را ثبت می‌کند)
  update public.cafe_sales
  set subtotal = v_subtotal, discount = v_discount, total = v_total, cost_total = v_cost_total,
      method = v_method, cash_amount = v_cash, card_amount = v_card, credit_amount = v_credit,
      person_id = p_person_id, person_name = v_person_name
  where id = p_sale_id;

  return p_sale_id;
end;
$$;

grant execute on function public.cafe_edit_sale(uuid, jsonb, jsonb, bigint, uuid, text) to authenticated;
