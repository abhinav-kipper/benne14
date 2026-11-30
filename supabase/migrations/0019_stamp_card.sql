-- The stamp card: a customer's number collects a stamp each visit, and every fifth visit a dish is free.
-- The card itself is worked out from the orders (lib/loyalty.ts); nothing about stamps is stored.
-- Run in Supabase → SQL editor after 0018. Safe to run twice.

-- The owner's switch (off unless the owner turns it on), and the day it was first turned on:
-- only orders from that day on count towards a card.
alter table public.kiosk_settings add column if not exists stamps boolean not null default false;
alter table public.kiosk_settings add column if not exists stamps_since date;

-- With the card on, the number is for the card, and offers on WhatsApp are a tick box of their own.
-- One row per number: the latest answer. A number with no row was taken when the box itself said
-- "offers", so it agreed.
create table if not exists public.offer_consents (
  phone text primary key check (phone ~ '^[6-9][0-9]{9}$'),
  ok boolean not null,
  updated_at timestamptz not null default now()
);
alter table public.offer_consents enable row level security;
revoke all on public.offer_consents from anon, authenticated;

insert into public.schema_migrations (name) values ('0019_stamp_card') on conflict (name) do nothing;
