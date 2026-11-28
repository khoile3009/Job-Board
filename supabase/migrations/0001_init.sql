-- Job tracker v1 schema.
-- Users: allowlisted emails only. Each user owns their profile, followed
-- companies, per-job status and goals. Companies and job postings are shared
-- so a board is fetched once even if several people follow it.
-- Writes to companies/jobs/runs come from the daily job (service role),
-- which bypasses RLS.

-- ---------------------------------------------------------------------------
-- Invite list
-- ---------------------------------------------------------------------------
create table public.allowed_emails (
  email text primary key check (email = lower(email)),
  added_at timestamptz not null default now()
);
alter table public.allowed_emails enable row level security;
-- No policies: only the service role and SQL editor can read or change it.

-- ---------------------------------------------------------------------------
-- Profiles (one per user, created on sign-up)
-- ---------------------------------------------------------------------------
create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  email text not null,
  display_name text,
  experience_years numeric(4,1),
  target_titles text[] not null default '{}',
  title_include text[] not null default '{}',
  title_exclude text[] not null default '{}',
  -- e.g. {"remote": true, "cities": ["Austin"]}
  location_rules jsonb not null default '{"remote": true, "cities": []}',
  resume text,
  share_with_household boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.profiles enable row level security;

create policy "profiles: signed-in users read all"
  on public.profiles for select to authenticated using (true);
create policy "profiles: update own"
  on public.profiles for update to authenticated
  using (id = (select auth.uid())) with check (id = (select auth.uid()));

revoke update on public.profiles from authenticated;
grant update (
  display_name, experience_years, target_titles, title_include, title_exclude,
  location_rules, resume, share_with_household
) on public.profiles to authenticated;

-- Shared updated_at helper.
create or replace function public.touch_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

create trigger profiles_touch
  before update on public.profiles
  for each row execute function public.touch_updated_at();

-- Block sign-ups that are not on the invite list.
create or replace function public.check_invite()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not exists (
    select 1 from public.allowed_emails a where a.email = lower(new.email)
  ) then
    raise exception 'Email is not on the invite list'
      using errcode = 'P0001';
  end if;
  return new;
end;
$$;

-- Create the profile and default goals once the user row exists.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, email) values (new.id, lower(new.email));
  insert into public.goals (user_id) values (new.id);
  return new;
end;
$$;

-- ---------------------------------------------------------------------------
-- Companies (shared catalog)
-- ---------------------------------------------------------------------------
create table public.companies (
  id bigint generated always as identity primary key,
  name text not null,
  -- null until resolved by the daily job
  ats text check (ats in ('greenhouse','lever','ashby','workday','smartrecruiters','custom')),
  board_token text,
  careers_url text,
  fetch_method text check (fetch_method in ('api','claude')),
  status text not null default 'pending' check (status in ('pending','active','failed','paused')),
  last_fetched_at timestamptz,
  last_error text,
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  unique (ats, board_token)
);
create unique index companies_name_lower_idx on public.companies (lower(name));
alter table public.companies enable row level security;

create policy "companies: signed-in users read all"
  on public.companies for select to authenticated using (true);
-- Anyone signed in can add a company by name; the daily job resolves it.
create policy "companies: signed-in users add pending"
  on public.companies for insert to authenticated
  with check (
    created_by = (select auth.uid())
    and status = 'pending'
    and ats is null and board_token is null and fetch_method is null
  );

create table public.user_companies (
  user_id uuid not null references auth.users (id) on delete cascade,
  company_id bigint not null references public.companies (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, company_id)
);
alter table public.user_companies enable row level security;

create policy "user_companies: signed-in users read all"
  on public.user_companies for select to authenticated using (true);
create policy "user_companies: add own"
  on public.user_companies for insert to authenticated
  with check (user_id = (select auth.uid()));
create policy "user_companies: remove own"
  on public.user_companies for delete to authenticated
  using (user_id = (select auth.uid()));

-- ---------------------------------------------------------------------------
-- Job postings (shared) and per-user tracking
-- ---------------------------------------------------------------------------
create table public.jobs (
  id bigint generated always as identity primary key,
  company_id bigint not null references public.companies (id) on delete cascade,
  external_id text not null,
  title text not null,
  location text,
  -- null = unknown; set from structured data or the description
  remote boolean,
  url text not null,
  description text,
  posted_at timestamptz,
  first_seen_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  closed_at timestamptz,
  unique (company_id, external_id)
);
create index jobs_open_idx on public.jobs (company_id) where closed_at is null;
alter table public.jobs enable row level security;

create policy "jobs: signed-in users read all"
  on public.jobs for select to authenticated using (true);

create table public.user_jobs (
  user_id uuid not null references auth.users (id) on delete cascade,
  job_id bigint not null references public.jobs (id) on delete cascade,
  status text not null default 'new' check (status in (
    'new','interested','applied','screening','interviewing',
    'offer','rejected','not-interested','archived'
  )),
  fit_score smallint check (fit_score between 0 and 100),
  fit_reason text,
  location_ok boolean,
  notes text,
  reviewed_at timestamptz,
  applied_at timestamptz,
  status_updated_at timestamptz,
  created_at timestamptz not null default now(),
  primary key (user_id, job_id)
);
create index user_jobs_user_status_idx on public.user_jobs (user_id, status);
alter table public.user_jobs enable row level security;

create policy "user_jobs: read own or shared"
  on public.user_jobs for select to authenticated
  using (
    user_id = (select auth.uid())
    or exists (
      select 1 from public.profiles p
      where p.id = user_jobs.user_id and p.share_with_household
    )
  );
create policy "user_jobs: update own"
  on public.user_jobs for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
-- No insert/delete for users: the daily job creates rows; nothing is deleted.

-- Users may only change status and notes. Scores and timestamps are managed
-- by the daily job and the trigger below.
revoke update on public.user_jobs from authenticated;
grant update (status, notes) on public.user_jobs to authenticated;

-- Record when a job was first reviewed (left "new") and first applied to.
create or replace function public.user_jobs_status_times()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.status is distinct from old.status then
    new.status_updated_at := now();
    if old.status = 'new' and new.reviewed_at is null then
      new.reviewed_at := now();
    end if;
    if new.status in ('applied','screening','interviewing','offer')
       and new.applied_at is null then
      new.applied_at := now();
    end if;
  end if;
  return new;
end;
$$;

create trigger user_jobs_status_times
  before update on public.user_jobs
  for each row execute function public.user_jobs_status_times();

-- ---------------------------------------------------------------------------
-- Daily goals
-- ---------------------------------------------------------------------------
create table public.goals (
  user_id uuid primary key references auth.users (id) on delete cascade,
  apply_per_day smallint not null default 3 check (apply_per_day between 0 and 100),
  review_per_day smallint not null default 10 check (review_per_day between 0 and 500),
  updated_at timestamptz not null default now()
);
alter table public.goals enable row level security;

create policy "goals: read own or shared"
  on public.goals for select to authenticated
  using (
    user_id = (select auth.uid())
    or exists (
      select 1 from public.profiles p
      where p.id = goals.user_id and p.share_with_household
    )
  );
create policy "goals: update own"
  on public.goals for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

revoke update on public.goals from authenticated;
grant update (apply_per_day, review_per_day) on public.goals to authenticated;

create trigger goals_touch
  before update on public.goals
  for each row execute function public.touch_updated_at();

-- ---------------------------------------------------------------------------
-- Daily run log
-- ---------------------------------------------------------------------------
create table public.runs (
  id bigint generated always as identity primary key,
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  status text not null default 'running' check (status in ('running','ok','partial','failed')),
  stats jsonb not null default '{}',
  error text
);
alter table public.runs enable row level security;

create policy "runs: signed-in users read all"
  on public.runs for select to authenticated using (true);

-- ---------------------------------------------------------------------------
-- Sign-up triggers
-- ---------------------------------------------------------------------------
create trigger on_auth_user_check_invite
  before insert on auth.users
  for each row execute function public.check_invite();

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- Trigger functions are not meant to be called directly through the API.
revoke execute on function public.check_invite() from public, anon, authenticated;
revoke execute on function public.handle_new_user() from public, anon, authenticated;
revoke execute on function public.touch_updated_at() from public, anon, authenticated;
revoke execute on function public.user_jobs_status_times() from public, anon, authenticated;
