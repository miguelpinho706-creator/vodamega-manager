create table public.data_plans (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  data_mb integer not null check (data_mb > 0),
  price_mt numeric(10, 2) not null check (price_mt >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, data_mb)
);

create index data_plans_owner on public.data_plans (user_id, data_mb);

alter table public.data_plans enable row level security;

create policy "Users manage their own data prices while active"
  on public.data_plans for all to authenticated
  using (user_id = (select auth.uid()) and public.has_active_access(user_id))
  with check (user_id = (select auth.uid()) and public.has_active_access(user_id));

revoke all on public.data_plans from anon, authenticated;
grant select, insert, update, delete on public.data_plans to authenticated;
