import { cardCls } from "@/components/ui";
import { requireUser } from "@/lib/auth";
import { PasswordForm } from "./password-form";
import { ProfileForm, type ProfileValues } from "./profile-form";
import { ResumeUpload, type ResumeFile } from "./resume-upload";

export const metadata = { title: "Profile · Job tracker" };

export default async function ProfilePage() {
  const { supabase, user } = await requireUser();
  const [{ data: p, error }, { data: g }] = await Promise.all([
    supabase.from("profiles").select("*").eq("id", user.id).single(),
    supabase.from("goals").select("*").eq("user_id", user.id).single(),
  ]);
  if (error || !p) throw new Error("Could not load your profile.");

  const rules = (p.location_rules ?? {}) as { remote?: boolean; cities?: string[]; required?: boolean };
  const values: ProfileValues = {
    display_name: p.display_name ?? "",
    experience_years: p.experience_years == null ? "" : String(p.experience_years),
    target_titles: p.target_titles ?? [],
    title_include: p.title_include ?? [],
    title_exclude: p.title_exclude ?? [],
    remote: rules.remote ?? true,
    cities: rules.cities ?? [],
    location_required: rules.required ?? true,
    resume: p.resume ?? "",
    fit_notes: p.fit_notes ?? "",
    share_with_household: p.share_with_household,
    apply_per_day: g?.apply_per_day ?? 3,
    review_per_day: g?.review_per_day ?? 10,
  };

  const resumeFile: ResumeFile | null =
    p.resume_path && p.resume_uploaded_at
      ? {
          filename: p.resume_filename ?? "resume.pdf",
          uploadedAt: p.resume_uploaded_at,
          parsedAt:
            p.resume_parsed_sha256 && p.resume_parsed_sha256 === p.resume_sha256
              ? p.resume_parsed_at
              : null,
        }
      : null;

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-1">
        <h1 className="text-2xl font-semibold tracking-tight">Profile</h1>
        <p className="text-sm text-muted">{p.email}</p>
      </div>
      <div className={`${cardCls} p-5`}>
        <ResumeUpload file={resumeFile} />
      </div>
      <div className={`${cardCls} p-5`}>
        <ProfileForm values={values} />
      </div>
      <div className={`${cardCls} p-5`}>
        <PasswordForm />
      </div>
    </div>
  );
}
