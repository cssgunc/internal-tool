import { eq } from "drizzle-orm";
import type { db } from "../db";
import { members, submissions } from "../db/schema";
import { diffChanges, recordAudit } from "./audit";
import type { AuditActor } from "./audit";

type Tx = Pick<typeof db, "select" | "insert" | "update">;

export type ApplicantSubmission = {
  id: string;
  email: string;
  firstName: string;
  lastName: string;
  gradYear: number | null;
  memberId: string | null;
};

// The member record for an accepted applicant: the one already linked, an existing
// member with the same email, or a new member with no login. Links it to the
// submission. Used when an exec applicant is Selected, by Accept all, and by
// Recruiting done (TDD 2.3).
export async function memberForSubmission(
  tx: Tx,
  submission: ApplicantSubmission,
  actor: AuditActor | null
): Promise<{ memberId: string; created: boolean }> {
  if (submission.memberId) return { memberId: submission.memberId, created: false };

  const [existing] = await tx
    .select({ id: members.id })
    .from(members)
    .where(eq(members.email, submission.email))
    .limit(1);

  let memberId = existing?.id;
  let created = false;
  if (!memberId) {
    const values = {
      firstName: submission.firstName,
      lastName: submission.lastName,
      email: submission.email,
      gradYear: submission.gradYear,
    };
    const [row] = await tx.insert(members).values(values).returning({ id: members.id });
    memberId = row!.id;
    created = true;
    await recordAudit(
      {
        actor,
        action: "member.create",
        targetType: "member",
        targetId: memberId,
        changes: diffChanges(null, { ...values, fromSubmission: submission.id }),
      },
      tx
    );
  }

  await tx.update(submissions).set({ memberId }).where(eq(submissions.id, submission.id));
  return { memberId, created };
}
