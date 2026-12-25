"use server";

import type { FindState } from "@/app/b/[slug]/find/actions";

/** /styleguide's form: answers like the real one and looks nothing up. */
export async function sampleFind(previous: FindState, form: FormData): Promise<FindState> {
  const valid = String(form.get("email") ?? "").includes("@");
  return { answer: valid ? "sent" : "invalid", attempt: (previous?.attempt ?? 0) + 1 };
}
