-- A test run (owner app → System → Technical detail): for half an hour the kiosk places test orders
-- in place of real ones. They are kept here, in tables of their own, so nothing that reads the real
-- orders (takings, reports, invoice numbers, order numbers, customers) can come across one.
-- Nothing existing is changed. Run in Supabase → SQL editor after 0022. Safe to run twice.

-- One row: when the run now on switches itself off (null or in the past: no run).
create table if not exists public.test_run (
  id int primary key check (id = 1),
  until timestamptz
);
insert into public.test_run (id, until) values (1, null) on conflict (id) do nothing;

-- One row per test order: the order as the screens show it, whole.
create table if not exists public.test_orders (
  id uuid primary key,
  key text not null unique,
  day date not null,
  data jsonb not null,
  created_at timestamptz not null default now()
);
create index if not exists test_orders_created on public.test_orders (created_at);

alter table public.test_run enable row level security;
alter table public.test_orders enable row level security;
revoke all on public.test_run, public.test_orders from anon, authenticated;

insert into public.schema_migrations (name) values ('0023_test_run') on conflict (name) do nothing;
