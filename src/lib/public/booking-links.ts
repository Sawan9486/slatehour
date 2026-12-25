// The client's links for one booking. The token is the key, so these only ever appear on pages
// reached with it (confirmation, manage, the booking's emails) and inside its own emails.

export function bookingLinks(slug: string, token: string) {
  const base = `/b/${slug}/m/${token}`;
  return {
    manage: base,
    emails: `${base}/emails`,
    calendar: `${base}/appointment.ics`,
    bookAgain: `/b/${slug}`,
  };
}
