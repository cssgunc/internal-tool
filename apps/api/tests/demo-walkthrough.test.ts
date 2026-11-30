import { afterAll, beforeAll, describe, expect, it, mock, spyOn } from "bun:test";
import { eq, inArray } from "drizzle-orm";
import type {
  FormList,
  MemberList,
  ProjectPool,
  RecruitingPreview,
  SubmissionDetail,
  SubmissionList,
} from "@internal-tool/shared";
import { app } from "../src/app";
import { env } from "../src/env";
import { createPasswordUser } from "../src/services/users";
import { useTestSemester } from "./helpers/semester";

// docs/demo.md, end to end over HTTP with real sign-ins: the Goal's 8 steps.
describe.skipIf(!env.DATABASE_URL)("demo walkthrough", () => {
  const semester = useTestSemester();
  const marker = crypto.randomUUID().slice(0, 8);
  const email = (name: string) => `${name}-${marker}@example.com`;
  const password = "demo-password-123";
  const cookies: Record<string, string> = {};
  const ids: Record<string, string> = {};
  const initialIpSource = env.CLIENT_IP_SOURCE;
  let ip = 0;
  const realFetch = globalThis.fetch;

  async function load() {
    const { db } = await import("../src/db");
    return { db, ...(await import("../src/db/schema")) };
  }

  // Calls the API as `who` (a signed-in person) or signed out.
  async function call<T = unknown>(
    who: string | null,
    method: string,
    path: string,
    body?: unknown
  ): Promise<{ status: number; body: T }> {
    const headers: Record<string, string> = { "X-Real-IP": `198.18.0.${++ip % 250}` };
    if (who) headers.cookie = cookies[who]!;
    if (body !== undefined) headers["content-type"] = "application/json";
    const response = await app.request(`/api/v1${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await response.text();
    return { status: response.status, body: (text ? JSON.parse(text) : null) as T };
  }

  beforeAll(async () => {
    env.CLIENT_IP_SOURCE = "railway";
    // Cloudflare always says yes; everything else uses the real fetch.
    spyOn(globalThis, "fetch").mockImplementation((async (
      input: string | URL | Request,
      init?: RequestInit
    ) =>
      String(input).includes("challenges.cloudflare.com")
        ? Response.json({ success: true })
        : realFetch(input, init)) as unknown as typeof fetch);

    const semesterId = await semester.setup();
    const { db, positions, projects, memberPositions, members } = await load();
    const { seedPositions } = await import("../src/db/seed-positions");
    const { seedEmailTemplates } = await import("../src/db/seed-email-templates");
    const { seedForms } = await import("../src/db/seed-forms");
    await seedPositions(db);
    await seedEmailTemplates(db);
    await seedForms(db, semesterId);

    const positionIds = Object.fromEntries(
      (await db.select({ id: positions.id, name: positions.name }).from(positions)).map((p) => [
        p.name,
        p.id,
      ])
    );
    const [alpha, beta] = await db
      .insert(projects)
      .values([
        { semesterId, name: "Demo Project", slug: "demo" },
        { semesterId, name: "Community Project", slug: "community" },
      ])
      .returning({ id: projects.id });
    ids.alpha = alpha!.id;
    ids.beta = beta!.id;

    const people: [string, string | null, string | null][] = [
      ["superuser", null, null],
      ["exec1", "VP of Strategy", null],
      ["exec2", "VP of Strategy", null],
      ["pm", "Project Manager (PM)", ids.alpha],
      ["pm2", "Project Manager (PM)", ids.beta],
    ];
    for (const [name, position, projectId] of people) {
      const login = await createPasswordUser({ email: email(name), name, password });
      const [member] = await db
        .insert(members)
        .values({
          userId: login.id,
          firstName: name,
          lastName: "Demo",
          email: email(name),
          isSuperuser: name === "superuser",
        })
        .returning({ id: members.id });
      ids[name] = member!.id;
      if (position) {
        await db.insert(memberPositions).values({
          memberId: member!.id,
          positionId: positionIds[position]!,
          semesterId,
          projectId,
        });
      }
      const signIn = await app.request("/api/auth/sign-in/email", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          origin: env.BETTER_AUTH_URL,
          "X-Real-IP": `198.19.0.${++ip % 250}`,
        },
        body: JSON.stringify({ email: email(name), password }),
      });
      expect(signIn.status).toBe(200);
      cookies[name] = signIn.headers
        .getSetCookie()
        .map((value) => value.split(";")[0])
        .join("; ");
    }
    ids.vpOutreach = positionIds["VP of Outreach"]!;
    ids.developer = positionIds.Developer!;
  });

  afterAll(async () => {
    mock.restore();
    env.CLIENT_IP_SOURCE = initialIpSource;
    await semester.cleanup();
    const { db, members, user } = await load();
    const emails = ["superuser", "exec1", "exec2", "pm", "pm2", "visitor1", "visitor2"].map(email);
    await db.delete(members).where(inArray(members.email, emails));
    await db.delete(user).where(inArray(user.email, emails));
  });

  it("runs the whole application cycle", async () => {
    // 1. The superuser opens applications and creates an interest meeting.
    const formList = await call<FormList>("superuser", "GET", "/forms");
    for (const form of formList.body.items.filter((f) => f.key !== "returning")) {
      const opened = await call("superuser", "PATCH", `/forms/${form.id}`, {
        opensAt: new Date(Date.now() - 1000).toISOString(),
        closesAt: null,
      });
      expect(opened.status).toBe(200);
    }
    const meeting = await call<{ checkinUrl: string }>("superuser", "POST", "/interest-meetings", {
      title: "Demo interest meeting",
      startsAt: new Date(Date.now() - 60_000).toISOString(),
    });
    expect(meeting.status).toBe(201);
    const token = meeting.body.checkinUrl.split("/checkin/")[1];

    // 2. A visitor checks in and lands on the Interested list.
    const checkin = await call(null, "POST", "/public/interest", {
      token,
      firstName: "Visitor",
      lastName: "One",
      email: email("visitor1"),
      interests: ["project", "education"],
      website: "",
      turnstileToken: "token",
    });
    expect(checkin.status).toBe(201);
    expect((await call<{ total: number }>("exec1", "GET", "/interest-checkins")).body.total).toBe(
      1
    );

    // 3. The visitor applies (Both), and a second visitor applies for exec.
    const newMember = await call(null, "POST", "/public/forms/new_member/submissions", {
      turnstileToken: "token",
      website: "",
      answers: {
        track: "both",
        email: email("visitor1"),
        first_name: "Visitor",
        last_name: "One",
        majors: "Computer Science",
        grad_year: 2029,
        resume_url: "https://example.com/resume.pdf",
        commitments: "Club soccer",
        commitment_hours: 4,
        past_member: "no",
        role_preference: "fullstack",
        skills: "TypeScript, React",
        proud_project: "A campus food-bank tracker",
        learning_goals: "Databases",
        programming_experience: "Two CS classes",
      },
    });
    expect(newMember.status).toBe(201);
    const { execApplicationForm } = await import("@internal-tool/shared");
    const execAnswers: Record<string, unknown> = {};
    for (const section of execApplicationForm.sections) {
      for (const field of section.fields) {
        if (!field.required) continue;
        execAnswers[field.id] =
          field.id === "email"
            ? email("visitor2")
            : field.id === "pid"
              ? "730000001"
              : field.type === "number"
                ? 2028
                : field.type === "url"
                  ? "https://example.com/resume.pdf"
                  : field.type === "multi_select"
                    ? [field.options!.find((o) => o !== "other")!]
                    : field.type === "select"
                      ? field.options!.includes("no")
                        ? "no"
                        : field.options![0]
                      : "A thoughtful answer.";
      }
    }
    const execApp = await call(null, "POST", "/public/forms/exec/submissions", {
      turnstileToken: "token",
      website: "",
      answers: execAnswers,
    });
    expect(execApp.status).toBe(201);

    // 4. Two exec score the exec application and see each other's scores.
    const execTab = await call<SubmissionList>("exec1", "GET", "/submissions?tab=exec");
    ids.execApp = execTab.body.items[0]!.id;
    const projectTab = await call<SubmissionList>("exec1", "GET", "/submissions?tab=project");
    ids.newApp = projectTab.body.items[0]!.id;
    expect(projectTab.body.items[0]!.attended).toBe(true);
    await call("exec1", "PUT", `/submissions/${ids.execApp}/my-review`, {
      score: 5,
      note: "Great",
    });
    await call("exec2", "PUT", `/submissions/${ids.execApp}/my-review`, { score: 4 });
    const scored = await call<SubmissionDetail>("exec1", "GET", `/submissions/${ids.execApp}`);
    expect(scored.body.reviews.map((r) => r.score)).toEqual([5, 4]);

    // 5. Selected, assigned an exec position, Exec round done.
    await call("exec1", "PUT", `/submissions/${ids.execApp}/status`, { status: "interviewed" });
    const selected = await call<SubmissionDetail>(
      "exec1",
      "PUT",
      `/submissions/${ids.execApp}/status`,
      {
        status: "selected",
      }
    );
    const assigned = await call(
      "superuser",
      "POST",
      `/members/${selected.body.memberId}/positions`,
      {
        positionId: ids.vpOutreach,
        semesterId: semester.state.id,
      }
    );
    expect(assigned.status).toBe(201);
    const execPreview = await call<RecruitingPreview>(
      "superuser",
      "GET",
      `/semesters/${semester.state.id}/recruiting/preview?step=exec`
    );
    expect(execPreview.body.blockers).toEqual([]);
    const execDone = await call(
      "superuser",
      "POST",
      `/semesters/${semester.state.id}/recruiting/exec-done`
    );
    expect(execDone.body).toEqual({ execRejections: 0, invited: 1, failed: 0 });

    // 6. Accept all (nothing Education-only here), then two projects pick the same applicant.
    expect(
      (await call("exec1", "POST", `/semesters/${semester.state.id}/education/accept-all`)).body
    ).toEqual({
      accepted: 0,
    });
    expect(
      (await call("pm", "POST", `/submissions/${ids.newApp}/picks`, { projectId: ids.alpha }))
        .status
    ).toBe(201);
    expect(
      (await call("pm2", "POST", `/submissions/${ids.newApp}/picks`, { projectId: ids.beta }))
        .status
    ).toBe(201);
    const pool = await call<ProjectPool>(
      "pm",
      "GET",
      `/semesters/${semester.state.id}/project-pool`
    );
    expect(pool.body.items.find((item) => item.id === ids.newApp)!.isContested).toBe(true);
    const confirm = await call("exec1", "PUT", `/submissions/${ids.newApp}/assignment`, {
      projectId: ids.alpha,
      status: "confirmed",
      positionId: ids.developer,
      devSubrole: "fullstack",
    });
    expect(confirm.status).toBe(200);

    // 7. Recruiting done: the preview matches, and the new member shows up with a position.
    const allPreview = await call<RecruitingPreview>(
      "superuser",
      "GET",
      `/semesters/${semester.state.id}/recruiting/preview?step=all`
    );
    expect(
      Object.fromEntries(allPreview.body.emails.map((e) => [e.kind, e.recipientCount]))
    ).toEqual({
      invite: 1,
      returner_congrats: 0,
      education_congrats: 0,
      rejection: 0,
    });
    const done = await call("superuser", "POST", `/semesters/${semester.state.id}/recruiting/done`);
    expect(done.body).toEqual({
      invited: 1,
      returnerCongrats: 0,
      educationCongrats: 0,
      rejected: 0,
      failed: 0,
    });
    const roster = await call<MemberList>("exec1", "GET", `/members?search=visitor1-${marker}`);
    expect(roster.body.items[0]!.positions).toEqual([
      { name: "Developer", projectName: "Demo Project", devSubrole: "fullstack" },
    ]);

    // 8. The superuser closes applications, and the public form says they're closed.
    for (const form of formList.body.items.filter((f) => f.key !== "returning")) {
      await call("superuser", "PATCH", `/forms/${form.id}`, { closesAt: new Date().toISOString() });
    }
    expect((await call(null, "GET", "/public/forms/new_member")).status).toBe(404);
    const late = await call<{ error: { code: string } }>(
      null,
      "POST",
      "/public/forms/exec/submissions",
      {
        turnstileToken: "token",
        website: "",
        answers: execAnswers,
      }
    );
    expect(late.body.error.code).toBe("FORM_CLOSED");

    const { db, semesters } = await load();
    const [row] = await db.select().from(semesters).where(eq(semesters.id, semester.state.id));
    expect(row?.recruitingDoneAt).not.toBeNull();
  });
});
