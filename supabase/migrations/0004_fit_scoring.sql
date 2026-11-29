-- Fit scoring: per-user scoring notes, and when each job was scored.

-- Free text a Claude session reads when scoring, e.g. what is not a fit
-- ("no staff or lead roles", "no clearance") and what counts as a strong match.
alter table public.profiles add column fit_notes text
  check (fit_notes is null or char_length(fit_notes) <= 5000);
grant update (fit_notes) on public.profiles to authenticated;

-- Set with fit_score so a later profile change can mark the score stale.
alter table public.user_jobs add column fit_scored_at timestamptz;

create index user_jobs_unscored_idx on public.user_jobs (user_id)
  where fit_score is null;
