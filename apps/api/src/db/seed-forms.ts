import { eq } from "drizzle-orm";
import { execApplicationForm, newMemberForm, returningMemberForm } from "@internal-tool/shared";
import type { db as Database } from "./index";
import { forms, semesters } from "./schema";

// The recruiting forms for a semester (TDD 2.3 Forms), from the definitions in
// packages/shared. They start closed (no dates); a superuser opens them.
export const formSeeds = [
  {
    key: "new_member",
    title: "New-Member Application",
    definition: newMemberForm,
    isPublic: true,
    requiresLogin: false,
  },
  {
    key: "exec",
    title: "Exec Application",
    definition: execApplicationForm,
    isPublic: true,
    requiresLogin: false,
  },
  {
    key: "returning",
    title: "Returning-Member Form",
    definition: returningMemberForm,
    isPublic: false,
    requiresLogin: true,
  },
] as const;

// Adds any missing forms for the semester (the current one by default). Never
// overwrites a form that exists, so reseeding keeps dates and edits. Returns how many
// it added, or null when there's no semester to seed.
export async function seedForms(
  db: Pick<typeof Database, "select" | "insert">,
  semesterId?: string
): Promise<number | null> {
  let target = semesterId;
  if (!target) {
    const [current] = await db
      .select({ id: semesters.id })
      .from(semesters)
      .where(eq(semesters.isCurrent, true))
      .limit(1);
    target = current?.id;
  }
  if (!target) return null;

  const inserted = await db
    .insert(forms)
    .values(formSeeds.map((seed) => ({ ...seed, semesterId: target })))
    .onConflictDoNothing()
    .returning({ id: forms.id });
  return inserted.length;
}
