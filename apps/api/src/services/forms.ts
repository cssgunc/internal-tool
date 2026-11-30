import { eq, sql } from "drizzle-orm";
import { isFormOpen } from "@internal-tool/shared";
import type { FormList, FormSummary, UpdateFormSchedule } from "@internal-tool/shared";
import type { db } from "../db";
import { forms, semesters, submissionReviews, submissions } from "../db/schema";
import { ApiError } from "../lib/errors";
import { diffChanges, recordAudit } from "./audit";
import type { AuditActor } from "./audit";

type Database = Pick<typeof db, "select" | "selectDistinct" | "transaction">;

async function getDatabase(database?: Database): Promise<Database> {
  return database ?? (await import("../db")).db;
}

// The semester given, or the current one.
export async function resolveSemesterId(
  semesterId: string | undefined,
  database?: Pick<typeof db, "select">
): Promise<string> {
  if (semesterId) return semesterId;
  const conn = database ?? (await import("../db")).db;
  const [current] = await conn
    .select({ id: semesters.id })
    .from(semesters)
    .where(eq(semesters.isCurrent, true))
    .limit(1);
  if (!current) throw new ApiError(409, "CONFLICT", "No semester is currently active.");
  return current.id;
}

const iso = (value: Date | null) => value?.toISOString() ?? null;

// GET /forms (exec): a semester's forms with submission and unscored counts.
export async function listForms(
  semesterId: string | undefined,
  options: { database?: Database; now?: Date } = {}
): Promise<FormList> {
  const conn = await getDatabase(options.database);
  const semester = await resolveSemesterId(semesterId, conn);

  const scored = conn
    .selectDistinct({ submissionId: submissionReviews.submissionId })
    .from(submissionReviews)
    .where(sql`${submissionReviews.score} IS NOT NULL`)
    .as("scored");

  const rows = await conn
    .select({
      id: forms.id,
      key: forms.key,
      title: forms.title,
      isPublic: forms.isPublic,
      requiresLogin: forms.requiresLogin,
      opensAt: forms.opensAt,
      closesAt: forms.closesAt,
      submissionCount: sql<number>`count(${submissions.id})::int`,
      unscoredCount: sql<number>`count(${submissions.id}) FILTER (WHERE ${scored.submissionId} IS NULL)::int`,
    })
    .from(forms)
    .leftJoin(submissions, eq(submissions.formId, forms.id))
    .leftJoin(scored, eq(scored.submissionId, submissions.id))
    .where(eq(forms.semesterId, semester))
    .groupBy(forms.id)
    .orderBy(forms.key);

  const items: FormSummary[] = rows.map((row) => ({
    ...row,
    opensAt: iso(row.opensAt),
    closesAt: iso(row.closesAt),
    isOpen: isFormOpen(row, options.now),
  }));
  return { items, total: items.length };
}

// PATCH /forms/:id (superuser, 📝): open, close or reschedule (TDD 2.3 Shared Form Behavior).
export async function updateFormSchedule(
  id: string,
  body: UpdateFormSchedule,
  actor: AuditActor,
  options: { database?: Database; now?: Date } = {}
): Promise<FormSummary> {
  const conn = await getDatabase(options.database);
  await conn.transaction(async (tx) => {
    const [before] = await tx
      .select({ opensAt: forms.opensAt, closesAt: forms.closesAt })
      .from(forms)
      .where(eq(forms.id, id))
      .for("update");
    if (!before) throw new ApiError(404, "NOT_FOUND", "Form not found.");

    const pick = (value: string | null | undefined, current: Date | null) =>
      value === undefined ? current : value === null ? null : new Date(value);
    const next = {
      opensAt: pick(body.opensAt, before.opensAt),
      closesAt: pick(body.closesAt, before.closesAt),
    };
    if (next.opensAt && next.closesAt && next.closesAt <= next.opensAt) {
      throw new ApiError(400, "VALIDATION", "The form must close after it opens.", {
        closesAt: "Must be after the open date.",
      });
    }

    await tx.update(forms).set(next).where(eq(forms.id, id));
    const changes = diffChanges(before, next);
    if (Object.keys(changes).length > 0) {
      await recordAudit(
        { actor, action: "form.schedule", targetType: "form", targetId: id, changes },
        tx
      );
    }
  });

  const [form] = await conn
    .select({ semesterId: forms.semesterId })
    .from(forms)
    .where(eq(forms.id, id));
  const list = await listForms(form!.semesterId, { database: conn, now: options.now });
  return list.items.find((item) => item.id === id)!;
}
