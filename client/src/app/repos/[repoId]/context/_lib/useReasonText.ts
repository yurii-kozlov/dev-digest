/* useReasonText — human text for a failed create/upload request. */
import { useTranslations } from "next-intl";
import { ApiError } from "@/lib/api";
import { reasonKey } from "./helpers";

export function useReasonText(): (error: unknown) => string {
  const t = useTranslations("context.page.reasons");
  return (error) => {
    const key = reasonKey(error instanceof ApiError ? error.code : undefined);
    if (key) return t(key);
    return t("unknown", { message: error instanceof Error ? error.message : String(error) });
  };
}
