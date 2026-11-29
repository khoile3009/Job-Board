"use server";

import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/auth";
import { text, type FormState } from "@/lib/form";
import { isStatus, NOTES_MAX } from "@/lib/jobs";

export async function updateJob(_prev: FormState, formData: FormData): Promise<FormState> {
  const { supabase, user } = await requireUser();

  const jobId = Number(text(formData, "job_id"));
  if (!Number.isInteger(jobId) || jobId <= 0) {
    return { status: "error", message: "Unknown job." };
  }
  const status = text(formData, "status");
  if (!isStatus(status)) {
    return { status: "error", message: "Pick a status from the list." };
  }
  const notes = String(formData.get("notes") ?? "").trim();
  if (notes.length > NOTES_MAX) {
    return { status: "error", message: `Notes can be at most ${NOTES_MAX} characters.` };
  }

  const { data, error } = await supabase
    .from("user_jobs")
    .update({ status, notes: notes || null })
    .eq("user_id", user.id)
    .eq("job_id", jobId)
    .select("job_id");
  if (error) return { status: "error", message: error.message };
  if (!data?.length) return { status: "error", message: "That job isn't on your list." };

  revalidatePath("/", "layout");
  return { status: "ok", message: "Saved." };
}
