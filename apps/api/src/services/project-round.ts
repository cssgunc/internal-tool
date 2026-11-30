import { and, eq, inArray, isNotNull, ne, or, sql } from "drizzle-orm";
import type { AssignmentRequest, ProjectPool } from "@internal-tool/shared";
import type { db } from "../db";
import {
  forms,
  interestCheckins,
  memberPositions,
  members,
  positions,
  projectPicks,
  projects,
  semesters,
  submissionReviews,
  submissions,
} from "../db/schema";
import { ApiError } from "../lib/errors";
import { diffChanges, recordAudit } from "./audit";
import type { AuditActor } from "./audit";

// Project round (TDD 2.3 Project Round): opens after Exec round done. PMs and Lead
// Engineers pick applicants, overlaps are highlighted, and exec assign each applicant to
// one project, then confirm (with a position) or drop them. Nothing is emailed and no
// account is created until Recruiting done.

type Database = typeof db;
type Reader = Pick<Database, "select">;

// Positions an applicant can be confirmed into: the non-leadership project positions.
const CONFIRMABLE_POSITIONS = ["Developer", "UI"];

async function getDatabase(database?: Database): Promise<Database> {
  return database ?? (await import("../db")).db;
}

// The semester, checked to be in the project round.
async function openRound(semesterId: string, conn: Reader) {
  const [semester] = await conn
    .select({
      execRoundDoneAt: semesters.execRoundDoneAt,
      recruitingDoneAt: semesters.recruitingDoneAt,
    })
    .from(semesters)
    .where(eq(semesters.id, semesterId))
    .limit(1);
  if (!semester) throw new ApiError(404, "NOT_FOUND", "Semester not found.");
  if (!semester.execRoundDoneAt) {
    throw new ApiError(409, "EXEC_ROUND_OPEN", "The project round opens after Exec round done.");
  }
  return semester;
}

function assertNotDone(semester: { recruitingDoneAt: Date | null }) {
  if (semester.recruitingDoneAt) {
    throw new ApiError(409, "CONFLICT", "Recruiting is done; the project round is closed.");
  }
}

// Which pool applicants belong to: Project and Both new-member applicants, plus
// returners (TDD 2.3). Applicants decided by Accept all or Recruiting done drop out.
const inPool = and(
  or(
    and(eq(forms.key, "new_member"), inArray(submissions.track, ["project", "both"])),
    eq(forms.key, "returning")
  ),
  eq(submissions.status, "submitted")
);

// Projects this member leads (PM or Lead Engineer: an exec-granting project position).
async function ledProjectIds(memberId: string, semesterId: string, conn: Reader) {
  const rows = await conn
    .select({ projectId: memberPositions.projectId })
    .from(memberPositions)
    .innerJoin(positions, eq(positions.id, memberPositions.positionId))
    .where(
      and(
        eq(memberPositions.memberId, memberId),
        eq(memberPositions.semesterId, semesterId),
        eq(positions.category, "project"),
        eq(positions.grantsExec, true),
        isNotNull(memberPositions.projectId)
      )
    );
  return rows.map((row) => row.projectId!);
}

// GET /semesters/:id/project-pool (exec)
export async function getProjectPool(
  semesterId: string,
  viewerId: string,
  database?: Database
): Promise<ProjectPool> {
  const conn = await getDatabase(database);
  await openRound(semesterId, conn);

  const projectRows = await conn
    .select({ id: projects.id, name: projects.name })
    .from(projects)
    .where(and(eq(projects.semesterId, semesterId), eq(projects.status, "active")))
    .orderBy(projects.name);
  const positionRows = await conn
    .select({ id: positions.id, name: positions.name })
    .from(positions)
    .where(and(inArray(positions.name, CONFIRMABLE_POSITIONS), eq(positions.isArchived, false)))
    .orderBy(positions.name);

  const rows = await conn
    .select({
      id: submissions.id,
      formKey: forms.key,
      firstName: submissions.firstName,
      lastName: submissions.lastName,
      email: submissions.email,
      track: submissions.track,
      rolePreference: submissions.rolePreference,
      status: submissions.status,
      attended: sql<boolean>`EXISTS (
        SELECT 1 FROM ${interestCheckins}
        WHERE ${interestCheckins.semesterId} = ${submissions.semesterId}
          AND ${interestCheckins.email} = ${submissions.email}
          AND ${interestCheckins.attended}
      )`,
      averageScore: sql<
        string | null
      >`(SELECT round(avg(${submissionReviews.score}), 2) FROM ${submissionReviews} WHERE ${submissionReviews.submissionId} = ${submissions.id})`,
      assignedProjectId: submissions.assignedProjectId,
      assignmentStatus: submissions.assignmentStatus,
      assignedPositionId: submissions.assignedPositionId,
      assignedDevSubrole: submissions.assignedDevSubrole,
      interviewNotes: submissions.interviewNotes,
    })
    .from(submissions)
    .innerJoin(forms, eq(forms.id, submissions.formId))
    .where(and(eq(submissions.semesterId, semesterId), inPool))
    .orderBy(submissions.lastName, submissions.firstName);

  const pickRows = rows.length
    ? await conn
        .select({
          submissionId: projectPicks.submissionId,
          projectId: projectPicks.projectId,
          pickedBy: projectPicks.pickedBy,
          displayName: members.displayName,
          firstName: members.firstName,
          lastName: members.lastName,
        })
        .from(projectPicks)
        .innerJoin(members, eq(members.id, projectPicks.pickedBy))
        .where(
          inArray(
            projectPicks.submissionId,
            rows.map((row) => row.id)
          )
        )
    : [];

  return {
    projects: projectRows,
    positions: positionRows,
    myProjectIds: await ledProjectIds(viewerId, semesterId, conn),
    items: rows.map((row) => {
      const picks = pickRows
        .filter((pick) => pick.submissionId === row.id)
        .map((pick) => ({
          projectId: pick.projectId,
          pickedBy: pick.pickedBy,
          pickedByName: pick.displayName ?? `${pick.firstName} ${pick.lastName}`,
        }));
      return {
        id: row.id,
        formKey: row.formKey,
        firstName: row.firstName,
        lastName: row.lastName,
        email: row.email,
        track: row.track,
        rolePreference: row.rolePreference,
        status: row.status,
        attended: row.attended,
        averageScore: row.averageScore === null ? null : Number(row.averageScore),
        picks,
        isContested: new Set(picks.map((pick) => pick.projectId)).size >= 2,
        assignment:
          row.assignedProjectId && row.assignmentStatus
            ? {
                projectId: row.assignedProjectId,
                status: row.assignmentStatus,
                positionId: row.assignedPositionId,
                devSubrole: row.assignedDevSubrole,
                interviewNotes: row.interviewNotes,
              }
            : null,
      };
    }),
  };
}

// A pool submission, locked for a write in this transaction.
async function poolSubmission(id: string, tx: Reader) {
  const [row] = await tx
    .select({
      id: submissions.id,
      semesterId: submissions.semesterId,
      memberId: submissions.memberId,
      assignedProjectId: submissions.assignedProjectId,
      assignmentStatus: submissions.assignmentStatus,
      assignedPositionId: submissions.assignedPositionId,
      assignedDevSubrole: submissions.assignedDevSubrole,
      interviewNotes: submissions.interviewNotes,
      inPool: sql<boolean>`${inPool}`,
    })
    .from(submissions)
    .innerJoin(forms, eq(forms.id, submissions.formId))
    .where(eq(submissions.id, id))
    .for("update", { of: submissions });
  if (!row) throw new ApiError(404, "NOT_FOUND", "Application not found.");
  if (!row.inPool) {
    throw new ApiError(400, "VALIDATION", "This applicant isn't in the project pool.", {
      id: "Not in the project pool.",
    });
  }
  return row;
}

async function semesterProject(projectId: string, semesterId: string, tx: Reader) {
  const [project] = await tx
    .select({ id: projects.id })
    .from(projects)
    .where(
      and(
        eq(projects.id, projectId),
        eq(projects.semesterId, semesterId),
        eq(projects.status, "active")
      )
    )
    .limit(1);
  if (!project) {
    throw new ApiError(400, "VALIDATION", "Choose an active project from this semester.", {
      projectId: "Not an active project this semester.",
    });
  }
}

// POST /submissions/:id/picks and DELETE /submissions/:id/picks/:projectId (📝): only the
// project's PM or Lead Engineer.
export async function setPick(
  submissionId: string,
  projectId: string,
  picked: boolean,
  actor: AuditActor,
  database?: Database
): Promise<{ picked: boolean }> {
  const conn = await getDatabase(database);
  return conn.transaction(async (tx) => {
    const submission = await poolSubmission(submissionId, tx);
    assertNotDone(await openRound(submission.semesterId, tx));
    await semesterProject(projectId, submission.semesterId, tx);
    if (!(await ledProjectIds(actor.memberId, submission.semesterId, tx)).includes(projectId)) {
      throw new ApiError(
        403,
        "FORBIDDEN",
        "Only this project's PM or Lead Engineer can pick for it."
      );
    }

    const changed = picked
      ? await tx
          .insert(projectPicks)
          .values({ submissionId, projectId, pickedBy: actor.memberId })
          .onConflictDoNothing()
          .returning({ id: projectPicks.id })
      : await tx
          .delete(projectPicks)
          .where(
            and(eq(projectPicks.submissionId, submissionId), eq(projectPicks.projectId, projectId))
          )
          .returning({ id: projectPicks.id });
    if (changed.length > 0) {
      await recordAudit(
        {
          actor,
          action: picked ? "project_pick.create" : "project_pick.delete",
          targetType: "submission",
          targetId: submissionId,
          changes: {
            projectId: picked ? { old: null, new: projectId } : { old: projectId, new: null },
          },
        },
        tx
      );
    }
    return { picked };
  });
}

// PUT /submissions/:id/assignment (exec, 📝): assign to one project, then confirm (with
// a position) or drop. Dropped applicants go back to the unassigned pool.
export async function setAssignment(
  submissionId: string,
  request: AssignmentRequest,
  actor: AuditActor,
  database?: Database
): Promise<{ assignment: { projectId: string; status: AssignmentRequest["status"] } }> {
  const conn = await getDatabase(database);
  return conn.transaction(async (tx) => {
    const submission = await poolSubmission(submissionId, tx);
    assertNotDone(await openRound(submission.semesterId, tx));
    await semesterProject(request.projectId, submission.semesterId, tx);

    // Already confirmed on another project: drop that first (TDD 3.2: 409 ALREADY_ON_PROJECT).
    if (
      submission.assignmentStatus === "confirmed" &&
      submission.assignedProjectId !== request.projectId &&
      request.status !== "dropped"
    ) {
      throw new ApiError(
        409,
        "ALREADY_ON_PROJECT",
        "This applicant is confirmed on another project."
      );
    }
    // A returner (or anyone with a member record) already on another project this semester.
    if (submission.memberId && request.status !== "dropped") {
      const [other] = await tx
        .select({ id: memberPositions.id })
        .from(memberPositions)
        .where(
          and(
            eq(memberPositions.memberId, submission.memberId),
            eq(memberPositions.semesterId, submission.semesterId),
            isNotNull(memberPositions.projectId),
            ne(memberPositions.projectId, request.projectId)
          )
        )
        .limit(1);
      if (other) {
        throw new ApiError(
          409,
          "ALREADY_ON_PROJECT",
          "This member is already on another project this semester."
        );
      }
    }

    let positionId: string | null = null;
    let devSubrole: AssignmentRequest["devSubrole"] | null = null;
    if (request.status === "confirmed") {
      if (!request.positionId) {
        throw new ApiError(400, "VALIDATION", "Choose a position to confirm.", {
          positionId: "Required when confirming.",
        });
      }
      const [position] = await tx
        .select({ name: positions.name })
        .from(positions)
        .where(and(eq(positions.id, request.positionId), eq(positions.isArchived, false)))
        .limit(1);
      if (!position || !CONFIRMABLE_POSITIONS.includes(position.name)) {
        throw new ApiError(400, "VALIDATION", "Confirm applicants as Developer or UI.", {
          positionId: "Must be Developer or UI.",
        });
      }
      if (request.devSubrole && position.name !== "Developer") {
        throw new ApiError(400, "VALIDATION", "Only Developers have a subrole.", {
          devSubrole: "Only for Developer.",
        });
      }
      positionId = request.positionId;
      devSubrole = request.devSubrole ?? null;
    }

    const next = {
      assignedProjectId: request.projectId,
      assignmentStatus: request.status,
      assignedPositionId: positionId,
      assignedDevSubrole: devSubrole,
      interviewNotes:
        request.interviewNotes === undefined
          ? submission.interviewNotes
          : request.interviewNotes || null,
    };
    await tx.update(submissions).set(next).where(eq(submissions.id, submissionId));
    const before = {
      assignedProjectId: submission.assignedProjectId,
      assignmentStatus: submission.assignmentStatus,
      assignedPositionId: submission.assignedPositionId,
      assignedDevSubrole: submission.assignedDevSubrole,
      interviewNotes: submission.interviewNotes,
    };
    const changes = diffChanges(before, next);
    if (Object.keys(changes).length > 0) {
      await recordAudit(
        {
          actor,
          action: "submission.assign",
          targetType: "submission",
          targetId: submissionId,
          changes,
        },
        tx
      );
    }
    return { assignment: { projectId: request.projectId, status: request.status } };
  });
}
