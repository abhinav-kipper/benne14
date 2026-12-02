-- Money out (owner app → Money): what the shop buys, what it pays every month, and the days nothing
-- was bought. Takings come from the orders; nothing here touches them.
-- Run in Supabase → SQL editor after 0020. Safe to run twice.

-- Things the owner added to the list of what the shop buys (the usual ones are in the app's code).
create table if not exists public.spend_items (
  id text primary key check (id ~ '^i-[a-z0-9]{6,12}$'),
  name text not null check (length(name) between 1 and 32),
  kind text not null check (kind in ('food', 'gas', 'packaging', 'cleaning', 'repairs', 'other')),
  unit text check (unit in ('kg', 'litre', 'piece', 'packet')),
  created_at timestamptz not null default now()
);

-- One row per thing bought. The lines of one trip share its key and were saved together.
create table if not exists public.spends (
  trip text not null check (trip ~ '^[a-z0-9-]{8,40}$'),
  line int not null check (line between 0 and 29),
  day date not null,
  item_id text not null,
  name text not null,
  kind text not null check (kind in ('food', 'gas', 'packaging', 'cleaning', 'repairs', 'other')),
  qty numeric(12, 3) check (qty is null or qty > 0),
  unit text check (unit in ('kg', 'g', 'litre', 'ml', 'piece', 'packet')),
  amount int not null check (amount between 1 and 1000000),
  paid_with text not null check (paid_with in ('upi', 'cash', 'card', 'owes')),
  buyer text check (buyer is null or length(buyer) between 1 and 24),
  created_at timestamptz not null default now(),
  primary key (trip, line)
);
create index if not exists spends_day on public.spends (day);

-- Rent, salaries and bills: what each comes to a month.
create table if not exists public.monthly_costs (
  id text primary key check (id ~ '^m-[a-z0-9]{6,12}$'),
  name text not null check (length(name) between 1 and 32),
  kind text not null check (kind in ('rent', 'staff', 'bills', 'other')),
  amount int not null check (amount between 0 and 10000000),
  varies boolean not null default false,
  updated_at timestamptz not null default now()
);

-- Days the owner said nothing was bought, so the app stops asking about them.
create table if not exists public.spend_quiet_days (
  day date primary key,
  created_at timestamptz not null default now()
);

alter table public.spend_items enable row level security;
alter table public.spends enable row level security;
alter table public.monthly_costs enable row level security;
alter table public.spend_quiet_days enable row level security;
revoke all on public.spend_items, public.spends, public.monthly_costs, public.spend_quiet_days from anon, authenticated;

insert into public.schema_migrations (name) values ('0021_money') on conflict (name) do nothing;
