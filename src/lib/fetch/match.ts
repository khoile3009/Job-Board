// Title and location rules, ported from the old fetch_jobs.py.

// required (default true): jobs outside these places are dropped. When false
// they are kept, marked location_ok = false, and score lower.
export type LocationRules = { remote?: boolean; cities?: string[]; required?: boolean };

export type ProfileRules = {
  title_include: string[] | null;
  title_exclude: string[] | null;
  location_rules: LocationRules | null;
};

export type Rules = {
  titleInclude: string[];
  titleExclude: string[];
  remote: boolean;
  required: boolean;
  anyLocation: boolean;
  locInclude: string[];
  locExclude: string[];
};

export const DEFAULT_EXCLUDE = [
  "india", "bangalore", "bengaluru", "hyderabad", "london", "dublin", "berlin", "paris",
  "amsterdam", "singapore", "tokyo", "sydney", "toronto", "vancouver", "brazil", "mexico",
  "poland", "warsaw", "tel aviv", "israel", "emea", "apac", "latam", "uk", "germany", "spain",
  "madrid", "barcelona", "lisbon", "portugal", "japan", "korea", "seoul", "australia",
  "philippines", "argentina", "colombia", "romania", "ukraine", "czech", "prague", "zurich",
  "switzerland", "stockholm", "sweden", "netherlands", "ireland", "france", "italy", "milan",
  "china", "shanghai", "beijing", "taipei", "hong kong", "canada", "united kingdom", "europe",
  "ontario", "montreal", "quebec", "british columbia", "new zealand", "nigeria", "kenya",
  "south africa", "egypt", "vietnam", "indonesia", "malaysia", "thailand", "chile", "peru",
  "costa rica", "belgium", "denmark", "finland", "norway", "austria", "hungary", "greece",
  "turkey", "estonia", "lithuania", "latvia", "serbia", "croatia", "bulgaria", "uae", "dubai",
  "saudi", "pakistan", "bangladesh", "sri lanka", "cape town", "munich", "hamburg",
  "edinburgh", "manchester", "cork", "krakow", "bucharest", "sao paulo", "buenos aires",
  "bogota", "guadalajara", "mexico city",
];

const REMOTE_BODY =
  /(remote(?:ly)?,? (?:from anywhere )?(?:in|within|across|from)? ?(?:anywhere in )?(?:the )?(?:us|u\.s\.|usa|united states|north america)\b|(?:location|where could this role be based\?)[^.]{0,40}\bremote\b|(?:this|the) (?:role|position|job) (?:is|can be|will be) (?:fully |100% )?(?:remote|performed remotely|based remotely)|based on our remote working model|work arrangements: remote)/i;
const REMOTE_BODY_NEG = /(not (?:a )?(?:fully )?remote|not open to remote|no remote|non-remote|is not remote)/i;

const clean = (xs: string[] | null | undefined) =>
  (xs ?? []).map((x) => x.trim().toLowerCase()).filter(Boolean);

export function buildRules(p: ProfileRules): Rules {
  const loc = p.location_rules ?? {};
  const remote = loc.remote ?? true;
  const cities = clean(loc.cities);
  const locInclude = [...(remote ? ["remote", "anywhere"] : []), ...cities];
  return {
    titleInclude: clean(p.title_include),
    titleExclude: clean(p.title_exclude),
    remote,
    required: loc.required ?? true,
    anyLocation: locInclude.length === 0,
    locInclude,
    // A city the user lists wins over the default exclude list.
    locExclude: DEFAULT_EXCLUDE.filter((x) => !cities.some((c) => c.includes(x) || x.includes(c))),
  };
}

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

// Short terms (uk, us, sf) match as whole words; longer ones as substrings.
function has(text: string, kw: string): boolean {
  if (kw.length <= 3) return new RegExp(`(?<![a-z])${escapeRe(kw)}(?![a-z])`).test(text);
  return text.includes(kw);
}

export function titleOk(title: string, r: Rules): boolean {
  const t = ` ${title.toLowerCase()} `;
  if (r.titleInclude.length > 0 && !r.titleInclude.some((k) => t.includes(k))) return false;
  return !r.titleExclude.some((k) => t.includes(k));
}

// ok: location matches. no: every listed place is excluded.
// maybe: unknown or missing place, so the description decides (remote in the US).
export type Verdict = "ok" | "no" | "maybe";

export function locationVerdict(location: string | null, remote: boolean | null, r: Rules): Verdict {
  if (r.anyLocation) return "ok";
  if (remote === true && r.remote) return "ok";
  let l = (location ?? "").toLowerCase().trim();
  if (!l) return "maybe";

  // "Austin / Denver (Remote)": the remote tag applies to every place listed.
  const tail = /\(\s*remote\s*\)\s*$/;
  const remoteAll = tail.test(l);
  if (remoteAll) l = l.replace(tail, "").trim();

  const parts = l.split(/\s*(?:\/|;|\||,|&|\band\b|\bor\b)\s*/).filter(Boolean);
  if (parts.length === 0) parts.push("");
  let anyKept = false;
  for (const raw of parts) {
    const p = remoteAll ? `${raw} remote`.trim() : raw;
    if (r.locExclude.some((k) => has(p, k))) continue;
    anyKept = true;
    if (r.locInclude.some((k) => has(p, k))) return "ok";
  }
  return anyKept ? "maybe" : "no";
}

export function remoteInBody(description: string | null | undefined): boolean {
  if (!description) return false;
  return REMOTE_BODY.test(description) && !REMOTE_BODY_NEG.test(description);
}

// Cheap check before detail calls: title fits and the location is not ruled out.
export function prefilterOk(title: string, location: string | null, remote: boolean | null, r: Rules) {
  return titleOk(title, r) && locationVerdict(location, remote, r) !== "no";
}

export function matches(
  job: { title: string; location: string | null; remote: boolean | null; description: string | null },
  r: Rules,
): boolean {
  if (!titleOk(job.title, r)) return false;
  return !r.required || locationOk(job, r);
}

// Whether the job is in one of the profile's places (or remote), whatever "required" says.
export function locationOk(
  job: { location: string | null; remote: boolean | null; description: string | null },
  r: Rules,
): boolean {
  const v = locationVerdict(job.location, job.remote, r);
  return v === "ok" || (v === "maybe" && r.remote && remoteInBody(job.description));
}
