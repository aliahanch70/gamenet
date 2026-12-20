-- ═══════════════════════════════════════════════════════════════════════
-- fix_inventory_control_session_counters.sql
--
-- رفع خطای هنگام «شروع دور جدید» در admin/inventory-control:
--   null value in column "total_products" of relation "ict_sessions"
--   violates not-null constraint
--
-- علت: جدول ict_sessions در migration_inventory_control.sql با چهار ستون
-- NOT NULL ساخته شده (total_products, verified_count, discrepancy_count,
-- pending_count؛ فقط هنگام «تأیید نهایی» پر میشوند). تابع ict_start_session
-- هنگام ساخت دور جدید این ستونها را مقداردهی نمیکند، بنابراین درج ردیف شکست میخورد.
--
-- راهحل: مقدار پیشفرض 0 برای این چهار ستون. مقدار واقعی بعداً توسط
-- ict_finalize_session هنگام بسته شدن دور نوشته میشود.
-- قابل اجرای مکرر است (idempotent) و نیازی به بارگذاری مجدد صفحه ندارد.
-- ═══════════════════════════════════════════════════════════════════════

alter table public.ict_sessions alter column total_products     set default 0;
alter table public.ict_sessions alter column verified_count     set default 0;
alter table public.ict_sessions alter column discrepancy_count  set default 0;
alter table public.ict_sessions alter column pending_count      set default 0;

-- در صورتی که در نسخهای قدیمیتر این ستونها nullable شده باشند، خالیها را پر کن
update public.ict_sessions
   set total_products    = coalesce(total_products, 0),
       verified_count    = coalesce(verified_count, 0),
       discrepancy_count = coalesce(discrepancy_count, 0),
       pending_count     = coalesce(pending_count, 0)
 where total_products is null or verified_count is null
    or discrepancy_count is null or pending_count is null;

-- بررسی نتیجه: هر چهار ستون باید column_default = '0' داشته باشند
select column_name, column_default, is_nullable
  from information_schema.columns
 where table_schema = 'public'
   and table_name = 'ict_sessions'
   and column_name in ('total_products', 'verified_count', 'discrepancy_count', 'pending_count')
 order by column_name;
