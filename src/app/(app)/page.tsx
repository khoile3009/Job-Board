import Link from "next/link";
import { requireUser } from "@/lib/auth";

export default async function Home() {
  const { supabase, user } = await requireUser();
  const [{ data: profile }, { count }] = await Promise.all([
    supabase
      .from("profiles")
      .select("display_name, target_titles")
      .eq("id", user.id)
      .single(),
    supabase
      .from("user_companies")
      .select("company_id", { count: "exact", head: true })
      .eq("user_id", user.id),
  ]);

  const needsProfile = !profile?.display_name || !profile.target_titles?.length;

  return (
    <div className="flex flex-col gap-3">
      <h1 className="text-2xl font-semibold">
        Hi{profile?.display_name ? `, ${profile.display_name}` : ""}
      </h1>
      {needsProfile && (
        <p>
          Start with your <Link href="/profile" className="underline">profile</Link>:
          name, target titles and location.
        </p>
      )}
      <p>
        You follow {count ?? 0} {count === 1 ? "company" : "companies"}.{" "}
        <Link href="/companies" className="underline">
          Manage companies
        </Link>
      </p>
      <p className="text-sm opacity-70">Jobs show up here once the daily fetch runs.</p>
    </div>
  );
}
