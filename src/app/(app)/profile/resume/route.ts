import { NextResponse } from "next/server";
import { requireUser } from "@/lib/auth";

// Opens the signed-in user's own resume PDF via a short-lived signed URL.
export async function GET() {
  const { supabase, user } = await requireUser();
  const { data: profile } = await supabase
    .from("profiles")
    .select("resume_path")
    .eq("id", user.id)
    .single();
  if (!profile?.resume_path) {
    return new NextResponse("No resume uploaded.", { status: 404 });
  }

  const { data, error } = await supabase.storage
    .from("resumes")
    .createSignedUrl(profile.resume_path, 60);
  if (error || !data) {
    return new NextResponse("Could not open the resume.", { status: 500 });
  }
  return NextResponse.redirect(data.signedUrl);
}
