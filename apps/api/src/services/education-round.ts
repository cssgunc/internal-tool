import { and, eq } from "drizzle-orm";
import type { AcceptAllResponse } from "@internal-tool/shared";
import type { db } from "../db";
import { forms, memberPositions, positions, semesters, submissions } from "../db/schema";
import { ApiError } from "../lib/errors";
import { memberForSubmission } from "./applicant-members";
import { recordAudit } from "./audit";
import type { AuditActor } from "./audit";

type Database = typeof db;
type Tx = Pick<Database, "select" | "insert" | "update" | "delete">;

export const EDUCATION_STUDENT = "Education Student";

export async function educationStudentPositionId(tx: Pick<Database, "select">): Promise<string> {
  const [position] = await tx
    .select({ id: positions.id })
    .from(positions)
    .where(and(eq(positions.name, EDUCATION_STUDENT), eq(positions.isArchived, false)))
    .limit(1);
  if (!position) {
    throw new ApiError(
      409,
      "CONFLICT",
      "The Education Student position is missing. Run bun run db:seed."
    );
  }
  return position.id;
}

// Makes an accepted applicant an Education Student for the semester: a member with no
// login (TDD 2.1), the position, and status accepted. Shared with Recruiting done.
export async function placeAsEducationStudent(
  tx: Tx,
  submission: {
    id: string;
    semesterId: string;
    email: string;
    firstName: string;
    lastName: string;
    gradYear: number | null;
    memberId: string | null;
  },
  positionId: string,
  actor: AuditActor | null
): Promise<string> {
  const { memberId } = await memberForSubmission(tx, submission, actor);
  await tx
    .insert(memberPositions)
    .values({
      memberId,
      positionId,
      semesterId: submission.semesterId,
      assignedBy: actor?.memberId ?? null,
    })
    .onConflictDoNothing();
  await tx
    .update(submissions)
    .set({ status: "accepted", decidedBy: actor?.memberId ?? null, decidedAt: new Date() })
    .where(eq(submissions.id, submission.id));
  return memberId;
}

// Education-only new-member applicants not decided yet. "Both" applicants stay in the
// project pool (TDD 2.3 Education Round).
export async function pendingEducationApplicants(semesterId: string, tx: Pick<Database, "select">) {
  return tx
    .select({
      id: submissions.id,
      semesterId: submissions.semesterId,
      email: submissions.email,
      firstName: submissions.firstName,
      lastName: submissions.lastName,
      gradYear: submissions.gradYear,
      memberId: submissions.memberId,
    })
    .from(submissions)
    .innerJoin(forms, eq(forms.id, submissions.formId))
    .where(
      and(
        eq(submissions.semesterId, semesterId),
        eq(forms.key, "new_member"),
        eq(submissions.track, "education"),
        eq(submissions.status, "submitted")
      )
    );
}

// POST /semesters/:id/education/accept-all (any exec, 📝). No email goes out now; the
// education congrats email is sent at Recruiting done. Pressing it again only picks up
// applicants who arrived since.
export async function acceptAllEducation(
  semesterId: string,
  actor: AuditActor,
  database?: Database
): Promise<AcceptAllResponse> {
  const conn = database ?? (await import("../db")).db;
  return conn.transaction(async (tx) => {
    const [semester] = await tx
      .select({ recruitingDoneAt: semesters.recruitingDoneAt })
      .from(semesters)
      .where(eq(semesters.id, semesterId))
      .for("update");
    if (!semester) throw new ApiError(404, "NOT_FOUND", "Semester not found.");
    if (semester.recruitingDoneAt) {
      throw new ApiError(409, "CONFLICT", "Recruiting is already done for this semester.");
    }

    const positionId = await educationStudentPositionId(tx);
    const applicants = await pendingEducationApplicants(semesterId, tx);
    const memberIds: string[] = [];
    for (const applicant of applicants) {
      memberIds.push(await placeAsEducationStudent(tx, applicant, positionId, actor));
    }
    if (applicants.length > 0) {
      await recordAudit(
        {
          actor,
          action: "recruiting.education_accept_all",
          targetType: "semester",
          targetId: semesterId,
          changes: {
            accepted: { old: null, new: applicants.length },
            submissionIds: { old: null, new: applicants.map((a) => a.id) },
          },
        },
        tx
      );
    }
    return { accepted: applicants.length };
  });
}
