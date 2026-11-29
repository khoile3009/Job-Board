-- Daily fetch: Workable boards, Workday config, compensation and run kinds.

alter table public.companies drop constraint companies_ats_check;
alter table public.companies add constraint companies_ats_check
  check (ats in ('greenhouse','lever','ashby','workday','smartrecruiters','workable','custom'));

-- Board-specific settings. Workday needs {"tenant", "wd", "site"}
-- (board_token holds the tenant). Optional {"search": "engineer"} narrows
-- boards that support server-side search (Workday, SmartRecruiters).
alter table public.companies add column ats_config jsonb;
alter table public.companies add constraint companies_workday_config
  check (
    ats is distinct from 'workday'
    or (ats_config ? 'tenant' and ats_config ? 'wd' and ats_config ? 'site')
  );

create index companies_fetch_idx on public.companies (fetch_method, last_fetched_at);

alter table public.jobs add column compensation text;

-- 'api' = daily job, 'claude' = a Claude session saving crawled jobs.
alter table public.runs add column kind text not null default 'api'
  check (kind in ('api','claude'));
