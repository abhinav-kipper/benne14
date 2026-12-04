-- The day's first order is number 10, not 1 (owner, 2026-12-04). Only the counter's first value
-- changes: a day that has already started carries on from where it is, so this can be run at any time.
-- The rest of place_order is as migration 0006 left it.
create or replace function public.place_order(
  p_key text, p_type text, p_name text, p_pay text, p_priced jsonb, p_phone text default ''
)
returns public.orders
language plpgsql
security definer
set search_path = public
as $$
declare
  d date := (now() at time zone 'Asia/Kolkata')::date;
  n int;
  o public.orders;
begin
  perform pg_advisory_xact_lock(hashtextextended(p_key, 14));
  select * into o from public.orders where idempotency_key = p_key;
  if found then return o; end if;

  insert into public.token_counters (day, last) values (d, 10)
    on conflict (day) do update set last = public.token_counters.last + 1
    returning last into n;

  insert into public.orders (idempotency_key, token, token_day, type, customer_name, pay_method, status, lines, item_count,
                             subtotal, cgst, sgst, round_off, total, savings, discount_code, customer_phone)
  values (p_key, n::text, d, p_type, nullif(p_name, ''), p_pay,
          case when p_pay = 'upi' then 'pending_payment' else 'awaiting_cash' end,  -- card + cash: paid at the counter
          p_priced -> 'lines', (p_priced ->> 'itemCount')::int,
          (p_priced ->> 'subtotal')::numeric, (p_priced ->> 'cgst')::numeric, (p_priced ->> 'sgst')::numeric,
          (p_priced ->> 'roundOff')::numeric, (p_priced ->> 'total')::numeric, (p_priced ->> 'savings')::numeric,
          nullif(p_priced ->> 'discountCode', ''), nullif(p_phone, ''))
  returning * into o;
  return o;
end;
$$;

revoke execute on function public.place_order(text, text, text, text, jsonb, text) from public, anon, authenticated;

insert into public.schema_migrations (name) values ('0025_first_token') on conflict (name) do nothing;
