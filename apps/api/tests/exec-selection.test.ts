import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import { and, eq, inArray } from "drizzle-orm";
import type { SubmissionDetail } from "@internal-tool/shared";
import { env } from "../src/env";
import { EXEC_MEMBER, SUPERUSER_MEMBER, appAs, ensureTestMembers } from "./helpers/members";
import { useTestSemester } from "./helpers/semester";

// Selecting and un-selecting exec applicants (TDD 2.3 Exec Round).
describe.skipIf(!env.DATABASE_URL)("exec selection", () => {
  const semester = useTestSemester();
  const exec = appAs(EXEC_MEMBER);
  const marker = crypto.randomUUID().slice(0, 8);
  const email = (name: string) => `${name}-${marker}@example.com`;
  const ids: Record<string, string> = {};

  async function load() {
    const { db } = await import("../src/db");
    return { db, ...(await import("../src/db/schema")) };
  }
  const setStatus = async (id: string, status: string) =>
    (
      await exec.request(`/api/v1/submissions/${id}/status`, {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ status }),
      })
    ).json() as Promise<SubmissionDetail>;

  beforeAll(async () => {
    await ensureTestMembers();
    const semesterId = await semester.setup();
    const { db, forms, submissions, members, positions } = await load();
    const { seedForms } = await import("../src/db/seed-forms");
    await seedForms(db, semesterId);
    await db
      .insert(positions)
      .values({ name: "VP of Outreach", category: "exec", grantsExec: true, seatLimit: 1 })
      .onConflictDoNothing({ target: positions.name });
    const [position] = await db
      .select({ id: positions.id })
      .from(positions)
      .where(eq(positions.name, "VP of Outreach"));
    ids.vpOutreach = position!.id;
    const [form] = await db
      .select({ id: forms.id })
      .from(forms)
      .where(and(eq(forms.semesterId, semesterId), eq(forms.key, "exec")));

    // A member who existed before applying, and a former member.
    await db.insert(members).values([
      { firstName: "Old", lastName: "Hand", email: email("existing") },
      { firstName: "Al", lastName: "Umni", email: email("alumni"), status: "alumni" },
    ]);
    const rows = await db
      .insert(submissions)
      .values(
        ["fresh", "existing", "alumni"].map((name) => ({
          formId: form!.id,
          semesterId,
          email: email(name),
          firstName: name,
          lastName: "Applicant",
          answers: {},
        }))
      )
      .returning({ id: submissions.id, email: submissions.email });
    for (const row of rows) ids[row.email.split("-")[0]!] = row.id;
  });

  afterAll(async () => {
    await semester.cleanup();
    const { db, members } = await load();
    await db
      .delete(members)
      .where(inArray(members.email, ["fresh", "existing", "alumni"].map(email)));
  });

  it("removes the exec position and the member Selected created when moved back", async () => {
    const selected = await setStatus(ids.fresh!, "selected");
    const memberId = selected.memberId!;
    const assigned = await appAs(SUPERUSER_MEMBER).request(
      `/api/v1/members/${memberId}/positions`,
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ positionId: ids.vpOutreach, semesterId: semester.state.id }),
      }
    );
    expect(assigned.status).toBe(201);

    const unselected = await setStatus(ids.fresh!, "not_selected");
    expect(unselected.status).toBe("not_selected");
    expect(unselected.memberId).toBeNull();

    const { db, members, memberPositions, auditLog } = await load();
    expect(await db.select().from(members).where(eq(members.id, memberId))).toHaveLength(0);
    expect(
      await db.select().from(memberPositions).where(eq(memberPositions.memberId, memberId))
    ).toHaveLength(0);
    const [entry] = await db
      .select()
      .from(auditLog)
      .where(and(eq(auditLog.action, "member.delete"), eq(auditLog.targetId, memberId)));
    expect(entry?.actorMemberId).toBe(EXEC_MEMBER.id);
  });

  it("keeps a member who existed before applying, but takes back the exec position", async () => {
    const selected = await setStatus(ids.existing!, "selected");
    const { db, members, memberPositions } = await load();
    const [existing] = await db
      .select()
      .from(members)
      .where(eq(members.email, email("existing")));
    expect(selected.memberId).toBe(existing!.id);
    await db.insert(memberPositions).values({
      memberId: existing!.id,
      positionId: ids.vpOutreach!,
      semesterId: semester.state.id,
    });

    await setStatus(ids.existing!, "interviewed");
    expect(await db.select().from(members).where(eq(members.id, existing!.id))).toHaveLength(1);
    expect(
      await db.select().from(memberPositions).where(eq(memberPositions.memberId, existing!.id))
    ).toHaveLength(0);
  });

  it("makes a former member active again when they're selected", async () => {
    const selected = await setStatus(ids.alumni!, "selected");
    const { db, members } = await load();
    const [member] = await db.select().from(members).where(eq(members.id, selected.memberId!));
    expect(member).toMatchObject({ email: email("alumni"), status: "active" });
  });
});
