// Finds a company's job board by guessing slugs, ported from fetch_jobs.py.

import { ashby, greenhouse, lever, workable, type Ats, type BoardResult, type FetchOpts } from "./boards";

const SUFFIXES = /\s+(inc|labs|ai|hq|technologies|technology|corp|co|app)$/;

export function slugGuesses(name: string, website?: string | null): string[] {
  const n = name
    .toLowerCase()
    .replace(/\(.*?\)/g, " ")
    .replace(/[.,'&!]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  const base = n.replace(SUFFIXES, "").trim();
  const out = [n.replace(/[^a-z0-9]/g, ""), n.replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, ""), base.replace(/[^a-z0-9]/g, "")];
  if (website) {
    try {
      const host = new URL(website.includes("://") ? website : `https://${website}`).hostname.replace(/^www\./, "");
      const label = host.split(".")[0];
      // Board hosts (jobs.lever.co etc.) say nothing about the slug.
      if (label && !/^(jobs|careers|boards|apply)$/.test(label)) out.push(label);
    } catch {
      // Not a URL: ignore.
    }
  }
  return [...new Set(out)].filter((s) => s.length >= 2).slice(0, 4);
}

// A careers URL that already points at a known board gives the answer directly.
export function boardFromUrl(url: string | null | undefined): { ats: Ats; token: string } | null {
  if (!url) return null;
  const rules: [Ats, RegExp][] = [
    ["greenhouse", /(?:boards|job-boards)(?:\.eu)?\.greenhouse\.io\/(?:embed\/job_board\?for=)?([\w-]+)/i],
    ["lever", /jobs\.lever\.co\/([\w-]+)/i],
    ["ashby", /jobs\.ashbyhq\.com\/([\w.-]+)/i],
    ["workable", /apply\.workable\.com\/([\w-]+)/i],
    ["smartrecruiters", /(?:jobs|careers)\.smartrecruiters\.com\/([\w-]+)/i],
  ];
  for (const [ats, re] of rules) {
    const m = url.match(re);
    if (m) return { ats, token: m[1] };
  }
  return null;
}

const ALL: FetchOpts = { prefilter: () => true, known: new Set() };
const PROBES: [Ats, (slug: string, o: FetchOpts) => Promise<BoardResult | null>][] = [
  ["ashby", ashby],
  ["greenhouse", greenhouse],
  ["lever", lever],
  ["workable", workable],
];

// First board with at least one job wins. Errors on one probe don't stop the others.
export async function findBoard(name: string, website?: string | null): Promise<{ ats: Ats; token: string } | null> {
  const direct = boardFromUrl(website);
  if (direct) return direct;
  for (const slug of slugGuesses(name, website)) {
    for (const [ats, fn] of PROBES) {
      const r = await fn(slug, ALL).catch(() => null);
      if (r && r.seenIds.length > 0) return { ats, token: slug };
    }
  }
  return null;
}
