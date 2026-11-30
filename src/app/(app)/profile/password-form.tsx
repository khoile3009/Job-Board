"use client";

import { useActionState } from "react";
import { FormMessage } from "@/components/form-message";
import { buttonCls, inputCls } from "@/components/ui";
import { idle } from "@/lib/form";
import { setPassword } from "./password-actions";

export function PasswordForm() {
  const [state, action, pending] = useActionState(setPassword, idle);

  return (
    <section className="flex flex-col gap-3">
      <div className="flex flex-col gap-0.5">
        <h2 className="text-sm font-semibold">Password</h2>
        <p className="text-xs text-muted">Set or change the password you sign in with.</p>
      </div>
      <form action={action} className="flex flex-col gap-3">
        <div className="grid gap-3 sm:grid-cols-2">
          <input
            name="password"
            type="password"
            required
            minLength={8}
            maxLength={72}
            autoComplete="new-password"
            placeholder="New password"
            aria-label="New password"
            className={inputCls}
          />
          <input
            name="confirm"
            type="password"
            required
            autoComplete="new-password"
            placeholder="Confirm password"
            aria-label="Confirm password"
            className={inputCls}
          />
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <button type="submit" disabled={pending} className={buttonCls}>
            {pending ? "Saving..." : "Save password"}
          </button>
          <FormMessage state={state} />
        </div>
      </form>
    </section>
  );
}
