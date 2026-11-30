import { and, asc, count, desc, eq, ilike, inArray, or, sql } from "drizzle-orm";
import type { SQL } from "drizzle-orm";
import { formDefinitionSchema, prepareAnswers, validateAnswers } from "@internal-tool/shared";
import type {
  MyReview,
  SubmissionDetail,
  SubmissionList,
  SubmissionListItem,
  SubmissionListQuery,
  SubmissionReview,
} from "@internal-tool/shared";
import type { db } from "../db";
import {
  forms,
  interestCheckins,
  members,
  semesters,
  submissionReviews,
  submissions,
} from "../db/schema";
import { isUniqueConstraintViolation } from "../lib/db-errors";
import { ApiError } from "../lib/errors";
import { memberForSubmission, releaseSelectedMember } from "./applicant-members";
import { diffChanges, recordAudit } from "./audit";
import type { AuditActor } from "./audit";
import { resolveSemesterId } from "./forms";

// Reviewing applications (TDD 2.3 Reviewing Applications, Exec Round). Exec only: the
// routes never expose scores or notes to applicants.

type Database = typeof db;

async function getDatabase(database?: Database): Promise<Database> {
  return database ?? (await import("../db")).db;
}

// Attended an interest meeting this semester, matched by email (TDD 2.3).
const attendedExpr = sql<boolean>`EXISTS (
  SELECT 1 FROM ${interestCheckins}
  WHERE ${interestCheckins.semesterId} = ${submissions.semesterId}
    AND ${interestCheckins.email} = ${submissions.email}
    AND ${interestCheckins.attended}
)`;

const averageExpr = sql<
  string | null
>`(SELECT round(avg(${submissionReviews.score}), 2) FROM ${submissionReviews} WHERE ${submissionReviews.submissionId} = ${submissions.id})`;

const reviewCountExpr = sql<number>`(SELECT count(${submissionReviews.score})::int FROM ${submissionReviews} WHERE ${submissionReviews.submissionId} = ${submissions.id})`;

function myScoreExpr(reviewerId: string) {
  return sql<
    number | null
  >`(SELECT ${submissionReviews.score} FROM ${submissionReviews} WHERE ${submissionReviews.submissionId} = ${submissions.id} AND ${submissionReviews.reviewerId} = ${reviewerId})`;
}

function listColumns(reviewerId: string) {
  return {
    id: submissions.id,
    formKey: forms.key,
    email: submissions.email,
    firstName: submissions.firstName,
    lastName: submissions.lastName,
    track: submissions.track,
    rolePreference: submissions.rolePreference,
    status: submissions.status,
    attended: attendedExpr,
    averageScore: averageExpr,
    reviewCount: reviewCountExpr,
    myScore: myScoreExpr(reviewerId),
    assignmentStatus: submissions.assignmentStatus,
    submittedAt: submissions.submittedAt,
  };
}

type ListRow = Omit<SubmissionListItem, "averageScore" | "submittedAt"> & {
  averageScore: string | null;
  submittedAt: Date;
};

function serializeListRow(row: ListRow): SubmissionListItem {
  return {
    ...row,
    averageScore: row.averageScore === null ? null : Number(row.averageScore),
    submittedAt: row.submittedAt.toISOString(),
  };
}

// Which submissions each Applications tab shows.
function tabFilter(tab: SubmissionListQuery["tab"]): SQL | undefined {
  if (tab === "exec") return eq(forms.key, "exec");
  if (tab === "project") {
    return or(
      and(eq(forms.key, "new_member"), inArray(submissions.track, ["project", "both"])),
      eq(forms.key, "returning")
    );
  }
  if (tab === "education") {
    return and(eq(forms.key, "new_member"), inArray(submissions.track, ["education", "both"]));
  }
  return undefined;
}

async function listWhere(query: SubmissionListQuery, conn: Database): Promise<SQL | undefined> {
  const semesterId = await resolveSemesterId(query.semester, conn);
  const pattern = query.search ? `%${query.search.replace(/[\\%_]/g, "\\$&")}%` : undefined;
  return and(
    eq(submissions.semesterId, semesterId),
    tabFilter(query.tab),
    query.form ? eq(forms.key, query.form) : undefined,
    query.status ? eq(submissions.status, query.status) : undefined,
    query.track ? eq(submissions.track, query.track) : undefined,
    query.rolePreference ? eq(submissions.rolePreference, query.rolePreference) : undefined,
    query.attended ? sql`${attendedExpr} = ${query.attended === "true"}` : undefined,
    pattern
      ? or(
          ilike(submissions.firstName, pattern),
          ilike(submissions.lastName, pattern),
          ilike(sql`${submissions.email}::text`, pattern)
        )
      : undefined
  );
}

function listOrder(sort: SubmissionListQuery["sort"]) {
  if (sort === "name") return [asc(submissions.lastName), asc(submissions.firstName)];
  if (sort === "score") return [sql`${averageExpr} DESC NULLS LAST`, desc(submissions.submittedAt)];
  return [desc(submissions.submittedAt)];
}

// GET /submissions (exec): one page of a filtered list.
export async function listSubmissions(
  query: SubmissionListQuery,
  reviewerId: string,
  database?: Database
): Promise<SubmissionList> {
  const conn = await getDatabase(database);
  const where = await listWhere(query, conn);
  const rows = await conn
    .select(listColumns(reviewerId))
    .from(submissions)
    .innerJoin(forms, eq(forms.id, submissions.formId))
    .where(where)
    .orderBy(...listOrder(query.sort), asc(submissions.id))
    .limit(query.pageSize)
    .offset((query.page - 1) * query.pageSize);
  const [totals] = await conn
    .select({ total: count() })
    .from(submissions)
    .innerJoin(forms, eq(forms.id, submissions.formId))
    .where(where);
  return { items: rows.map(serializeListRow), total: totals?.total ?? 0 };
}

// GET /submissions/export.csv (exec): every row matching the filters (no paging).
export async function exportSubmissions(
  query: SubmissionListQuery,
  reviewerId: string,
  database?: Database
): Promise<SubmissionListItem[]> {
  const conn = await getDatabase(database);
  const rows = await conn
    .select(listColumns(reviewerId))
    .from(submissions)
    .innerJoin(forms, eq(forms.id, submissions.formId))
    .where(await listWhere(query, conn))
    .orderBy(...listOrder(query.sort), asc(submissions.id));
  return rows.map(serializeListRow);
}

async function loadReviews(submissionId: string, conn: Database): Promise<SubmissionReview[]> {
  const rows = await conn
    .select({
      reviewerId: submissionReviews.reviewerId,
      displayName: members.displayName,
      firstName: members.firstName,
      lastName: members.lastName,
      score: submissionReviews.score,
      note: submissionReviews.note,
      updatedAt: submissionReviews.updatedAt,
    })
    .from(submissionReviews)
    .innerJoin(members, eq(members.id, submissionReviews.reviewerId))
    .where(eq(submissionReviews.submissionId, submissionId))
    .orderBy(asc(submissionReviews.createdAt));
  return rows.map((row) => ({
    reviewerId: row.reviewerId,
    reviewerName: row.displayName ?? `${row.firstName} ${row.lastName}`,
    score: row.score,
    note: row.note,
    updatedAt: row.updatedAt.toISOString(),
  }));
}

// GET /submissions/:id (exec).
export async function getSubmission(
  id: string,
  reviewerId: string,
  database?: Database
): Promise<SubmissionDetail> {
  const conn = await getDatabase(database);
  const [row] = await conn
    .select({
      ...listColumns(reviewerId),
      semesterId: submissions.semesterId,
      formTitle: forms.title,
      definition: forms.definition,
      answers: submissions.answers,
      gradYear: submissions.gradYear,
      memberId: submissions.memberId,
      isCurrentSemester: semesters.isCurrent,
      execRoundDoneAt: semesters.execRoundDoneAt,
    })
    .from(submissions)
    .innerJoin(forms, eq(forms.id, submissions.formId))
    .innerJoin(semesters, eq(semesters.id, submissions.semesterId))
    .where(eq(submissions.id, id))
    .limit(1);
  if (!row) throw new ApiError(404, "NOT_FOUND", "Application not found.");

  const { isCurrentSemester, execRoundDoneAt, definition, ...rest } = row;
  return {
    ...serializeListRow(rest),
    semesterId: rest.semesterId,
    formTitle: rest.formTitle,
    definition: formDefinitionSchema.parse(definition),
    answers: rest.answers,
    gradYear: rest.gradYear,
    memberId: rest.memberId,
    isOutdated: !isCurrentSemester,
    originalApplicationId: null,
    decisionsLocked: rest.formKey === "exec" && execRoundDoneAt !== null,
    reviews: await loadReviews(id, conn),
  };
}

// PATCH /submissions/:id (exec, 📝): correct answers. The edit is merged into the saved
// answers, checked against the form, and logged with old and new values (TDD 2.3).
export async function editSubmission(
  id: string,
  edits: Record<string, unknown>,
  actor: AuditActor,
  database?: Database
): Promise<SubmissionDetail> {
  const conn = await getDatabase(database);
  await conn.transaction(async (tx) => {
    const [row] = await tx
      .select({
        answers: submissions.answers,
        definition: forms.definition,
        email: submissions.email,
        firstName: submissions.firstName,
        lastName: submissions.lastName,
        track: submissions.track,
        rolePreference: submissions.rolePreference,
        gradYear: submissions.gradYear,
      })
      .from(submissions)
      .innerJoin(forms, eq(forms.id, submissions.formId))
      .where(eq(submissions.id, id))
      .for("update", { of: submissions });
    if (!row) throw new ApiError(404, "NOT_FOUND", "Application not found.");

    const definition = formDefinitionSchema.parse(row.definition);
    const merged = { ...row.answers, ...edits };
    const result = validateAnswers(definition, merged);
    if (!result.success) {
      throw new ApiError(400, "VALIDATION", "Some answers need attention.", result.errors);
    }
    const { answers, promoted } = prepareAnswers(definition, merged);

    const before = {
      email: row.email,
      firstName: row.firstName,
      lastName: row.lastName,
      track: row.track,
      rolePreference: row.rolePreference,
      gradYear: row.gradYear,
    };
    const changes = {
      ...diffChanges(prefixKeys(row.answers), prefixKeys(answers)),
      ...diffChanges(before, promoted),
    };
    if (Object.keys(changes).length === 0) return;

    await tx
      .update(submissions)
      .set({ answers, ...promoted })
      .where(eq(submissions.id, id))
      .catch((error: unknown) => {
        if (isUniqueConstraintViolation(error, "submissions_form_email_unique")) {
          throw new ApiError(409, "CONFLICT", "Another application on this form uses that email.", {
            email: "Already used on this form.",
          });
        }
        throw error;
      });
    await recordAudit(
      { actor, action: "submission.edit", targetType: "submission", targetId: id, changes },
      tx
    );
  });
  return getSubmission(id, actor.memberId, conn);
}

function prefixKeys(answers: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(answers).map(([key, value]) => [`answers.${key}`, value])
  );
}

// PUT /submissions/:id/status (exec, 📝): Applied → Interviewed → Selected / Not
// selected, for exec applications until Exec round done. Selecting creates or links
// the applicant's member record (no login yet) so a superuser can assign their exec
// position right away; the invite goes out at Exec round done.
export async function setExecStatus(
  id: string,
  status: "interviewed" | "selected" | "not_selected",
  actor: AuditActor,
  database?: Database
): Promise<SubmissionDetail> {
  const conn = await getDatabase(database);
  await conn.transaction(async (tx) => {
    const [row] = await tx
      .select({
        id: submissions.id,
        semesterId: submissions.semesterId,
        status: submissions.status,
        formKey: forms.key,
        execRoundDoneAt: semesters.execRoundDoneAt,
        email: submissions.email,
        firstName: submissions.firstName,
        lastName: submissions.lastName,
        gradYear: submissions.gradYear,
        memberId: submissions.memberId,
      })
      .from(submissions)
      .innerJoin(forms, eq(forms.id, submissions.formId))
      .innerJoin(semesters, eq(semesters.id, submissions.semesterId))
      .where(eq(submissions.id, id))
      .for("update", { of: submissions });
    if (!row) throw new ApiError(404, "NOT_FOUND", "Application not found.");
    if (row.formKey !== "exec") {
      throw new ApiError(
        400,
        "VALIDATION",
        "Only exec applications have an interview status. Other applications are decided by the recruiting rounds.",
        { status: "Not an exec application." }
      );
    }
    if (row.execRoundDoneAt) {
      throw new ApiError(409, "CONFLICT", "Exec decisions are locked after Exec round done.");
    }
    if (row.status === status) return;

    const now = new Date();
    await tx
      .update(submissions)
      .set({ status, decidedBy: actor.memberId, decidedAt: now })
      .where(eq(submissions.id, id));

    let memberId = row.memberId;
    let removedPositions: string[] = [];
    if (status === "selected") {
      memberId = (await memberForSubmission(tx, row, actor)).memberId;
    } else if (row.status === "selected" && row.memberId) {
      // Moving away from Selected undoes it, so they can't keep an exec position while
      // getting the rejection email.
      ({ removedPositions } = await releaseSelectedMember(
        tx,
        { id: row.id, semesterId: row.semesterId, memberId: row.memberId },
        actor
      ));
      memberId = null;
    }
    await recordAudit(
      {
        actor,
        action: "submission.status",
        targetType: "submission",
        targetId: id,
        changes: diffChanges(
          { status: row.status, memberId: row.memberId, removedPositions: [] },
          { status, memberId, removedPositions }
        ),
      },
      tx
    );
  });
  return getSubmission(id, actor.memberId, conn);
}

// PUT /submissions/:id/my-review (exec): the caller's own 1–5 score and note.
export async function saveMyReview(
  id: string,
  review: MyReview,
  reviewerId: string,
  database?: Database
): Promise<SubmissionDetail> {
  const conn = await getDatabase(database);
  const [exists] = await conn
    .select({ id: submissions.id })
    .from(submissions)
    .where(eq(submissions.id, id))
    .limit(1);
  if (!exists) throw new ApiError(404, "NOT_FOUND", "Application not found.");

  const set: { score?: number | null; note?: string | null; updatedAt: SQL } = {
    updatedAt: sql`now()`,
  };
  if (review.score !== undefined) set.score = review.score;
  if (review.note !== undefined) set.note = review.note || null;
  await conn
    .insert(submissionReviews)
    .values({
      submissionId: id,
      reviewerId,
      score: review.score ?? null,
      note: review.note || null,
    })
    .onConflictDoUpdate({
      target: [submissionReviews.submissionId, submissionReviews.reviewerId],
      set,
    });
  return getSubmission(id, reviewerId, conn);
}
