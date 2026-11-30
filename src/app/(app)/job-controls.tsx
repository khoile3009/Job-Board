"use client";

import { useEffect, useOptimistic, useRef, useState, useTransition } from "react";
import { Check, Note, Spinner } from "@/components/icons";
import { idle, type FormState } from "@/lib/form";
import { NOTES_MAX, STATUSES, STATUS_LABELS, isStatus, type Status } from "@/lib/jobs";
import { setJobNotes, setJobStatus } from "./actions";

const STATUS_COLORS: Record<Status, string> = {
  new: "bg-slate-100 text-slate-800 border-slate-200 dark:bg-slate-500/15 dark:text-slate-200 dark:border-slate-500/30",
  interested: "bg-sky-100 text-sky-800 border-sky-200 dark:bg-sky-500/15 dark:text-sky-200 dark:border-sky-500/30",
  applied: "bg-indigo-100 text-indigo-800 border-indigo-200 dark:bg-indigo-500/15 dark:text-indigo-200 dark:border-indigo-500/30",
  screening: "bg-violet-100 text-violet-800 border-violet-200 dark:bg-violet-500/15 dark:text-violet-200 dark:border-violet-500/30",
  interviewing: "bg-amber-100 text-amber-900 border-amber-200 dark:bg-amber-500/15 dark:text-amber-200 dark:border-amber-500/30",
  offer: "bg-emerald-100 text-emerald-800 border-emerald-200 dark:bg-emerald-500/15 dark:text-emerald-200 dark:border-emerald-500/30",
  rejected: "bg-rose-100 text-rose-800 border-rose-200 dark:bg-rose-500/15 dark:text-rose-200 dark:border-rose-500/30",
  "not-interested": "bg-zinc-100 text-zinc-700 border-zinc-200 dark:bg-zinc-500/15 dark:text-zinc-300 dark:border-zinc-500/30",
  archived: "bg-zinc-100 text-zinc-700 border-zinc-200 dark:bg-zinc-500/15 dark:text-zinc-300 dark:border-zinc-500/30",
};

/** Shows "Saved" for a moment after a successful save, and errors until the next try. */
function useSaveResult() {
  const [result, setResult] = useState<FormState>(idle);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current);
  }, []);
  function show(r: FormState) {
    if (timer.current) clearTimeout(timer.current);
    setResult(r);
    if (r.status === "ok") timer.current = setTimeout(() => setResult(idle), 1800);
  }
  return [result, show] as const;
}

function SaveIndicator({ pending, result, label }: { pending: boolean; result: FormState; label: string }) {
  if (pending) {
    return (
      <span className="inline-flex items-center gap-1 text-xs text-muted" role="status">
        <Spinner className="h-3.5 w-3.5" /> Saving
      </span>
    );
  }
  if (result.status === "ok") {
    return (
      <span className="inline-flex items-center gap-1 text-xs text-emerald-600 dark:text-emerald-400" role="status">
        <Check className="h-3.5 w-3.5" /> {label}
      </span>
    );
  }
  if (result.status === "error") {
    return (
      <span className="text-xs text-rose-600 dark:text-rose-400" role="alert">
        {result.message}
      </span>
    );
  }
  return null;
}

export function StatusSelect({ jobId, status }: { jobId: number; status: Status }) {
  const [pending, startTransition] = useTransition();
  const [current, setCurrent] = useOptimistic(status);
  const [result, show] = useSaveResult();

  function onChange(e: React.ChangeEvent<HTMLSelectElement>) {
    const next = e.target.value;
    if (!isStatus(next)) return;
    startTransition(async () => {
      setCurrent(next);
      show(await setJobStatus(jobId, next));
    });
  }

  return (
    <div className="flex flex-col items-start gap-1 sm:items-end">
      <select
        aria-label="Status"
        value={current}
        onChange={onChange}
        disabled={pending}
        className={`select cursor-pointer rounded-full border py-1 pl-3 text-xs font-medium outline-none transition focus-visible:ring-2 focus-visible:ring-accent/40 disabled:cursor-wait ${STATUS_COLORS[current]}`}
      >
        {STATUSES.map((s) => (
          <option key={s} value={s}>
            {STATUS_LABELS[s]}
          </option>
        ))}
      </select>
      <SaveIndicator pending={pending} result={result} label="Saved" />
    </div>
  );
}

export function JobNotes({ jobId, notes }: { jobId: number; notes: string }) {
  const [pending, startTransition] = useTransition();
  const [result, show] = useSaveResult();
  const [value, setValue] = useState(notes);
  const [saved, setSaved] = useState(notes);
  const [open, setOpen] = useState(notes !== "");
  const [prevNotes, setPrevNotes] = useState(notes);

  if (notes !== prevNotes) {
    setPrevNotes(notes);
    setSaved(notes);
    if (value.trim() === notes) setValue(notes);
  }

  function save() {
    const text = value.trim();
    if (text === saved.trim()) {
      if (text === "") setOpen(false);
      return;
    }
    startTransition(async () => {
      const r = await setJobNotes(jobId, text);
      if (r.status === "ok") setSaved(text);
      show(r);
    });
  }

  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="inline-flex items-center gap-1.5 self-start text-xs font-medium text-muted transition hover:text-foreground"
      >
        <Note /> Add note
      </button>
    );
  }

  return (
    <div className="flex flex-col gap-1">
      <textarea
        aria-label="Notes"
        value={value}
        onChange={(e) => setValue(e.target.value)}
        onBlur={save}
        onKeyDown={(e) => {
          if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) e.currentTarget.blur();
          if (e.key === "Escape") {
            setValue(saved);
            e.currentTarget.blur();
          }
        }}
        autoFocus={notes === ""}
        maxLength={NOTES_MAX}
        rows={2}
        placeholder="Notes for this job. Saves when you click away."
        className="w-full resize-y rounded-lg border border-border bg-background/60 px-3 py-2 text-sm outline-none transition placeholder:text-muted focus:border-accent focus:bg-surface focus:ring-2 focus:ring-accent/20"
      />
      <div className="flex min-h-4 items-center justify-between gap-2">
        <SaveIndicator pending={pending} result={result} label="Note saved" />
        {value.length > NOTES_MAX * 0.9 && (
          <span className="ml-auto text-xs text-muted">
            {value.length}/{NOTES_MAX}
          </span>
        )}
      </div>
    </div>
  );
}
