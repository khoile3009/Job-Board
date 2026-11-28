"use server";

import { createHash } from "node:crypto";
import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/auth";
import type { FormState } from "@/lib/form";

const BUCKET = "resumes";
const MAX_BYTES = 5 * 1024 * 1024;

function pathFor(userId: string) {
  return `${userId}/resume.pdf`;
}

export async function uploadResume(
  _prev: FormState,
  formData: FormData,
): Promise<FormState> {
  const { supabase, user } = await requireUser();

  const file = formData.get("resume_pdf");
  if (!(file instanceof File) || file.size === 0) {
    return { status: "error", message: "Choose a PDF to upload." };
  }
  if (file.size > MAX_BYTES) {
    return { status: "error", message: "PDF must be 5 MB or smaller." };
  }

  const bytes = Buffer.from(await file.arrayBuffer());
  // Check the file itself, not just the browser-supplied type.
  if (bytes.subarray(0, 5).toString("latin1") !== "%PDF-") {
    return { status: "error", message: "That file is not a PDF." };
  }

  const sha256 = createHash("sha256").update(bytes).digest("hex");
  const path = pathFor(user.id);

  const { data: current } = await supabase
    .from("profiles")
    .select("resume_sha256")
    .eq("id", user.id)
    .single();

  const { error: uploadError } = await supabase.storage
    .from(BUCKET)
    .upload(path, bytes, { contentType: "application/pdf", upsert: true });
  if (uploadError) return { status: "error", message: uploadError.message };

  const { error } = await supabase
    .from("profiles")
    .update({
      resume_path: path,
      resume_filename: file.name.slice(0, 200) || "resume.pdf",
      resume_sha256: sha256,
      resume_uploaded_at: new Date().toISOString(),
    })
    .eq("id", user.id);
  if (error) return { status: "error", message: error.message };

  revalidatePath("/", "layout");
  return {
    status: "ok",
    message:
      current?.resume_sha256 === sha256
        ? "Same file as before. The existing parse is kept."
        : "Uploaded. It will be parsed on the next run.",
  };
}

export async function removeResume() {
  const { supabase, user } = await requireUser();
  await supabase.storage.from(BUCKET).remove([pathFor(user.id)]);
  await supabase
    .from("profiles")
    .update({
      resume_path: null,
      resume_filename: null,
      resume_sha256: null,
      resume_uploaded_at: null,
    })
    .eq("id", user.id);
  revalidatePath("/", "layout");
}
