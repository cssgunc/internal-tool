import { and, eq, ne, sql } from "drizzle-orm";
import type { db } from "../db";
import { auditLog, memberPositions, members, positions, submissions } from "../db/schema";
import { diffChanges, recordAudit } from "./audit";
import type { AuditActor } from "./audit";

type Tx = Pick<typeof db, "select" | "insert" | "update" | "delete">;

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
// submission. A former member (alumni) who's accepted again is made active, so the
// invite they get actually leads to access. Used when an exec applicant is Selected,
// by Accept all, and by Recruiting done (TDD 2.3).
export async function memberForSubmission(
  tx: Tx,
  submission: ApplicantSubmission,
  actor: AuditActor | null
): Promise<{ memberId: string; created: boolean }> {
  const [existing] = await tx
    .select({ id: members.id, status: members.status })
    .from(members)
    .where(
      submission.memberId
        ? eq(members.id, submission.memberId)
        : eq(members.email, submission.email)
    )
    .limit(1);

  if (existing?.status === "alumni") {
    await tx.update(members).set({ status: "active" }).where(eq(members.id, existing.id));
    await recordAudit(
      {
        actor,
        action: "member.reactivate",
        targetType: "member",
        targetId: existing.id,
        changes: {
          status: { old: "alumni", new: "active" },
          fromSubmission: { old: null, new: submission.id },
        },
      },
      tx
    );
  }
  if (submission.memberId && existing) return { memberId: existing.id, created: false };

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

// Undoes Selected for an exec applicant who's moved back (TDD 2.3 Exec Round): removes
// the exec-granting positions they were given this semester, unlinks the member, and
// deletes the member record if Selected created it and nothing else uses it (no login,
// no other positions or applications). A member who existed before is never deleted.
export async function releaseSelectedMember(
  tx: Tx,
  submission: { id: string; semesterId: string; memberId: string },
  actor: AuditActor
): Promise<{ removedPositions: string[]; deletedMember: boolean }> {
  const execPositions = await tx
    .select({
      id: memberPositions.id,
      positionId: memberPositions.positionId,
      projectId: memberPositions.projectId,
    })
    .from(memberPositions)
    .innerJoin(positions, eq(positions.id, memberPositions.positionId))
    .where(
      and(
        eq(memberPositions.memberId, submission.memberId),
        eq(memberPositions.semesterId, submission.semesterId),
        eq(positions.grantsExec, true)
      )
    );
  for (const held of execPositions) {
    await tx.delete(memberPositions).where(eq(memberPositions.id, held.id));
    await recordAudit(
      {
        actor,
        action: "position.remove",
        targetType: "member_position",
        targetId: held.id,
        changes: diffChanges(
          {
            memberId: submission.memberId,
            positionId: held.positionId,
            semesterId: submission.semesterId,
            projectId: held.projectId,
            reason: "exec application no longer selected",
          },
          null
        ),
      },
      tx
    );
  }

  await tx.update(submissions).set({ memberId: null }).where(eq(submissions.id, submission.id));

  const [member] = await tx
    .select({ userId: members.userId })
    .from(members)
    .where(eq(members.id, submission.memberId));
  const [createdBySelection] = await tx
    .select({ id: auditLog.id })
    .from(auditLog)
    .where(
      and(
        eq(auditLog.action, "member.create"),
        eq(auditLog.targetId, submission.memberId),
        sql`${auditLog.changes} -> 'fromSubmission' ->> 'new' = ${submission.id}`
      )
    )
    .limit(1);
  const [otherPosition] = await tx
    .select({ id: memberPositions.id })
    .from(memberPositions)
    .where(eq(memberPositions.memberId, submission.memberId))
    .limit(1);
  const [otherApplication] = await tx
    .select({ id: submissions.id })
    .from(submissions)
    .where(and(eq(submissions.memberId, submission.memberId), ne(submissions.id, submission.id)))
    .limit(1);

  const deletedMember =
    Boolean(createdBySelection) && !member?.userId && !otherPosition && !otherApplication;
  if (deletedMember) {
    await tx.delete(members).where(eq(members.id, submission.memberId));
    await recordAudit(
      {
        actor,
        action: "member.delete",
        targetType: "member",
        targetId: submission.memberId,
        changes: { fromSubmission: { old: submission.id, new: null } },
      },
      tx
    );
  }
  return { removedPositions: execPositions.map((held) => held.id), deletedMember };
}
