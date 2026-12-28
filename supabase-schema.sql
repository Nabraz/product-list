-- Pranish Stock Verification Studio — Hardened Supabase Schema
-- Paste this into Supabase Dashboard -> SQL Editor -> Run.
-- Safe to re-run (idempotent migrations, constraints, and indexes).

create table if not exists public.stock_studio_state (
  id text primary key,
  state jsonb not null,
  updated_by text,
  updated_at timestamptz not null default now()
);

-- Automatically update updated_at on every write (hardened search_path).
create or replace function public.set_stock_studio_updated_at()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists trg_stock_studio_updated_at on public.stock_studio_state;
create trigger trg_stock_studio_updated_at
  before insert or update on public.stock_studio_state
  for each row execute function public.set_stock_studio_updated_at();

-- Enable Row Level Security.
alter table public.stock_studio_state enable row level security;

-- Store-app policies: allow read/write for the shared studio document.
-- SECURITY NOTE: Before exposing publicly, enable Supabase Auth and replace
-- `to anon, authenticated` with `to authenticated` (see bottom of file).
drop policy if exists "stock_studio_read" on public.stock_studio_state;
create policy "stock_studio_read"
  on public.stock_studio_state
  for select
  to anon, authenticated
  using (id = 'default');

drop policy if exists "stock_studio_insert" on public.stock_studio_state;
create policy "stock_studio_insert"
  on public.stock_studio_state
  for insert
  to anon, authenticated
  with check (id = 'default');

drop policy if exists "stock_studio_update" on public.stock_studio_state;
create policy "stock_studio_update"
  on public.stock_studio_state
  for update
  to anon, authenticated
  using (id = 'default')
  with check (id = 'default');

do $$
begin
  alter publication supabase_realtime add table public.stock_studio_state;
exception
  when duplicate_object then null;
end;
$$;

-- ==================== SECOND HAND DEVICES ====================
-- Used by index.html (Second Hand DB tab).

create table if not exists public.second_hand_devices (
  id uuid primary key default gen_random_uuid(),
  branch text not null default 'Main Branch',
  brand text not null default 'iPhone',
  type text not null default 'iPhone',
  acquired_date text,
  product_name text not null,
  cost_price numeric not null default 0 check (cost_price >= 0),
  expected_sales_price numeric not null default 0 check (expected_sales_price >= 0),
  imei text,
  color text,
  battery_health numeric not null default 0 check (battery_health >= 0 and battery_health <= 100),
  other_info text,
  status text not null default 'available' check (status in ('available', 'sold')),
  sold_date text,
  sold_price numeric check (sold_price is null or sold_price >= 0),
  sold_details text,
  created_at timestamptz not null default now()
);

-- Safe migrations for existing installations.
alter table public.second_hand_devices add column if not exists status text not null default 'available';
alter table public.second_hand_devices add column if not exists sold_date text;
alter table public.second_hand_devices add column if not exists sold_price numeric;
alter table public.second_hand_devices add column if not exists sold_details text;

-- Performance indexes.
create index if not exists idx_second_hand_status_created
  on public.second_hand_devices (status, created_at desc);
create index if not exists idx_second_hand_branch
  on public.second_hand_devices (branch);

alter table public.second_hand_devices enable row level security;

drop policy if exists "second_hand_read" on public.second_hand_devices;
create policy "second_hand_read"
  on public.second_hand_devices
  for select
  to anon, authenticated
  using (true);

drop policy if exists "second_hand_insert" on public.second_hand_devices;
create policy "second_hand_insert"
  on public.second_hand_devices
  for insert
  to anon, authenticated
  with check (true);

drop policy if exists "second_hand_update" on public.second_hand_devices;
create policy "second_hand_update"
  on public.second_hand_devices
  for update
  to anon, authenticated
  using (true)
  with check (true);

drop policy if exists "second_hand_delete" on public.second_hand_devices;
create policy "second_hand_delete"
  on public.second_hand_devices
  for delete
  to anon, authenticated
  using (true);

do $$
begin
  alter publication supabase_realtime add table public.second_hand_devices;
exception
  when duplicate_object then null;
end;
$$;

-- ==================== GENERATED DOCUMENTS ====================
-- Used by DocumentGenerator.html (Receipts, Quotations, Samsung EMI Quotes).

create table if not exists public.generated_documents (
  id text primary key,
  doc_type text not null check (doc_type in ('receipt', 'quotation', 'emi')),
  voucher text not null,
  branch text,
  data jsonb not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_generated_documents_type_branch
  on public.generated_documents (doc_type, branch);
create index if not exists idx_generated_documents_created_at
  on public.generated_documents (created_at asc);

create or replace function public.set_generated_documents_updated_at()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists trg_generated_documents_updated_at on public.generated_documents;
create trigger trg_generated_documents_updated_at
  before insert or update on public.generated_documents
  for each row execute function public.set_generated_documents_updated_at();

alter table public.generated_documents enable row level security;

drop policy if exists "generated_documents_read" on public.generated_documents;
create policy "generated_documents_read"
  on public.generated_documents
  for select
  to anon, authenticated
  using (true);

drop policy if exists "generated_documents_insert" on public.generated_documents;
create policy "generated_documents_insert"
  on public.generated_documents
  for insert
  to anon, authenticated
  with check (true);

drop policy if exists "generated_documents_update" on public.generated_documents;
create policy "generated_documents_update"
  on public.generated_documents
  for update
  to anon, authenticated
  using (true)
  with check (true);

drop policy if exists "generated_documents_delete" on public.generated_documents;
create policy "generated_documents_delete"
  on public.generated_documents
  for delete
  to anon, authenticated
  using (true);

do $$
begin
  alter publication supabase_realtime add table public.generated_documents;
exception
  when duplicate_object then null;
end;
$$;

-- ==================== PRODUCTION AUTH HARDENING TEMPLATE ====================
-- Recommended before public deployment: enable Supabase Auth (Email/Magic Link)
-- and run the block below to lock all three tables to signed-in staff accounts.
--
-- drop policy if exists "stock_studio_read" on public.stock_studio_state;
-- drop policy if exists "stock_studio_insert" on public.stock_studio_state;
-- drop policy if exists "stock_studio_update" on public.stock_studio_state;
-- create policy "stock_studio_auth_all" on public.stock_studio_state
--   for all to authenticated using (id = 'default') with check (id = 'default');
--
-- drop policy if exists "second_hand_read" on public.second_hand_devices;
-- drop policy if exists "second_hand_insert" on public.second_hand_devices;
-- drop policy if exists "second_hand_update" on public.second_hand_devices;
-- drop policy if exists "second_hand_delete" on public.second_hand_devices;
-- create policy "second_hand_auth_all" on public.second_hand_devices
--   for all to authenticated using (true) with check (true);
--
-- drop policy if exists "generated_documents_read" on public.generated_documents;
-- drop policy if exists "generated_documents_insert" on public.generated_documents;
-- drop policy if exists "generated_documents_update" on public.generated_documents;
-- drop policy if exists "generated_documents_delete" on public.generated_documents;
-- create policy "generated_documents_auth_all" on public.generated_documents
--   for all to authenticated using (true) with check (true);
