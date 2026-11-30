import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { ExternalLink } from "@/components/icons";
import { cardCls, linkButtonCls, secondaryButtonCls } from "@/components/ui";
import { filtersHref, isFiltered, parseFilters, type Filters } from "@/lib/filters";
import { OPEN_STATUSES, type Status } from "@/lib/jobs";
import { startOfToday, timeZone } from "@/lib/time";
import { FilterBar } from "./filters";
import { JobNotes, StatusSelect } from "./job-controls";

const PAGE_SIZE = 50;

type Supabase = Awaited<ReturnType<typeof requireUser>>["supabase"];

type JobRowData = {
  job_id: number;
  status: Status;
  notes: string | null;
  fit_score: number | null;
  fit_reason: string | null;
  location_ok: boolean | null;
  created_at: string;
  jobs: {
    title: string;
    location: string | null;
    remote: boolean | null;
    url: string;
    posted_at: string | null;
    closed_at: string | null;
    compensation: string | null;
    company_id: number;
    companies: { name: string } | null;
  };
};

async function loadJobs(supabase: Supabase, userId: string, f: Filters) {
  let q = supabase
    .from("user_jobs")
    .select(
      "job_id, status, notes, fit_score, fit_reason, location_ok, created_at, " +
        "jobs!inner(title, location, remote, url, posted_at, closed_at, compensation, company_id, companies(name))",
      { count: "exact" },
    )
    .eq("user_id", userId);

  if (f.status === "open") q = q.in("status", OPEN_STATUSES);
  else if (f.status !== "all") q = q.eq("status", f.status);
  if (f.company) q = q.eq("jobs.company_id", f.company);
  if (f.min !== null) q = q.gte("fit_score", f.min);
  if (!f.closed) q = q.is("jobs.closed_at", null);

  if (f.sort === "score") q = q.order("fit_score", { ascending: false, nullsFirst: false });
  q = q.order("created_at", { ascending: false }).order("job_id", { ascending: true });

  const from = (f.page - 1) * PAGE_SIZE;
  const { data, count, error } = await q.range(from, from + PAGE_SIZE - 1);
  return {
    rows: (data ?? []) as unknown as JobRowData[],
    total: count ?? 0,
    error: error?.message ?? null,
  };
}

type Progress = {
  user_id: string;
  name: string;
  reviewed: number;
  applied: number;
  review_goal: number;
  apply_goal: number;
};

async function loadProgress(supabase: Supabase, userId: string): Promise<Progress[]> {
  const { data: people } = await supabase
    .from("profiles")
    .select("id, display_name, email")
    .or(`id.eq.${userId},share_with_household.eq.true`);
  const list = (people ?? []) as { id: string; display_name: string | null; email: string }[];
  if (list.length === 0) return [];

  const ids = list.map((p) => p.id);
  const { data: goalRows } = await supabase
    .from("goals")
    .select("user_id, apply_per_day, review_per_day")
    .in("user_id", ids);
  const goals = new Map(
    ((goalRows ?? []) as { user_id: string; apply_per_day: number; review_per_day: number }[]).map((g) => [
      g.user_id,
      g,
    ]),
  );

  const since = startOfToday().toISOString();
  const count = async (id: string, column: "reviewed_at" | "applied_at") => {
    const { count } = await supabase
      .from("user_jobs")
      .select("job_id", { count: "exact", head: true })
      .eq("user_id", id)
      .gte(column, since);
    return count ?? 0;
  };

  const progress = await Promise.all(
    list.map(async (p) => {
      const [reviewed, applied] = await Promise.all([count(p.id, "reviewed_at"), count(p.id, "applied_at")]);
      const g = goals.get(p.id);
      return {
        user_id: p.id,
        name: p.id === userId ? "You" : p.display_name || p.email,
        reviewed,
        applied,
        review_goal: g?.review_per_day ?? 10,
        apply_goal: g?.apply_per_day ?? 3,
      };
    }),
  );
  return progress.sort((a, b) =>
    a.user_id === userId ? -1 : b.user_id === userId ? 1 : a.name.localeCompare(b.name),
  );
}

function Meter({ label, value, goal }: { label: string; value: number; goal: number }) {
  const done = goal > 0 && value >= goal;
  const pct = goal > 0 ? Math.min(100, Math.round((value / goal) * 100)) : 0;
  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-baseline justify-between gap-2 text-xs">
        <span className="font-medium text-muted">{label}</span>
        <span className={`tabular-nums ${done ? "font-semibold text-emerald-600 dark:text-emerald-400" : "text-foreground"}`}>
          {value}/{goal}
        </span>
      </div>
      <div className="h-1.5 overflow-hidden rounded-full bg-foreground/10">
        <div
          className={`h-full rounded-full transition-all ${done ? "bg-emerald-500" : "bg-accent"}`}
          style={{ width: `${pct}%` }}
        />
      </div>
    </div>
  );
}

function Goals({ progress }: { progress: Progress[] }) {
  if (progress.length === 0) return null;
  return (
    <section className="flex flex-col gap-3">
      <h2 className="text-sm font-semibold">
        Today <span className="font-normal text-muted">· {timeZone()}</span>
      </h2>
      <div className="grid gap-3 sm:grid-cols-2">
        {progress.map((p) => (
          <div key={p.user_id} className={`${cardCls} flex flex-col gap-3 p-4`}>
            <span className="text-sm font-medium">{p.name}</span>
            <div className="grid grid-cols-2 gap-4">
              <Meter label="Reviewed" value={p.reviewed} goal={p.review_goal} />
              <Meter label="Applied" value={p.applied} goal={p.apply_goal} />
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}

function scoreCls(score: number | null): string {
  if (score === null) return "bg-foreground/5 text-muted";
  if (score >= 85) return "bg-emerald-100 text-emerald-800 dark:bg-emerald-500/15 dark:text-emerald-300";
  if (score >= 65) return "bg-sky-100 text-sky-800 dark:bg-sky-500/15 dark:text-sky-300";
  if (score >= 40) return "bg-amber-100 text-amber-900 dark:bg-amber-500/15 dark:text-amber-300";
  return "bg-foreground/5 text-muted";
}

const dateFmt = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric" });

const chipCls = "inline-flex items-center rounded-md px-2 py-0.5 text-xs font-medium";

function JobRow({ row }: { row: JobRowData }) {
  const j = row.jobs;
  const place = [j.remote ? "Remote" : null, j.location].filter(Boolean).join(" · ");
  const sub = [j.companies?.name, place || null].filter(Boolean).join(" · ");

  return (
    <li className={`${cardCls} flex gap-4 p-4 transition hover:shadow-md`}>
      <span
        className={`grid h-11 w-11 shrink-0 place-items-center rounded-lg text-sm font-semibold tabular-nums ${scoreCls(row.fit_score)}`}
        title={row.fit_score === null ? "Not scored yet" : "Fit score"}
      >
        {row.fit_score ?? "–"}
      </span>
      <div className="flex min-w-0 flex-1 flex-col gap-2">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
          <div className="min-w-0">
            <a
              href={j.url}
              target="_blank"
              rel="noopener noreferrer"
              className="group inline-flex items-center gap-1.5 font-medium hover:text-accent"
            >
              <span className="break-words">{j.title}</span>
              <ExternalLink className="h-3.5 w-3.5 shrink-0 opacity-0 transition group-hover:opacity-100" />
            </a>
            {sub && <p className="text-sm text-muted">{sub}</p>}
          </div>
          <StatusSelect jobId={row.job_id} status={row.status} />
        </div>

        {(j.closed_at || row.location_ok === false || j.posted_at || j.compensation) && (
          <div className="flex flex-wrap gap-1.5">
            {j.closed_at && (
              <span className={`${chipCls} bg-rose-100 text-rose-800 dark:bg-rose-500/15 dark:text-rose-300`}>Closed</span>
            )}
            {row.location_ok === false && (
              <span
                className={`${chipCls} bg-amber-100 text-amber-900 dark:bg-amber-500/15 dark:text-amber-300`}
                title="Location may not match your profile"
              >
                Location?
              </span>
            )}
            {j.posted_at && (
              <span className={`${chipCls} bg-foreground/5 text-muted`}>
                Posted {dateFmt.format(new Date(j.posted_at))}
              </span>
            )}
            {j.compensation && <span className={`${chipCls} bg-foreground/5 text-muted`}>{j.compensation}</span>}
          </div>
        )}

        {row.fit_reason && <p className="text-sm leading-relaxed text-foreground/80">{row.fit_reason}</p>}

        <JobNotes jobId={row.job_id} notes={row.notes ?? ""} />
      </div>
    </li>
  );
}

const promptCls = "rounded-lg border border-accent/30 bg-accent/5 px-4 py-3 text-sm";

export default async function Home({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { supabase, user } = await requireUser();
  const f = parseFilters(await searchParams);

  const [{ data: profile }, { data: followed }, jobs, progress] = await Promise.all([
    supabase.from("profiles").select("display_name, target_titles").eq("id", user.id).single(),
    supabase.from("user_companies").select("company_id, companies(id, name)").eq("user_id", user.id),
    loadJobs(supabase, user.id, f),
    loadProgress(supabase, user.id),
  ]);

  const companies = ((followed ?? []) as unknown as { companies: { id: number; name: string } | null }[])
    .map((r) => r.companies)
    .filter((c): c is { id: number; name: string } => c !== null)
    .sort((a, b) => a.name.localeCompare(b.name));

  const needsProfile = !profile?.display_name || !profile.target_titles?.length;
  const pages = Math.max(1, Math.ceil(jobs.total / PAGE_SIZE));
  const filtered = isFiltered(f);

  return (
    <div className="flex flex-col gap-8">
      <div className="flex flex-col gap-3">
        <h1 className="text-2xl font-semibold tracking-tight">
          Hi{profile?.display_name ? `, ${profile.display_name}` : ""}
        </h1>
        {needsProfile && (
          <p className={promptCls}>
            Start with your{" "}
            <Link href="/profile" className={linkButtonCls}>
              profile
            </Link>
            : name, target titles and location.
          </p>
        )}
        {companies.length === 0 && (
          <p className={promptCls}>
            You don&apos;t follow any companies yet.{" "}
            <Link href="/companies" className={linkButtonCls}>
              Add some
            </Link>{" "}
            and jobs show up here after the daily fetch.
          </p>
        )}
      </div>

      <Goals progress={progress} />

      <section className="flex flex-col gap-3">
        <h2 className="text-sm font-semibold">Jobs</h2>
        <FilterBar filters={f} companies={companies}>
          {jobs.error ? (
            <p className="text-sm text-rose-600 dark:text-rose-400">Couldn&apos;t load jobs: {jobs.error}</p>
          ) : jobs.rows.length === 0 ? (
            <div className={`${cardCls} px-4 py-12 text-center text-sm text-muted`}>
              {filtered ? "No jobs match these filters." : "No jobs yet. They show up after the daily fetch."}
            </div>
          ) : (
            <div className="flex flex-col gap-3">
              <p className="text-sm text-muted">
                {jobs.total} job{jobs.total === 1 ? "" : "s"}
                {pages > 1 ? ` · page ${f.page} of ${pages}` : ""}
              </p>
              <ul className="flex flex-col gap-3">
                {jobs.rows.map((row) => (
                  <JobRow key={row.job_id} row={row} />
                ))}
              </ul>
            </div>
          )}
          {pages > 1 && (
            <nav className="mt-4 flex items-center justify-between gap-3">
              {f.page > 1 ? (
                <Link href={filtersHref(f, f.page - 1)} className={secondaryButtonCls}>
                  Previous
                </Link>
              ) : (
                <span />
              )}
              {f.page < pages && (
                <Link href={filtersHref(f, f.page + 1)} className={secondaryButtonCls}>
                  Next
                </Link>
              )}
            </nav>
          )}
        </FilterBar>
      </section>
    </div>
  );
}
