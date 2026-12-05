-- The owner's counts of the food left in the store (owner app → Money): what it was worth at the end
-- of a day. The app estimates the food still in the store from what was bought (lib/stock.ts); a
-- count corrects that estimate. Nothing here touches orders or takings.
-- Run in Supabase → SQL editor after 0025. Safe to run twice.

create table if not exists public.stock_counts (
  day date primary key,
  amount int not null check (amount between 0 and 10000000),
  updated_at timestamptz not null default now()
);

alter table public.stock_counts enable row level security;
revoke all on public.stock_counts from anon, authenticated;

insert into public.schema_migrations (name) values ('0026_stock_counts') on conflict (name) do nothing;
