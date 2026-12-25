// Every email goes through here: rendered once by the caller, written to email_log
// with its HTML, plain text and the exact ICS, and only then delivered per EMAIL_DELIVERY
// (PRD F10.5, F10.6).
//
//   outbox      the default: nothing leaves the app. The demo outbox reads email_log.
//   owner-copy  a copy goes to OWNER_INBOX, the developer's own address, and to nobody else.
//
// The write happens inside the caller's withTenant transaction, so an email exists exactly when
// the change that caused it was committed. Delivery runs after the commit (deliverCopies).
//
// There is no mail provider in this build: Slatehour has no domain, and the Resend client isn't
// installed. A Transport is the seam for one. With owner-copy and no transport,
// the copy is marked copy_failed and nothing is sent.

import { eq } from "drizzle-orm";
import type { Tx } from "@/lib/db";
import { emailLog } from "@/lib/db/schema";
import type { EmailDelivery, EmailKind } from "@/lib/db/values";
import type { EmailContent } from "./content";
import { renderEmail, type RenderedEmail } from "./render";

export type DeliveryConfig = { mode: "outbox" } | { mode: "owner-copy"; ownerInbox: string };

export type OutgoingCopy = {
  to: string;
  fromName: string;
  subject: string;
  html: string;
  text: string;
  ics: string | null;
};

/** A mail provider. Only ever handed OWNER_INBOX as the recipient (guardedSend). */
export type Transport = { send(message: OutgoingCopy): Promise<{ id: string }> };

export class RecipientRefusedError extends Error {
  constructor() {
    super("Email may only be delivered to OWNER_INBOX.");
  }
}

export function deliveryConfig(env: {
  EMAIL_DELIVERY: "outbox" | "owner-copy";
  OWNER_INBOX?: string | undefined;
}): DeliveryConfig {
  if (env.EMAIL_DELIVERY === "owner-copy" && env.OWNER_INBOX) {
    return { mode: "owner-copy", ownerInbox: env.OWNER_INBOX };
  }
  return { mode: "outbox" };
}

const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/** The one call that reaches a transport. Anything but OWNER_INBOX is refused, in any mode. */
export async function guardedSend(
  transport: Transport,
  config: DeliveryConfig,
  message: OutgoingCopy,
): Promise<{ id: string }> {
  if (config.mode !== "owner-copy" || !same(message.to, config.ownerInbox)) {
    throw new RecipientRefusedError();
  }
  return transport.send(message);
}

export type EmailToWrite = {
  tenantId: string;
  bookingId: string | null;
  kind: EmailKind;
  toEmail: string;
  toName: string;
  rendered: RenderedEmail;
  ics: string | null;
};

export type WrittenEmail = { id: string; email: EmailToWrite };

/** Writes the email to email_log. Call inside the transaction that made the change. */
export async function writeEmail(
  tx: Tx,
  email: EmailToWrite,
  config: DeliveryConfig,
  now: Date,
): Promise<WrittenEmail> {
  const [row] = await tx
    .insert(emailLog)
    .values({
      tenantId: email.tenantId,
      bookingId: email.bookingId,
      kind: email.kind,
      fromName: email.rendered.fromName,
      toEmail: email.toEmail,
      toName: email.toName,
      subject: email.rendered.subject,
      html: email.rendered.html,
      textBody: email.rendered.text,
      ics: email.ics,
      // Owner copies start as failed and become owner_copy once the copy is accepted.
      delivery: config.mode === "outbox" ? "outbox" : "copy_failed",
      createdAt: now,
    })
    .returning({ id: emailLog.id });
  return { id: row!.id, email };
}

/** Renders the content, then writes it: the one way an email is made. */
export async function sendEmail(
  tx: Tx,
  input: Omit<EmailToWrite, "rendered" | "kind"> & {
    content: EmailContent;
    brand: { name: string; accentHex: string };
  },
  config: DeliveryConfig,
  now: Date,
): Promise<WrittenEmail> {
  const { content, brand, ...rest } = input;
  const rendered = await renderEmail(content, brand);
  return writeEmail(tx, { ...rest, kind: content.kind, rendered }, config, now);
}

/**
 * After the commit: in owner-copy mode, sends each email's copy to OWNER_INBOX and records the
 * result. In outbox mode it does nothing at all (no transport call, no write).
 */
export async function deliverCopies(
  written: readonly WrittenEmail[],
  config: DeliveryConfig,
  transport: Transport | null,
  record: (id: string, delivery: EmailDelivery, providerId: string | null) => Promise<void>,
): Promise<void> {
  if (config.mode === "outbox") return;
  for (const { id, email } of written) {
    if (!transport) {
      console.error("EMAIL_DELIVERY is owner-copy but no mail transport is configured.");
      continue;
    }
    try {
      const sent = await guardedSend(transport, config, {
        to: config.ownerInbox,
        fromName: email.rendered.fromName,
        subject: email.rendered.subject,
        html: email.rendered.html,
        text: email.rendered.text,
        ics: email.ics,
      });
      await record(id, "owner_copy", sent.id);
    } catch {
      // Logged without the address or contents; the outbox shows copy_failed.
      console.error(`Owner copy of email ${id} failed.`);
    }
  }
}

/** The record callback for deliverCopies, inside a fresh withTenant transaction. */
export function recordDelivery(tx: Tx) {
  return async (id: string, delivery: EmailDelivery, providerId: string | null) => {
    await tx.update(emailLog).set({ delivery, resendId: providerId }).where(eq(emailLog.id, id));
  };
}
