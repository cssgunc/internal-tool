import { afterAll, afterEach, beforeAll, describe, expect, it, mock, spyOn } from "bun:test";
import { and, eq } from "drizzle-orm";
import { env } from "../src/env";
import { appAs } from "./helpers/members";
import { useTestSemester } from "./helpers/semester";

const allow = async (_c: unknown, next: () => Promise<void>) => next();
const app = appAs(null, { applicationLimiter: allow });

const newMemberAnswers = {
  track: "both",
  email: "  Applicant@Example.com ",
  first_name: "Ada",
  last_name: "Applicant",
  majors: "Computer Science",
  grad_year: 2029,
  resume_url: "https://example.com/resume.pdf",
  commitments: "Club soccer",
  commitment_hours: 5,
  past_member: "no",
  role_preference: "backend",
  skills: "TypeScript",
  proud_project: "A compiler",
  learning_goals: "Databases",
  programming_experience: "Two classes",
};

// Cloudflare's verdict for every Turnstile check in a test.
function turnstile(success: boolean) {
  return spyOn(globalThis, "fetch").mockImplementation((async () =>
    Response.json({ success })) as unknown as typeof fetch);
}

function submit(key: string, answers: Record<string, unknown>, extra: object = {}) {
  return app.request(`/api/v1/public/forms/${key}/submissions`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ answers, turnstileToken: "token", ...extra }),
  });
}

describe.skipIf(!env.DATABASE_URL)("public application forms", () => {
  const semester = useTestSemester();

  async function setForm(key: "new_member" | "exec", opensAt: Date | null, closesAt: Date | null) {
    const { db } = await import("../src/db");
    const { forms } = await import("../src/db/schema");
    await db
      .update(forms)
      .set({ opensAt, closesAt })
      .where(and(eq(forms.semesterId, semester.state.id), eq(forms.key, key)));
  }

  beforeAll(async () => {
    const semesterId = await semester.setup();
    const { db } = await import("../src/db");
    const { seedForms } = await import("../src/db/seed-forms");
    await seedForms(db, semesterId);
  });
  afterAll(() => semester.cleanup());
  afterEach(() => mock.restore());

  it("returns 404 for a closed form and for the login-only returning form", async () => {
    await setForm("new_member", null, null);
    expect((await app.request("/api/v1/public/forms/new_member")).status).toBe(404);
    expect((await app.request("/api/v1/public/forms/returning")).status).toBe(404);
    expect((await app.request("/api/v1/public/forms/nope")).status).toBe(404);
  });

  it("serves an open form's definition", async () => {
    await setForm("new_member", new Date(Date.now() - 60_000), null);
    const response = await app.request("/api/v1/public/forms/new_member");
    expect(response.status).toBe(200);
    const body = (await response.json()) as { title: string; definition: { sections: unknown[] } };
    expect(body.title).toBe("New-Member Application");
    expect(body.definition.sections.length).toBeGreaterThan(1);
  });

  it("rejects a closed form with 403 FORM_CLOSED", async () => {
    turnstile(true);
    await setForm("exec", new Date(Date.now() - 120_000), new Date(Date.now() - 60_000));
    const response = await submit("exec", { email: "x@example.com" });
    expect(response.status).toBe(403);
    expect(((await response.json()) as { error: { code: string } }).error.code).toBe("FORM_CLOSED");
  });

  it("validates answers against the definition", async () => {
    turnstile(true);
    await setForm("new_member", new Date(Date.now() - 60_000), null);
    const response = await submit("new_member", { ...newMemberAnswers, grad_year: undefined });
    expect(response.status).toBe(400);
    const body = (await response.json()) as { error: { fields: Record<string, string> } };
    expect(body.error.fields.grad_year).toBe("Required.");
  });

  it("stores promoted fields, and a resubmission overwrites instead of duplicating", async () => {
    turnstile(true);
    await setForm("new_member", new Date(Date.now() - 60_000), null);

    const first = await submit("new_member", newMemberAnswers);
    expect(first.status).toBe(201);
    expect(((await first.json()) as { overwrote: boolean }).overwrote).toBe(false);

    const second = await submit("new_member", {
      ...newMemberAnswers,
      email: "applicant@example.com",
      track: "education",
    });
    expect(second.status).toBe(200);
    expect(((await second.json()) as { overwrote: boolean }).overwrote).toBe(true);

    const { db } = await import("../src/db");
    const { submissions } = await import("../src/db/schema");
    const rows = await db
      .select()
      .from(submissions)
      .where(eq(submissions.semesterId, semester.state.id));
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      email: "applicant@example.com",
      firstName: "Ada",
      track: "education",
      gradYear: 2029,
      // Education-only applicants don't see the Project section, so nothing to promote.
      rolePreference: null,
    });
    // Hidden sections' answers are dropped.
    expect(rows[0]!.answers.skills).toBeUndefined();
  });

  it("fakes success for a filled honeypot without storing anything", async () => {
    const fetchMock = spyOn(globalThis, "fetch");
    await setForm("new_member", new Date(Date.now() - 60_000), null);
    const response = await submit(
      "new_member",
      { ...newMemberAnswers, email: "bot@example.com" },
      { website: "spam" }
    );
    expect(response.status).toBe(201);
    expect(fetchMock).not.toHaveBeenCalled();
    const { db } = await import("../src/db");
    const { submissions } = await import("../src/db/schema");
    const rows = await db
      .select()
      .from(submissions)
      .where(eq(submissions.email, "bot@example.com"));
    expect(rows).toHaveLength(0);
  });

  it("requires a valid Turnstile token", async () => {
    turnstile(false);
    await setForm("new_member", new Date(Date.now() - 60_000), null);
    expect((await submit("new_member", newMemberAnswers)).status).toBe(400);
  });
});
