import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import { and, eq, inArray } from "drizzle-orm";
import type { RecruitingPreview } from "@internal-tool/shared";
import { env } from "../src/env";
import type { EmailMessage } from "../src/email/types";
import { EXEC_MEMBER, SUPERUSER_MEMBER, appAs, ensureTestMembers } from "./helpers/members";
import { useTestSemester } from "./helpers/semester";

describe.skipIf(!env.DATABASE_URL)("Recruiting done", () => {
  const semester = useTestSemester();
  const superuser = appAs(SUPERUSER_MEMBER);
  const marker = crypto.randomUUID().slice(0, 8);
  const email = (name: string) => `${name}-${marker}@example.com`;
  const names = [
    "newdev",
    "bothui",
    "bothopen",
    "edulate",
    "eduaccepted",
    "projopen",
    "projassigned",
    "returner",
  ];
  const ids: Record<string, string> = {};

  async function load() {
    const { db } = await import("../src/db");
    return { db, ...(await import("../src/db/schema")) };
  }
  const done = () =>
    superuser.request(`/api/v1/semesters/${semester.state.id}/recruiting/done`, { method: "POST" });
  const preview = async () =>
    (await (
      await superuser.request(`/api/v1/semesters/${semester.state.id}/recruiting/preview?step=all`)
    ).json()) as RecruitingPreview;

  beforeAll(async () => {
    await ensureTestMembers();
    const semesterId = await semester.setup();
    const { db, forms, submissions, positions, projects, members, user } = await load();
    const { seedForms } = await import("../src/db/seed-forms");
    const { seedEmailTemplates } = await import("../src/db/seed-email-templates");
    await seedEmailTemplates(db);
    await seedForms(db, semesterId);
    await db
      .insert(positions)
      .values([
        { name: "Developer", category: "project", grantsExec: false },
        { name: "UI", category: "project", grantsExec: false },
        {
          name: "Education Student",
          category: "education",
          grantsExec: false,
          requiresAccount: false,
        },
      ])
      .onConflictDoNothing({ target: positions.name });
    for (const row of await db
      .select({ id: positions.id, name: positions.name })
      .from(positions)
      .where(inArray(positions.name, ["Developer", "UI", "Education Student"]))) {
      ids[row.name] = row.id;
    }
    const [alpha] = await db
      .insert(projects)
      .values({ semesterId, name: "Alpha", slug: "alpha" })
      .returning({ id: projects.id });
    ids.alpha = alpha!.id;

    const formIds = Object.fromEntries(
      (
        await db
          .select({ id: forms.id, key: forms.key })
          .from(forms)
          .where(eq(forms.semesterId, semesterId))
      ).map((row) => [row.key, row.id])
    );

    // The returner already has an account.
    await db.insert(user).values({ id: `u-${marker}`, name: "Returner", email: email("returner") });
    const [returnerMember] = await db
      .insert(members)
      .values({
        firstName: "Re",
        lastName: "Turner",
        email: email("returner"),
        userId: `u-${marker}`,
      })
      .returning({ id: members.id });

    const confirmed = (positionId: string, devSubrole: "fullstack" | null = null) => ({
      assignedProjectId: ids.alpha,
      assignmentStatus: "confirmed" as const,
      assignedPositionId: positionId,
      assignedDevSubrole: devSubrole,
    });
    const base = (name: string, track: "project" | "both" | "education" | null) => ({
      formId: formIds[track ? "new_member" : "returning"]!,
      semesterId,
      email: email(name),
      firstName: name,
      lastName: "Applicant",
      track,
      answers: {},
    });
    const rows = await db
      .insert(submissions)
      .values([
        { ...base("newdev", "project"), ...confirmed(ids.Developer!, "fullstack") },
        { ...base("bothui", "both"), ...confirmed(ids.UI!) },
        base("bothopen", "both"),
        base("edulate", "education"),
        { ...base("eduaccepted", "education"), status: "accepted" as const },
        base("projopen", "project"),
        {
          ...base("projassigned", "project"),
          assignedProjectId: ids.alpha,
          assignmentStatus: "assigned" as const,
        },
        { ...base("returner", null), memberId: returnerMember!.id, ...confirmed(ids.Developer!) },
      ])
      .returning({ id: submissions.id, email: submissions.email });
    for (const row of rows) ids[row.email.split("-")[0]!] = row.id;
  });

  afterAll(async () => {
    await semester.cleanup();
    const { db, members, user } = await load();
    await db.delete(members).where(inArray(members.email, names.map(email)));
    await db.delete(user).where(inArray(user.email, names.map(email)));
  });

  it("is superuser only and refuses before Exec round done", async () => {
    const asExec = await appAs(EXEC_MEMBER).request(
      `/api/v1/semesters/${semester.state.id}/recruiting/done`,
      { method: "POST" }
    );
    expect(asExec.status).toBe(403);
    const early = await done();
    expect(early.status).toBe(409);
    expect(((await early.json()) as { error: { code: string } }).error.code).toBe(
      "EXEC_ROUND_OPEN"
    );
    expect((await preview()).blockers).toContain("Press Exec round done first.");
  });

  it("places everyone in one go and sends what the preview counted", async () => {
    const {
      db,
      semesters,
      submissions,
      members,
      memberPositions,
      positions,
      emailSends,
      auditLog,
    } = await load();
    await db
      .update(semesters)
      .set({ execRoundDoneAt: new Date() })
      .where(eq(semesters.id, semester.state.id));

    const counts = await preview();
    expect(counts.blockers).toEqual([]);
    expect(Object.fromEntries(counts.emails.map((e) => [e.kind, e.recipientCount]))).toEqual({
      invite: 2,
      returner_congrats: 1,
      education_congrats: 3,
      rejection: 2,
    });
    expect(counts.warnings[0]).toContain(
      "1 applicant(s) are assigned to a project but not confirmed"
    );

    const sent: EmailMessage[] = [];
    const { recruitingDone } = await import("../src/services/recruiting-done");
    const result = await recruitingDone(
      semester.state.id,
      { memberId: SUPERUSER_MEMBER.id, label: "Test Superuser" },
      {
        send: async (message) => {
          sent.push(message);
          // The provider rejects one rejection email.
          return message.to === email("projopen")
            ? { ok: false, error: { kind: "provider_error", message: "down" } }
            : { ok: true };
        },
      }
    );
    // TDD 3.2's response shape, plus the failed count.
    expect(result).toEqual({
      invited: 2,
      returnerCongrats: 1,
      educationCongrats: 3,
      rejected: 2,
      failed: 1,
    });
    const to = (name: string) => sent.filter((m) => m.to === email(name)).length;
    for (const name of [
      "newdev",
      "bothui",
      "returner",
      "bothopen",
      "edulate",
      "eduaccepted",
      "projopen",
      "projassigned",
    ]) {
      expect(to(name)).toBe(1);
    }
    expect(sent.find((m) => m.to === email("returner"))!.text).toContain("Alpha");
    expect(sent.find((m) => m.to === email("newdev"))!.text).toContain("/set-password?token=");

    const statuses = Object.fromEntries(
      (
        await db
          .select({ id: submissions.id, status: submissions.status })
          .from(submissions)
          .where(eq(submissions.semesterId, semester.state.id))
      ).map((row) => [row.id, row.status])
    );
    expect(statuses[ids.newdev!]).toBe("accepted");
    expect(statuses[ids.bothopen!]).toBe("accepted");
    expect(statuses[ids.projopen!]).toBe("rejected");
    expect(statuses[ids.projassigned!]).toBe("rejected");

    // New members show up with their positions for this semester.
    const held = await db
      .select({
        email: members.email,
        position: positions.name,
        projectId: memberPositions.projectId,
        subrole: memberPositions.devSubrole,
      })
      .from(memberPositions)
      .innerJoin(members, eq(members.id, memberPositions.memberId))
      .innerJoin(positions, eq(positions.id, memberPositions.positionId))
      .where(
        and(
          eq(memberPositions.semesterId, semester.state.id),
          inArray(members.email, names.map(email))
        )
      );
    const byEmail = Object.fromEntries(held.map((row) => [row.email.split("-")[0], row]));
    expect(byEmail.newdev).toMatchObject({
      position: "Developer",
      projectId: ids.alpha,
      subrole: "fullstack",
    });
    expect(byEmail.bothui).toMatchObject({ position: "UI", projectId: ids.alpha });
    expect(byEmail.returner).toMatchObject({ position: "Developer", projectId: ids.alpha });
    // A confirmed Both applicant is never also an Education Student.
    expect(held.filter((row) => row.email === email("bothui"))).toHaveLength(1);
    expect(byEmail.bothopen).toMatchObject({ position: "Education Student", projectId: null });
    expect(byEmail.edulate).toMatchObject({ position: "Education Student" });

    const sends = await db
      .select()
      .from(emailSends)
      .where(eq(emailSends.semesterId, semester.state.id));
    expect(Object.fromEntries(sends.map((s) => [s.kind, s.recipientCount]))).toEqual({
      education_congrats: 3,
      invite: 2,
      rejection: 2,
      returner_congrats: 1,
    });
    const audits = await db
      .select()
      .from(auditLog)
      .where(and(eq(auditLog.action, "recruiting.done"), eq(auditLog.targetId, semester.state.id)));
    expect(audits).toHaveLength(1);
  });

  it("resends the email that failed, without redoing placements", async () => {
    const resent: EmailMessage[] = [];
    const { resendFailedEmails } = await import("../src/services/email-retries");
    const result = await resendFailedEmails(
      semester.state.id,
      { memberId: SUPERUSER_MEMBER.id, label: "Test Superuser" },
      {
        send: async (message) => {
          resent.push(message);
          return { ok: true };
        },
      }
    );
    expect(result).toEqual({ retried: 1, stillFailed: 0 });
    expect(resent.map((m) => m.to)).toEqual([email("projopen")]);
  });

  it("can't be pressed twice, and closes the project round", async () => {
    expect((await done()).status).toBe(409);
    const assign = await appAs(EXEC_MEMBER).request(
      `/api/v1/submissions/${ids.projopen}/assignment`,
      {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ projectId: ids.alpha, status: "assigned" }),
      }
    );
    expect(assign.status).toBe(400); // no longer in the pool
  });
});
