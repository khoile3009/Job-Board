"use client";

import { useActionState } from "react";
import { sendMagicLink, type LoginState } from "./actions";

const initial: LoginState = { status: "idle" };

export function LoginForm({ linkError }: { linkError?: string }) {
  const [state, action, pending] = useActionState(sendMagicLink, initial);
  const message = state.message ?? linkError;
  const isError = state.status !== "sent";

  return (
    <form action={action} className="flex flex-col gap-3">
      <label htmlFor="email" className="text-sm font-medium">
        Email
      </label>
      <input
        id="email"
        name="email"
        type="email"
        required
        autoComplete="email"
        className="rounded-md border border-black/15 bg-transparent px-3 py-2 dark:border-white/20"
      />
      <button
        type="submit"
        disabled={pending}
        className="rounded-md bg-foreground px-3 py-2 text-background disabled:opacity-60"
      >
        {pending ? "Sending..." : "Send sign-in link"}
      </button>
      {message && (
        <p
          role={isError ? "alert" : "status"}
          className={
            isError
              ? "text-sm text-red-600 dark:text-red-400"
              : "text-sm text-green-700 dark:text-green-400"
          }
        >
          {message}
        </p>
      )}
    </form>
  );
}
