"use client";

import { useActionState } from "react";
import { FormMessage } from "@/components/form-message";
import { buttonCls, inputCls, linkButtonCls } from "@/components/ui";
import { idle } from "@/lib/form";
import { removeResume, uploadResume } from "./resume-actions";

export type ResumeFile = {
  filename: string;
  uploadedAt: string;
  parsedAt: string | null;
};

function day(iso: string) {
  return new Date(iso).toLocaleDateString("en-US");
}

export function ResumeUpload({ file }: { file: ResumeFile | null }) {
  const [state, action, pending] = useActionState(uploadResume, idle);

  return (
    <section className="flex flex-col gap-3">
      <h2 className="text-sm font-semibold">Resume PDF</h2>
      {file ? (
        <div className="flex flex-wrap items-center gap-3 text-sm">
          <a href="/profile/resume" target="_blank" rel="noopener" className={linkButtonCls}>
            {file.filename}
          </a>
          <span className="text-xs text-muted">
            uploaded {day(file.uploadedAt)} ·{" "}
            {file.parsedAt ? `parsed ${day(file.parsedAt)}` : "not parsed yet"}
          </span>
          <form action={removeResume}>
            <button type="submit" className={linkButtonCls}>
              Remove
            </button>
          </form>
        </div>
      ) : (
        <p className="text-xs text-muted">No PDF uploaded.</p>
      )}
      <form action={action} className="flex flex-wrap items-center gap-3">
        <input
          name="resume_pdf"
          type="file"
          accept="application/pdf,.pdf"
          required
          aria-label="Resume PDF"
          className={`${inputCls} max-w-sm`}
        />
        <button type="submit" disabled={pending} className={buttonCls}>
          {pending ? "Uploading..." : file ? "Replace" : "Upload"}
        </button>
        <FormMessage state={state} />
      </form>
      <p className="text-xs text-muted">
        PDF, up to 5 MB. Parsed once per file and cached. The text box below, if filled,
        takes priority.
      </p>
    </section>
  );
}
