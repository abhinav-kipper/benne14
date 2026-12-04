-- WhatsApp messages to customers (lib/whatsapp.ts): the bill once an order is paid, and one review
-- request after the food is handed over. Nothing existing is changed.
-- Run in Supabase → SQL editor after 0023. Safe to run twice.

-- One row: the owner's two switches (both off until the owner turns them on), and the day the bill
-- was first switched on (from then the kiosk's number box says "bill", not "offers").
create table if not exists public.wa_settings (
  id int primary key check (id = 1),
  bill boolean not null default false,
  review boolean not null default false,
  since date
);
insert into public.wa_settings (id) values (1) on conflict (id) do nothing;

-- One row per message: queued when the order is placed, then sent, failed or skipped. The primary
-- key is what makes a message go once: an order has one bill and one review request at most.
create table if not exists public.wa_messages (
  order_id uuid not null,
  kind text not null check (kind in ('bill', 'review')),
  phone text not null check (phone ~ '^[6-9][0-9]{9}$'),
  status text not null default 'queued' check (status in ('queued', 'sending', 'sent', 'failed', 'skipped')),
  error text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (order_id, kind)
);
create index if not exists wa_messages_created on public.wa_messages (created_at);
-- One review request per number, ever: a second one cannot even start going out.
create unique index if not exists wa_messages_one_review on public.wa_messages (phone)
  where kind = 'review' and status in ('sending', 'sent');

alter table public.wa_settings enable row level security;
alter table public.wa_messages enable row level security;
revoke all on public.wa_settings, public.wa_messages from anon, authenticated;

insert into public.schema_migrations (name) values ('0024_whatsapp') on conflict (name) do nothing;
