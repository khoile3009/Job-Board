"use server";

import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";

export type AuthState = { status: "idle" | "error"; message?: string };

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function readEmail(formData: FormData) {
  return String(formData.get("email") ?? "").trim().toLowerCase();
}

export async function signIn(
  _prev: AuthState,
  formData: FormData,
): Promise<AuthState> {
  const email = readEmail(formData);
  const password = String(formData.get("password") ?? "");
  if (!EMAIL_RE.test(email)) {
    return { status: "error", message: "Enter a valid email." };
  }
  if (!password) return { status: "error", message: "Enter your password." };

  const supabase = await createClient();
  const { error } = await supabase.auth.signInWithPassword({ email, password });
  if (error) {
    if (/invalid login credentials/i.test(error.message)) {
      return {
        status: "error",
        message: "Wrong email or password. First time here? Create an account.",
      };
    }
    return { status: "error", message: error.message };
  }
  redirect("/");
}

// Only emails in allowed_emails can register: the check_invite trigger
// rejects the rest.
export async function register(
  _prev: AuthState,
  formData: FormData,
): Promise<AuthState> {
  const email = readEmail(formData);
  const password = String(formData.get("password") ?? "");
  const confirm = String(formData.get("confirm") ?? "");
  if (!EMAIL_RE.test(email)) {
    return { status: "error", message: "Enter a valid email." };
  }
  if (password.length < 8 || password.length > 72) {
    return { status: "error", message: "Use 8 to 72 characters for the password." };
  }
  if (password !== confirm) {
    return { status: "error", message: "The passwords don't match." };
  }

  const supabase = await createClient();
  const { data, error } = await supabase.auth.signUp({ email, password });
  if (error) {
    if (/already registered|already exists/i.test(error.message)) {
      return { status: "error", message: "That email already has an account. Sign in instead." };
    }
    // Supabase reports the invite trigger's rejection as a database error.
    if (/database error|invite list/i.test(error.message)) {
      return { status: "error", message: "That email is not invited." };
    }
    return { status: "error", message: error.message };
  }
  if (!data.session) {
    // "Confirm email" is still on in Supabase, or the email already has an
    // account (Supabase hides which).
    return {
      status: "error",
      message:
        "Couldn't sign you in. If you already have an account, sign in instead. Otherwise Confirm email must be turned off in Supabase.",
    };
  }
  redirect("/");
}
