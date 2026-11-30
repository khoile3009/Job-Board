import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { cardCls } from "@/components/ui";

// Layout for the signed-out pages. Signed-in visitors go to the tracker.
export async function AuthShell({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (user) redirect("/");
  return (
    <main className="mx-auto flex min-h-screen max-w-sm flex-col justify-center gap-6 px-4">
      <div className="flex items-center gap-2">
        <span className="grid h-9 w-9 place-items-center rounded-lg bg-accent text-sm font-bold text-accent-fg">
          JT
        </span>
        <h1 className="text-2xl font-semibold tracking-tight">Job tracker</h1>
      </div>
      <div className={`${cardCls} flex flex-col gap-4 p-5`}>
        <h2 className="text-base font-semibold">{title}</h2>
        {children}
      </div>
    </main>
  );
}
