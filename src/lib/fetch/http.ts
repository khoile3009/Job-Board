// HTTP and text helpers shared by the board fetchers.

const UA = "job-tracker/1.0 (personal job search)";
const TIMEOUT_MS = 25_000;
const TRIES = 3;

export class HttpError extends Error {
  constructor(
    public status: number,
    public url: string,
  ) {
    super(`HTTP ${status} for ${url}`);
  }
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

// GET (or POST when body is given) JSON with retries on 429/5xx/network errors.
// Returns null on 404 so callers can treat a missing board as "not found".
// Throws on other failures.
export async function getJson<T = unknown>(url: string, body?: unknown): Promise<T | null> {
  let lastError: unknown;
  for (let i = 0; i < TRIES; i++) {
    try {
      const res = await fetch(url, {
        method: body === undefined ? "GET" : "POST",
        headers: {
          "User-Agent": UA,
          Accept: "application/json",
          ...(body === undefined ? {} : { "Content-Type": "application/json" }),
        },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: AbortSignal.timeout(TIMEOUT_MS),
        cache: "no-store",
      });
      if (res.ok) return (await res.json()) as T;
      if (res.status === 404) return null;
      lastError = new HttpError(res.status, url);
      if (res.status !== 429 && res.status < 500) throw lastError;
    } catch (e) {
      if (e instanceof HttpError && e.status !== 429 && e.status < 500) throw e;
      lastError = e;
    }
    if (i < TRIES - 1) await sleep(1500 * (i + 1));
  }
  throw lastError instanceof Error ? lastError : new Error(String(lastError));
}

const ENTITIES: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
  ndash: "-",
  mdash: "-",
  rsquo: "'",
  lsquo: "'",
  rdquo: '"',
  ldquo: '"',
  hellip: "...",
  bull: "*",
  middot: "*",
};

export function decodeEntities(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, code: string) => {
    if (code[0] === "#") {
      const n = code[1] === "x" || code[1] === "X" ? parseInt(code.slice(2), 16) : parseInt(code.slice(1), 10);
      return Number.isFinite(n) && n > 0 && n < 0x110000 ? String.fromCodePoint(n) : m;
    }
    return ENTITIES[code.toLowerCase()] ?? m;
  });
}

// Some boards double-encode HTML (&lt;p&gt;), so decode, strip, decode again.
export function stripHtml(html: string | null | undefined): string {
  if (!html) return "";
  let s = decodeEntities(html);
  s = s.replace(/<(script|style)[\s\S]*?<\/\1>/gi, " ").replace(/<[^>]+>/g, " ");
  s = decodeEntities(s);
  return s.replace(/\s+/g, " ").trim();
}

// Runs fn over items with at most `limit` in flight.
export async function pool<T, R>(
  items: T[],
  limit: number,
  fn: (item: T) => Promise<R>,
): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  async function worker() {
    while (next < items.length) {
      const i = next++;
      out[i] = await fn(items[i]);
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return out;
}
