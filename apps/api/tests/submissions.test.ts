import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import { and, eq } from "drizzle-orm";
import type { SubmissionDetail, SubmissionList } from "@internal-tool/shared";
import { env } from "../src/env";
import { EXEC_MEMBER, SECOND_EXEC_MEMBER, appAs, ensureTestMembers } from "./helpers/members";
import { useTestSemester } from "./helpers/semester";

describe.skipIf(!env.DATABASE_URL)("reviewing applications", () => {
  const semester = useTestSemester();
  const exec = appAs(EXEC_MEMBER);
  const secondExec = appAs(SECOND_EXEC_MEMBER);
  const ids: Record<string, string> = {};
  const execEmail = `exec-applicant-${crypto.randomUUID()}@example.com`;

  async function load() {
    const { db } = await import("../src/db");
    return { db, ...(await import("../src/db/schema")) };
  }

  const json = (body: unknown) => ({
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });

  beforeAll(async () => {
    await ensureTestMembers();
    const semesterId = await semester.setup();
    const { db, forms, submissions, interestCheckins } = await load();
    const { seedForms } = await import("../src/db/seed-forms");
    await seedForms(db, semesterId);
    const formRows = await db
      .select({ id: forms.id, key: forms.key })
      .from(forms)
      .where(eq(forms.semesterId, semesterId));
    const formId = (key: string) => formRows.find((row) => row.key === key)!.id;

    const rows = await db
      .insert(submissions)
      .values([
        {
          formId: formId("new_member"),
          semesterId,
          email: "proj@example.com",
          firstName: "Pat",
          lastName: "Project",
          track: "project",
          rolePreference: "backend",
          answers: {
            track: "project",
            email: "proj@example.com",
            first_name: "Pat",
            last_name: "Project",
            skills: "Go",
          },
        },
        {
          formId: formId("new_member"),
          semesterId,
          email: "both@example.com",
          firstName: "Bo",
          lastName: "Both",
          track: "both",
          answers: {},
        },
        {
          formId: formId("new_member"),
          semesterId,
          email: "edu@example.com",
          firstName: "Ed",
          lastName: "Education",
          track: "education",
          answers: {},
        },
        {
          formId: formId("exec"),
          semesterId,
          email: execEmail,
          firstName: "Exa",
          lastName: "Candidate",
          gradYear: 2028,
          answers: {},
        },
      ])
      .returning({ id: submissions.id, email: submissions.email });
    for (const row of rows) ids[row.email.split("@")[0]!] = row.id;
    ids.exec = rows.find((row) => row.email === execEmail)!.id;

    await db.insert(interestCheckins).values({
      semesterId,
      email: "proj@example.com",
      firstName: "Pat",
      lastName: "Project",
      interests: ["project"],
      attended: true,
    });
  });

  afterAll(async () => {
    await semester.cleanup();
    const { db, members } = await load();
    await db.delete(members).where(eq(members.email, execEmail));
  });

  it("splits applications into Exec, Project and Education tabs", async () => {
    const tab = async (name: string) =>
      (
        (await (
          await exec.request(`/api/v1/submissions?tab=${name}&sort=name`)
        ).json()) as SubmissionList
      ).items.map((item) => item.firstName);
    expect(await tab("exec")).toEqual(["Exa"]);
    expect(await tab("project")).toEqual(["Bo", "Pat"]);
    expect(await tab("education")).toEqual(["Bo", "Ed"]);
  });

  it("sets the attended checkmark from interest check-ins and filters on it", async () => {
    const list = (await (
      await exec.request("/api/v1/submissions?attended=true")
    ).json()) as SubmissionList;
    expect(list.items.map((item) => item.email)).toEqual(["proj@example.com"]);
    expect(list.items[0]!.attended).toBe(true);
  });

  it("lets two exec score the same application and see each other's score", async () => {
    await exec.request(`/api/v1/submissions/${ids.proj}/my-review`, {
      method: "PUT",
      ...json({ score: 5, note: "Strong" }),
    });
    const second = await secondExec.request(`/api/v1/submissions/${ids.proj}/my-review`, {
      method: "PUT",
      ...json({ score: 2 }),
    });
    expect(second.status).toBe(200);

    const detail = (await (
      await exec.request(`/api/v1/submissions/${ids.proj}`)
    ).json()) as SubmissionDetail;
    expect(detail.myScore).toBe(5);
    expect(detail.averageScore).toBe(3.5);
    expect(detail.reviews.map((review) => [review.reviewerName, review.score])).toEqual([
      ["Test Exec", 5],
      ["Second Exec", 2],
    ]);
    expect(detail.isOutdated).toBe(false);
    expect(detail.attended).toBe(true);

    const fromSecond = (await (
      await secondExec.request(`/api/v1/submissions/${ids.proj}`)
    ).json()) as SubmissionDetail;
    expect(fromSecond.myScore).toBe(2);
  });

  it("rejects a score outside 1–5", async () => {
    const response = await exec.request(`/api/v1/submissions/${ids.proj}/my-review`, {
      method: "PUT",
      ...json({ score: 6 }),
    });
    expect(response.status).toBe(400);
  });

  it("logs answer edits with old and new values", async () => {
    const response = await exec.request(`/api/v1/submissions/${ids.proj}`, {
      method: "PATCH",
      ...json({
        answers: {
          majors: "CS",
          grad_year: 2029,
          resume_url: "https://example.com/r",
          commitments: "None",
          commitment_hours: 2,
          past_member: "no",
          role_preference: "frontend",
          proud_project: "A",
        },
      }),
    });
    expect(response.status).toBe(200);
    const detail = (await response.json()) as SubmissionDetail;
    expect(detail.rolePreference).toBe("frontend");

    const { db, auditLog } = await load();
    const [entry] = await db
      .select()
      .from(auditLog)
      .where(and(eq(auditLog.action, "submission.edit"), eq(auditLog.targetId, ids.proj!)));
    expect(entry?.actorMemberId).toBe(EXEC_MEMBER.id);
    expect(entry?.changes?.["answers.role_preference"]).toEqual({
      old: null,
      new: "frontend",
    });
    expect(entry?.changes?.rolePreference).toEqual({ old: "backend", new: "frontend" });
  });

  it("clears an optional answer sent as null", async () => {
    const response = await exec.request(`/api/v1/submissions/${ids.proj}`, {
      method: "PATCH",
      ...json({ answers: { minors: "Music" } }),
    });
    expect(((await response.json()) as SubmissionDetail).answers.minors).toBe("Music");
    const cleared = await exec.request(`/api/v1/submissions/${ids.proj}`, {
      method: "PATCH",
      ...json({ answers: { minors: null } }),
    });
    expect(cleared.status).toBe(200);
    expect(((await cleared.json()) as SubmissionDetail).answers.minors).toBeUndefined();
  });

  it("moves an exec application through its statuses and links a member on Selected", async () => {
    const setStatus = (status: string) =>
      exec.request(`/api/v1/submissions/${ids.exec}/status`, {
        method: "PUT",
        ...json({ status }),
      });

    expect((await setStatus("interviewed")).status).toBe(200);
    const selected = (await (await setStatus("selected")).json()) as SubmissionDetail;
    expect(selected.status).toBe("selected");
    expect(selected.memberId).not.toBeNull();

    const { db, members, semesters } = await load();
    const [member] = await db.select().from(members).where(eq(members.id, selected.memberId!));
    expect(member).toMatchObject({ email: execEmail, userId: null, gradYear: 2028 });

    // Only exec applications have a status here.
    const project = await exec.request(`/api/v1/submissions/${ids.proj}/status`, {
      method: "PUT",
      ...json({ status: "selected" }),
    });
    expect(project.status).toBe(400);

    // Locked once Exec round done has been pressed.
    await db
      .update(semesters)
      .set({ execRoundDoneAt: new Date() })
      .where(eq(semesters.id, semester.state.id));
    expect((await setStatus("not_selected")).status).toBe(409);
    await db
      .update(semesters)
      .set({ execRoundDoneAt: null })
      .where(eq(semesters.id, semester.state.id));
  });

  it("exports the filtered list as CSV", async () => {
    const response = await exec.request("/api/v1/submissions/export.csv?tab=education&sort=name");
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toContain("text/csv");
    const lines = (await response.text()).replace(/^\uFEFF/, "").split("\r\n");
    expect(lines[0]).toStartWith("First name,Last name,Email");
    expect(lines.slice(1).map((line) => line.split(",")[0])).toEqual(["Bo", "Ed"]);
  });
});
