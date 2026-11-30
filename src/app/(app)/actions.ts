"use server";

import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/auth";
import type { FormState } from "@/lib/form";
import { isStatus, NOTES_MAX } from "@/lib/jobs";

async function updateUserJob(jobId: unknown, values: Record<string, string | null>): Promise<FormState> {
  if (typeof jobId !== "number" || !Number.isInteger(jobId) || jobId <= 0) {
    return { status: "error", message: "Unknown job." };
  }
  const { supabase, user } = await requireUser();
  const { data, error } = await supabase
    .from("user_jobs")
    .update(values)
    .eq("user_id", user.id)
    .eq("job_id", jobId)
    .select("job_id");
  if (error) return { status: "error", message: error.message };
  if (!data?.length) return { status: "error", message: "That job isn't on your list." };

  revalidatePath("/", "layout");
  return { status: "ok", message: "Saved." };
}

export async function setJobStatus(jobId: number, status: string): Promise<FormState> {
  if (!isStatus(status)) return { status: "error", message: "Pick a status from the list." };
  return updateUserJob(jobId, { status });
}

export async function setJobNotes(jobId: number, notes: string): Promise<FormState> {
  const value = typeof notes === "string" ? notes.trim() : "";
  if (value.length > NOTES_MAX) {
    return { status: "error", message: `Notes can be at most ${NOTES_MAX} characters.` };
  }
  return updateUserJob(jobId, { notes: value || null });
}
