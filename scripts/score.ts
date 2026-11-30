// CLI for Claude sessions that score how well each job fits each user.
// The session does the judging; this only moves data. JSON lines go to
// stdout, messages to stderr.
//
//   npm run score -- pending [--user <id>] [--limit <n>] [--rescore]
//   npm run score -- save <scores.json>
//
// pending prints one line per user: {user_id, name, profile, rubric, jobs}.
// It lists open jobs with no score, newest first, skipping ones the user
// already marked not-interested, rejected or archived. --rescore also lists
// jobs scored before the user's profile last changed.
//
// scores.json is an array of {user_id, job_id, fit_score, fit_reason}.
// fit_score is a whole number 0 to 100. Only the score fields are written;
// status is never touched.

import { readFileSync } from "node:fs";
import { createAdminClient } from "../src/lib/supabase/admin";
import { selectAll } from "../src/lib/fetch/pipeline";

const SKIP_STATUSES = ["not-interested", "rejected", "archived"];
const DESCRIPTION_CHARS = 6000;
const REASON_CHARS = 500;

const RUBRIC = [
  "Score 0 to 100 from the profile, fit notes and resume. Judge level, years, domain and stack.",
  "85-100: level and years fit, and the domain or stack strongly matches.",
  "65-84: a good fit with one gap (a stretch on years, an adjacent stack, a weaker domain).",
  "40-64: several gaps, or one serious one. Worth a look only if the company is a priority.",
  "0-39: clearly not a fit (wrong level, far more years required, anything the fit notes rule out).",
  "fit_reason: one or two short sentences naming the main match and the main gap.",
];

// Built from the profile's location_rules.required (default true).
const rubric = (required: boolean) =>
  [
    ...RUBRIC,
    required
      ? "Location is required. A job outside the profile's cities that is not remote scores 0-10, whatever the title fit."
      : "Location is a preference. A job outside the profile's cities that is not remote loses about 15-25 points but is not ruled out.",
    "If the location is missing or only a country, and nothing says remote, cap at 40 and say the location needs checking.",
  ].join("\n");

const out = (x: unknown) => process.stdout.write(JSON.stringify(x) + "\n");
const warn = (msg: string) => process.stderr.write(msg + "\n");
const die = (msg: string): never => {
  warn(msg);
  process.exit(1);
};

function usage(): never {
  return die(["usage:", "  score pending [--user <id>] [--limit <n>] [--rescore]", "  score save <scores.json>"].join("\n"));
}

function flag(args: string[], name: string): string | undefined {
  const i = args.indexOf(name);
  if (i === -1) return undefined;
  const v = args[i + 1];
  if (!v || v.startsWith("--")) die(`${name} needs a value`);
  return v;
}

type Profile = {
  id: string;
  display_name: string | null;
  email: string;
  updated_at: string;
  experience_years: number | null;
  target_titles: string[] | null;
  location_rules: { remote?: boolean; cities?: string[]; required?: boolean } | null;
  fit_notes: string | null;
  resume: string | null;
  resume_text: string | null;
  resume_path: string | null;
};

type Row = {
  user_id: string;
  job_id: number;
  status: string;
  location_ok: boolean | null;
  fit_score: number | null;
  fit_scored_at: string | null;
  created_at: string;
  jobs: {
    title: string;
    location: string | null;
    remote: boolean | null;
    url: string;
    description: string | null;
    compensation: string | null;
    posted_at: string | null;
    companies: { name: string } | null;
  };
};

async function pending(args: string[]) {
  const userId = flag(args, "--user");
  const rawLimit = flag(args, "--limit");
  const limit = rawLimit === undefined ? 100 : Number(rawLimit);
  if (!Number.isInteger(limit) || limit <= 0) die(`bad --limit: ${rawLimit}`);
  const rescore = args.includes("--rescore");

  const db = createAdminClient();
  let pq = db
    .from("profiles")
    .select(
      "id, display_name, email, updated_at, experience_years, target_titles, location_rules, fit_notes, resume, resume_text, resume_path",
    );
  if (userId) pq = pq.eq("id", userId);
  const { data: profiles, error } = await pq;
  if (error) die(error.message);
  if (userId && !profiles?.length) die(`no profile with id ${userId}`);

  for (const p of (profiles ?? []) as Profile[]) {
    const rows = await selectAll<Row>((from, to) => {
      let q = db
        .from("user_jobs")
        .select(
          "user_id, job_id, status, location_ok, fit_score, fit_scored_at, created_at, " +
            "jobs!inner(title, location, remote, url, description, compensation, posted_at, closed_at, companies(name))",
        )
        .eq("user_id", p.id)
        .is("jobs.closed_at", null)
        .not("status", "in", `(${SKIP_STATUSES.join(",")})`)
        .order("created_at", { ascending: false })
        .order("job_id", { ascending: true })
        .range(from, to);
      if (!rescore) q = q.is("fit_score", null);
      return q as unknown as PromiseLike<{ data: Row[] | null; error: { message: string } | null }>;
    });

    const todo = rows
      .filter((r) => r.fit_score === null || (r.fit_scored_at ?? "") < p.updated_at)
      .slice(0, limit);
    if (todo.length === 0) continue;

    const resume = p.resume?.trim() || p.resume_text?.trim() || null;
    if (!resume) {
      warn(
        p.resume_path
          ? `${p.email}: resume PDF not parsed yet. Run \`npm run resume-cache -- pending\` first.`
          : `${p.email}: no resume. Scores will rest on titles, years and fit notes only.`,
      );
    }

    out({
      user_id: p.id,
      name: p.display_name || p.email,
      profile: {
        experience_years: p.experience_years,
        target_titles: p.target_titles ?? [],
        location_rules: p.location_rules ?? {},
        fit_notes: p.fit_notes,
        resume,
      },
      rubric: rubric(p.location_rules?.required ?? true),
      jobs: todo.map((r) => ({
        job_id: r.job_id,
        title: r.jobs.title,
        company: r.jobs.companies?.name ?? null,
        location: r.jobs.location,
        remote: r.jobs.remote,
        location_ok: r.location_ok,
        compensation: r.jobs.compensation,
        posted_at: r.jobs.posted_at,
        url: r.jobs.url,
        description: r.jobs.description ? r.jobs.description.slice(0, DESCRIPTION_CHARS) : null,
        previous_score: r.fit_score,
      })),
    });
    warn(`${p.email}: ${todo.length} job(s) to score${rows.length > todo.length ? ` (more after these)` : ""}`);
  }
}

type Score = { user_id: string; job_id: number; fit_score: number; fit_reason: string };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function parseScores(file: string): Score[] {
  let raw: unknown;
  try {
    raw = JSON.parse(readFileSync(file, "utf8"));
  } catch (e) {
    die(`can't read ${file}: ${(e as Error).message}`);
  }
  if (!Array.isArray(raw)) die("scores.json must be an array");
  const seen = new Set<string>();
  return (raw as Record<string, unknown>[]).map((s, i) => {
    if (typeof s.user_id !== "string" || !UUID.test(s.user_id)) die(`score ${i}: user_id must be a uuid`);
    if (!Number.isInteger(s.job_id) || (s.job_id as number) <= 0) die(`score ${i}: job_id must be a positive integer`);
    if (!Number.isInteger(s.fit_score) || (s.fit_score as number) < 0 || (s.fit_score as number) > 100) {
      die(`score ${i}: fit_score must be a whole number 0 to 100`);
    }
    if (typeof s.fit_reason !== "string" || !s.fit_reason.trim()) die(`score ${i}: fit_reason is required`);
    const key = `${s.user_id}:${s.job_id}`;
    if (seen.has(key)) die(`score ${i}: duplicate ${key}`);
    seen.add(key);
    return {
      user_id: s.user_id as string,
      job_id: s.job_id as number,
      fit_score: s.fit_score as number,
      fit_reason: (s.fit_reason as string).trim().slice(0, REASON_CHARS),
    };
  });
}

async function save(args: string[]) {
  const [file] = args;
  if (!file) usage();
  const scores = parseScores(file);
  const db = createAdminClient();
  const scoredAt = new Date().toISOString();
  let saved = 0;
  const missing: string[] = [];
  const failed: string[] = [];

  // One update per row: an upsert could create user_jobs rows, and only the
  // fetch should do that.
  const queue = [...scores];
  await Promise.all(
    Array.from({ length: Math.min(8, queue.length) }, async () => {
      for (let s = queue.shift(); s; s = queue.shift()) {
        const { data, error } = await db
          .from("user_jobs")
          .update({ fit_score: s.fit_score, fit_reason: s.fit_reason, fit_scored_at: scoredAt })
          .eq("user_id", s.user_id)
          .eq("job_id", s.job_id)
          .select("job_id");
        const key = `${s.user_id}:${s.job_id}`;
        if (error) failed.push(`${key}: ${error.message}`);
        else if (!data?.length) missing.push(key);
        else saved++;
      }
    }),
  );

  out({ saved, missing, failed });
  if (failed.length) process.exit(1);
}

const [cmd, ...rest] = process.argv.slice(2);
const run = cmd === "pending" ? pending : cmd === "save" ? save : null;
if (!run) usage();
run!(rest).catch((e: unknown) => die(e instanceof Error ? e.message : String(e)));
