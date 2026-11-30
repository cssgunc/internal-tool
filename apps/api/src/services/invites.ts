import { randomBytes } from "node:crypto";
import { and, eq, isNull } from "drizzle-orm";
import type { InviteMemberResponse } from "@internal-tool/shared";
import type { db } from "../db";
import { members } from "../db/schema";
import type { FailedRecipient } from "../db/schema";
import type { sendEmail } from "../email";
import { sendTemplatedEmail } from "../email/templated";
import type { LoadedTemplate } from "../email/templated";
import { env } from "../env";
import { getAuth } from "../lib/auth";
import { ApiError } from "../lib/errors";
import type { AuditActor } from "./audit";
import { recordAudit } from "./audit";

// Invites (TDD 2.1 Invite → First Sign-In, TDD 3 Authentication): the member gets a
// Better Auth user with no password, and a one-time link to /set-password that expires
// in 7 days. The link is a Better Auth reset token, so POST /api/auth/reset-password
// consumes it (single use) and creates the password.
export const INVITE_TTL_MS = 7 * 24 * 60 * 60 * 1000;

export type InviteTarget = {
  id: string;
  email: string;
  firstName: string;
  lastName: string;
  userId: string | null;
};

// Makes sure the member has a login to set a password on, and links it. Reuses a
// Better Auth user with the same email if one exists (e.g. from auth:create-user).
export async function ensureLogin(
  member: InviteTarget,
  database: Pick<typeof db, "update">
): Promise<string> {
  if (member.userId) return member.userId;
  const { internalAdapter } = await (await getAuth()).$context;
  const existing = await internalAdapter.findUserByEmail(member.email);
  const user =
    existing?.user ??
    (await internalAdapter.createUser(
      { email: member.email, name: `${member.firstName} ${member.lastName}`, emailVerified: true },
      // Same as services/users.ts; the password is added when the invite link is used.
      { method: "email-password" }
    ));
  await database.update(members).set({ userId: user.id }).where(eq(members.id, member.id));
  return user.id;
}

// A fresh single-use set-password link for this login.
export async function createInviteUrl(userId: string, now = new Date()): Promise<string> {
  const { internalAdapter } = await (await getAuth()).$context;
  const token = randomBytes(24).toString("base64url");
  await internalAdapter.createVerificationValue({
    identifier: `reset-password:${token}`,
    value: userId,
    expiresAt: new Date(now.getTime() + INVITE_TTL_MS),
  });
  const url = new URL("/set-password", env.WEB_URL);
  url.searchParams.set("token", token);
  return url.toString();
}

// Creates the link and emails it with the editable `invite` template. Returns whether
// the provider accepted the email.
export async function sendInvite(
  userId: string,
  member: Pick<InviteTarget, "email" | "firstName">,
  options: { template?: LoadedTemplate; send?: typeof sendEmail } = {}
): Promise<boolean> {
  const inviteUrl = await createInviteUrl(userId);
  const result = await sendTemplatedEmail(
    "invite",
    member.email,
    { firstName: member.firstName, siteUrl: env.WEB_URL, inviteUrl },
    options
  );
  return result.ok;
}

// POST /members/:id/invite (exec, 📝): send or resend the invite.
export async function inviteMember(
  memberId: string,
  actor: AuditActor,
  options: { database?: Pick<typeof db, "transaction">; send?: typeof sendEmail } = {}
): Promise<InviteMemberResponse> {
  const conn = options.database ?? (await import("../db")).db;

  const { target, userId, invitedAt } = await conn.transaction(async (tx) => {
    const [row] = await tx
      .select({
        id: members.id,
        email: members.email,
        firstName: members.firstName,
        lastName: members.lastName,
        userId: members.userId,
        status: members.status,
        invitedAt: members.invitedAt,
        activatedAt: members.activatedAt,
      })
      .from(members)
      .where(eq(members.id, memberId))
      .for("update");
    if (!row) throw new ApiError(404, "NOT_FOUND", "Member not found.");
    if (row.status !== "active") {
      throw new ApiError(409, "CONFLICT", "Alumni can't be invited.");
    }
    if (row.activatedAt) {
      throw new ApiError(409, "CONFLICT", "This member has already set a password.");
    }

    const userId = await ensureLogin(row, tx);
    const invitedAt = new Date();
    await tx.update(members).set({ invitedAt }).where(eq(members.id, row.id));
    await recordAudit(
      {
        actor,
        action: "member.invite",
        targetType: "member",
        targetId: row.id,
        changes: {
          invitedAt: { old: row.invitedAt?.toISOString() ?? null, new: invitedAt.toISOString() },
        },
      },
      tx
    );
    return { target: row, userId, invitedAt };
  });

  // Sent after commit, so a failed email never rolls back the invite; exec can resend.
  const emailSent = await sendInvite(userId, target, { send: options.send });
  return { id: target.id, invitedAt: invitedAt.toISOString(), emailSent };
}

// Called by Better Auth after a password is set from an invite or reset link.
export async function markActivated(userId: string, now = new Date()): Promise<void> {
  const { db: conn } = await import("../db");
  await conn
    .update(members)
    .set({ activatedAt: now })
    .where(and(eq(members.userId, userId), isNull(members.activatedAt)));
}

// Creates logins and sends invites to accepted applicants after a recruiting step
// commits. Returns the ones the provider rejected, for email_sends.failed_recipients.
export async function sendInviteBatch(
  invitees: readonly {
    memberId: string;
    applicant: Pick<InviteTarget, "email" | "firstName" | "lastName">;
  }[],
  options: { database: Pick<typeof db, "update">; send?: typeof sendEmail }
): Promise<FailedRecipient[]> {
  const failed: FailedRecipient[] = [];
  for (const { memberId, applicant } of invitees) {
    const userId = await ensureLogin(
      { ...applicant, id: memberId, userId: null },
      options.database
    );
    if (!(await sendInvite(userId, applicant, { send: options.send }))) {
      failed.push({
        email: applicant.email,
        vars: { firstName: applicant.firstName },
        inviteUserId: userId,
      });
    }
  }
  return failed;
}
