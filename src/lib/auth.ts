import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";

// Returns a Supabase client and the signed-in user, or sends them to /login.
export async function requireUser() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");
  return { supabase, user };
}
