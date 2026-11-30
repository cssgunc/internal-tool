import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import { and, eq } from "drizzle-orm";
import type { FormList, FormSummary } from "@internal-tool/shared";
import { env } from "../src/env";
import { EXEC_MEMBER, SUPERUSER_MEMBER, appAs, ensureTestMembers } from "./helpers/members";
import { useTestSemester } from "./helpers/semester";

describe.skipIf(!env.DATABASE_URL)("forms and the Interested list", () => {
  const semester = useTestSemester();
  const exec = appAs(EXEC_MEMBER);
  const superuser = appAs(SUPERUSER_MEMBER);
  let newMemberFormId = "";

  async function load() {
    const { db } = await import("../src/db");
    return { db, ...(await import("../src/db/schema")) };
  }

  beforeAll(async () => {
    await ensureTestMembers();
    const semesterId = await semester.setup();
    const { db, forms, submissions, submissionReviews, interestCheckins } = await load();
    const { seedForms } = await import("../src/db/seed-forms");
    await seedForms(db, semesterId);
    const [form] = await db
      .select({ id: forms.id })
      .from(forms)
      .where(and(eq(forms.semesterId, semesterId), eq(forms.key, "new_member")));
    newMemberFormId = form!.id;
    const base = { formId: newMemberFormId, semesterId, lastName: "Applicant", answers: {} };
    const [scored] = await db
      .insert(submissions)
      .values([
        { ...base, email: "scored@example.com", firstName: "Scored" },
        { ...base, email: "unscored@example.com", firstName: "Unscored" },
      ])
      .returning({ id: submissions.id });
    await db
      .insert(submissionReviews)
      .values({ submissionId: scored!.id, reviewerId: EXEC_MEMBER.id, score: 4 });
    await db.insert(interestCheckins).values([
      {
        semesterId,
        email: "a@example.com",
        firstName: "A",
        lastName: "A",
        interests: ["project"],
        attended: true,
      },
      { semesterId, email: "b@example.com", firstName: "B", lastName: "B", interests: ["exec"] },
      {
        semesterId,
        email: "c@example.com",
        firstName: "C",
        lastName: "C",
        interests: ["project"],
        clearedAt: new Date(),
      },
    ]);
  });
  afterAll(() => semester.cleanup());

  it("lists the current semester's forms, closed, with submission and unscored counts", async () => {
    const response = await exec.request("/api/v1/forms");
    expect(response.status).toBe(200);
    const { items } = (await response.json()) as FormList;
    expect(items.map((form) => form.key).sort()).toEqual(["exec", "new_member", "returning"]);
    const newMember = items.find((form) => form.key === "new_member")!;
    expect(newMember).toMatchObject({ isOpen: false, submissionCount: 2, unscoredCount: 1 });
  });

  it("lets only a superuser open and close a form, and audits it", async () => {
    const body = JSON.stringify({
      opensAt: new Date(Date.now() - 1000).toISOString(),
      closesAt: null,
    });
    const request = (app: typeof exec, payload = body) =>
      app.request(`/api/v1/forms/${newMemberFormId}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: payload,
      });

    expect((await request(exec)).status).toBe(403);

    const opened = await request(superuser);
    expect(opened.status).toBe(200);
    expect(((await opened.json()) as FormSummary).isOpen).toBe(true);

    const closed = await request(superuser, JSON.stringify({ closesAt: new Date().toISOString() }));
    expect(((await closed.json()) as FormSummary).isOpen).toBe(false);

    const { db, auditLog } = await load();
    const entries = await db
      .select()
      .from(auditLog)
      .where(and(eq(auditLog.action, "form.schedule"), eq(auditLog.targetId, newMemberFormId)));
    expect(entries).toHaveLength(2);
    expect(entries.every((entry) => entry.actorMemberId === SUPERUSER_MEMBER.id)).toBe(true);
  });

  it("rejects a close date before the open date", async () => {
    const response = await superuser.request(`/api/v1/forms/${newMemberFormId}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ opensAt: "2026-10-02T00:00:00Z", closesAt: "2026-10-01T00:00:00Z" }),
    });
    expect(response.status).toBe(400);
  });

  it("lists the Interested list without cleared people, with filters", async () => {
    const all = (await (await exec.request("/api/v1/interest-checkins")).json()) as {
      total: number;
    };
    expect(all.total).toBe(2);
    const attended = (await (
      await exec.request("/api/v1/interest-checkins?attended=true")
    ).json()) as { items: { email: string }[] };
    expect(attended.items.map((row) => row.email)).toEqual(["a@example.com"]);
    const execs = (await (
      await exec.request("/api/v1/interest-checkins?interest=exec&includeCleared=true")
    ).json()) as { total: number };
    expect(execs.total).toBe(1);
  });
});
