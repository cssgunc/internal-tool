import { and, eq, inArray, isNull } from "drizzle-orm";
import type { EmailKind, RecruitingDoneResponse, RecruitingPreview } from "@internal-tool/shared";
import type { FailedRecipient } from "../db/schema";
import type { db } from "../db";
import { forms, memberPositions, members, projects, semesters, submissions } from "../db/schema";
import { recordEmailSend, saveFailures, sendToAll } from "../email/batch";
import type { sendEmail } from "../email";
import { env } from "../env";
import { isUniqueConstraintViolation } from "../lib/db-errors";
import { ApiError } from "../lib/errors";
import { memberForSubmission } from "./applicant-members";
import { recordAudit } from "./audit";
import type { AuditActor } from "./audit";
import { educationStudentPositionId, placeAsEducationStudent } from "./education-round";
import { sendInviteBatch } from "./invites";

// Recruiting done (TDD 2.3 Recruiting Done, TDD 3.2 example). In one transaction:
// members and positions for confirmed new applicants, positions for confirmed returners,
// Education Students for unconfirmed Both and Education applicants, everyone else
// rejected, recruiting_done_at set. Emails go out after the commit.

type Database = typeof db;
type Reader = Pick<Database, "select">;

async function getDatabase(database?: Database): Promise<Database> {
  return database ?? (await import("../db")).db;
}

// Every new-member and returning application this semester, with its placement.
async function applicants(semesterId: string, conn: Reader) {
  return conn
    .select({
      id: submissions.id,
      semesterId: submissions.semesterId,
      formKey: forms.key,
      email: submissions.email,
      firstName: submissions.firstName,
      lastName: submissions.lastName,
      gradYear: submissions.gradYear,
      memberId: submissions.memberId,
      memberUserId: members.userId,
      track: submissions.track,
      status: submissions.status,
      assignmentStatus: submissions.assignmentStatus,
      assignedProjectId: submissions.assignedProjectId,
      assignedPositionId: submissions.assignedPositionId,
      assignedDevSubrole: submissions.assignedDevSubrole,
      projectName: projects.name,
    })
    .from(submissions)
    .innerJoin(forms, eq(forms.id, submissions.formId))
    .leftJoin(members, eq(members.id, submissions.memberId))
    .leftJoin(projects, eq(projects.id, submissions.assignedProjectId))
    .where(
      and(eq(submissions.semesterId, semesterId), inArray(forms.key, ["new_member", "returning"]))
    );
}

type Applicant = Awaited<ReturnType<typeof applicants>>[number];

// Who ends up where. Decisions already made (Accept all) count toward education_congrats.
function plan(rows: Applicant[]) {
  const confirmed = (a: Applicant) => a.assignmentStatus === "confirmed" && a.assignedPositionId;
  const undecided = rows.filter((a) => a.status === "submitted");

  const projectMembers = undecided.filter(confirmed);
  const newProjectMembers = projectMembers.filter((a) => a.formKey === "new_member");
  const returners = projectMembers.filter((a) => a.formKey === "returning");
  // "Both" applicants no project confirmed, and Education applicants not yet accepted.
  const toEducation = undecided.filter(
    (a) =>
      a.formKey === "new_member" && !confirmed(a) && (a.track === "both" || a.track === "education")
  );
  const alreadyEducation = rows.filter(
    (a) => a.formKey === "new_member" && a.status === "accepted" && a.track === "education"
  );
  const rejected = undecided.filter((a) => !confirmed(a) && !toEducation.includes(a));
  // Confirmed new members who don't have a login yet get the invite (their acceptance).
  const invitees = newProjectMembers.filter((a) => !a.memberUserId);
  const assignedNotConfirmed = undecided.filter(
    (a) => a.assignmentStatus === "assigned" && !confirmed(a)
  );
  return {
    newProjectMembers,
    returners,
    toEducation,
    educationCongrats: [...alreadyEducation, ...toEducation],
    rejected,
    invitees,
    assignedNotConfirmed,
  };
}

async function loadSemester(semesterId: string, conn: Reader) {
  const [semester] = await conn
    .select({
      execRoundDoneAt: semesters.execRoundDoneAt,
      recruitingDoneAt: semesters.recruitingDoneAt,
    })
    .from(semesters)
    .where(eq(semesters.id, semesterId))
    .limit(1);
  if (!semester) throw new ApiError(404, "NOT_FOUND", "Semester not found.");
  return semester;
}

// GET /semesters/:id/recruiting/preview?step=all
export async function previewRecruitingDone(
  semesterId: string,
  database?: Database
): Promise<RecruitingPreview> {
  const conn = await getDatabase(database);
  const semester = await loadSemester(semesterId, conn);
  const result = plan(await applicants(semesterId, conn));
  const blockers: string[] = [];
  if (!semester.execRoundDoneAt) blockers.push("Press Exec round done first.");
  if (semester.recruitingDoneAt) blockers.push("Recruiting done has already been pressed.");
  const warnings =
    result.assignedNotConfirmed.length > 0
      ? [
          `${result.assignedNotConfirmed.length} applicant(s) are assigned to a project but not confirmed. They'll be treated as unplaced: Both applicants become Education Students and everyone else is rejected.`,
        ]
      : [];
  return {
    step: "all",
    emails: [
      {
        kind: "invite",
        label: "Project invites (acceptance)",
        recipientCount: result.invitees.length,
      },
      {
        kind: "returner_congrats",
        label: "Returner congrats",
        recipientCount: result.returners.length,
      },
      {
        kind: "education_congrats",
        label: "Education congrats",
        recipientCount: result.educationCongrats.length,
      },
      { kind: "rejection", label: "Rejections", recipientCount: result.rejected.length },
    ],
    blockers,
    warnings,
    notes: [
      `${result.newProjectMembers.length} new project member(s) and ${result.returners.length} returner(s) get their positions; ${result.toEducation.length} more applicant(s) become Education Students.`,
    ],
    alreadyDone: semester.recruitingDoneAt !== null,
  };
}

async function addProjectPosition(
  tx: Pick<Database, "insert">,
  memberId: string,
  applicant: Applicant,
  actor: AuditActor
) {
  try {
    await tx.insert(memberPositions).values({
      memberId,
      positionId: applicant.assignedPositionId!,
      semesterId: applicant.semesterId,
      projectId: applicant.assignedProjectId,
      devSubrole: applicant.assignedDevSubrole,
      assignedBy: actor.memberId,
    });
  } catch (error) {
    if (
      isUniqueConstraintViolation(error, "member_positions_one_project_per_semester") ||
      isUniqueConstraintViolation(error, "member_positions_member_position_semester_unique")
    ) {
      throw new ApiError(
        409,
        "ALREADY_ON_PROJECT",
        `${applicant.firstName} ${applicant.lastName} already has a project position this semester.`
      );
    }
    throw error;
  }
}

// POST /semesters/:id/recruiting/done (📝)
export async function recruitingDone(
  semesterId: string,
  actor: AuditActor,
  options: { database?: Database; send?: typeof sendEmail } = {}
): Promise<RecruitingDoneResponse> {
  const conn = await getDatabase(options.database);

  const outcome = await conn.transaction(async (tx) => {
    const [semester] = await tx
      .select({
        execRoundDoneAt: semesters.execRoundDoneAt,
        recruitingDoneAt: semesters.recruitingDoneAt,
      })
      .from(semesters)
      .where(eq(semesters.id, semesterId))
      .for("update");
    if (!semester) throw new ApiError(404, "NOT_FOUND", "Semester not found.");
    if (!semester.execRoundDoneAt) {
      throw new ApiError(409, "EXEC_ROUND_OPEN", "Press Exec round done before Recruiting done.");
    }
    if (semester.recruitingDoneAt) {
      throw new ApiError(409, "CONFLICT", "Recruiting done has already been pressed.");
    }

    const result = plan(await applicants(semesterId, tx));
    const now = new Date();
    const decided = { decidedBy: actor.memberId, decidedAt: now };

    // 1. Confirmed new applicants: member + position.
    const invitees: { memberId: string; applicant: Applicant }[] = [];
    for (const applicant of result.newProjectMembers) {
      const { memberId } = await memberForSubmission(tx, applicant, actor);
      await addProjectPosition(tx, memberId, applicant, actor);
      await tx
        .update(submissions)
        .set({ status: "accepted", ...decided })
        .where(eq(submissions.id, applicant.id));
      if (!applicant.memberUserId) invitees.push({ memberId, applicant });
    }
    // 2. Confirmed returners: position on their project.
    for (const applicant of result.returners) {
      const { memberId } = await memberForSubmission(tx, applicant, actor);
      await addProjectPosition(tx, memberId, applicant, actor);
      await tx
        .update(submissions)
        .set({ status: "accepted", ...decided })
        .where(eq(submissions.id, applicant.id));
    }
    // 3. Unconfirmed Both applicants and Education applicants: Education Students.
    if (result.toEducation.length > 0) {
      const positionId = await educationStudentPositionId(tx);
      for (const applicant of result.toEducation) {
        await placeAsEducationStudent(tx, applicant, positionId, actor);
      }
    }
    // 4. Everyone else: rejected.
    if (result.rejected.length > 0) {
      await tx
        .update(submissions)
        .set({ status: "rejected", ...decided })
        .where(
          inArray(
            submissions.id,
            result.rejected.map((a) => a.id)
          )
        );
    }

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
    await tx
      .update(semesters)
      .set({ recruitingDoneAt: now, recruitingDoneBy: actor.memberId })
      .where(eq(semesters.id, semesterId));

    const counts: Omit<RecruitingDoneResponse, "failed"> = {
      invited: invitees.length,
      returnerCongrats: result.returners.length,
      educationCongrats: result.educationCongrats.length,
      rejected: result.rejected.length,
    };
    const sendIds: Partial<Record<EmailKind, string | null>> = {};
    for (const [kind, recipientCount] of [
      ["invite", counts.invited],
      ["returner_congrats", counts.returnerCongrats],
      ["education_congrats", counts.educationCongrats],
      ["rejection", counts.rejected],
    ] as const) {
      sendIds[kind] = await recordEmailSend(tx, {
        semesterId,
        kind,
        recipientCount,
        sentBy: actor.memberId,
      });
    }
    await recordAudit(
      {
        actor,
        action: "recruiting.done",
        targetType: "semester",
        targetId: semesterId,
        changes: Object.fromEntries([
          ["recruitingDoneAt", { old: null, new: now.toISOString() }],
          ...Object.entries(counts).map(([key, value]) => [key, { old: null, new: value }]),
        ]),
      },
      tx
    );
    return { counts, invitees, result, sendIds };
  });

  // Queued after the commit, so a failed send can be retried without redoing placements:
  // failures are kept on their email_sends row for POST .../recruiting/resend.
  const { result, invitees, counts, sendIds } = outcome;
  const siteUrl = env.WEB_URL;
  const failures = {
    returner_congrats: await sendToAll(
      "returner_congrats",
      result.returners.map((a) => ({
        email: a.email,
        vars: { firstName: a.firstName, projectName: a.projectName ?? "your project", siteUrl },
      })),
      options.send
    ),
    education_congrats: await sendToAll(
      "education_congrats",
      result.educationCongrats.map((a) => ({
        email: a.email,
        vars: { firstName: a.firstName, siteUrl },
      })),
      options.send
    ),
    rejection: await sendToAll(
      "rejection",
      result.rejected.map((a) => ({ email: a.email, vars: { firstName: a.firstName } })),
      options.send
    ),
    invite: await sendInviteBatch(invitees, { database: conn, send: options.send }),
  };
  let failed = 0;
  for (const [kind, list] of Object.entries(failures) as [EmailKind, FailedRecipient[]][]) {
    await saveFailures(sendIds[kind] ?? null, list, conn);
    failed += list.length;
  }
  return { ...counts, failed };
}
