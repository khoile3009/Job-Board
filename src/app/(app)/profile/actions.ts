"use server";

import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/auth";
import { list, text, type FormState } from "@/lib/form";

function intInRange(raw: string, min: number, max: number): number | null {
  if (!/^\d+$/.test(raw)) return null;
  const n = Number(raw);
  return n >= min && n <= max ? n : null;
}

export async function saveProfile(
  _prev: FormState,
  formData: FormData,
): Promise<FormState> {
  const { supabase, user } = await requireUser();

  const yearsRaw = text(formData, "experience_years");
  const years = yearsRaw === "" ? null : Number(yearsRaw);
  if (years !== null && (!Number.isFinite(years) || years < 0 || years > 60)) {
    return { status: "error", message: "Experience must be between 0 and 60 years." };
  }

  const applyPerDay = intInRange(text(formData, "apply_per_day"), 0, 100);
  const reviewPerDay = intInRange(text(formData, "review_per_day"), 0, 500);
  if (applyPerDay === null || reviewPerDay === null) {
    return {
      status: "error",
      message: "Daily goals must be whole numbers (apply 0 to 100, review 0 to 500).",
    };
  }

  const { error: profileError } = await supabase
    .from("profiles")
    .update({
      display_name: text(formData, "display_name").slice(0, 60) || null,
      experience_years: years === null ? null : Math.round(years * 10) / 10,
      target_titles: list(formData, "target_titles"),
      title_include: list(formData, "title_include"),
      title_exclude: list(formData, "title_exclude"),
      location_rules: {
        remote: formData.get("remote") === "on",
        cities: list(formData, "cities", 20),
        required: formData.get("location_required") === "on",
      },
      resume: text(formData, "resume").slice(0, 50_000) || null,
      fit_notes: text(formData, "fit_notes").slice(0, 5_000) || null,
      share_with_household: formData.get("share_with_household") === "on",
    })
    .eq("id", user.id);
  if (profileError) return { status: "error", message: profileError.message };

  const { error: goalsError } = await supabase
    .from("goals")
    .update({ apply_per_day: applyPerDay, review_per_day: reviewPerDay })
    .eq("user_id", user.id);
  if (goalsError) return { status: "error", message: goalsError.message };

  revalidatePath("/", "layout");
  return { status: "ok", message: "Saved." };
}
