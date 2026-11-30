"use client";

import Link from "next/link";
import { useActionState } from "react";
import { buttonCls, inputCls } from "@/components/ui";
import { signIn, type AuthState } from "./actions";

const initial: AuthState = { status: "idle" };

export function LoginForm() {
  const [state, action, pending] = useActionState(signIn, initial);

  return (
    <form action={action} className="flex flex-col gap-4">
      <div className="flex flex-col gap-1.5">
        <label htmlFor="email" className="text-sm font-medium">
          Email
        </label>
        <input
          id="email"
          name="email"
          type="email"
          required
          autoComplete="email"
          className={inputCls}
        />
      </div>
      <div className="flex flex-col gap-1.5">
        <label htmlFor="password" className="text-sm font-medium">
          Password
        </label>
        <input
          id="password"
          name="password"
          type="password"
          required
          autoComplete="current-password"
          className={inputCls}
        />
      </div>
      <button type="submit" disabled={pending} className={buttonCls}>
        {pending ? "Signing in..." : "Sign in"}
      </button>
      {state.message && (
        <p role="alert" className="text-sm text-rose-600 dark:text-rose-400">
          {state.message}
        </p>
      )}
      <p className="border-t border-border pt-3 text-sm text-muted">
        First time?{" "}
        <Link href="/register" className="font-medium text-accent hover:underline">
          Create an account
        </Link>
      </p>
    </form>
  );
}
