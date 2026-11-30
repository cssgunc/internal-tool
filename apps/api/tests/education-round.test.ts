import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import { and, eq, inArray } from "drizzle-orm";
import { env } from "../src/env";
import { EXEC_MEMBER, PROJECT_MEMBER, appAs, ensureTestMembers } from "./helpers/members";
import { useTestSemester } from "./helpers/semester";

describe.skipIf(!env.DATABASE_URL)("Education round: Accept all", () => {
  const semester = useTestSemester();
  const marker = crypto.randomUUID().slice(0, 8);
  const email = (name: string) => `${name}-${marker}@example.com`;
  const ids: Record<string, string> = {};

  async function load() {
    const { db } = await import("../src/db");
    return { db, ...(await import("../src/db/schema")) };
  }

  const acceptAll = (app = appAs(EXEC_MEMBER)) =>
    app.request(`/api/v1/semesters/${semester.state.id}/education/accept-all`, { method: "POST" });

  beforeAll(async () => {
    await ensureTestMembers();
    const semesterId = await semester.setup();
    const { db, forms, submissions, positions } = await load();
    await db
      .insert(positions)
      .values({
        name: "Education Student",
        category: "education",
        grantsExec: false,
        requiresAccount: false,
      })
      .onConflictDoNothing({ target: positions.name });
    const { seedForms } = await import("../src/db/seed-forms");
    await seedForms(db, semesterId);
    const [form] = await db
      .select({ id: forms.id })
      .from(forms)
      .where(and(eq(forms.semesterId, semesterId), eq(forms.key, "new_member")));
    const rows = await db
      .insert(submissions)
      .values(
        (
          [
            ["edu", "education"],
            ["both", "both"],
            ["proj", "project"],
          ] as const
        ).map(([name, track]) => ({
          formId: form!.id,
          semesterId,
          email: email(name),
          firstName: name,
          lastName: "Applicant",
          track,
          answers: {},
        }))
      )
      .returning({ id: submissions.id, email: submissions.email });
    for (const row of rows) ids[row.email.split("-")[0]!] = row.id;
  });

  afterAll(async () => {
    await semester.cleanup();
    const { db, members } = await load();
    await db.delete(members).where(inArray(members.email, ["edu", "both", "proj"].map(email)));
  });

  it("needs exec", async () => {
    expect((await acceptAll(appAs(PROJECT_MEMBER))).status).toBe(403);
  });

  it("makes Education-only applicants Education Students with no account, and leaves Both alone", async () => {
    const response = await acceptAll();
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ accepted: 1 });

    const { db, submissions, members, memberPositions, positions, auditLog } = await load();
    const rows = await db
      .select({ id: submissions.id, status: submissions.status, memberId: submissions.memberId })
      .from(submissions)
      .where(eq(submissions.semesterId, semester.state.id));
    const byId = Object.fromEntries(rows.map((row) => [row.id, row]));
    expect(byId[ids.edu!]!.status).toBe("accepted");
    expect(byId[ids.both!]).toMatchObject({ status: "submitted", memberId: null });
    expect(byId[ids.proj!]).toMatchObject({ status: "submitted", memberId: null });

    const [member] = await db
      .select()
      .from(members)
      .where(eq(members.id, byId[ids.edu!]!.memberId!));
    expect(member?.userId).toBeNull();
    const held = await db
      .select({ name: positions.name })
      .from(memberPositions)
      .innerJoin(positions, eq(positions.id, memberPositions.positionId))
      .where(
        and(
          eq(memberPositions.memberId, member!.id),
          eq(memberPositions.semesterId, semester.state.id)
        )
      );
    expect(held).toEqual([{ name: "Education Student" }]);

    const [audit] = await db
      .select()
      .from(auditLog)
      .where(
        and(
          eq(auditLog.action, "recruiting.education_accept_all"),
          eq(auditLog.targetId, semester.state.id)
        )
      );
    expect(audit?.actorMemberId).toBe(EXEC_MEMBER.id);
  });

  it("does nothing new when pressed again", async () => {
    expect(await (await acceptAll()).json()).toEqual({ accepted: 0 });
  });
});
