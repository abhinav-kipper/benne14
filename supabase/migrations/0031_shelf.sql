-- The store and the fridge (owner app → Today → Store, docs/store.md): the owner's things, every
-- count, buy, batch made and throw-away, the fridge's tubs, which shelves have been set up, and the
-- reminders sent. The usual things are in the app's code (lib/shelf-things.ts). Nothing here touches
-- orders, payments, takings or the Money tab.
-- Run in Supabase → SQL editor after 0030. Safe to run twice.

-- Things the owner added, and changes to the usual ones (same id): renamed, moved, taken off.
create table if not exists public.shelf_things (
  id text primary key check (id ~ '^[a-z0-9-]{2,32}$'),
  shelf text not null check (shelf in ('packaging', 'cutlery', 'kitchen', 'dry', 'spices', 'batter', 'chutney', 'tea')),
  name text not null check (length(name) between 1 and 30),
  pic text not null check (pic ~ '^[a-z]{2,12}$'),
  unit text not null check (unit in ('pc', 'g', 'ml')),
  step int not null check (step between 1 and 100000),
  pos int not null default 0 check (pos between 0 and 999),
  hidden boolean not null default false,
  updated_at timestamptz not null default now()
);

-- One count, buy, batch made or throw-away. The key makes each save happen once however often it
-- is sent; a change that saves several (a whole shelf counted) uses `key:thing` for each.
create table if not exists public.shelf_moves (
  key text primary key check (key ~ '^[A-Za-z0-9_:-]{8,100}$'),
  thing text not null check (thing ~ '^[a-z0-9-]{2,32}$'),
  kind text not null check (kind in ('count', 'bought', 'made', 'threw')),
  qty bigint not null check (qty between 0 and 1000000),
  paid int check (paid between 0 and 1000000),
  why text check (why in ('spoiled', 'broken', 'spilled')),
  by text check (length(by) between 1 and 24),
  at timestamptz not null default now()
);
create index if not exists shelf_moves_at on public.shelf_moves (at);

-- A tub in the fridge: what is in it, the night it was made (its tape colour) and when it was emptied.
create table if not exists public.shelf_tubs (
  id text primary key check (id ~ '^[A-Za-z0-9_-]{8,64}$'),
  thing text not null check (thing ~ '^[a-z0-9-]{2,32}$'),
  day date not null,
  qty bigint not null check (qty between 0 and 1000000),
  pos int not null default 0 check (pos between 0 and 999),
  gone timestamptz,
  by text check (length(by) between 1 and 24),
  at timestamptz not null default now()
);
create index if not exists shelf_tubs_gone on public.shelf_tubs (gone);

-- Small facts the store keeps: when each shelf's setup was finished.
create table if not exists public.shelf_marks (
  key text primary key check (key ~ '^[a-z0-9:-]{2,40}$'),
  value text not null check (length(value) <= 40),
  at timestamptz not null default now()
);

-- Each reminder goes once a day, whichever server sends it.
create table if not exists public.shelf_sent (
  day date not null,
  kind text not null check (kind ~ '^[a-z0-9-]{2,24}$'),
  at timestamptz not null default now(),
  primary key (day, kind)
);

alter table public.shelf_things enable row level security;
alter table public.shelf_moves enable row level security;
alter table public.shelf_tubs enable row level security;
alter table public.shelf_marks enable row level security;
alter table public.shelf_sent enable row level security;
revoke all on public.shelf_things, public.shelf_moves, public.shelf_tubs, public.shelf_marks, public.shelf_sent
  from anon, authenticated;

insert into public.schema_migrations (name) values ('0031_shelf') on conflict (name) do nothing;
