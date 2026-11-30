// One-off import of jobs from the old artifact tracker.
//
//   npm run import-legacy -- <dir> --user <email|id> [--dry-run]
//
// <dir> holds one JSON file per old job. Companies are matched by name (or by
// board), and new ones get their board from the job URLs when it is clear.
// Jobs use the same external ids as the daily fetch, so it keeps them up to
// date instead of adding copies. Email-only jobs get `legacy:<file name>`.
// Rows already in the person's list are left alone, status included.

import { readdirSync, readFileSync } from "node:fs";
import { basename, join } from "node:path";
import { createAdminClient } from "../src/lib/supabase/admin";
import { isStatus, NOTES_MAX, type Status } from "../src/lib/jobs";

type Legacy = {
  id?: string;
  company: string;
  title: string;
  location?: string | null;
  url?: string | null;
  status: string;
  statusUpdatedAt?: string | null;
  foundAt?: string | null;
  postedAt?: string | null;
  appliedAt?: string | null;
  reviewedAt?: string | null;
  fitScore?: number | null;
  fitReason?: string | null;
  matchScore?: number | null;
  matchReason?: string | null;
  notes?: string | null;
  emailEvidence?: string | null;
  remoteDesc?: boolean | null;
  source?: string;
};

type Board = { ats: string; token: string; config: Record<string, string> | null; externalId: string };
type Company = { id: number; name: string; ats: string | null; board_token: string | null; fetch_method: string | null };

const APPLIED: Status[] = ["applied", "screening", "interviewing", "offer"];
const CHUNK = 200;

const out = (x: unknown) => process.stdout.write(JSON.stringify(x) + "\n");
const die = (msg: string): never => {
  process.stderr.write(msg + "\n");
  process.exit(1);
};

function usage(): never {
  return die("usage: import-legacy <dir> --user <email|id> [--dry-run]");
}

const chunks = <T>(xs: T[]) => Array.from({ length: Math.ceil(xs.length / CHUNK) }, (_, i) => xs.slice(i * CHUNK, (i + 1) * CHUNK));
const time = (s: string | null | undefined) => (s && !Number.isNaN(Date.parse(s)) ? s : null);

// Board and fetcher external id from the old doc id and URL.
function boardOf(docId: string, d: Legacy): Board | null {
  let u: URL;
  try {
    u = new URL(d.url ?? "");
  } catch {
    u = new URL("about:blank");
  }
  const parts = u.pathname.split("/").filter(Boolean);
  const host = u.hostname;

  if (host === "jobs.ashbyhq.com" && parts.length >= 2) {
    return { ats: "ashby", token: parts[0], config: null, externalId: parts[1] };
  }
  if (host === "jobs.lever.co" && parts.length >= 2) {
    return { ats: "lever", token: parts[0], config: null, externalId: parts[1] };
  }
  const gh = /^gh-(.+)-(\d+)$/.exec(docId);
  if (gh) return { ats: "greenhouse", token: gh[1], config: null, externalId: gh[2] };
  if (/(^|\.)greenhouse\.io$/.test(host) && parts.length >= 3 && parts[1] === "jobs") {
    return { ats: "greenhouse", token: parts[0], config: null, externalId: parts[2] };
  }
  if (host === "apply.workable.com") {
    const wk = /^wk-(.+)-([A-Za-z0-9]+)$/.exec(docId);
    const j = parts.indexOf("j");
    const code = j >= 0 ? parts[j + 1] : undefined;
    const token = j > 0 ? parts[0] : wk?.[1];
    if (code && token) return { ats: "workable", token, config: null, externalId: code };
  }
  if (host === "jobs.smartrecruiters.com" && parts.length >= 2) {
    const id = /^(\d+)/.exec(parts[1])?.[1];
    if (id) return { ats: "smartrecruiters", token: parts[0], config: null, externalId: id };
  }
  const tail = (u.pathname.split("_").pop() ?? "").replace(/\/$/, "");
  const noLocale = parts.filter((p) => !/^[a-z]{2}-[A-Z]{2}$/.test(p));
  let wd = /^([^.]+)\.wd(\d+)\.myworkdayjobs\.com$/.exec(host);
  if (wd && noLocale[0] && tail) {
    const [tenant, n, site] = [wd[1], wd[2], noLocale[0]];
    return { ats: "workday", token: `${tenant}/${site}`, config: { tenant, wd: n, site }, externalId: tail };
  }
  wd = /^wd(\d+)\.myworkdaysite\.com$/.exec(host);
  if (wd && noLocale[0] === "recruiting" && noLocale[1] && noLocale[2] && tail) {
    const [tenant, n, site] = [noLocale[1], wd[1], noLocale[2]];
    return { ats: "workday", token: `${tenant}/${site}`, config: { tenant, wd: n, site }, externalId: tail };
  }
  return null;
}

function readDocs(dir: string) {
  const docs: { docId: string; d: Legacy; board: Board | null; email: boolean }[] = [];
  for (const f of readdirSync(dir).filter((f) => f.endsWith(".json")).sort()) {
    const d = JSON.parse(readFileSync(join(dir, f), "utf8")) as Legacy;
    const docId = d.id || basename(f, ".json");
    if (!d.company?.trim() || !d.title?.trim()) die(`${f}: missing company or title`);
    if (!isStatus(d.status)) die(`${f}: unknown status ${d.status}`);
    const email = d.source === "email" || docId.startsWith("em-");
    docs.push({ docId, d, board: email ? null : boardOf(docId, d), email });
  }
  return docs;
}

async function findUser(db: ReturnType<typeof createAdminClient>, who: string) {
  const col = who.includes("@") ? "email" : "id";
  const { data, error } = await db.from("profiles").select("id, email").eq(col, col === "email" ? who.toLowerCase() : who);
  if (error) die(error.message);
  if (!data?.length) die(`no profile for ${who}`);
  return (data as unknown as { id: string }[])[0].id;
}

async function main() {
  const args = process.argv.slice(2);
  const dry = args.includes("--dry-run");
  const u = args.indexOf("--user");
  const who = u >= 0 ? args[u + 1] : undefined;
  const dir = args.find((a, i) => !a.startsWith("--") && i !== u + 1);
  if (!dir || !who) usage();

  const docs = readDocs(dir!);
  const db = createAdminClient();
  const userId = await findUser(db, who!);

  const { data: cdata, error: cerr } = await db.from("companies").select("id, name, ats, board_token, fetch_method");
  if (cerr) die(cerr.message);
  const companies = cdata as unknown as Company[];
  const byName = new Map(companies.map((c) => [c.name.trim().toLowerCase(), c]));
  const byBoard = new Map(companies.filter((c) => c.ats && c.board_token).map((c) => [`${c.ats}|${c.board_token}`, c]));

  // Group by company name, case-insensitive.
  const groups = new Map<string, typeof docs>();
  for (const doc of docs) {
    const key = doc.d.company.trim().toLowerCase();
    groups.set(key, [...(groups.get(key) ?? []), doc]);
  }

  const counts = {
    docs: docs.length,
    companies_existing: 0,
    companies_new_api: 0,
    companies_new_pending: 0,
    jobs_new: 0,
    jobs_existing: 0,
    email_jobs: 0,
    list_rows_new: 0,
    list_rows_kept: 0,
    statuses: {} as Record<string, number>,
  };
  const kept: { company: string; title: string; old_status: string; current_status: string }[] = [];

  for (const [key, group] of groups) {
    const name = group[0].d.company.trim();
    const board = group.find((g) => g.board)?.board ?? null;
    let company = byName.get(key) ?? (board ? byBoard.get(`${board.ats}|${board.token}`) : undefined);

    if (company) {
      counts.companies_existing++;
    } else {
      const row: Record<string, unknown> = board
        ? { name, ats: board.ats, board_token: board.token, ats_config: board.config, fetch_method: "api", status: "active", created_by: userId }
        : { name, created_by: userId };
      if (board) counts.companies_new_api++;
      else counts.companies_new_pending++;
      if (dry) {
        company = { id: -1, name, ats: board?.ats ?? null, board_token: board?.token ?? null, fetch_method: board ? "api" : null };
      } else {
        const { data, error } = await db.from("companies").insert(row).select("id, name, ats, board_token, fetch_method").single();
        if (error) die(`${name}: ${error.message}`);
        company = data as unknown as Company;
      }
      byName.set(key, company);
      if (board) byBoard.set(`${board.ats}|${board.token}`, company);
    }

    if (!dry) {
      const { error } = await db
        .from("user_companies")
        .upsert({ user_id: userId, company_id: company.id }, { onConflict: "user_id,company_id", ignoreDuplicates: true });
      if (error) die(`${name}: ${error.message}`);
    }

    // Same external id the fetcher would use for this company; crawled ones use the URL.
    const extOf = (g: (typeof group)[number]) => {
      if (g.email || !g.d.url) return `legacy:${g.docId}`;
      if (company!.fetch_method === "api" && g.board && g.board.ats === company!.ats) return g.board.externalId;
      return g.d.url;
    };
    const items = new Map(group.map((g) => [extOf(g), g]));

    const existing = new Map<string, number>();
    if (company.id > 0) {
      for (const part of chunks([...items.keys()])) {
        const { data, error } = await db.from("jobs").select("id, external_id").eq("company_id", company.id).in("external_id", part);
        if (error) die(`${name}: ${error.message}`);
        for (const j of data as unknown as { id: number; external_id: string }[]) existing.set(j.external_id, j.id);
      }
    }
    counts.jobs_existing += existing.size;
    counts.jobs_new += items.size - existing.size;
    counts.email_jobs += group.filter((g) => g.email).length;

    if (!dry) {
      const rows = [...items].filter(([ext]) => !existing.has(ext)).map(([ext, g]) => {
        const seen = time(g.d.foundAt) ?? new Date().toISOString();
        return {
          company_id: company!.id,
          external_id: ext,
          title: g.d.title.trim(),
          location: g.d.location?.trim() || null,
          remote: g.d.remoteDesc === true ? true : null,
          url: g.d.url ?? "",
          posted_at: time(g.d.postedAt),
          first_seen_at: seen,
          last_seen_at: seen,
        };
      });
      for (const part of chunks(rows)) {
        const { data, error } = await db
          .from("jobs")
          .upsert(part, { onConflict: "company_id,external_id", ignoreDuplicates: true })
          .select("id, external_id");
        if (error) die(`${name}: ${error.message}`);
        for (const j of data as unknown as { id: number; external_id: string }[]) existing.set(j.external_id, j.id);
      }
    }

    // The person's list rows: only for jobs not already in it.
    const jobIds = [...existing.values()];
    const listed = new Map<number, string>();
    for (const part of chunks(jobIds)) {
      const { data, error } = await db.from("user_jobs").select("job_id, status").eq("user_id", userId).in("job_id", part);
      if (error) die(`${name}: ${error.message}`);
      for (const r of data as unknown as { job_id: number; status: string }[]) listed.set(r.job_id, r.status);
    }

    const rows = [];
    for (const [ext, g] of items) {
      const jobId = existing.get(ext);
      const status = g.d.status as Status;
      if (jobId !== undefined && listed.has(jobId)) {
        counts.list_rows_kept++;
        if (listed.get(jobId) !== status) {
          kept.push({ company: name, title: g.d.title, old_status: status, current_status: listed.get(jobId)! });
        }
        continue;
      }
      counts.list_rows_new++;
      counts.statuses[status] = (counts.statuses[status] ?? 0) + 1;
      if (jobId === undefined) continue; // dry run, job not created
      const changed = time(g.d.statusUpdatedAt);
      const score = g.d.fitScore ?? g.d.matchScore ?? null;
      const notes = [g.d.notes?.trim(), g.d.emailEvidence?.trim()].filter(Boolean).join("\n\n");
      rows.push({
        user_id: userId,
        job_id: jobId,
        status,
        fit_score: score === null ? null : Math.max(0, Math.min(100, Math.round(score))),
        fit_reason: (g.d.fitReason || g.d.matchReason || "").slice(0, 500) || null,
        fit_scored_at: score === null ? null : (time(g.d.foundAt) ?? changed),
        notes: notes.slice(0, NOTES_MAX) || null,
        reviewed_at: time(g.d.reviewedAt) ?? (status !== "new" ? changed : null),
        applied_at: time(g.d.appliedAt) ?? (APPLIED.includes(status) ? changed : null),
        status_updated_at: changed,
        created_at: time(g.d.foundAt) ?? changed ?? new Date().toISOString(),
      });
    }
    if (!dry) {
      for (const part of chunks(rows)) {
        const { error } = await db.from("user_jobs").upsert(part, { onConflict: "user_id,job_id", ignoreDuplicates: true });
        if (error) die(`${name}: ${error.message}`);
      }
    }
  }

  out({ dry_run: dry, ...counts });
  for (const k of kept) out({ kept_current_status: k });
}

main().catch((e) => die(e instanceof Error ? e.message : String(e)));
