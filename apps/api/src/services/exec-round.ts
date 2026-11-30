import { and, eq, inArray, isNull, sql } from "drizzle-orm";
import type { ExecRoundDoneResponse, RecruitingPreview } from "@internal-tool/shared";
import type { db } from "../db";
import { forms, memberPositions, members, positions, semesters, submissions } from "../db/schema";
import { recordEmailSend, saveFailures, sendToAll } from "../email/batch";
import type { sendEmail } from "../email";
import { ApiError } from "../lib/errors";
import { memberForSubmission } from "./applicant-members";
import { recordAudit } from "./audit";
import type { AuditActor } from "./audit";
import { sendInviteBatch } from "./invites";

// Exec round done (TDD 2.3 Exec Round): locks exec decisions, emails the candidates who
// weren't selected, invites newly selected execs who have no account, and opens the
// project round. Superuser only.

type Database = typeof db;
type Reader = Pick<Database, "select">;

async function getDatabase(database?: Database): Promise<Database> {
  return database ?? (await import("../db")).db;
}

async function loadSemester(semesterId: string, conn: Reader) {
  const [semester] = await conn
    .select({ id: semesters.id, execRoundDoneAt: semesters.execRoundDoneAt })
    .from(semesters)
    .where(eq(semesters.id, semesterId))
    .limit(1);
  if (!semester) throw new ApiError(404, "NOT_FOUND", "Semester not found.");
  return semester;
}

// Every exec application this semester, with what Exec round done would do to it.
async function execApplicants(semesterId: string, conn: Reader) {
  return conn
    .select({
      id: submissions.id,
      email: submissions.email,
      firstName: submissions.firstName,
      lastName: submissions.lastName,
      gradYear: submissions.gradYear,
      status: submissions.status,
      memberId: submissions.memberId,
      memberUserId: members.userId,
      // Holds an exec-granting position this semester.
      hasExecPosition: sql<boolean>`EXISTS (
        SELECT 1 FROM ${memberPositions}
        INNER JOIN ${positions} ON ${positions.id} = ${memberPositions.positionId}
        WHERE ${memberPositions.memberId} = ${submissions.memberId}
          AND ${memberPositions.semesterId} = ${submissions.semesterId}
          AND ${positions.grantsExec}
      )`,
    })
    .from(submissions)
    .innerJoin(forms, eq(forms.id, submissions.formId))
    .leftJoin(members, eq(members.id, submissions.memberId))
    .where(and(eq(submissions.semesterId, semesterId), eq(forms.key, "exec")));
}

type Applicant = Awaited<ReturnType<typeof execApplicants>>[number];

function plan(applicants: Applicant[]) {
  const rejected = applicants.filter((a) => a.status === "not_selected");
  const selected = applicants.filter((a) => a.status === "selected");
  const undecided = applicants.filter(
    (a) => a.status === "submitted" || a.status === "interviewed"
  );
  // "Newly selected execs without an account" (TDD 2.3).
  const toInvite = selected.filter((a) => !a.memberUserId);
  const withoutPosition = selected.filter((a) => !a.hasExecPosition);
  // Would get a rejection email while holding an exec position.
  const rejectedWithPosition = rejected.filter((a) => a.hasExecPosition);
  return { rejected, selected, undecided, toInvite, withoutPosition, rejectedWithPosition };
}

const names = (list: Applicant[]) =>
  list
    .slice(0, 5)
    .map((a) => `${a.firstName} ${a.lastName}`)
    .join(", ") + (list.length > 5 ? `, and ${list.length - 5} more` : "");

// GET /semesters/:id/recruiting/preview?step=exec
export async function previewExecRound(
  semesterId: string,
  database?: Database
): Promise<RecruitingPreview> {
  const conn = await getDatabase(database);
  const semester = await loadSemester(semesterId, conn);
  const { rejected, toInvite, undecided, withoutPosition, rejectedWithPosition } = plan(
    await execApplicants(semesterId, conn)
  );
  const blockers: string[] = [];
  if (semester.execRoundDoneAt) blockers.push("Exec round done has already been pressed.");
  if (undecided.length > 0) {
    blockers.push(
      `${undecided.length} exec application(s) still need a decision (Selected or Not selected): ${names(undecided)}.`
    );
  }
  if (rejectedWithPosition.length > 0) {
    blockers.push(
      `${rejectedWithPosition.length} candidate(s) marked Not selected still hold an exec position: ${names(rejectedWithPosition)}. Remove the position or select them.`
    );
  }
  const warnings =
    withoutPosition.length > 0
      ? [
          `${withoutPosition.length} selected candidate(s) don't have an exec position yet: ${names(withoutPosition)}. They'll get an invite but no exec access until a superuser assigns one.`,
        ]
      : [];
  return {
    step: "exec",
    emails: [
      { kind: "exec_rejection", label: "Exec rejections", recipientCount: rejected.length },
      { kind: "invite", label: "Exec invites (new accounts)", recipientCount: toInvite.length },
    ],
    blockers,
    warnings,
    notes: [],
    alreadyDone: semester.execRoundDoneAt !== null,
  };
}

// POST /semesters/:id/recruiting/exec-done (📝). The semester row is locked and
// exec_round_done_at is checked inside the transaction, so pressing it twice (or two
// superusers at once) can't send anything twice.
export async function execRoundDone(
  semesterId: string,
  actor: AuditActor,
  options: { database?: Database; send?: typeof sendEmail } = {}
): Promise<ExecRoundDoneResponse> {
  const conn = await getDatabase(options.database);

  const { rejected, toInvite, sendIds } = await conn.transaction(async (tx) => {
    const [semester] = await tx
      .select({ execRoundDoneAt: semesters.execRoundDoneAt })
      .from(semesters)
      .where(eq(semesters.id, semesterId))
      .for("update");
    if (!semester) throw new ApiError(404, "NOT_FOUND", "Semester not found.");
    if (semester.execRoundDoneAt) {
      throw new ApiError(409, "CONFLICT", "Exec round done has already been pressed.");
    }

    const result = plan(await execApplicants(semesterId, tx));
    if (result.undecided.length > 0) {
      throw new ApiError(
        409,
        "CONFLICT",
        `${result.undecided.length} exec application(s) still need a decision.`
      );
    }
    if (result.rejectedWithPosition.length > 0) {
      throw new ApiError(
        409,
        "CONFLICT",
        "A candidate marked Not selected still holds an exec position."
      );
    }

    // Every selected candidate has a member record (normally linked when Selected).
    const invitees: { memberId: string; applicant: Applicant }[] = [];
    for (const applicant of result.toInvite) {
      const { memberId } = await memberForSubmission(tx, applicant, actor);
      invitees.push({ memberId, applicant });
    }

    const now = new Date();
    await tx
      .update(semesters)
      .set({ execRoundDoneAt: now, execRoundDoneBy: actor.memberId })
      .where(eq(semesters.id, semesterId));
    if (invitees.length > 0) {
      await tx
        .update(members)
        .set({ invitedAt: now })
        .where(
          and(
            inArray(
              members.id,
              invitees.map((i) => i.memberId)
            ),
            isNull(members.userId)
          )
        );
    }
    const sendIds = {
      rejection: await recordEmailSend(tx, {
        semesterId,
        kind: "exec_rejection",
        recipientCount: result.rejected.length,
        sentBy: actor.memberId,
      }),
      invite: await recordEmailSend(tx, {
        semesterId,
        kind: "invite",
        recipientCount: invitees.length,
        sentBy: actor.memberId,
      }),
    };
    await recordAudit(
      {
        actor,
        action: "recruiting.exec_round_done",
        targetType: "semester",
        targetId: semesterId,
        changes: {
          execRoundDoneAt: { old: null, new: now.toISOString() },
          execRejections: { old: null, new: result.rejected.length },
          invited: { old: null, new: invitees.length },
        },
      },
      tx
    );
    return { rejected: result.rejected, toInvite: invitees, sendIds };
  });

  // Emails go out after the commit, so a provider failure never undoes the round. Failed
  // sends are kept on their email_sends row for POST .../recruiting/resend.
  const failedRejections = await sendToAll(
    "exec_rejection",
    rejected.map((a) => ({ email: a.email, vars: { firstName: a.firstName } })),
    options.send
  );
  await saveFailures(sendIds.rejection, failedRejections, conn);
  const failedInvites = await sendInviteBatch(toInvite, { database: conn, send: options.send });
  await saveFailures(sendIds.invite, failedInvites, conn);
  return {
    execRejections: rejected.length,
    invited: toInvite.length,
    failed: failedRejections.length + failedInvites.length,
  };
}
