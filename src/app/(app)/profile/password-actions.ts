"use server";

import { requireUser } from "@/lib/auth";
import type { FormState } from "@/lib/form";

export async function setPassword(
  _prev: FormState,
  formData: FormData,
): Promise<FormState> {
  const { supabase } = await requireUser();
  const password = String(formData.get("password") ?? "");
  const confirm = String(formData.get("confirm") ?? "");

  if (password.length < 8) {
    return { status: "error", message: "Use at least 8 characters." };
  }
  if (password.length > 72) {
    return { status: "error", message: "Use at most 72 characters." };
  }
  if (password !== confirm) {
    return { status: "error", message: "The passwords don't match." };
  }

  const { error } = await supabase.auth.updateUser({ password });
  if (error) {
    if (/different from the old/i.test(error.message)) {
      return { status: "error", message: "That's already your password." };
    }
    return { status: "error", message: error.message };
  }
  return { status: "ok", message: "Password saved. Sign in with it next time." };
}
