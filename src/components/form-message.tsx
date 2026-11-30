import type { FormState } from "@/lib/form";

export function FormMessage({ state }: { state: FormState }) {
  if (!state.message) return null;
  const isError = state.status === "error";
  return (
    <p
      role={isError ? "alert" : "status"}
      className={
        isError
          ? "text-sm text-rose-600 dark:text-rose-400"
          : "text-sm text-emerald-700 dark:text-emerald-400"
      }
    >
      {state.message}
    </p>
  );
}
