-- FlexiMed demo: database, security rules, live updates and file storage.
-- Paste the whole file into Supabase → SQL Editor and click Run. Safe to run more than once.

-- ── Admins (care coordinators and panel doctors using the admin console) ─────────────
create table if not exists public.admins (
  user_id uuid primary key references auth.users on delete cascade,
  name text not null default 'Coordinator',
  role text not null default 'coordinator' check (role in ('coordinator','doctor','owner')),
  created_at timestamptz not null default now()
);
alter table public.admins enable row level security;

create or replace function public.is_admin() returns boolean
language sql stable security definer set search_path = public as
$$ select exists (select 1 from public.admins where user_id = auth.uid()) $$;

drop policy if exists admins_read on public.admins;
create policy admins_read on public.admins for select using (public.is_admin());

-- ── Cases ────────────────────────────────────────────────────────────────────────────
create table if not exists public.cases (
  id uuid primary key default gen_random_uuid(),
  ref text unique not null default ('FM-' || to_char(now(), 'YYMMDD') || '-' || upper(substr(md5(random()::text), 1, 4))),
  patient_id uuid not null default auth.uid() references auth.users on delete cascade,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  status text not null default 'submitted'
    check (status in ('submitted','under_review','plan_ready','accepted','travel','treatment','follow_up','closed')),
  region text, lang text, currency text, partner_code text,
  patient jsonb not null default '{}'::jsonb,
  request jsonb not null default '{}'::jsonb,
  plan jsonb, review jsonb, finance jsonb, travel jsonb, card jsonb,
  demo boolean not null default true
);
create index if not exists cases_patient_idx on public.cases (patient_id);
create index if not exists cases_status_idx on public.cases (status);
alter table public.cases enable row level security;

drop policy if exists cases_select on public.cases;
create policy cases_select on public.cases for select using (patient_id = auth.uid() or public.is_admin());
drop policy if exists cases_insert on public.cases;
create policy cases_insert on public.cases for insert with check (patient_id = auth.uid());
drop policy if exists cases_update on public.cases;
create policy cases_update on public.cases for update using (patient_id = auth.uid() or public.is_admin());
drop policy if exists cases_delete on public.cases;
create policy cases_delete on public.cases for delete using (public.is_admin());

-- Patients can only accept a ready plan and update their own travel, finance and card details.
-- Plans, reviews and every other status change come from the admin console.
create or replace function public.cases_guard() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  new.updated_at := now();
  if public.is_admin() then return new; end if;
  new.plan := old.plan; new.review := old.review; new.patient_id := old.patient_id;
  new.ref := old.ref; new.partner_code := old.partner_code; new.demo := old.demo;
  if new.status is distinct from old.status
     and not (old.status = 'plan_ready' and new.status = 'accepted') then
    new.status := old.status;
  end if;
  return new;
end $$;
drop trigger if exists cases_guard on public.cases;
create trigger cases_guard before update on public.cases for each row execute function public.cases_guard();

-- ── Messages between patient and care coordinator ───────────────────────────────────
create table if not exists public.messages (
  id bigint generated always as identity primary key,
  case_id uuid not null references public.cases on delete cascade,
  sender text not null check (sender in ('patient','coordinator','system')),
  author text,
  body text not null check (length(body) between 1 and 2000),
  created_at timestamptz not null default now()
);
create index if not exists messages_case_idx on public.messages (case_id, created_at);
alter table public.messages enable row level security;
drop policy if exists messages_select on public.messages;
create policy messages_select on public.messages for select using (
  public.is_admin() or exists (select 1 from public.cases c where c.id = case_id and c.patient_id = auth.uid()));
drop policy if exists messages_insert on public.messages;
create policy messages_insert on public.messages for insert with check (
  (public.is_admin() and sender in ('coordinator','system'))
  or (sender = 'patient' and exists (select 1 from public.cases c where c.id = case_id and c.patient_id = auth.uid())));

-- ── Case timeline events (visa letter, pre-authorisation, loan check, …) ────────────
create table if not exists public.case_events (
  id bigint generated always as identity primary key,
  case_id uuid not null references public.cases on delete cascade,
  kind text not null,
  detail jsonb not null default '{}'::jsonb,
  by_admin boolean not null default false,
  created_at timestamptz not null default now()
);
create index if not exists case_events_case_idx on public.case_events (case_id, created_at);
alter table public.case_events enable row level security;
drop policy if exists events_select on public.case_events;
create policy events_select on public.case_events for select using (
  public.is_admin() or exists (select 1 from public.cases c where c.id = case_id and c.patient_id = auth.uid()));
drop policy if exists events_insert on public.case_events;
create policy events_insert on public.case_events for insert with check (
  (public.is_admin() and by_admin) or
  (not by_admin and exists (select 1 from public.cases c where c.id = case_id and c.patient_id = auth.uid())));

-- ── Tele-consultations ──────────────────────────────────────────────────────────────
create table if not exists public.consults (
  id uuid primary key default gen_random_uuid(),
  patient_id uuid not null default auth.uid() references auth.users on delete cascade,
  case_id uuid references public.cases on delete set null,
  patient_name text, specialty text, language text, interpreter boolean default false,
  scheduled_at timestamptz not null,
  room text not null default ('FlexiMed-' || substr(md5(random()::text), 1, 10)),
  status text not null default 'booked' check (status in ('booked','done','cancelled')),
  region text, created_at timestamptz not null default now()
);
alter table public.consults add column if not exists doctor_name text;
alter table public.consults add column if not exists doctor_id text;
alter table public.consults add column if not exists hospital_name text;
alter table public.consults enable row level security;
drop policy if exists consults_select on public.consults;
create policy consults_select on public.consults for select using (patient_id = auth.uid() or public.is_admin());
drop policy if exists consults_insert on public.consults;
create policy consults_insert on public.consults for insert with check (patient_id = auth.uid());
drop policy if exists consults_update on public.consults;
create policy consults_update on public.consults for update using (public.is_admin());

-- ── Region packs (white-label settings edited in the admin console) ────────────────
create table if not exists public.region_packs (
  id text primary key,
  config jsonb not null,
  updated_at timestamptz not null default now()
);
alter table public.region_packs enable row level security;
drop policy if exists packs_read on public.region_packs;
create policy packs_read on public.region_packs for select using (true);
drop policy if exists packs_write on public.region_packs;
create policy packs_write on public.region_packs for all using (public.is_admin()) with check (public.is_admin());

-- ── Live updates ────────────────────────────────────────────────────────────────────
do $$
declare t text;
begin
  foreach t in array array['cases','messages','case_events','consults','region_packs'] loop
    if not exists (select 1 from pg_publication_tables
                   where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t) then
      execute format('alter publication supabase_realtime add table public.%I', t);
    end if;
  end loop;
end $$;

-- ── Medical report uploads (private bucket, one folder per visitor) ────────────────
insert into storage.buckets (id, name, public, file_size_limit)
values ('reports', 'reports', false, 10485760)
on conflict (id) do nothing;
drop policy if exists reports_insert on storage.objects;
create policy reports_insert on storage.objects for insert
  with check (bucket_id = 'reports' and (storage.foldername(name))[1] = auth.uid()::text);
drop policy if exists reports_select on storage.objects;
create policy reports_select on storage.objects for select
  using (bucket_id = 'reports' and ((storage.foldername(name))[1] = auth.uid()::text or public.is_admin()));
drop policy if exists reports_delete on storage.objects;
create policy reports_delete on storage.objects for delete
  using (bucket_id = 'reports' and public.is_admin());

-- ── Housekeeping: clear demo data after the expo (run from the admin console) ──────
create or replace function public.clear_demo_data(older_than_hours int default 0) returns int
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  if not public.is_admin() then raise exception 'not allowed'; end if;
  delete from public.consults where created_at < now() - make_interval(hours => older_than_hours);
  delete from public.cases where demo and created_at < now() - make_interval(hours => older_than_hours);
  get diagnostics n = row_count;
  -- Uploaded files are removed by the admin console through the Storage API.
  return n;
end $$;

-- ── Make yourself an admin ──────────────────────────────────────────────────────────
-- 1. Supabase → Authentication → Users → Add user → create your own email and password.
-- 2. Replace the email below with that email, then run just these two lines.
-- insert into public.admins (user_id, name, role)
--   select id, 'Ashutosh Priyadarshi', 'owner' from auth.users where email = 'ashutosh.p@ehealthflex.com'
--   on conflict (user_id) do nothing;
