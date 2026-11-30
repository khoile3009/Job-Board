import { isStatus, type Status } from "@/lib/jobs";

export type Filters = {
  status: "open" | "all" | Status;
  company: number | null;
  min: number | null;
  closed: boolean;
  sort: "score" | "newest";
  page: number;
};

export const DEFAULT_FILTERS: Filters = {
  status: "open",
  company: null,
  min: null,
  closed: false,
  sort: "score",
  page: 1,
};

function one(v: string | string[] | undefined): string {
  return (Array.isArray(v) ? v[0] : v)?.trim() ?? "";
}

export function parseFilters(sp: Record<string, string | string[] | undefined>): Filters {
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

/** URL for these filters on the tracker page, leaving out defaults. */
export function filtersHref(f: Filters, page = f.page): string {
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

export function isFiltered(f: Filters): boolean {
  return filtersHref(f, 1) !== "/";
}
