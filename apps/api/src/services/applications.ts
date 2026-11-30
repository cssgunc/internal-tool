import { and, eq, sql } from "drizzle-orm";
import {
  formDefinitionSchema,
  isFormOpen,
  prepareAnswers,
  validateAnswers,
} from "@internal-tool/shared";
import type {
  PublicFormKey,
  PublicFormResponse,
  SubmitApplicationResponse,
} from "@internal-tool/shared";
import type { db } from "../db";
import { forms, semesters, submissions } from "../db/schema";
import { ApiError } from "../lib/errors";

type Database = Pick<typeof db, "select" | "insert">;

async function getDatabase(database?: Database): Promise<Database> {
  return database ?? (await import("../db")).db;
}

// The current semester's form with this key, if it exists.
export async function findCurrentForm(key: PublicFormKey | "returning", database?: Database) {
  const conn = await getDatabase(database);
  const [form] = await conn
    .select({
      id: forms.id,
      key: forms.key,
      semesterId: forms.semesterId,
      title: forms.title,
      definition: forms.definition,
      isPublic: forms.isPublic,
      opensAt: forms.opensAt,
      closesAt: forms.closesAt,
    })
    .from(forms)
    .innerJoin(semesters, eq(semesters.id, forms.semesterId))
    .where(and(eq(forms.key, key), eq(semesters.isCurrent, true)))
    .limit(1);
  return form;
}

// GET /public/forms/:key: the current semester's open public form (404 if closed;
// TDD 3.2 Forms & Submissions).
export async function getPublicForm(
  key: PublicFormKey,
  options: { database?: Database; now?: Date } = {}
): Promise<PublicFormResponse> {
  const form = await findCurrentForm(key, options.database);
  if (!form || !form.isPublic || !isFormOpen(form, options.now)) {
    throw new ApiError(404, "NOT_FOUND", "This form isn't open.");
  }
  return {
    key,
    title: form.title,
    definition: formDefinitionSchema.parse(form.definition),
    closesAt: form.closesAt?.toISOString() ?? null,
  };
}

// POST /public/forms/:key/submissions, after the route's Turnstile, honeypot and rate
// limit checks (TDD 3.2 example): validate against the definition, copy the promoted
// fields, and upsert on (form, email) so a resubmission overwrites the earlier answers.
export async function submitPublicApplication(
  key: PublicFormKey,
  rawAnswers: Record<string, unknown>,
  options: { database?: Database; now?: Date } = {}
): Promise<SubmitApplicationResponse> {
  const now = options.now ?? new Date();
  const form = await findCurrentForm(key, options.database);
  if (!form || !form.isPublic) throw new ApiError(404, "NOT_FOUND", "Form not found.");
  if (!isFormOpen(form, now)) {
    throw new ApiError(403, "FORM_CLOSED", "Applications are closed.");
  }

  const definition = formDefinitionSchema.parse(form.definition);
  const result = validateAnswers(definition, rawAnswers);
  if (!result.success) {
    throw new ApiError(400, "VALIDATION", "Some answers need attention.", result.errors);
  }
  const { answers, promoted } = prepareAnswers(definition, rawAnswers);

  const conn = await getDatabase(options.database);
  const values = {
    formId: form.id,
    semesterId: form.semesterId,
    ...promoted,
    answers,
    submittedAt: now,
  };
  const [row] = await conn
    .insert(submissions)
    .values(values)
    .onConflictDoUpdate({
      target: [submissions.formId, submissions.email],
      set: {
        email: values.email,
        firstName: values.firstName,
        lastName: values.lastName,
        track: values.track,
        rolePreference: values.rolePreference,
        gradYear: values.gradYear,
        answers: values.answers,
        submittedAt: values.submittedAt,
        updatedAt: sql`now()`,
      },
    })
    // xmax is 0 for a freshly inserted row and non-zero for one that was updated.
    .returning({ id: submissions.id, inserted: sql<boolean>`(xmax = 0)` });
  if (!row) throw new Error("Submission upsert returned no row.");
  return { id: row.id, overwrote: !row.inserted };
}
