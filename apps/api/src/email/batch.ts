import type { EmailKind } from "@internal-tool/shared";
import type { db } from "../db";
import { emailSends } from "../db/schema";
import type { sendEmail } from "./index";
import { loadTemplate, sendTemplatedEmail } from "./templated";
import type { TemplateVars } from "./templated";

export type Recipient = { email: string; vars: TemplateVars };

// Records one email_sends row per kind (TDD 3.1): what went out, to how many, by whom.
// Written in the same transaction as the step that decided the recipients, so a step
// that rolls back records nothing.
export async function recordEmailSend(
  tx: Pick<typeof db, "insert">,
  values: { semesterId: string; kind: EmailKind; recipientCount: number; sentBy: string | null }
): Promise<void> {
  if (values.recipientCount === 0) return;
  await tx.insert(emailSends).values(values);
}

// Sends one templated email per recipient, loading the template once. Returns how many
// the provider rejected; each failure is logged by sendEmail.
export async function sendToAll(
  kind: EmailKind,
  recipients: readonly Recipient[],
  send?: typeof sendEmail
): Promise<number> {
  if (recipients.length === 0) return 0;
  const template = await loadTemplate(kind);
  let failed = 0;
  for (const recipient of recipients) {
    const result = await sendTemplatedEmail(kind, recipient.email, recipient.vars, {
      template,
      send,
    });
    if (!result.ok) failed++;
  }
  return failed;
}
