export type FormState = { status: "idle" | "ok" | "error"; message?: string };

export const idle: FormState = { status: "idle" };

export function text(formData: FormData, name: string): string {
  return String(formData.get(name) ?? "").trim();
}

// Splits a textarea on newlines or commas, trims, drops blanks and
// case-insensitive duplicates.
export function list(formData: FormData, name: string, max = 50): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of text(formData, name).split(/[\n,]/)) {
    const item = raw.trim();
    const key = item.toLowerCase();
    if (item && !seen.has(key)) {
      seen.add(key);
      out.push(item.slice(0, 100));
    }
  }
  return out.slice(0, max);
}

export function isHttpUrl(value: string): boolean {
  try {
    const u = new URL(value);
    return u.protocol === "https:" || u.protocol === "http:";
  } catch {
    return false;
  }
}
