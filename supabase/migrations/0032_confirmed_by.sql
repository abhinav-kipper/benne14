-- Who confirmed a card or cash payment at the counter, or cancelled the order there: the staff's
-- counter app (/counter) or the owner app. Set once, with the move, and never changed afterwards;
-- the order's history line says which. Takings, invoice numbers and every report are unchanged.
-- Run in Supabase → SQL editor after 0031. Safe to run twice.

alter table public.orders add column if not exists confirmed_by text;
alter table public.orders drop constraint if exists orders_confirmed_by_check;
alter table public.orders add constraint orders_confirmed_by_check
  check (confirmed_by is null or confirmed_by in ('owner', 'counter'));

-- Once recorded, who confirmed stays (a separate guard, so 0007's guard is left as it is).
create or replace function public.orders_confirmed_guard() returns trigger
language plpgsql as $$
begin
  if old.confirmed_by is not null and new.confirmed_by is distinct from old.confirmed_by then
    raise exception 'Order %: who confirmed it cannot be changed', old.token using errcode = 'P0001';
  end if;
  return new;
end;
$$;
drop trigger if exists orders_confirmed_guard on public.orders;
create trigger orders_confirmed_guard before update on public.orders
  for each row execute function public.orders_confirmed_guard();

-- The log from 0007, plus: a move that records who confirmed it says "Counter app" or "Owner app".
create or replace function public.orders_log() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    insert into public.order_events (order_id, kind, to_status) values (new.id, 'placed', new.status);
  else
    if new.status is distinct from old.status then
      insert into public.order_events (order_id, kind, from_status, to_status, note)
        values (new.id, 'status', old.status, new.status,
                case when old.pay_ref is null and new.pay_ref is not null
                     then initcap(new.pay_gateway) || ' ' || new.pay_ref
                          || coalesce(' · UPI ref ' || new.pay_bank_ref, '')
                     when old.confirmed_by is null and new.confirmed_by is not null
                     then case new.confirmed_by when 'counter' then 'Counter app' else 'Owner app' end end);
    end if;
    if old.refunded_at is null and new.refunded_at is not null then
      insert into public.order_events (order_id, kind, note)
        values (new.id, 'refund', '₹' || trim(to_char(new.refund_amount, 'FM999999990')) || ' · ' || new.refund_reason);
    end if;
  end if;
  return null;
end;
$$;
revoke execute on function public.orders_log() from public, anon, authenticated;
revoke execute on function public.orders_confirmed_guard() from public, anon, authenticated;

insert into public.schema_migrations (name) values ('0032_confirmed_by') on conflict (name) do nothing;
