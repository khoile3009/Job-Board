import type { FormState } from "@/lib/form";

export function FormMessage({ state }: { state: FormState }) {
  if (!state.message) return null;
  const isError = state.status === "error";
  return (
    <p
      role={isError ? "alert" : "status"}
      className={
        isError
          ? "text-sm text-red-600 dark:text-red-400"
          : "text-sm text-green-700 dark:text-green-400"
      }
    >
      {state.message}
    </p>
  );
}
