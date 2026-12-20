-- Pranish Stock Verification Studio — Supabase schema
-- Paste this into Supabase Dashboard -> SQL Editor -> Run.

create table if not exists public.stock_studio_state (
  id text primary key,
  state jsonb not null,
  updated_by text,
  updated_at timestamptz not null default now()
);

-- Automatically update updated_at on every write.
create or replace function public.set_stock_studio_updated_at()
returns trigger
language plpgsql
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
-- Note: For private multi-user security later, change `to anon, authenticated`
-- to `to authenticated` and add Supabase Auth login.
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

-- Enable Realtime so edits sync live across all open devices.
do $$
begin
  alter publication supabase_realtime add table public.stock_studio_state;
exception
  when duplicate_object then null;
end;
$$;
