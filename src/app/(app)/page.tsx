import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { buttonCls, linkButtonCls } from "@/components/ui";
import { OPEN_STATUSES, STATUSES, STATUS_LABELS, isStatus, type Status } from "@/lib/jobs";
import { startOfToday, timeZone } from "@/lib/time";
import { JobControls } from "./job-controls";

const PAGE_SIZE = 50;

type Supabase = Awaited<ReturnType<typeof requireUser>>["supabase"];

type Filters = {
  status: "open" | "all" | Status;
  company: number | null;
  min: number | null;
  closed: boolean;
  sort: "score" | "newest";
  page: number;
};

function one(v: string | string[] | undefined): string {
  return (Array.isArray(v) ? v[0] : v)?.trim() ?? "";
}

function parseFilters(sp: Record<string, string | string[] | undefined>): Filters {
  const status = one(sp.status);
  const company = Number(one(sp.company));
  const minRaw = one(sp.min);
  const min = minRaw === "" ? NaN : Number(minRaw);
  const page = Number(one(sp.page));
  return {
    status: status === "all" ? "all" : isStatus(status) ? status : "open",
    company: Number.isInteger(company) && company > 0 ? company : null,
    min: Number.isInteger(min) && min >= 0 && min <= 100 ? min : null,
    closed: one(sp.closed) === "1",
    sort: one(sp.sort) === "newest" ? "newest" : "score",
    page: Number.isInteger(page) && page > 1 ? page : 1,
  };
}

function href(f: Filters, page: number): string {
  const q = new URLSearchParams();
  if (f.status !== "open") q.set("status", f.status);
  if (f.company) q.set("company", String(f.company));
  if (f.min !== null) q.set("min", String(f.min));
  if (f.closed) q.set("closed", "1");
  if (f.sort !== "score") q.set("sort", f.sort);
  if (page > 1) q.set("page", String(page));
  const s = q.toString();
  return s ? `/?${s}` : "/";
}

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
  return (
    <span className={done ? "font-medium text-green-700 dark:text-green-400" : ""}>
      {label} {value}/{goal}
    </span>
  );
}

function Goals({ progress }: { progress: Progress[] }) {
  if (progress.length === 0) return null;
  return (
    <section className="flex flex-col gap-2">
      <h2 className="text-sm font-medium">
        Today <span className="font-normal opacity-60">({timeZone()})</span>
      </h2>
      <div className="grid gap-2 sm:grid-cols-2">
        {progress.map((p) => (
          <div
            key={p.user_id}
            className="flex flex-wrap items-center gap-x-4 gap-y-1 rounded-md border border-black/10 px-3 py-2 text-sm dark:border-white/15"
          >
            <span className="font-medium">{p.name}</span>
            <Meter label="Reviewed" value={p.reviewed} goal={p.review_goal} />
            <Meter label="Applied" value={p.applied} goal={p.apply_goal} />
          </div>
        ))}
      </div>
    </section>
  );
}

const selectCls = "rounded-md border border-black/15 bg-transparent px-2 py-1.5 text-sm dark:border-white/20";

function FilterForm({ f, companies }: { f: Filters; companies: { id: number; name: string }[] }) {
  return (
    <form method="get" className="flex flex-wrap items-end gap-3 text-sm">
      <label className="flex flex-col gap-1">
        <span className="text-xs opacity-70">Status</span>
        <select name="status" defaultValue={f.status} className={selectCls}>
          <option value="open">Open</option>
          <option value="all">All</option>
          {STATUSES.map((s) => (
            <option key={s} value={s}>
              {STATUS_LABELS[s]}
            </option>
          ))}
        </select>
      </label>
      <label className="flex flex-col gap-1">
        <span className="text-xs opacity-70">Company</span>
        <select name="company" defaultValue={f.company ? String(f.company) : ""} className={selectCls}>
          <option value="">Any</option>
          {companies.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
      </label>
      <label className="flex flex-col gap-1">
        <span className="text-xs opacity-70">Min score</span>
        <input
          name="min"
          type="number"
          min={0}
          max={100}
          defaultValue={f.min ?? ""}
          className={`${selectCls} w-20`}
        />
      </label>
      <label className="flex flex-col gap-1">
        <span className="text-xs opacity-70">Sort</span>
        <select name="sort" defaultValue={f.sort} className={selectCls}>
          <option value="score">Best fit</option>
          <option value="newest">Newest</option>
        </select>
      </label>
      <label className="flex items-center gap-2 pb-1.5">
        <input type="checkbox" name="closed" value="1" defaultChecked={f.closed} />
        Include closed
      </label>
      <button type="submit" className={buttonCls}>
        Filter
      </button>
      <Link href="/" className="pb-1.5 underline opacity-70">
        Reset
      </Link>
    </form>
  );
}

function scoreCls(score: number | null): string {
  if (score === null) return "bg-black/5 dark:bg-white/10 opacity-70";
  if (score >= 85) return "bg-green-100 text-green-900 dark:bg-green-900/40 dark:text-green-200";
  if (score >= 65) return "bg-blue-100 text-blue-900 dark:bg-blue-900/40 dark:text-blue-200";
  if (score >= 40) return "bg-yellow-100 text-yellow-900 dark:bg-yellow-900/40 dark:text-yellow-200";
  return "bg-black/5 dark:bg-white/10";
}

const dateFmt = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric" });

function JobRow({ row }: { row: JobRowData }) {
  const j = row.jobs;
  const place = [j.remote ? "Remote" : null, j.location].filter(Boolean).join(" · ");
  const meta = [
    j.companies?.name,
    place || null,
    j.posted_at ? `Posted ${dateFmt.format(new Date(j.posted_at))}` : null,
    j.compensation,
  ].filter(Boolean);

  return (
    <li className="flex flex-col gap-3 border-b border-black/10 py-4 last:border-b-0 sm:flex-row sm:items-start dark:border-white/10">
      <span
        className={`w-12 shrink-0 rounded-md px-2 py-1 text-center text-sm font-semibold ${scoreCls(row.fit_score)}`}
        title={row.fit_score === null ? "Not scored yet" : "Fit score"}
      >
        {row.fit_score ?? "–"}
      </span>
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <div className="flex flex-wrap items-center gap-2">
          <a href={j.url} target="_blank" rel="noopener noreferrer" className="font-medium underline-offset-2 hover:underline">
            {j.title}
          </a>
          {j.closed_at && (
            <span className="rounded bg-black/10 px-1.5 py-0.5 text-xs dark:bg-white/15">Closed</span>
          )}
          {row.location_ok === false && (
            <span
              className="rounded bg-yellow-100 px-1.5 py-0.5 text-xs text-yellow-900 dark:bg-yellow-900/40 dark:text-yellow-200"
              title="Location may not match your profile"
            >
              Location?
            </span>
          )}
        </div>
        {meta.length > 0 && <p className="text-sm opacity-70">{meta.join(" · ")}</p>}
        {row.fit_reason && <p className="text-sm">{row.fit_reason}</p>}
      </div>
      <div className="sm:w-72 sm:shrink-0">
        <JobControls jobId={row.job_id} status={row.status} notes={row.notes ?? ""} />
      </div>
    </li>
  );
}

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
  const filtered = href({ ...f, page: 1 }, 1) !== "/";

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-2">
        <h1 className="text-2xl font-semibold">
          Hi{profile?.display_name ? `, ${profile.display_name}` : ""}
        </h1>
        {needsProfile && (
          <p>
            Start with your{" "}
            <Link href="/profile" className="underline">
              profile
            </Link>
            : name, target titles and location.
          </p>
        )}
        {companies.length === 0 && (
          <p>
            You don&apos;t follow any companies yet.{" "}
            <Link href="/companies" className="underline">
              Add some
            </Link>{" "}
            and jobs show up here after the daily fetch.
          </p>
        )}
      </div>

      <Goals progress={progress} />

      <section className="flex flex-col gap-3">
        <FilterForm f={f} companies={companies} />
        {jobs.error ? (
          <p className="text-sm text-red-600">Couldn&apos;t load jobs: {jobs.error}</p>
        ) : jobs.rows.length === 0 ? (
          <p className="text-sm opacity-70">
            {filtered ? "No jobs match these filters." : "No jobs yet. They show up after the daily fetch."}
          </p>
        ) : (
          <>
            <p className="text-sm opacity-70">
              {jobs.total} job{jobs.total === 1 ? "" : "s"}
              {pages > 1 ? ` · page ${f.page} of ${pages}` : ""}
            </p>
            <ul className="flex flex-col">
              {jobs.rows.map((row) => (
                <JobRow key={row.job_id} row={row} />
              ))}
            </ul>
          </>
        )}
        {pages > 1 && (
          <nav className="flex items-center gap-3 text-sm">
            {f.page > 1 && (
              <Link href={href(f, f.page - 1)} className={linkButtonCls}>
                Previous
              </Link>
            )}
            {f.page < pages && (
              <Link href={href(f, f.page + 1)} className={linkButtonCls}>
                Next
              </Link>
            )}
          </nav>
        )}
      </section>
    </div>
  );
}
