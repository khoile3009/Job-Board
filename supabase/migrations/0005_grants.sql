-- Table privileges for the API roles.
--
-- Projects created without "automatically expose new tables" give anon,
-- authenticated and service_role no access to tables made in the SQL editor,
-- so every API call fails with "permission denied". RLS still decides which
-- rows authenticated users see; these grants only open the tables.
-- Safe to run on any project, including ones that already have the defaults.

grant usage on schema public to authenticated, service_role;

-- Server-side jobs and CLI scripts.
grant all on all tables in schema public to service_role;
grant usage, select on all sequences in schema public to service_role;
alter default privileges in schema public grant all on tables to service_role;
alter default privileges in schema public grant usage, select on sequences to service_role;

-- Signed-in users. Column-level update grants are in 0001, 0002 and 0004.
-- allowed_emails stays closed: only the invite trigger reads it.
grant select on
  public.profiles, public.companies, public.user_companies,
  public.jobs, public.user_jobs, public.goals, public.runs
  to authenticated;
grant insert on public.companies to authenticated;
grant usage on sequence public.companies_id_seq to authenticated;
grant insert, delete on public.user_companies to authenticated;
