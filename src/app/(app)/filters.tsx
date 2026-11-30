"use client";

import { useOptimistic, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Spinner } from "@/components/icons";
import { selectCls } from "@/components/ui";
import { DEFAULT_FILTERS, filtersHref, isFiltered, type Filters } from "@/lib/filters";
import { STATUSES, STATUS_LABELS, isStatus } from "@/lib/jobs";

const MIN_OPTIONS = [40, 65, 85];

type Company = { id: number; name: string };

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="flex flex-col gap-1.5">
      <span className="text-xs font-medium text-muted">{label}</span>
      {children}
    </label>
  );
}

export function FilterBar({
  filters,
  companies,
  children,
}: {
  filters: Filters;
  companies: Company[];
  children: React.ReactNode;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [f, setOptimistic] = useOptimistic(filters);

  function apply(patch: Partial<Filters>) {
    const next = { ...f, ...patch, page: 1 };
    startTransition(() => {
      setOptimistic(next);
      router.replace(filtersHref(next), { scroll: false });
    });
  }

  const minOptions = f.min !== null && !MIN_OPTIONS.includes(f.min) ? [...MIN_OPTIONS, f.min].sort((a, b) => a - b) : MIN_OPTIONS;

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-end gap-3 rounded-xl border border-border bg-surface p-3 shadow-sm">
        <Field label="Status">
          <select
            value={f.status}
            onChange={(e) => {
              const v = e.target.value;
              apply({ status: v === "all" ? "all" : isStatus(v) ? v : "open" });
            }}
            className={selectCls}
          >
            <option value="open">Open</option>
            <option value="all">All</option>
            {STATUSES.map((s) => (
              <option key={s} value={s}>
                {STATUS_LABELS[s]}
              </option>
            ))}
          </select>
        </Field>

        <Field label="Company">
          <select
            value={f.company ? String(f.company) : ""}
            onChange={(e) => apply({ company: e.target.value ? Number(e.target.value) : null })}
            className={`${selectCls} max-w-[12rem]`}
          >
            <option value="">Any</option>
            {companies.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </Field>

        <Field label="Fit score">
          <select
            value={f.min === null ? "" : String(f.min)}
            onChange={(e) => apply({ min: e.target.value === "" ? null : Number(e.target.value) })}
            className={selectCls}
          >
            <option value="">Any</option>
            {minOptions.map((m) => (
              <option key={m} value={m}>
                {m}+
              </option>
            ))}
          </select>
        </Field>

        <div className="flex flex-col gap-1.5">
          <span className="text-xs font-medium text-muted">Sort</span>
          <div className="inline-flex rounded-lg border border-border bg-background p-0.5" role="group" aria-label="Sort">
            {(
              [
                ["score", "Best fit"],
                ["newest", "Newest"],
              ] as const
            ).map(([value, label]) => (
              <button
                key={value}
                type="button"
                aria-pressed={f.sort === value}
                onClick={() => f.sort !== value && apply({ sort: value })}
                className={`rounded-md px-3 py-1.5 text-sm font-medium transition ${
                  f.sort === value ? "bg-surface text-foreground shadow-sm" : "text-muted hover:text-foreground"
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <button
          type="button"
          role="switch"
          aria-checked={f.closed}
          onClick={() => apply({ closed: !f.closed })}
          className="flex items-center gap-2 py-2 text-sm"
        >
          <span
            className={`relative inline-flex h-5 w-9 shrink-0 rounded-full transition ${
              f.closed ? "bg-accent" : "bg-foreground/15"
            }`}
          >
            <span
              className={`absolute top-0.5 h-4 w-4 rounded-full bg-white shadow transition-all ${
                f.closed ? "left-[1.125rem]" : "left-0.5"
              }`}
            />
          </span>
          Include closed
        </button>

        <div className="ml-auto flex items-center gap-3 py-2">
          {pending && <Spinner className="h-4 w-4 text-muted" />}
          {isFiltered(f) && (
            <button
              type="button"
              onClick={() => apply(DEFAULT_FILTERS)}
              className="text-sm font-medium text-muted transition hover:text-foreground"
            >
              Reset
            </button>
          )}
        </div>
      </div>

      <div aria-busy={pending} className={`transition-opacity ${pending ? "opacity-50" : ""}`}>
        {children}
      </div>
    </div>
  );
}
