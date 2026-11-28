"use server";

import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/auth";
import { isHttpUrl, text, type FormState } from "@/lib/form";

type Supabase = Awaited<ReturnType<typeof requireUser>>["supabase"];

function escapeLike(value: string): string {
  return value.replace(/[\\%_]/g, (c) => `\\${c}`);
}

async function findByName(supabase: Supabase, name: string) {
  const { data } = await supabase
    .from("companies")
    .select("id")
    .ilike("name", escapeLike(name))
    .limit(1)
    .maybeSingle();
  return data?.id as number | undefined;
}

async function follow(supabase: Supabase, userId: string, companyId: number) {
  return supabase
    .from("user_companies")
    .upsert(
      { user_id: userId, company_id: companyId },
      { onConflict: "user_id,company_id", ignoreDuplicates: true },
    );
}

export async function addCompany(
  _prev: FormState,
  formData: FormData,
): Promise<FormState> {
  const { supabase, user } = await requireUser();

  const name = text(formData, "name").replace(/\s+/g, " ");
  const careersUrl = text(formData, "careers_url");
  if (name.length < 1 || name.length > 100) {
    return { status: "error", message: "Name must be 1 to 100 characters." };
  }
  if (careersUrl && !isHttpUrl(careersUrl)) {
    return { status: "error", message: "Careers URL must start with http:// or https://." };
  }

  let companyId = await findByName(supabase, name);
  let existed = companyId !== undefined;

  if (companyId === undefined) {
    const { data, error } = await supabase
      .from("companies")
      .insert({ name, careers_url: careersUrl || null, created_by: user.id })
      .select("id")
      .single();
    if (error?.code === "23505") {
      // Someone added it at the same moment.
      companyId = await findByName(supabase, name);
      existed = true;
    } else if (error) {
      return { status: "error", message: error.message };
    } else {
      companyId = data.id as number;
    }
  }
  if (companyId === undefined) {
    return { status: "error", message: "Could not add the company. Try again." };
  }

  const { error: followError } = await follow(supabase, user.id, companyId);
  if (followError) return { status: "error", message: followError.message };

  revalidatePath("/", "layout");
  return {
    status: "ok",
    message: existed
      ? `${name} was already on the list. You now follow it.`
      : `Added ${name}. It will be set up before the next fetch.`,
  };
}

function companyIdFrom(formData: FormData): number | null {
  const id = Number(text(formData, "company_id"));
  return Number.isInteger(id) && id > 0 ? id : null;
}

export async function followCompany(formData: FormData) {
  const { supabase, user } = await requireUser();
  const id = companyIdFrom(formData);
  if (id === null) return;
  await follow(supabase, user.id, id);
  revalidatePath("/", "layout");
}

export async function unfollowCompany(formData: FormData) {
  const { supabase, user } = await requireUser();
  const id = companyIdFrom(formData);
  if (id === null) return;
  await supabase
    .from("user_companies")
    .delete()
    .eq("user_id", user.id)
    .eq("company_id", id);
  revalidatePath("/", "layout");
}
