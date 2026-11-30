import { eq } from "drizzle-orm";
import type { EmailKind } from "@internal-tool/shared";
import type { db } from "../db";
import { emailSends } from "../db/schema";
import type { FailedRecipient } from "../db/schema";
import type { sendEmail } from "./index";
import { loadTemplate, sendTemplatedEmail } from "./templated";
import type { TemplateVars } from "./templated";

export type Recipient = { email: string; vars: TemplateVars };

// Records one email_sends row per kind (TDD 3.1): what went out, to how many, by whom.
// Written in the same transaction as the step that decided the recipients, so a step
// that rolls back records nothing. Returns the row id (null when nobody gets it).
export async function recordEmailSend(
  tx: Pick<typeof db, "insert">,
  values: { semesterId: string; kind: EmailKind; recipientCount: number; sentBy: string | null }
): Promise<string | null> {
  if (values.recipientCount === 0) return null;
  const [row] = await tx.insert(emailSends).values(values).returning({ id: emailSends.id });
  return row!.id;
}

// Saves the recipients the provider rejected on their email_sends row, so a superuser
// can resend them later (TDD 3.2: a send failure can be retried).
export async function saveFailures(
  sendId: string | null,
  failed: readonly FailedRecipient[],
  database?: Pick<typeof db, "update">
): Promise<void> {
  if (!sendId) return;
  const conn = database ?? (await import("../db")).db;
  await conn
    .update(emailSends)
    .set({ failedRecipients: [...failed] })
    .where(eq(emailSends.id, sendId));
}

// Sends one templated email per recipient, loading the template once. Returns the
// recipients the provider rejected; each failure is also logged by sendEmail.
export async function sendToAll(
  kind: EmailKind,
  recipients: readonly Recipient[],
  send?: typeof sendEmail
): Promise<FailedRecipient[]> {
  if (recipients.length === 0) return [];
  const template = await loadTemplate(kind);
  const failed: FailedRecipient[] = [];
  for (const recipient of recipients) {
    const result = await sendTemplatedEmail(kind, recipient.email, recipient.vars, {
      template,
      send,
    });
    if (!result.ok) failed.push({ email: recipient.email, vars: recipient.vars });
  }
  return failed;
}
