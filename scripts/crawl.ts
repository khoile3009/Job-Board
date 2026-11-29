// CLI for Claude sessions that crawl careers pages with no API, and for running
// the API fetch by hand. JSON lines go to stdout, messages to stderr.
//
//   npm run crawl -- pending                          companies Claude should crawl
//   npm run crawl -- set-board <id> <ats> <token>     switch a company to an API board
//   npm run crawl -- set-board <id> workday <tenant> <wd> <site>
//   npm run crawl -- set-careers <id> <url>           record the careers page URL
//   npm run crawl -- save <id> <jobs.json> [--partial]
//   npm run crawl -- fetch [id ...]                   run the API fetch now
//   npm run crawl -- resolve                          find boards for pending companies
//
// jobs.json is an array of {title, url, location?, remote?, description?,
// posted_at?, compensation?, external_id?}. external_id defaults to the url.
// Use --partial when the crawl did not see every listing, so nothing is closed.

import { readFileSync } from "node:fs";
import { createAdminClient } from "../src/lib/supabase/admin";
import { resolvePending, runFetch, saveCrawled } from "../src/lib/fetch/pipeline";

const ATS = ["greenhouse", "lever", "ashby", "workable", "smartrecruiters", "workday"];

const out = (x: unknown) => process.stdout.write(JSON.stringify(x) + "\n");
const die = (msg: string): never => {
  process.stderr.write(msg + "\n");
  process.exit(1);
};

function usage(): never {
  return die(
    [
      "usage:",
      "  crawl pending",
      "  crawl set-board <id> <ats> <token>",
      "  crawl set-board <id> workday <tenant> <wd> <site>",
      "  crawl set-careers <id> <url>",
      "  crawl save <id> <jobs.json> [--partial]",
      "  crawl fetch [id ...]",
      "  crawl resolve",
    ].join("\n"),
  );
}

function id(s: string | undefined): number {
  const n = Number(s);
  if (!Number.isInteger(n) || n <= 0) die(`bad company id: ${s}`);
  return n;
}

async function pending() {
  const db = createAdminClient();
  const { data, error } = await db
    .from("companies")
    .select("id, name, careers_url, status, last_fetched_at, last_error, user_companies!inner(user_id)")
    .eq("fetch_method", "claude")
    .neq("status", "paused")
    .order("last_fetched_at", { ascending: true, nullsFirst: true });
  if (error) die(error.message);
  for (const c of (data ?? []) as Record<string, unknown>[]) {
    const followers = (c.user_companies as unknown[]).length;
    delete c.user_companies;
    out({ ...c, followers });
  }
}

async function setBoard(args: string[]) {
  const [rawId, ats, ...rest] = args;
  const companyId = id(rawId);
  if (!ats || !ATS.includes(ats)) die(`ats must be one of: ${ATS.join(", ")}`);
  let update: Record<string, unknown>;
  if (ats === "workday") {
    const [tenant, wd, site] = rest;
    if (!tenant || !wd || !site) usage();
    update = { ats, board_token: `${tenant}/${site}`, ats_config: { tenant, wd, site } };
  } else {
    if (!rest[0]) usage();
    update = { ats, board_token: rest[0], ats_config: null };
  }
  const db = createAdminClient();
  const { data, error } = await db
    .from("companies")
    .update({ ...update, fetch_method: "api", status: "active", last_error: null })
    .eq("id", companyId)
    .select("id, name, ats, board_token")
    .single();
  if (error) die(error.code === "23505" ? "that board already belongs to another company" : error.message);
  out(data);
  process.stderr.write("Run `crawl fetch " + companyId + "` to test it.\n");
}

async function setCareers(args: string[]) {
  const [rawId, url] = args;
  const companyId = id(rawId);
  if (!url || !/^https?:\/\//.test(url)) die("url must start with http:// or https://");
  const db = createAdminClient();
  const { data, error } = await db
    .from("companies")
    .update({ careers_url: url })
    .eq("id", companyId)
    .select("id, name, careers_url")
    .single();
  if (error) die(error.message);
  out(data);
}

async function save(args: string[]) {
  const partial = args.includes("--partial");
  const [rawId, file] = args.filter((a) => a !== "--partial");
  const companyId = id(rawId);
  if (!file) usage();
  let jobs: unknown;
  try {
    jobs = JSON.parse(readFileSync(file, "utf8"));
  } catch (e) {
    die(`can't read ${file}: ${(e as Error).message}`);
  }
  if (!Array.isArray(jobs)) die("jobs.json must be an array");
  const list = jobs as Record<string, unknown>[];
  list.forEach((j, i) => {
    if (typeof j.title !== "string" || !j.title.trim()) die(`job ${i}: title is required`);
    if (typeof j.url !== "string" || !/^https?:\/\//.test(j.url)) die(`job ${i}: url must be http(s)`);
  });
  if (list.length === 0 && !partial) die("no jobs: pass --partial if the page really lists none, or check the crawl");
  const stats = await saveCrawled(companyId, list as { title: string; url: string }[], !partial);
  out({ company_id: companyId, complete: !partial, ...stats });
}

async function main() {
  const [cmd, ...args] = process.argv.slice(2);
  switch (cmd) {
    case "pending":
      return pending();
    case "set-board":
      return setBoard(args);
    case "set-careers":
      return setCareers(args);
    case "save":
      return save(args);
    case "fetch":
      return out(await runFetch({ ids: args.map(id), deadlineMs: 30 * 60_000 }));
    case "resolve":
      for (const r of await resolvePending({ limit: 50, deadlineMs: 10 * 60_000 })) out(r);
      return;
    default:
      usage();
  }
}

main().catch((e) => die(e instanceof Error ? e.message : String(e)));
