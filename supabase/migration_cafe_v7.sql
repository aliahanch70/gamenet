-- ============================================================
-- migration_cafe_v7.sql — Daily Customer Purchases (خریدهای روزانه مشتریان)
-- Run AFTER migration_cafe_v6.sql. Idempotent.
--
-- The daily view reads the existing cafe_sales / cafe_sale_items /
-- cafe_people tables (no duplicate purchase records). Only the
-- per-customer/day payment status is stored here. Switching to "paid"
-- settles the day's credit in cafe_ledger + cafe_cash_moves, and switching
-- back reverses that settlement, so accounting stays in sync.
-- ============================================================

-- ── وضعیت پرداخت هر مشتری در هر روز ──
create table if not exists public.cafe_daily_status (
  id           uuid primary key default gen_random_uuid(),
  tab_key      text not null,                -- 'p:<person_id>' or 'n:<lower(trim(name))>'
  person_id    uuid references public.cafe_people(id) on delete set null,
  person_name  text,
  tab_date       date not null,
  status         text not null default 'unpaid' check (status in ('paid','unpaid')),
  settled_amount bigint not null default 0,
  updated_by     uuid references public.profiles(id) on delete set null,
  updated_at     timestamptz not null default now(),
  unique (tab_key, tab_date)
);
alter table public.cafe_daily_status add column if not exists settled_amount bigint not null default 0;
create index if not exists idx_cafe_daily_status_date on public.cafe_daily_status(tab_date desc);

revoke all on public.cafe_daily_status from anon, authenticated;
grant select on public.cafe_daily_status to authenticated;

alter table public.cafe_daily_status enable row level security;
drop policy if exists "cafe admin all" on public.cafe_daily_status;
create policy "cafe admin all" on public.cafe_daily_status
  for all using (public.is_admin()) with check (public.is_admin());
drop policy if exists "cafe staff read" on public.cafe_daily_status;
create policy "cafe staff read" on public.cafe_daily_status
  for select using (public.cafe_access());

-- ثبت تغییرات وضعیت در تاریخچه/آدیت
drop trigger if exists trg_cafe_audit_cafe_daily_status on public.cafe_daily_status;
create trigger trg_cafe_audit_cafe_daily_status
  after insert or update or delete on public.cafe_daily_status
  for each row execute function public.cafe_audit_trg();

-- ── اتصال تسویه‌های خودکار به وضعیت روزانه (برای برگشت دقیق) ──
alter table public.cafe_ledger add column if not exists daily_status_id uuid references public.cafe_daily_status(id) on delete set null;
create index if not exists idx_cafe_ledger_daily_status on public.cafe_ledger(daily_status_id);

alter table public.cafe_cash_moves add column if not exists ref_ledger_id uuid references public.cafe_ledger(id) on delete set null;
create index if not exists idx_cafe_cash_moves_ref_ledger on public.cafe_cash_moves(ref_ledger_id);

-- ── برگشت همه تسویه‌های فعال یک وضعیت روزانه (تابع داخلی) ──
create or replace function public.cafe_daily_reverse_settlements(p_status_id uuid)
returns bigint
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_entry public.cafe_ledger%rowtype;
  v_method public.cafe_pay_method;
  v_total bigint := 0;
begin
  for v_entry in
    select l.*
      from public.cafe_ledger l
     where l.daily_status_id = p_status_id
       and l.type = 'settle'
       and not exists (select 1 from public.cafe_ledger r where r.reversed_of = l.id)
     order by l.created_at
     for update
  loop
    insert into public.cafe_ledger
      (person_id, amount, type, note, reversed_of, daily_status_id, created_by)
    values
      (v_entry.person_id, -v_entry.amount, 'reversal',
       'برگشت تسویه خرید روزانه', v_entry.id, p_status_id, auth.uid());

    select cm.method into v_method
      from public.cafe_cash_moves cm
     where cm.ref_ledger_id = v_entry.id and cm.type = 'receive'
     order by cm.created_at desc
     limit 1;

    insert into public.cafe_cash_moves
      (amount, type, method, note, person_id, ref_ledger_id, created_by)
    values
      (-abs(v_entry.amount), 'pay', coalesce(v_method, 'cash'::public.cafe_pay_method),
       'برگشت تسویه خرید روزانه', v_entry.person_id, v_entry.id, auth.uid());

    v_total := v_total + abs(v_entry.amount);
  end loop;

  return v_total;
end;
$$;
revoke all on function public.cafe_daily_reverse_settlements(uuid) from public, anon, authenticated;

-- ── تغییر وضعیت پرداخت مشتری در یک روز + تسویه/برگشت خودکار بدهی همان روز ──
create or replace function public.cafe_daily_set_status(
  p_date        date,
  p_paid        boolean,
  p_person_id   uuid default null,
  p_person_name text default null,
  p_method      text default 'cash'
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_key         text;
  v_name        text;
  v_name_key    text;
  v_pid         uuid;
  v_row         public.cafe_daily_status%rowtype;
  v_credit        bigint := 0;
  v_settled       bigint := 0;
  v_settled_after bigint := 0;
  v_reversed      bigint := 0;
  v_balance       bigint := 0;
  v_target        bigint := 0;
  v_settle_id     uuid;
  v_start       timestamptz;
  v_end         timestamptz;
  v_method      public.cafe_pay_method;
begin
  if not public.is_admin() then
    raise exception 'فقط مدیر می‌تواند وضعیت پرداخت را تغییر دهد';
  end if;
  if p_date is null then raise exception 'تاریخ نامعتبر است'; end if;

  v_pid := p_person_id;
  v_name := nullif(btrim(coalesce(p_person_name, '')), '');
  if v_pid is null and v_name is not null then
    select id into v_pid from public.cafe_people
     where lower(btrim(name)) = lower(v_name)
     order by is_active desc, created_at asc
     limit 1;
  end if;
  if v_pid is not null then
    select name into v_name from public.cafe_people where id = v_pid;
  end if;
  if v_name is null then
    raise exception 'نام مشتری برای ثبت وضعیت پرداخت لازم است';
  end if;

  v_name_key := lower(btrim(v_name));
  if v_pid is not null then
    v_key := 'p:' || v_pid::text;
  else
    v_key := 'n:' || v_name_key;
  end if;

  v_method := case when lower(coalesce(p_method, 'cash')) = 'card'
                   then 'card'::public.cafe_pay_method
                   else 'cash'::public.cafe_pay_method end;

  v_start := (p_date::timestamp at time zone 'Asia/Tehran');
  v_end   := v_start + interval '1 day';

  -- جمع نسیه (بدهی) خریدهای همان مشتری در همان روز
  if v_pid is not null then
    select coalesce(sum(s.credit_amount), 0)
      into v_credit
      from public.cafe_sales s
     where s.status = 'completed'
       and s.person_id = v_pid
       and s.created_at >= v_start
       and s.created_at < v_end;
  else
    select coalesce(sum(s.credit_amount), 0)
      into v_credit
      from public.cafe_sales s
     where s.status = 'completed'
       and s.person_id is null
       and lower(btrim(coalesce(s.person_name, ''))) = v_name_key
       and s.created_at >= v_start
       and s.created_at < v_end;
  end if;

  select * into v_row
    from public.cafe_daily_status
   where tab_key = v_key and tab_date = p_date
   for update;
  if not found then
    insert into public.cafe_daily_status (tab_key, person_id, person_name, tab_date, status, updated_by, updated_at)
    values (v_key, v_pid, v_name, p_date, case when p_paid then 'paid' else 'unpaid' end, auth.uid(), now())
    returning * into v_row;
  end if;

  if p_paid then
    select coalesce(sum(abs(l.amount)), 0)
      into v_settled
      from public.cafe_ledger l
     where l.daily_status_id = v_row.id
       and l.type = 'settle'
       and not exists (select 1 from public.cafe_ledger r where r.reversed_of = l.id);

    if v_settled = v_credit then
      v_settled_after := v_settled;
    else
      v_reversed := public.cafe_daily_reverse_settlements(v_row.id);
      if v_pid is not null and v_credit > 0 then
        select coalesce(sum(amount), 0)
          into v_balance
          from public.cafe_ledger
         where person_id = v_pid;
        v_target := least(v_credit, greatest(v_balance, 0));
        if v_target > 0 then
          insert into public.cafe_ledger
            (person_id, amount, type, note, daily_status_id, created_by)
          values
            (v_pid, -v_target, 'settle',
             'تسویه خرید روزانه ' || p_date::text || ' — ' || v_name, v_row.id, auth.uid())
          returning id into v_settle_id;

          insert into public.cafe_cash_moves
            (amount, type, method, note, person_id, ref_ledger_id, created_by)
          values
            (v_target, 'receive', v_method,
             'تسویه خرید روزانه ' || p_date::text || ' — ' || v_name,
             v_pid, v_settle_id, auth.uid());
        end if;
      end if;
      v_settled_after := v_target;
    end if;

    update public.cafe_daily_status
       set status = 'paid',
           settled_amount = v_settled_after,
           person_id = coalesce(person_id, v_pid),
           person_name = coalesce(nullif(btrim(coalesce(person_name, '')), ''), v_name),
           updated_by = auth.uid(),
           updated_at = now()
     where id = v_row.id;
  else
    v_reversed := public.cafe_daily_reverse_settlements(v_row.id);
    update public.cafe_daily_status
       set status = 'unpaid',
           settled_amount = 0,
           person_id = coalesce(person_id, v_pid),
           person_name = coalesce(nullif(btrim(coalesce(person_name, '')), ''), v_name),
           updated_by = auth.uid(),
           updated_at = now()
     where id = v_row.id;
  end if;

  return jsonb_build_object(
    'status', case when p_paid then 'paid' else 'unpaid' end,
    'settled', case when p_paid then v_settled_after else 0 end,
    'reversed', v_reversed
  );
end;
$$;
grant execute on function public.cafe_daily_set_status(date, boolean, uuid, text, text) to authenticated;

-- ── اگر بعد از «پرداخت‌شده» شدن، خرید نسیه جدیدی برای همان روز ثبت/ویرایش شود
--    وضعیت به «بدهی» برمی‌گردد تا بدهی جدید پنهان نماند (تسویه قبلی دست‌نخورده می‌ماند) ──
create or replace function public.cafe_daily_sale_sync_trg()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_date date;
  v_key text;
begin
  if new.status = 'completed' and new.credit_amount > 0 then
    v_date := (new.created_at at time zone 'Asia/Tehran')::date;
    if new.person_id is not null then
      v_key := 'p:' || new.person_id::text;
    else
      v_key := 'n:' || lower(btrim(coalesce(new.person_name, '')));
      if v_key = 'n:' then return new; end if;
    end if;

    update public.cafe_daily_status
       set status = 'unpaid', updated_by = auth.uid(), updated_at = now()
     where tab_key = v_key and tab_date = v_date and status = 'paid';
  end if;
  return new;
end;
$$;
revoke all on function public.cafe_daily_sale_sync_trg() from public, anon;
grant execute on function public.cafe_daily_sale_sync_trg() to authenticated;

drop trigger if exists trg_cafe_sales_daily_sync on public.cafe_sales;
create trigger trg_cafe_sales_daily_sync
  after insert or update of credit_amount, status, person_id, person_name, created_at on public.cafe_sales
  for each row execute function public.cafe_daily_sale_sync_trg();

-- راهنما: برای نمایش/ویرایش خریدهای روزانه از جدول‌ها و RPCهای موجود استفاده می‌شود:
--   خواندن: cafe_sales (+ cafe_sale_items, cafe_people) و cafe_daily_status
--   افزودن/ویرایش/حذف قلم: cafe_edit_sale / cafe_cancel_sale / cafe_record_sale
--   وضعیت پرداخت: cafe_daily_set_status (تسویه/برگشت خودکار در دفتر حساب و صندوق)
