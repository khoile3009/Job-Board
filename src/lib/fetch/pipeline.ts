// Daily fetch: reads each followed company's board, stores matching jobs and
// adds them to followers' lists. Never changes an existing user_jobs status.

import type { SupabaseClient } from "@supabase/supabase-js";
import { createAdminClient } from "../supabase/admin";
import { fetchBoard, type BoardRef, type BoardResult, type Posting } from "./boards";
import { findBoard } from "./discover";
import { pool } from "./http";
import { buildRules, locationVerdict, matches, prefilterOk, remoteInBody, type ProfileRules, type Rules } from "./match";

type Company = BoardRef & { id: number; name: string; careers_url: string | null };
type Follower = { userId: string; rules: Rules };
type KnownJob = {
  id: number;
  external_id: string;
  title: string;
  location: string | null;
  remote: boolean | null;
  description: string | null;
  closed_at: string | null;
};

export type CompanyStats = { new: number; seen: number; closed: number; added: number };
export type RunStats = {
  companies: number;
  ok: number;
  failed: number;
  skipped: number;
  new_jobs: number;
  closed: number;
  added: number;
  errors: { company: string; error: string }[];
};

const CONCURRENCY = 4;
const CHUNK = 50;
const PAGE = 1000;

const chunks = <T,>(xs: T[], n = CHUNK) =>
  Array.from({ length: Math.ceil(xs.length / n) }, (_, i) => xs.slice(i * n, i * n + n));

const message = (e: unknown) => (e instanceof Error ? e.message : String(e)).slice(0, 500);

// PostgREST caps a select at 1000 rows, so page through.
export async function selectAll<T>(
  build: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>,
): Promise<T[]> {
  const out: T[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await build(from, from + PAGE - 1);
    if (error) throw new Error(error.message);
    out.push(...(data ?? []));
    if (!data || data.length < PAGE) return out;
  }
}

// Followers of each company, with their profile rules.
async function loadFollowers(db: SupabaseClient, companyIds: number[]): Promise<Map<number, Follower[]>> {
  const out = new Map<number, Follower[]>();
  if (companyIds.length === 0) return out;
  const links: { user_id: string; company_id: number }[] = [];
  for (const ids of chunks(companyIds, 200)) {
    links.push(
      ...(await selectAll<{ user_id: string; company_id: number }>((a, b) =>
        db.from("user_companies").select("user_id, company_id").in("company_id", ids).range(a, b),
      )),
    );
  }
  const userIds = [...new Set(links.map((l) => l.user_id))];
  if (userIds.length === 0) return out;
  const { data: profiles, error } = await db
    .from("profiles")
    .select("id, title_include, title_exclude, location_rules")
    .in("id", userIds);
  if (error) throw new Error(error.message);
  const rules = new Map((profiles as (ProfileRules & { id: string })[]).map((p) => [p.id, buildRules(p)]));
  for (const l of links) {
    const r = rules.get(l.user_id);
    if (!r) continue;
    const list = out.get(l.company_id) ?? [];
    list.push({ userId: l.user_id, rules: r });
    out.set(l.company_id, list);
  }
  return out;
}

function loadKnown(db: SupabaseClient, companyId: number) {
  return selectAll<KnownJob>((a, b) =>
    db
      .from("jobs")
      .select("id, external_id, title, location, remote, description, closed_at")
      .eq("company_id", companyId)
      .order("id")
      .range(a, b),
  );
}

const locationOk = (j: Pick<Posting, "location" | "remote" | "description">, r: Rules) => {
  const v = locationVerdict(j.location, j.remote, r);
  return v === "ok" || (v === "maybe" && r.remote && remoteInBody(j.description));
};

// Stores a board result for one company. Shared by the API fetch and Claude crawls.
async function apply(
  db: SupabaseClient,
  companyId: number,
  followers: Follower[],
  known: KnownJob[],
  result: BoardResult,
): Promise<CompanyStats> {
  const now = new Date().toISOString();
  const byExt = new Map(known.map((j) => [j.external_id, j]));
  const seen = new Set(result.seenIds);
  const stats: CompanyStats = { new: 0, seen: 0, closed: 0, added: 0 };

  // Known jobs still listed: bump last_seen_at and reopen if they had closed.
  const seenKnown = known.filter((j) => seen.has(j.external_id));
  for (const part of chunks(seenKnown.map((j) => j.id))) {
    const { error } = await db.from("jobs").update({ last_seen_at: now, closed_at: null }).in("id", part);
    if (error) throw new Error(error.message);
  }
  stats.seen = seenKnown.length;

  // New postings are stored only if at least one follower would want them.
  const fresh = result.postings.filter(
    (p) => !byExt.has(p.external_id) && followers.some((f) => matches(p, f.rules)),
  );
  const stored: KnownJob[] = [];
  for (const part of chunks(fresh)) {
    const { data, error } = await db
      .from("jobs")
      .upsert(
        part.map((p) => ({ ...p, company_id: companyId, first_seen_at: now, last_seen_at: now, closed_at: null })),
        { onConflict: "company_id,external_id" },
      )
      .select("id, external_id, title, location, remote, description, closed_at");
    if (error) throw new Error(error.message);
    stored.push(...(data as KnownJob[]));
  }
  stats.new = stored.length;

  // Close jobs that dropped off, but only when we saw the whole listing.
  if (result.complete) {
    const gone = known.filter((j) => !j.closed_at && !j.external_id.startsWith("legacy:") && !seen.has(j.external_id)).map((j) => j.id);
    for (const part of chunks(gone)) {
      const { error } = await db.from("jobs").update({ closed_at: now }).in("id", part).is("closed_at", null);
      if (error) throw new Error(error.message);
    }
    stats.closed = gone.length;
  }

  // Every open job is matched against every follower, so a new follower or a
  // rule change picks up existing jobs. ignoreDuplicates leaves existing rows
  // (and their statuses) alone.
  const open = [...seenKnown, ...stored];
  const rows = open.flatMap((j) =>
    followers
      .filter((f) => matches(j, f.rules))
      .map((f) => ({ user_id: f.userId, job_id: j.id, location_ok: locationOk(j, f.rules) })),
  );
  for (const part of chunks(rows, 200)) {
    const { data, error } = await db
      .from("user_jobs")
      .upsert(part, { onConflict: "user_id,job_id", ignoreDuplicates: true })
      .select("job_id");
    if (error) throw new Error(error.message);
    stats.added += data?.length ?? 0;
  }
  return stats;
}

async function startRun(db: SupabaseClient, kind: "api" | "claude") {
  const { data, error } = await db.from("runs").insert({ kind, status: "running" }).select("id").single();
  if (error) throw new Error(error.message);
  return (data as { id: number }).id;
}

async function finishRun(db: SupabaseClient, id: number, stats: RunStats, fatal?: string) {
  const status = fatal || (stats.failed > 0 && stats.ok === 0) ? "failed" : stats.failed > 0 || stats.skipped > 0 ? "partial" : "ok";
  await db
    .from("runs")
    .update({ finished_at: new Date().toISOString(), status, stats, error: fatal ?? null })
    .eq("id", id);
}

const emptyStats = (): RunStats => ({
  companies: 0, ok: 0, failed: 0, skipped: 0, new_jobs: 0, closed: 0, added: 0, errors: [],
});

// Fetches API companies that have followers, oldest-fetched first, until the
// deadline. Companies left over go first next time.
export async function runFetch(opts: { ids?: number[]; deadlineMs?: number; db?: SupabaseClient } = {}): Promise<RunStats> {
  const db = opts.db ?? createAdminClient();
  const deadline = Date.now() + (opts.deadlineMs ?? 240_000);
  const stats = emptyStats();
  const runId = await startRun(db, "api");
  try {
    let q = db
      .from("companies")
      .select("id, name, ats, board_token, ats_config, careers_url")
      .eq("fetch_method", "api")
      .neq("status", "paused")
      .order("last_fetched_at", { ascending: true, nullsFirst: true });
    if (opts.ids?.length) q = q.in("id", opts.ids);
    const { data, error } = await q;
    if (error) throw new Error(error.message);
    const companies = data as Company[];
    const followers = await loadFollowers(db, companies.map((c) => c.id));
    const todo = companies.filter((c) => followers.has(c.id));
    stats.companies = todo.length;

    await pool(todo, CONCURRENCY, async (c) => {
      if (Date.now() > deadline) {
        stats.skipped++;
        return;
      }
      const fl = followers.get(c.id)!;
      try {
        const known = await loadKnown(db, c.id);
        const result = await fetchBoard(c, {
          prefilter: (t, l, r) => fl.some((f) => prefilterOk(t, l, r, f.rules)),
          known: new Set(known.map((j) => j.external_id)),
        });
        if (!result) throw new Error("board not found (404)");
        const s = await apply(db, c.id, fl, known, result);
        stats.ok++;
        stats.new_jobs += s.new;
        stats.closed += s.closed;
        stats.added += s.added;
        await db
          .from("companies")
          .update({ status: "active", last_fetched_at: new Date().toISOString(), last_error: null })
          .eq("id", c.id);
      } catch (e) {
        stats.failed++;
        stats.errors.push({ company: c.name, error: message(e) });
        await db
          .from("companies")
          .update({ status: "failed", last_fetched_at: new Date().toISOString(), last_error: message(e) })
          .eq("id", c.id);
      }
    });
    await finishRun(db, runId, stats);
    return stats;
  } catch (e) {
    await finishRun(db, runId, stats, message(e));
    throw e;
  }
}

// Saves jobs a Claude session crawled from a careers page. external_id defaults
// to the job URL. Pass complete=false when the crawl did not see every listing.
export async function saveCrawled(
  companyId: number,
  postings: (Partial<Posting> & { title: string; url: string })[],
  complete: boolean,
  db: SupabaseClient = createAdminClient(),
): Promise<CompanyStats> {
  const runId = await startRun(db, "claude");
  const stats = emptyStats();
  stats.companies = 1;
  try {
    const full: Posting[] = postings.map((p) => ({
      external_id: p.external_id || p.url,
      title: p.title,
      location: p.location ?? null,
      remote: p.remote ?? null,
      url: p.url,
      description: p.description ?? null,
      posted_at: p.posted_at ?? null,
      compensation: p.compensation ?? null,
    }));
    const fl = (await loadFollowers(db, [companyId])).get(companyId) ?? [];
    const known = await loadKnown(db, companyId);
    const s = await apply(db, companyId, fl, known, {
      postings: full,
      seenIds: full.map((p) => p.external_id),
      complete,
    });
    await db
      .from("companies")
      .update({ status: "active", last_fetched_at: new Date().toISOString(), last_error: null })
      .eq("id", companyId);
    Object.assign(stats, { ok: 1, new_jobs: s.new, closed: s.closed, added: s.added });
    await finishRun(db, runId, stats);
    return s;
  } catch (e) {
    stats.failed = 1;
    stats.errors.push({ company: String(companyId), error: message(e) });
    await finishRun(db, runId, stats, message(e));
    throw e;
  }
}

export type ResolveResult = { id: number; name: string; outcome: "api" | "claude" | "error"; detail: string };

// Pending companies (added by users) get a board via slug guessing. No board
// found means a Claude session crawls the careers page instead.
export async function resolvePending(
  opts: { limit?: number; deadlineMs?: number; db?: SupabaseClient } = {},
): Promise<ResolveResult[]> {
  const db = opts.db ?? createAdminClient();
  const deadline = Date.now() + (opts.deadlineMs ?? 60_000);
  const { data, error } = await db
    .from("companies")
    .select("id, name, careers_url")
    .eq("status", "pending")
    .is("fetch_method", null)
    .order("created_at")
    .limit(opts.limit ?? 10);
  if (error) throw new Error(error.message);

  const out: ResolveResult[] = [];
  for (const c of data as { id: number; name: string; careers_url: string | null }[]) {
    if (Date.now() > deadline) break;
    try {
      const board = await findBoard(c.name, c.careers_url);
      if (board) {
        const { error: e } = await db
          .from("companies")
          .update({ ats: board.ats, board_token: board.token, fetch_method: "api", status: "active", last_error: null })
          .eq("id", c.id);
        if (e) throw new Error(e.code === "23505" ? `board ${board.ats}/${board.token} already belongs to another company` : e.message);
        out.push({ id: c.id, name: c.name, outcome: "api", detail: `${board.ats}/${board.token}` });
      } else {
        await db
          .from("companies")
          .update({ fetch_method: "claude", status: "active", last_error: "no API board found; Claude crawls it" })
          .eq("id", c.id);
        out.push({ id: c.id, name: c.name, outcome: "claude", detail: c.careers_url ?? "no careers URL" });
      }
    } catch (e) {
      await db.from("companies").update({ status: "failed", last_error: message(e) }).eq("id", c.id);
      out.push({ id: c.id, name: c.name, outcome: "error", detail: message(e) });
    }
  }
  return out;
}
