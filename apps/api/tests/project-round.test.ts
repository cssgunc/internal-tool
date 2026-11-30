import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import { and, eq, inArray } from "drizzle-orm";
import type { ProjectPool } from "@internal-tool/shared";
import { env } from "../src/env";
import { EXEC_MEMBER, SECOND_EXEC_MEMBER, appAs, ensureTestMembers } from "./helpers/members";
import { useTestSemester } from "./helpers/semester";

describe.skipIf(!env.DATABASE_URL)("project round", () => {
  const semester = useTestSemester();
  const pm = appAs(EXEC_MEMBER); // PM of Alpha
  const lead = appAs(SECOND_EXEC_MEMBER); // Lead Engineer of Beta
  const ids: Record<string, string> = {};

  async function load() {
    const { db } = await import("../src/db");
    return { db, ...(await import("../src/db/schema")) };
  }
  const json = (method: string, body: unknown) => ({
    method,
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  const pool = async (app = pm) =>
    app.request(`/api/v1/semesters/${semester.state.id}/project-pool`);

  beforeAll(async () => {
    await ensureTestMembers();
    const semesterId = await semester.setup();
    const { db, forms, submissions, positions, projects, memberPositions } = await load();
    await db
      .insert(positions)
      .values([
        {
          name: "Project Manager (PM)",
          category: "project",
          grantsExec: true,
          seatLimit: 1,
          perProject: true,
        },
        {
          name: "Lead Engineer (TL)",
          category: "project",
          grantsExec: true,
          seatLimit: 1,
          perProject: true,
        },
        { name: "Developer", category: "project", grantsExec: false },
        { name: "UI", category: "project", grantsExec: false },
      ])
      .onConflictDoNothing({ target: positions.name });
    const positionRows = await db
      .select({ id: positions.id, name: positions.name })
      .from(positions)
      .where(
        inArray(positions.name, ["Project Manager (PM)", "Lead Engineer (TL)", "Developer", "UI"])
      );
    for (const row of positionRows) ids[row.name] = row.id;

    const [alpha, beta] = await db
      .insert(projects)
      .values([
        { semesterId, name: "Alpha", slug: "alpha" },
        { semesterId, name: "Beta", slug: "beta" },
      ])
      .returning({ id: projects.id });
    ids.alpha = alpha!.id;
    ids.beta = beta!.id;
    await db.insert(memberPositions).values([
      {
        memberId: EXEC_MEMBER.id,
        positionId: ids["Project Manager (PM)"]!,
        semesterId,
        projectId: ids.alpha,
      },
      {
        memberId: SECOND_EXEC_MEMBER.id,
        positionId: ids["Lead Engineer (TL)"]!,
        semesterId,
        projectId: ids.beta,
      },
    ]);

    const { seedForms } = await import("../src/db/seed-forms");
    await seedForms(db, semesterId);
    const [form] = await db
      .select({ id: forms.id })
      .from(forms)
      .where(and(eq(forms.semesterId, semesterId), eq(forms.key, "new_member")));
    const rows = await db
      .insert(submissions)
      .values(
        (["project", "both", "education"] as const).map((track) => ({
          formId: form!.id,
          semesterId,
          email: `${track}-${semesterId}@example.com`,
          firstName: track,
          lastName: "Applicant",
          track,
          answers: {},
        }))
      )
      .returning({ id: submissions.id, track: submissions.track });
    for (const row of rows) ids[row.track!] = row.id;
  });
  afterAll(() => semester.cleanup());

  it("stays closed until Exec round done", async () => {
    const response = await pool();
    expect(response.status).toBe(409);
    expect(((await response.json()) as { error: { code: string } }).error.code).toBe(
      "EXEC_ROUND_OPEN"
    );
    const pick = await pm.request(
      `/api/v1/submissions/${ids.project}/picks`,
      json("POST", { projectId: ids.alpha })
    );
    expect(pick.status).toBe(409);
  });

  it("lists Project and Both applicants once the round is open", async () => {
    const { db, semesters } = await load();
    await db
      .update(semesters)
      .set({ execRoundDoneAt: new Date() })
      .where(eq(semesters.id, semester.state.id));
    const body = (await (await pool()).json()) as ProjectPool;
    expect(body.items.map((item) => item.track).sort()).toEqual(["both", "project"]);
    expect(body.projects.map((p) => p.name)).toEqual(["Alpha", "Beta"]);
    expect(body.myProjectIds).toEqual([ids.alpha!]);
    expect(body.positions.map((p) => p.name)).toEqual(["Developer", "UI"]);
  });

  it("lets only a project's PM or Lead Engineer pick for it, and highlights overlaps", async () => {
    const pick = (app: typeof pm, projectId: string) =>
      app.request(`/api/v1/submissions/${ids.project}/picks`, json("POST", { projectId }));
    expect((await pick(pm, ids.alpha!)).status).toBe(201);
    expect((await pick(pm, ids.beta!)).status).toBe(403);
    expect((await pick(lead, ids.beta!)).status).toBe(201);

    let body = (await (await pool(lead)).json()) as ProjectPool;
    const contested = body.items.find((item) => item.id === ids.project)!;
    expect(contested.isContested).toBe(true);
    expect(contested.picks.map((p) => p.pickedByName).sort()).toEqual(["Second Exec", "Test Exec"]);
    expect(body.items.find((item) => item.id === ids.both)!.isContested).toBe(false);

    const unpick = await lead.request(`/api/v1/submissions/${ids.project}/picks/${ids.beta}`, {
      method: "DELETE",
    });
    expect(unpick.status).toBe(200);
    body = (await (await pool()).json()) as ProjectPool;
    expect(body.items.find((item) => item.id === ids.project)!.isContested).toBe(false);
  });

  it("assigns, confirms with a position, and blocks a second project", async () => {
    const assign = (body: object) =>
      pm.request(`/api/v1/submissions/${ids.project}/assignment`, json("PUT", body));

    expect((await assign({ projectId: ids.alpha, status: "assigned" })).status).toBe(200);
    expect((await assign({ projectId: ids.alpha, status: "confirmed" })).status).toBe(400);
    expect(
      (
        await assign({
          projectId: ids.alpha,
          status: "confirmed",
          positionId: ids.UI,
          devSubrole: "backend",
        })
      ).status
    ).toBe(400);
    const confirmed = await assign({
      projectId: ids.alpha,
      status: "confirmed",
      positionId: ids.Developer,
      devSubrole: "fullstack",
      interviewNotes: "Walked through their portfolio project.",
    });
    expect(confirmed.status).toBe(200);
    expect(await confirmed.json()).toEqual({
      assignment: { projectId: ids.alpha, status: "confirmed" },
    });

    const second = await assign({ projectId: ids.beta, status: "assigned" });
    expect(second.status).toBe(409);
    expect(((await second.json()) as { error: { code: string } }).error.code).toBe(
      "ALREADY_ON_PROJECT"
    );

    // Dropped applicants go back to the pool and can be assigned elsewhere.
    expect((await assign({ projectId: ids.alpha, status: "dropped" })).status).toBe(200);
    expect((await assign({ projectId: ids.beta, status: "assigned" })).status).toBe(200);

    const body = (await (await pool()).json()) as ProjectPool;
    expect(body.items.find((item) => item.id === ids.project)!.assignment).toMatchObject({
      projectId: ids.beta,
      status: "assigned",
      positionId: null,
      interviewNotes: "Walked through their portfolio project.",
    });
  });

  it("rejects applicants outside the pool", async () => {
    const response = await pm.request(
      `/api/v1/submissions/${ids.education}/assignment`,
      json("PUT", { projectId: ids.alpha, status: "assigned" })
    );
    expect(response.status).toBe(400);
  });
});
