"use client";

import { useActionState } from "react";
import { FormMessage } from "@/components/form-message";
import { buttonCls, inputCls } from "@/components/ui";
import { idle } from "@/lib/form";
import { NOTES_MAX, STATUSES, STATUS_LABELS, type Status } from "@/lib/jobs";
import { updateJob } from "./actions";

export function JobControls({
  jobId,
  status,
  notes,
}: {
  jobId: number;
  status: Status;
  notes: string;
}) {
  const [state, action, pending] = useActionState(updateJob, idle);

  return (
    <form action={action} className="flex flex-col gap-2">
      <input type="hidden" name="job_id" value={jobId} />
      <div className="flex flex-wrap items-center gap-2">
        <select
          name="status"
          defaultValue={status}
          aria-label="Status"
          className="rounded-md border border-black/15 bg-transparent px-2 py-1 text-sm dark:border-white/20"
        >
          {STATUSES.map((s) => (
            <option key={s} value={s}>
              {STATUS_LABELS[s]}
            </option>
          ))}
        </select>
        <button type="submit" disabled={pending} className={`${buttonCls} py-1 text-sm`}>
          {pending ? "Saving..." : "Save"}
        </button>
        <FormMessage state={state} />
      </div>
      <details open={notes.length > 0}>
        <summary className="cursor-pointer text-sm opacity-70">Notes</summary>
        <textarea
          name="notes"
          rows={3}
          maxLength={NOTES_MAX}
          defaultValue={notes}
          className={`${inputCls} mt-1 text-sm`}
        />
      </details>
    </form>
  );
}
