import { describe, expect, it } from "bun:test";
import { TransactionRollbackError, eq } from "drizzle-orm";
import { formDefinitionSchema } from "@internal-tool/shared";
import type { db as Database } from "../src/db";
import { env } from "../src/env";
import { formSeeds } from "../src/db/seed-forms";

type Transaction = Parameters<Parameters<typeof Database.transaction>[0]>[0];

describe("recruiting form seeds", () => {
  it("use valid definitions for the new-member, exec and returning forms", () => {
    expect(formSeeds.map((seed) => seed.key)).toEqual(["new_member", "exec", "returning"]);
    for (const seed of formSeeds) {
      expect(formDefinitionSchema.safeParse(seed.definition).success).toBe(true);
    }
    // Only the returning-member form is behind login (TDD 2.3).
    expect(formSeeds.filter((seed) => seed.requiresLogin).map((seed) => seed.key)).toEqual([
      "returning",
    ]);
  });
});

// Each test runs in a transaction that rolls back, so the database is left as it was.
describe.skipIf(!env.DATABASE_URL)("recruiting schema against the database", () => {
  async function inRollback(run: (tx: Transaction, semesterId: string) => Promise<void>) {
    const { db } = await import("../src/db");
    const { semesters } = await import("../src/db/schema");
    try {
      await db.transaction(async (tx) => {
        const [semester] = await tx
          .insert(semesters)
          .values({
            name: `Schema test ${crypto.randomUUID()}`,
            term: "fall",
            year: 2989,
            startsOn: "2989-08-20",
            endsOn: "2989-12-10",
          })
          .returning({ id: semesters.id });
        await run(tx, semester!.id);
        tx.rollback();
      });
    } catch (error) {
      if (!(error instanceof TransactionRollbackError)) throw error;
    }
  }

  it("seeds each form once per semester, closed, and reseeding adds nothing", async () => {
    const { seedForms } = await import("../src/db/seed-forms");
    const { forms } = await import("../src/db/schema");
    await inRollback(async (tx, semesterId) => {
      expect(await seedForms(tx, semesterId)).toBe(3);
      expect(await seedForms(tx, semesterId)).toBe(0);
      const rows = await tx.select().from(forms).where(eq(forms.semesterId, semesterId));
      expect(rows).toHaveLength(3);
      expect(rows.every((row) => row.opensAt === null && row.closesAt === null)).toBe(true);
    });
  });

  it("allows one submission per email per form, case-insensitively", async () => {
    const { seedForms } = await import("../src/db/seed-forms");
    const { forms, submissions } = await import("../src/db/schema");
    await inRollback(async (tx, semesterId) => {
      await seedForms(tx, semesterId);
      const [form] = await tx
        .select({ id: forms.id })
        .from(forms)
        .where(eq(forms.semesterId, semesterId));
      const row = {
        formId: form!.id,
        semesterId,
        email: "dup@example.com",
        firstName: "Dup",
        lastName: "Licate",
        answers: {},
      };
      await tx.insert(submissions).values(row);
      const second = await tx
        .insert(submissions)
        .values({ ...row, email: "DUP@example.com" })
        .onConflictDoNothing()
        .returning({ id: submissions.id });
      expect(second).toHaveLength(0);
    });
  });

  it("rejects review scores outside 1–5", async () => {
    const { seedForms } = await import("../src/db/seed-forms");
    const { forms, submissions, submissionReviews } = await import("../src/db/schema");
    const { ensureTestMembers, EXEC_MEMBER } = await import("./helpers/members");
    await ensureTestMembers();
    await inRollback(async (tx, semesterId) => {
      await seedForms(tx, semesterId);
      const [form] = await tx
        .select({ id: forms.id })
        .from(forms)
        .where(eq(forms.semesterId, semesterId));
      const [submission] = await tx
        .insert(submissions)
        .values({
          formId: form!.id,
          semesterId,
          email: "score@example.com",
          firstName: "S",
          lastName: "Core",
          answers: {},
        })
        .returning({ id: submissions.id });
      // The failed insert aborts the transaction, which rolls back anyway.
      let rejected = false;
      try {
        await tx
          .insert(submissionReviews)
          .values({ submissionId: submission!.id, reviewerId: EXEC_MEMBER.id, score: 6 });
      } catch {
        rejected = true;
      }
      expect(rejected).toBe(true);
    });
  });
});
