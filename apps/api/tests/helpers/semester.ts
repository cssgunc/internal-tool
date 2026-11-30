import { eq, inArray } from "drizzle-orm";

// Makes a fresh test semester current for a describe block, then restores whichever
// semester was current before. Rows created in it are removed by cleanup().
// Test files run one at a time, so swapping the current semester is safe.
export function useTestSemester() {
  const state = { id: crypto.randomUUID(), previous: undefined as string | undefined };

  async function setup(): Promise<string> {
    const { db } = await import("../../src/db");
    const { semesters } = await import("../../src/db/schema");
    const [current] = await db
      .select({ id: semesters.id })
      .from(semesters)
      .where(eq(semesters.isCurrent, true));
    state.previous = current?.id;
    if (state.previous) {
      await db.update(semesters).set({ isCurrent: false }).where(eq(semesters.id, state.previous));
    }
    await db.insert(semesters).values({
      id: state.id,
      name: `Test semester ${state.id}`,
      term: "fall",
      year: 2980,
      startsOn: "2980-08-20",
      endsOn: "2980-12-10",
      isCurrent: true,
    });
    return state.id;
  }

  async function cleanup(): Promise<void> {
    const { db } = await import("../../src/db");
    const s = await import("../../src/db/schema");
    const formIds = (
      await db.select({ id: s.forms.id }).from(s.forms).where(eq(s.forms.semesterId, state.id))
    ).map((row) => row.id);
    await db.delete(s.emailSends).where(eq(s.emailSends.semesterId, state.id));
    if (formIds.length)
      await db.delete(s.submissions).where(inArray(s.submissions.formId, formIds));
    await db.delete(s.forms).where(eq(s.forms.semesterId, state.id));
    await db.delete(s.memberPositions).where(eq(s.memberPositions.semesterId, state.id));
    await db.delete(s.interestCheckins).where(eq(s.interestCheckins.semesterId, state.id));
    await db.delete(s.interestMeetings).where(eq(s.interestMeetings.semesterId, state.id));
    await db.delete(s.projects).where(eq(s.projects.semesterId, state.id));
    await db.delete(s.semesters).where(eq(s.semesters.id, state.id));
    if (state.previous) {
      await db
        .update(s.semesters)
        .set({ isCurrent: true })
        .where(eq(s.semesters.id, state.previous));
    }
  }

  return { state, setup, cleanup };
}
