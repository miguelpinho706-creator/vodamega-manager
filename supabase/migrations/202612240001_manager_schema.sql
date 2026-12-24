create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  email text,
  phone_number text,
  role text not null default 'user' check (role in ('user', 'admin')),
  blocked boolean not null default false,
  expires_at timestamptz not null default now(),
  can_transfer boolean not null default true,
  created_at timestamptz not null default now()
);

create table public.linked_phone_numbers (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  phone_number text not null,
  created_at timestamptz not null default now(),
  unique (user_id, phone_number)
);

create unique index linked_phone_numbers_unique_owner
  on public.linked_phone_numbers (phone_number);

create table public.transactions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  description text not null,
  phone_number text,
  amount integer,
  status text not null check (status in ('pending', 'completed', 'failed', 'received')),
  provider_reference text,
  created_at timestamptz not null default now()
);

create table public.activity_logs (
  id uuid primary key default gen_random_uuid(),
  actor_id uuid references public.profiles (id) on delete set null,
  subject_user_id uuid references public.profiles (id) on delete set null,
  action text not null,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create unique index profiles_phone_number_unique
  on public.profiles (phone_number)
  where phone_number is not null;
create index activity_logs_subject_created on public.activity_logs (subject_user_id, created_at desc);
create index transactions_user_created on public.transactions (user_id, created_at desc);

create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.profiles
    where id = (select auth.uid())
      and role = 'admin'
      and not blocked
      and expires_at > now()
  );
$$;

create or replace function public.has_active_access(p_user_id uuid default auth.uid())
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.profiles
    where id = p_user_id
      and (id = (select auth.uid()) or public.is_admin())
      and not blocked
      and expires_at > now()
  );
$$;

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_phone text := nullif(regexp_replace(coalesce(new.raw_user_meta_data ->> 'phone_number', ''), '[[:space:]-]', '', 'g'), '');
begin
  if v_phone is not null and v_phone !~ '^\+?2588[2-7][0-9]{7}$' then
    raise exception 'Enter a valid Mozambique mobile number';
  end if;
  insert into public.profiles (id, email, phone_number)
  values (new.id, new.email, v_phone);

  if v_phone is not null then
    insert into public.linked_phone_numbers (user_id, phone_number)
    values (new.id, v_phone)
    on conflict do nothing;
  end if;
  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute procedure public.handle_new_user();

create or replace function public.add_my_phone_number(p_phone_number text)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_phone text := regexp_replace(coalesce(p_phone_number, ''), '[[:space:]-]', '', 'g');
  v_id uuid;
begin
  if auth.uid() is null or not public.has_active_access(auth.uid()) then
    raise exception 'Active account access is required';
  end if;
  if v_phone !~ '^\+?2588[2-7][0-9]{7}$' then
    raise exception 'Enter a valid Mozambique mobile number';
  end if;
  insert into public.linked_phone_numbers (user_id, phone_number)
  values (auth.uid(), v_phone)
  returning id into v_id;

  insert into public.activity_logs (actor_id, subject_user_id, action, details)
  values (auth.uid(), auth.uid(), 'phone_number_added', jsonb_build_object('phone_number', v_phone));
  return v_id;
end;
$$;

create or replace function public.admin_grant_access(p_user_id uuid, p_days integer)
returns timestamptz
language plpgsql
security definer
set search_path = public
as $$
declare
  v_expires_at timestamptz;
begin
  if not public.is_admin() then raise exception 'Administrator authorization required'; end if;
  if p_days not in (1, 7, 15, 30, 60, 90, 365) then raise exception 'Unsupported access duration'; end if;
  update public.profiles
  set expires_at = now() + make_interval(days => p_days), blocked = false
  where id = p_user_id
  returning expires_at into v_expires_at;
  if v_expires_at is null then raise exception 'User account not found'; end if;
  insert into public.activity_logs (actor_id, subject_user_id, action, details)
  values (auth.uid(), p_user_id, 'access_granted', jsonb_build_object('days', p_days, 'expires_at', v_expires_at));
  return v_expires_at;
end;
$$;

create or replace function public.admin_set_blocked(p_user_id uuid, p_blocked boolean)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.is_admin() then raise exception 'Administrator authorization required'; end if;
  update public.profiles set blocked = p_blocked where id = p_user_id;
  if not found then raise exception 'User account not found'; end if;
  insert into public.activity_logs (actor_id, subject_user_id, action, details)
  values (auth.uid(), p_user_id, case when p_blocked then 'account_blocked' else 'account_unblocked' end, '{}'::jsonb);
end;
$$;

create or replace function public.admin_set_transfer_permission(p_user_id uuid, p_enabled boolean)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.is_admin() then raise exception 'Administrator authorization required'; end if;
  update public.profiles set can_transfer = p_enabled where id = p_user_id;
  if not found then raise exception 'User account not found'; end if;
  insert into public.activity_logs (actor_id, subject_user_id, action, details)
  values (auth.uid(), p_user_id, 'transfer_permission_changed', jsonb_build_object('enabled', p_enabled));
end;
$$;

alter table public.profiles enable row level security;
alter table public.linked_phone_numbers enable row level security;
alter table public.transactions enable row level security;
alter table public.activity_logs enable row level security;

create policy "Profiles are visible to their owner or admins"
  on public.profiles for select to authenticated
  using (id = (select auth.uid()) or public.is_admin());

create policy "Users can view their linked numbers"
  on public.linked_phone_numbers for select to authenticated
  using ((user_id = (select auth.uid()) and public.has_active_access(user_id)) or public.is_admin());

create policy "Users can view their transactions"
  on public.transactions for select to authenticated
  using ((user_id = (select auth.uid()) and public.has_active_access(user_id)) or public.is_admin());

create policy "Admins can view activity logs"
  on public.activity_logs for select to authenticated
  using (public.is_admin());

revoke all on public.profiles, public.linked_phone_numbers, public.transactions, public.activity_logs from anon;
revoke all on public.profiles, public.linked_phone_numbers, public.transactions, public.activity_logs from authenticated;
grant select on public.profiles, public.linked_phone_numbers, public.transactions, public.activity_logs to authenticated;

revoke all on function public.handle_new_user() from public, anon, authenticated;
revoke all on function public.is_admin() from public, anon;
revoke all on function public.has_active_access(uuid) from public, anon;
revoke all on function public.add_my_phone_number(text) from public, anon;
revoke all on function public.admin_grant_access(uuid, integer) from public, anon;
revoke all on function public.admin_set_blocked(uuid, boolean) from public, anon;
revoke all on function public.admin_set_transfer_permission(uuid, boolean) from public, anon;
grant execute on function public.is_admin() to authenticated;
grant execute on function public.has_active_access(uuid) to authenticated;
grant execute on function public.add_my_phone_number(text) to authenticated;
grant execute on function public.admin_grant_access(uuid, integer) to authenticated;
grant execute on function public.admin_set_blocked(uuid, boolean) to authenticated;
grant execute on function public.admin_set_transfer_permission(uuid, boolean) to authenticated;
