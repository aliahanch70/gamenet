-- ============================================================
-- migration_cafe_v3.sql — نام شخص روی فروش (person_name snapshot)
-- Run AFTER migration_cafe_v2.sql. Idempotent.
-- Allows assigning a person (existing or free-text) to ANY sale
-- (cash / card / credit). Credit still requires a person_id.
-- ============================================================

alter table public.cafe_sales add column if not exists person_name text;

-- Backfill از روی اشخاص ثبت‌شده
update public.cafe_sales s
set person_name = p.name
from public.cafe_people p
where p.id = s.person_id and s.person_name is null;

-- امضای قدیمی حذف و امضای جدید (با p_person_name) ساخته می‌شود
drop function if exists public.cafe_record_sale(jsonb, jsonb, uuid, text, bigint);

create or replace function public.cafe_record_sale(
  p_items       jsonb,  -- [{product_id, qty, unit_price?}]
  p_payments    jsonb,  -- {cash, card, credit}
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
  if not public.is_admin() then raise exception 'دسترسی غیرمجاز'; end if;
  if p_items is null or jsonb_array_length(p_items) = 0 then raise exception 'سبد فروش خالی است'; end if;
  if v_credit > 0 and p_person_id is null then raise exception 'برای بخش نسیه، انتخاب مشتری الزامی است'; end if;
  if p_person_id is not null then
    select name into v_person_name from public.cafe_people where id = p_person_id;
    if v_person_name is null and (p_person_name is null or trim(p_person_name) = '') then
      raise exception 'شخص انتخاب‌شده یافت نشد';
    end if;
    v_person_name := coalesce(nullif(trim(coalesce(p_person_name,'')), ''), v_person_name);
  end if;

  -- درج موقت فروش؛ جمع‌ها بعد از پردازش اقلام پر می‌شود (خطا = rollback کل تراکنش)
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
