"use client";

// The booking record's actions: the side panel's, with a toast and a fresh read after each.

import { useRouter } from "next/navigation";
import { useToast } from "@/components/ui/toast";
import { BookingActions } from "./booking-actions";

export function RecordActions(
  props: Omit<Parameters<typeof BookingActions>[0], "onDone" | "onFailed" | "href">,
) {
  const router = useRouter();
  const toast = useToast();
  return (
    <BookingActions
      {...props}
      onDone={(message) => {
        toast("success", message);
        router.refresh();
      }}
      onFailed={(message) => {
        toast("error", message);
        router.refresh();
      }}
    />
  );
}
