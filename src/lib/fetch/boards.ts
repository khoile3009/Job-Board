// Job-board fetchers. Each returns every listed id (to mark jobs seen or
// closed) plus full postings for the ones worth keeping.

import { getJson, pool, stripHtml } from "./http";

export type Ats = "greenhouse" | "lever" | "ashby" | "workday" | "smartrecruiters" | "workable";

export type Posting = {
  external_id: string;
  title: string;
  location: string | null;
  remote: boolean | null;
  url: string;
  description: string | null;
  posted_at: string | null;
  compensation: string | null;
};

export type FetchOpts = {
  // Cheap title/location check, so detail calls go only to likely matches.
  prefilter: (title: string, location: string | null, remote: boolean | null) => boolean;
  // Ids already in the jobs table: no detail call, just marked seen.
  known: Set<string>;
  config?: Record<string, unknown> | null;
};

export type BoardResult = {
  // New postings that passed the prefilter (with details when the board needs a second call).
  postings: Posting[];
  // Every id on the board, matching or not. Used for last_seen_at and closing.
  seenIds: string[];
  // False when the listing was cut short (page cap, search filter), so unseen jobs must not be closed.
  complete: boolean;
};

export const DETAIL_CAP = 60;
const DESC_CAP = 6000;
const DETAIL_CONCURRENCY = 6;

const cap = (s: string | null | undefined) => (s ? s.slice(0, DESC_CAP) : null);
const nonEmpty = (s: string | null | undefined) => (s && s.trim() ? s.trim() : null);
const joinPlaces = (xs: (string | null | undefined)[]) => {
  const uniq = [...new Set(xs.map((x) => x?.trim()).filter((x): x is string => !!x))];
  return uniq.length ? uniq.join(" / ") : null;
};
const isoDate = (v: string | number | null | undefined) => {
  if (v === null || v === undefined || v === "") return null;
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
};
const enc = encodeURIComponent;

// Boards that return everything in one call.
function finishSimple(all: Posting[], o: FetchOpts): BoardResult {
  return {
    postings: all.filter((p) => !o.known.has(p.external_id) && o.prefilter(p.title, p.location, p.remote)),
    seenIds: all.map((p) => p.external_id),
    complete: true,
  };
}

// ---- Greenhouse ----

type GhJob = {
  id: number;
  title: string;
  location?: { name?: string };
  absolute_url: string;
  updated_at?: string;
  first_published?: string;
  content?: string;
};

export async function greenhouse(slug: string, o: FetchOpts): Promise<BoardResult | null> {
  const data = await getJson<{ jobs?: GhJob[] }>(
    `https://boards-api.greenhouse.io/v1/boards/${enc(slug)}/jobs?content=true`,
  );
  if (!data?.jobs) return null;
  const all = data.jobs.map<Posting>((j) => ({
    external_id: String(j.id),
    title: j.title.trim(),
    location: nonEmpty(j.location?.name),
    remote: null,
    url: j.absolute_url,
    description: cap(stripHtml(j.content)),
    posted_at: isoDate(j.first_published ?? j.updated_at),
    compensation: null,
  }));
  return finishSimple(all, o);
}

// ---- Lever ----

type LeverJob = {
  id: string;
  text: string;
  hostedUrl: string;
  createdAt?: number;
  workplaceType?: string;
  categories?: { location?: string; allLocations?: string[] };
  descriptionPlain?: string;
  lists?: { text?: string; content?: string }[];
  salaryRange?: { min?: number; max?: number; currency?: string; interval?: string };
};

export async function lever(slug: string, o: FetchOpts): Promise<BoardResult | null> {
  const data = await getJson<LeverJob[]>(`https://api.lever.co/v0/postings/${enc(slug)}?mode=json`);
  if (!Array.isArray(data)) return null;
  const all = data.map<Posting>((j) => {
    const remote = j.workplaceType === "remote";
    let location = joinPlaces(j.categories?.allLocations ?? [j.categories?.location]);
    if (remote) location = location ? `${location} (Remote)` : "Remote";
    const lists = (j.lists ?? []).map((l) => `${l.text ?? ""}: ${stripHtml(l.content)}`).join("\n");
    const s = j.salaryRange;
    return {
      external_id: j.id,
      title: j.text.trim(),
      location,
      remote: remote ? true : j.workplaceType ? false : null,
      url: j.hostedUrl,
      description: cap([j.descriptionPlain ?? "", lists].filter(Boolean).join("\n")),
      posted_at: isoDate(j.createdAt),
      compensation:
        s?.min && s?.max ? `${s.currency ?? ""} ${s.min}-${s.max}${s.interval ? ` ${s.interval}` : ""}`.trim() : null,
    };
  });
  return finishSimple(all, o);
}

// ---- Ashby ----

type AshbyJob = {
  id: string;
  title: string;
  location?: string;
  secondaryLocations?: { location?: string }[];
  isRemote?: boolean;
  workplaceType?: string;
  isListed?: boolean;
  jobUrl: string;
  publishedAt?: string;
  descriptionPlain?: string;
  descriptionHtml?: string;
  compensation?: { compensationTierSummary?: string };
};

// Some boards (Ramp) set isRemote on hybrid and on-site roles, so workplaceType
// wins when it's there. A remote secondary location like "Remote (US)" still
// matches through the location text.
function ashbyRemote(j: AshbyJob): boolean | null {
  const w = j.workplaceType?.toLowerCase();
  if (w === "remote") return true;
  if (w === "hybrid" || w === "onsite") return false;
  return j.isRemote === true ? true : null;
}

export async function ashby(slug: string, o: FetchOpts): Promise<BoardResult | null> {
  const data = await getJson<{ jobs?: AshbyJob[] }>(
    `https://api.ashbyhq.com/posting-api/job-board/${enc(slug)}?includeCompensation=true`,
  );
  if (!data?.jobs) return null;
  const all = data.jobs
    .filter((j) => j.isListed !== false)
    .map<Posting>((j) => ({
      external_id: j.id,
      title: j.title.trim(),
      location: joinPlaces([j.location, ...(j.secondaryLocations ?? []).map((s) => s.location)]),
      remote: ashbyRemote(j),
      url: j.jobUrl,
      description: cap(j.descriptionPlain || stripHtml(j.descriptionHtml)),
      posted_at: isoDate(j.publishedAt),
      compensation: nonEmpty(j.compensation?.compensationTierSummary),
    }));
  return finishSimple(all, o);
}

// ---- Workable ----

type WorkableJob = {
  shortcode: string;
  title: string;
  url?: string;
  published_on?: string;
  telecommuting?: boolean;
  locations?: { city?: string; region?: string; country?: string }[];
  city?: string;
  state?: string;
  country?: string;
  description?: string;
};

export async function workable(slug: string, o: FetchOpts): Promise<BoardResult | null> {
  const data = await getJson<{ jobs?: WorkableJob[] }>(
    `https://apply.workable.com/api/v1/widget/accounts/${enc(slug)}?details=true`,
  );
  if (!data?.jobs) return null;
  const place = (c?: string, r?: string, k?: string) => [c, r, k].filter(Boolean).join(", ");
  const all = data.jobs.map<Posting>((j) => ({
    external_id: j.shortcode,
    title: j.title.trim(),
    location: j.locations?.length
      ? joinPlaces(j.locations.map((l) => place(l.city, l.region, l.country)))
      : nonEmpty(place(j.city, j.state, j.country)),
    remote: j.telecommuting === true ? true : null,
    url: j.url || `https://apply.workable.com/${enc(slug)}/j/${j.shortcode}/`,
    description: cap(stripHtml(j.description)),
    posted_at: isoDate(j.published_on),
    compensation: null,
  }));
  return finishSimple(all, o);
}

// ---- SmartRecruiters ----

type SrListJob = {
  id: string;
  name: string;
  releasedDate?: string;
  location?: { city?: string; region?: string; country?: string; fullLocation?: string; remote?: boolean };
};
type SrDetail = {
  postingUrl?: string;
  releasedDate?: string;
  jobAd?: { sections?: Record<string, { text?: string } | undefined> };
};

export async function smartrecruiters(slug: string, o: FetchOpts): Promise<BoardResult | null> {
  const base = `https://api.smartrecruiters.com/v1/companies/${enc(slug)}/postings`;
  const search = typeof o.config?.search === "string" ? o.config.search : "";
  const list: SrListJob[] = [];
  let offset = 0;
  let total = Infinity;
  while (offset < total && offset < 500) {
    const q = search ? `&q=${enc(search)}` : "";
    const page = await getJson<{ content?: SrListJob[]; totalFound?: number }>(
      `${base}?limit=100&offset=${offset}${q}`,
    );
    if (!page?.content) {
      if (offset === 0) return null;
      break;
    }
    list.push(...page.content);
    total = page.totalFound ?? list.length;
    if (page.content.length === 0) break;
    offset += 100;
  }
  // An empty company still answers with totalFound 0; treat that as "no board" only during discovery.
  const complete = !search && list.length >= total;

  const loc = (j: SrListJob) =>
    nonEmpty(j.location?.fullLocation) ??
    nonEmpty([j.location?.city, j.location?.region, j.location?.country].filter(Boolean).join(", "));
  const candidates = list
    .filter((j) => !o.known.has(j.id) && o.prefilter(j.name, loc(j), j.location?.remote ? true : null))
    .slice(0, DETAIL_CAP);

  const postings = await pool(candidates, DETAIL_CONCURRENCY, async (j): Promise<Posting> => {
    const d = await getJson<SrDetail>(`${base}/${enc(j.id)}`).catch(() => null);
    const s = d?.jobAd?.sections ?? {};
    const body = ["jobDescription", "qualifications", "additionalInformation"]
      .map((k) => stripHtml(s[k]?.text))
      .filter(Boolean)
      .join("\n");
    return {
      external_id: j.id,
      title: j.name.trim(),
      location: loc(j),
      remote: j.location?.remote ? true : null,
      url: d?.postingUrl || `https://jobs.smartrecruiters.com/${enc(slug)}/${enc(j.id)}`,
      description: cap(body),
      posted_at: isoDate(d?.releasedDate ?? j.releasedDate),
      compensation: null,
    };
  });
  return { postings, seenIds: list.map((j) => j.id), complete };
}

// ---- Workday ----

type WdListJob = { title: string; externalPath: string; locationsText?: string; postedOn?: string };
type WdDetail = {
  jobPostingInfo?: {
    title?: string;
    location?: string;
    additionalLocations?: string[];
    remoteType?: string;
    externalUrl?: string;
    startDate?: string;
    jobDescription?: string;
  };
};

export type WorkdayConfig = { tenant: string; wd: string | number; site: string; search?: string };

const WD_PAGE = 20;
const WD_MAX_PAGES = 10;

export async function workday(cfg: WorkdayConfig, o: FetchOpts): Promise<BoardResult | null> {
  const wd = String(cfg.wd).replace(/^wd/i, "");
  const host = `https://${cfg.tenant}.wd${wd}.myworkdayjobs.com`;
  const api = `${host}/wday/cxs/${enc(cfg.tenant)}/${enc(cfg.site)}`;
  const search = cfg.search ?? "";

  const list: WdListJob[] = [];
  let total = Infinity;
  let pages = 0;
  while (list.length < total && pages < WD_MAX_PAGES) {
    const page = await getJson<{ jobPostings?: WdListJob[]; total?: number }>(`${api}/jobs`, {
      appliedFacets: {},
      limit: WD_PAGE,
      offset: pages * WD_PAGE,
      searchText: search,
    });
    if (!page?.jobPostings) {
      if (pages === 0) return null;
      break;
    }
    // Workday reports total only on the first page.
    if (pages === 0) total = page.total ?? page.jobPostings.length;
    list.push(...page.jobPostings);
    pages++;
    if (page.jobPostings.length < WD_PAGE) break;
  }
  const complete = !search && list.length >= total;

  const idOf = (path: string) => {
    const tail = path.split("/").pop() ?? path;
    const i = tail.lastIndexOf("_");
    return i >= 0 ? tail.slice(i + 1) : tail;
  };
  const listLoc = (j: WdListJob) =>
    j.locationsText && !/^\d+ locations?$/i.test(j.locationsText.trim()) ? j.locationsText.trim() : null;

  const candidates = list
    .filter((j) => !o.known.has(idOf(j.externalPath)) && o.prefilter(j.title, listLoc(j), null))
    .slice(0, DETAIL_CAP);

  const postings = await pool(candidates, DETAIL_CONCURRENCY, async (j): Promise<Posting> => {
    const d = (await getJson<WdDetail>(`${api}${j.externalPath}`).catch(() => null))?.jobPostingInfo;
    const remote = d?.remoteType ? /^remote/i.test(d.remoteType) : null;
    return {
      external_id: idOf(j.externalPath),
      title: (d?.title ?? j.title).trim(),
      location: joinPlaces([d?.location ?? listLoc(j), ...(d?.additionalLocations ?? [])]),
      remote: remote ? true : remote === false ? false : null,
      url: d?.externalUrl || `${host}/${cfg.site}${j.externalPath}`,
      description: cap(stripHtml(d?.jobDescription)),
      posted_at: isoDate(d?.startDate),
      compensation: null,
    };
  });
  return { postings, seenIds: list.map((j) => idOf(j.externalPath)), complete };
}

// ---- Dispatch ----

export type BoardRef = { ats: string | null; board_token: string | null; ats_config: Record<string, unknown> | null };

export async function fetchBoard(c: BoardRef, o: FetchOpts): Promise<BoardResult | null> {
  const token = c.board_token ?? "";
  switch (c.ats) {
    case "greenhouse":
      return greenhouse(token, o);
    case "lever":
      return lever(token, o);
    case "ashby":
      return ashby(token, o);
    case "workable":
      return workable(token, o);
    case "smartrecruiters":
      return smartrecruiters(token, { ...o, config: c.ats_config });
    case "workday": {
      const cfg = c.ats_config as Partial<WorkdayConfig> | null;
      if (!cfg?.tenant || !cfg.wd || !cfg.site) throw new Error("workday needs ats_config {tenant, wd, site}");
      return workday(cfg as WorkdayConfig, o);
    }
    default:
      throw new Error(`no API fetcher for ats ${c.ats ?? "null"}`);
  }
}
