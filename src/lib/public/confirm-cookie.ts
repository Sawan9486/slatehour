// The confirmation page needs the booking's manage token to show the manage and email links,
// but the token must not go in a URL the browser history or a referrer keeps. The details action
// hands it over in an httpOnly cookie scoped to that one confirmation page, for two hours.

import { env } from "@/env";

export const CONFIRM_COOKIE_SECONDS = 2 * 60 * 60;

export function confirmCookie(slug: string, bookingId: string) {
  const path = `/b/${slug}/confirmed/${bookingId}`;
  return {
    name: "slatehour_confirm",
    path,
    options: {
      httpOnly: true,
      sameSite: "lax" as const,
      secure: new URL(env.NEXT_PUBLIC_APP_URL).protocol === "https:",
      path,
      maxAge: CONFIRM_COOKIE_SECONDS,
    },
  };
}

/**
 * The pay page's copy of the manage token (F9): same rules, scoped to /b/{slug}/pay/{id}. Only the
 * browser that booked can see the pay page, pay, or poll the booking's status.
 */
export function payCookie(slug: string, bookingId: string) {
  const path = `/b/${slug}/pay/${bookingId}`;
  return {
    name: "slatehour_pay",
    path,
    options: {
      httpOnly: true,
      sameSite: "lax" as const,
      secure: new URL(env.NEXT_PUBLIC_APP_URL).protocol === "https:",
      path,
      maxAge: CONFIRM_COOKIE_SECONDS,
    },
  };
}
