-- Counting stock (cans of cold drink): how many of a dish are left. Empty (null) = not counted, as
-- for every dosa. Paying an order takes its counted dishes off, in the same transaction as the
-- payment; never below 0. At 0 the kiosk shows the dish as sold out (lib/menu.ts).
-- Run in Supabase → SQL editor after 0022. Safe to run twice.

alter table public.menu_overrides add column if not exists stock integer
  check (stock is null or stock between 0 and 9999);

create or replace function public.orders_stock() returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  -- the moment an order is paid (the same moment it gets its invoice number), and only then
  if old.paid_at is null and new.paid_at is not null then
    update public.menu_overrides m
      set stock = greatest(m.stock - l.qty, 0), updated_at = now()
      from (
        select x ->> 'itemId' as item_id, sum((x ->> 'qty')::int) as qty
        from jsonb_array_elements(new.lines) x
        group by 1
      ) l
      where m.item_id = l.item_id and m.stock is not null;
  end if;
  return new;
end;
$$;

drop trigger if exists orders_stock on public.orders;
create trigger orders_stock after update on public.orders
  for each row execute function public.orders_stock();

insert into public.schema_migrations (name) values ('0024_stock') on conflict (name) do nothing;
