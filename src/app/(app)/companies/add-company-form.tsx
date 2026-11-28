"use client";

import { useActionState } from "react";
import { FormMessage } from "@/components/form-message";
import { buttonCls, inputCls } from "@/components/ui";
import { idle } from "@/lib/form";
import { addCompany } from "./actions";

export function AddCompanyForm() {
  const [state, action, pending] = useActionState(addCompany, idle);

  return (
    <form action={action} className="flex flex-col gap-3">
      <div className="grid gap-3 sm:grid-cols-[1fr_1.5fr_auto]">
        <input
          name="name"
          required
          maxLength={100}
          placeholder="Company name"
          aria-label="Company name"
          className={inputCls}
        />
        <input
          name="careers_url"
          type="url"
          placeholder="Careers page URL (optional)"
          aria-label="Careers page URL"
          className={inputCls}
        />
        <button type="submit" disabled={pending} className={buttonCls}>
          {pending ? "Adding..." : "Add and follow"}
        </button>
      </div>
      <FormMessage state={state} />
    </form>
  );
}
