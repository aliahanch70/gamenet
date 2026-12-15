-- ============================================================
-- migration_cafe_v4.sql — برگشت قلم بدهی دستی از پروفایل شخص
-- Run AFTER migration_cafe_v3.sql. Idempotent.
-- ============================================================

alter table public.cafe_ledger add column if not exists reversed_of uuid references public.cafe_ledger(id) on delete set null;
create index if not exists idx_cafe_ledger_reversed_of on public.cafe_ledger(reversed_of);

create or replace function public.cafe_reverse_ledger(p_entry_id uuid)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_entry public.cafe_ledger%rowtype;
begin
  if not public.is_admin() then raise exception 'دسترسی غیرمجاز'; end if;

  select * into v_entry from public.cafe_ledger where id = p_entry_id for update;
  if not found then raise exception 'قلم یافت نشد'; end if;
  if v_entry.type != 'debt' then raise exception 'فقط قلم بدهی/خرید قابل برگشت است'; end if;
  if v_entry.ref_sale_id is not null then
    raise exception 'این خرید از بوفه ثبت شده — برای لغو آن از بخش فروش (لغو فروش) اقدام کنید';
  end if;
  if exists(select 1 from public.cafe_ledger where reversed_of = p_entry_id) then
    raise exception 'این مورد قبلاً برگشت خورده است';
  end if;

  insert into public.cafe_ledger (person_id, amount, type, note, reversed_of, created_by)
  values (v_entry.person_id, -v_entry.amount, 'reversal',
          'برگشت خرید/بدهی' || case when v_entry.note is not null and v_entry.note <> '' then ': ' || v_entry.note else '' end,
          p_entry_id, auth.uid());
end;
$$;

grant execute on function public.cafe_reverse_ledger(uuid) to authenticated;
