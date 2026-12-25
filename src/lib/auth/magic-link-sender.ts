// Sends a magic link with one fetch to Resend's API. Tests pass their own sender instead. Refuses
// any recipient but OWNER_INBOX (without a domain Resend can't reach anyone else, and nobody else
// should get a sign-in link). Never logs the link or the token.

export type MagicLinkSender = (message: { to: string; url: string }) => Promise<void>;

export class RefusedRecipientError extends Error {
  constructor() {
    super("Magic links go only to OWNER_INBOX.");
    this.name = "RefusedRecipientError";
  }
}

export const sameAddress = (a: string, b: string) =>
  a.trim().toLowerCase() === b.trim().toLowerCase();

export function resendSender(config: {
  apiKey: string;
  from: string;
  ownerInbox: string;
  fetch?: typeof fetch;
}): MagicLinkSender {
  const send = config.fetch ?? fetch;
  return async ({ to, url }) => {
    if (!sameAddress(to, config.ownerInbox)) throw new RefusedRecipientError();
    const text = `Sign in to Slatehour:\n\n${url}\n\nThe link works once and expires in 10 minutes. If you didn't ask for it, ignore this email.`;
    const response = await send("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${config.apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from: config.from,
        to: [config.ownerInbox],
        subject: "Your Slatehour sign-in link",
        text,
      }),
    });
    if (!response.ok) throw new Error(`Resend answered ${response.status}`);
  };
}
