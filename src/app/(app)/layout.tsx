import Link from "next/link";
import { requireUser } from "@/lib/auth";

export default async function AppLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const { supabase, user } = await requireUser();
  const { data: profile } = await supabase
    .from("profiles")
    .select("display_name")
    .eq("id", user.id)
    .single();

  return (
    <div className="mx-auto max-w-4xl px-4 py-6">
      <header className="flex flex-wrap items-center justify-between gap-4 border-b border-black/10 pb-4 dark:border-white/15">
        <nav className="flex items-center gap-4">
          <Link href="/" className="font-semibold">
            Job tracker
          </Link>
          <Link href="/companies" className="text-sm">
            Companies
          </Link>
          <Link href="/profile" className="text-sm">
            Profile
          </Link>
        </nav>
        <div className="flex items-center gap-3 text-sm">
          <span className="opacity-70">
            {profile?.display_name || user.email}
          </span>
          <form action="/auth/signout" method="post">
            <button type="submit" className="underline">
              Sign out
            </button>
          </form>
        </div>
      </header>
      <main className="py-6">{children}</main>
    </div>
  );
}
