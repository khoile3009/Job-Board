import { linkButtonCls } from "@/components/ui";
import { requireUser } from "@/lib/auth";
import { followCompany, unfollowCompany } from "./actions";
import { AddCompanyForm } from "./add-company-form";

export const metadata = { title: "Companies · Job tracker" };

type Company = {
  id: number;
  name: string;
  ats: string | null;
  careers_url: string | null;
  fetch_method: string | null;
  status: "pending" | "active" | "failed" | "paused";
  last_fetched_at: string | null;
  last_error: string | null;
};

const statusCls: Record<Company["status"], string> = {
  pending: "bg-amber-100 text-amber-900 dark:bg-amber-900/40 dark:text-amber-200",
  active: "bg-green-100 text-green-900 dark:bg-green-900/40 dark:text-green-200",
  failed: "bg-red-100 text-red-900 dark:bg-red-900/40 dark:text-red-200",
  paused: "bg-black/10 dark:bg-white/15",
};

export default async function CompaniesPage() {
  const { supabase, user } = await requireUser();
  const [companiesRes, followsRes, profilesRes] = await Promise.all([
    supabase
      .from("companies")
      .select("id, name, ats, careers_url, fetch_method, status, last_fetched_at, last_error")
      .order("name"),
    supabase.from("user_companies").select("user_id, company_id"),
    supabase.from("profiles").select("id, display_name, email"),
  ]);
  if (companiesRes.error) throw new Error("Could not load companies.");

  const companies = (companiesRes.data ?? []) as Company[];
  const names = new Map<string, string>(
    (profilesRes.data ?? []).map((p) => [p.id, p.display_name || p.email]),
  );
  const followers = new Map<number, string[]>();
  for (const f of followsRes.data ?? []) {
    const list = followers.get(f.company_id) ?? [];
    list.push(f.user_id);
    followers.set(f.company_id, list);
  }

  const mine = companies.filter((c) => followers.get(c.id)?.includes(user.id)).length;

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-2xl font-semibold">Companies</h1>
        <p className="text-sm opacity-70">
          Shared list. Follow the ones you want jobs from. You follow {mine} of{" "}
          {companies.length}.
        </p>
      </div>

      <AddCompanyForm />

      {companies.length === 0 ? (
        <p className="text-sm opacity-70">No companies yet. Add the first one above.</p>
      ) : (
        <ul className="divide-y divide-black/10 dark:divide-white/15">
          {companies.map((c) => {
            const ids = followers.get(c.id) ?? [];
            const following = ids.includes(user.id);
            const who = ids.map((id) => (id === user.id ? "you" : names.get(id) ?? "someone"));
            return (
              <li key={c.id} className="flex flex-wrap items-start justify-between gap-3 py-3">
                <div className="flex min-w-0 flex-col gap-1">
                  <div className="flex flex-wrap items-center gap-2">
                    {c.careers_url ? (
                      <a
                        href={c.careers_url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="font-medium underline"
                      >
                        {c.name}
                      </a>
                    ) : (
                      <span className="font-medium">{c.name}</span>
                    )}
                    <span className={`rounded px-1.5 py-0.5 text-xs ${statusCls[c.status]}`}>
                      {c.status}
                    </span>
                    {c.ats && <span className="text-xs opacity-60">{c.ats}</span>}
                  </div>
                  <p className="text-xs opacity-60">
                    {who.length ? `Followed by ${who.join(", ")}` : "No followers"}
                    {c.last_fetched_at &&
                      ` · fetched ${new Date(c.last_fetched_at).toLocaleDateString("en-US")}`}
                  </p>
                  {c.status === "failed" && c.last_error && (
                    <p className="text-xs text-red-600 dark:text-red-400">{c.last_error}</p>
                  )}
                </div>
                <form action={following ? unfollowCompany : followCompany}>
                  <input type="hidden" name="company_id" value={c.id} />
                  <button type="submit" className={linkButtonCls}>
                    {following ? "Unfollow" : "Follow"}
                  </button>
                </form>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
