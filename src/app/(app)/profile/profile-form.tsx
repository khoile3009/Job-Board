"use client";

import { useActionState } from "react";
import { FormMessage } from "@/components/form-message";
import { buttonCls, inputCls } from "@/components/ui";
import { idle } from "@/lib/form";
import { saveProfile } from "./actions";

export type ProfileValues = {
  display_name: string;
  experience_years: string;
  target_titles: string[];
  title_include: string[];
  title_exclude: string[];
  remote: boolean;
  location_required: boolean;
  cities: string[];
  resume: string;
  fit_notes: string;
  share_with_household: boolean;
  apply_per_day: number;
  review_per_day: number;
};

function Field({
  label,
  hint,
  children,
}: {
  label: string;
  hint?: string;
  children: React.ReactNode;
}) {
  return (
    <label className="flex flex-col gap-1.5">
      <span className="text-sm font-medium">{label}</span>
      {children}
      {hint && <span className="text-xs text-muted">{hint}</span>}
    </label>
  );
}

export function ProfileForm({ values }: { values: ProfileValues }) {
  const [state, action, pending] = useActionState(saveProfile, idle);

  return (
    <form action={action} className="flex flex-col gap-5">
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Display name">
          <input name="display_name" defaultValue={values.display_name} className={inputCls} />
        </Field>
        <Field label="Years of experience">
          <input
            name="experience_years"
            type="number"
            min={0}
            max={60}
            step={0.5}
            defaultValue={values.experience_years}
            className={inputCls}
          />
        </Field>
      </div>

      <Field label="Target titles" hint="One per line, or comma separated. Used for fit scoring.">
        <textarea
          name="target_titles"
          rows={3}
          defaultValue={values.target_titles.join("\n")}
          className={inputCls}
        />
      </Field>

      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Title must include one of" hint="e.g. engineer, developer. Blank = any.">
          <textarea
            name="title_include"
            rows={3}
            defaultValue={values.title_include.join("\n")}
            className={inputCls}
          />
        </Field>
        <Field label="Title must not include" hint="e.g. intern, manager, staff">
          <textarea
            name="title_exclude"
            rows={3}
            defaultValue={values.title_exclude.join("\n")}
            className={inputCls}
          />
        </Field>
      </div>

      <fieldset className="flex flex-col gap-2">
        <legend className="text-sm font-medium">Location</legend>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" name="remote" defaultChecked={values.remote} className="h-4 w-4 accent-[rgb(var(--accent))]" />
          Remote is OK
        </label>
        <Field label="Cities" hint="Jobs in these cities also count. e.g. Austin">
          <input name="cities" defaultValue={values.cities.join(", ")} className={inputCls} />
        </Field>
        <label className="flex items-start gap-2 text-sm">
          <input
            type="checkbox"
            name="location_required"
            defaultChecked={values.location_required}
            className="mt-0.5 h-4 w-4 accent-[rgb(var(--accent))]"
          />
          <span>
            Location is required
            <span className="block text-xs text-muted">
              On: jobs elsewhere are skipped and score 0-10. Off: they&apos;re kept, flagged, and score lower.
            </span>
          </span>
        </label>
      </fieldset>

      <Field label="Resume / experience summary" hint="Optional plain text. If filled, used for fit scoring instead of the PDF.">
        <textarea name="resume" rows={10} defaultValue={values.resume} className={inputCls} />
      </Field>

      <Field
        label="Fit notes"
        hint="Optional. Read when scoring jobs: what is not a fit and what counts as a strong match."
      >
        <textarea
          name="fit_notes"
          rows={6}
          defaultValue={values.fit_notes}
          placeholder={"Not a fit: staff, principal or manager roles; 6+ years required; security clearance.\nStrong match: backend or platform roles in fintech or health."}
          className={inputCls}
        />
      </Field>

      <fieldset className="grid gap-4 sm:grid-cols-2">
        <legend className="mb-2 text-sm font-medium">Daily goals</legend>
        <Field label="Applications per day">
          <input
            name="apply_per_day"
            type="number"
            min={0}
            max={100}
            defaultValue={values.apply_per_day}
            className={inputCls}
          />
        </Field>
        <Field label="Jobs reviewed per day">
          <input
            name="review_per_day"
            type="number"
            min={0}
            max={500}
            defaultValue={values.review_per_day}
            className={inputCls}
          />
        </Field>
      </fieldset>

      <label className="flex items-center gap-2 text-sm">
        <input
          type="checkbox"
          name="share_with_household"
          defaultChecked={values.share_with_household}
          className="h-4 w-4 accent-[rgb(var(--accent))]"
        />
        Let others in the household see my job statuses and goals
      </label>

      <div className="flex items-center gap-3 border-t border-border pt-5">
        <button type="submit" disabled={pending} className={buttonCls}>
          {pending ? "Saving..." : "Save"}
        </button>
        <FormMessage state={state} />
      </div>
    </form>
  );
}
