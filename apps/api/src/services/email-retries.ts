import { and, desc, eq, sql } from "drizzle-orm";
import type { EmailSendList, ResendFailedResponse } from "@internal-tool/shared";
import type { db } from "../db";
import { emailSends } from "../db/schema";
import type { FailedRecipient } from "../db/schema";
import { saveFailures } from "../email/batch";
import type { sendEmail } from "../email";
import { loadTemplate, sendTemplatedEmail } from "../email/templated";
import { recordAudit } from "./audit";
import type { AuditActor } from "./audit";
import { sendInvite } from "./invites";

type Database = typeof db;

async function getDatabase(database?: Database): Promise<Database> {
  return database ?? (await import("../db")).db;
}

// GET /semesters/:id/recruiting/sends (superuser)
export async function listEmailSends(
  semesterId: string,
  database?: Database
): Promise<EmailSendList> {
  const conn = await getDatabase(database);
  const rows = await conn
    .select({
      id: emailSends.id,
      kind: emailSends.kind,
      recipientCount: emailSends.recipientCount,
      failedCount: sql<number>`jsonb_array_length(${emailSends.failedRecipients})::int`,
      sentAt: emailSends.sentAt,
    })
    .from(emailSends)
    .where(eq(emailSends.semesterId, semesterId))
    .orderBy(desc(emailSends.sentAt));
  return {
    items: rows.map((row) => ({ ...row, sentAt: row.sentAt.toISOString() })),
    total: rows.length,
  };
}

// POST /semesters/:id/recruiting/resend (superuser, 📝): retries every email the
// provider rejected this semester. Placements were committed already, so this only sends
// (TDD 3.2: "a send failure can be retried without redoing the placements"). Invites get
// a fresh set-password link.
export async function resendFailedEmails(
  semesterId: string,
  actor: AuditActor,
  options: { database?: Database; send?: typeof sendEmail } = {}
): Promise<ResendFailedResponse> {
  const conn = await getDatabase(options.database);
  const rows = await conn
    .select({ id: emailSends.id, kind: emailSends.kind, failed: emailSends.failedRecipients })
    .from(emailSends)
    .where(
      and(
        eq(emailSends.semesterId, semesterId),
        sql`jsonb_array_length(${emailSends.failedRecipients}) > 0`
      )
    );

  let retried = 0;
  let stillFailed = 0;
  for (const row of rows) {
    const template = row.kind === "invite" ? undefined : await loadTemplate(row.kind);
    const remaining: FailedRecipient[] = [];
    for (const recipient of row.failed) {
      const ok = recipient.inviteUserId
        ? await sendInvite(
            recipient.inviteUserId,
            { email: recipient.email, firstName: recipient.vars.firstName ?? "" },
            { send: options.send }
          )
        : (
            await sendTemplatedEmail(row.kind, recipient.email, recipient.vars, {
              template,
              send: options.send,
            })
          ).ok;
      if (!ok) remaining.push(recipient);
    }
    await saveFailures(row.id, remaining, conn);
    retried += row.failed.length;
    stillFailed += remaining.length;
    await recordAudit(
      {
        actor,
        action: "email.resend",
        targetType: "email_send",
        targetId: row.id,
        changes: {
          kind: { old: null, new: row.kind },
          failedRecipients: { old: row.failed.length, new: remaining.length },
        },
      },
      conn
    );
  }
  return { retried, stillFailed };
}
