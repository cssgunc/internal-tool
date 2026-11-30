import { describe, expect, it } from "bun:test";
import type { Project } from "@internal-tool/shared";
import type { AccessMember } from "../src/middleware/access";
import { createProjectsService } from "../src/services/projects";
import type { ProjectsStore } from "../src/services/projects";
import { EXEC_MEMBER, PROJECT_MEMBER, SUPERUSER_MEMBER, appAs } from "./helpers/members";

// Every /api/v1 route declares its minimum access from TDD 3.2. The guard runs before
// validation and before any database access, so these requests never reach Postgres.
const memberId = "11111111-1111-4111-8111-111111111111";
const routes: { method: string; path: string; level: "member" | "exec" | "superuser" }[] = [
  { method: "GET", path: "/semesters", level: "member" },
  { method: "GET", path: "/projects", level: "member" },
  { method: "POST", path: "/projects", level: "exec" },
  { method: "PATCH", path: `/projects/${memberId}`, level: "exec" },
  { method: "DELETE", path: `/projects/${memberId}`, level: "exec" },
  { method: "GET", path: "/members", level: "exec" },
  { method: "POST", path: "/members", level: "exec" },
  { method: "POST", path: `/members/${memberId}/invite`, level: "exec" },
  { method: "POST", path: `/members/${memberId}/positions`, level: "exec" },
  { method: "DELETE", path: `/member-positions/${memberId}`, level: "exec" },
  { method: "POST", path: "/interest-meetings", level: "exec" },
  { method: "GET", path: "/email-templates", level: "exec" },
  { method: "PUT", path: "/email-templates/invite", level: "exec" },
  { method: "POST", path: `/semesters/${memberId}/education/accept-all`, level: "exec" },
  { method: "GET", path: `/semesters/${memberId}/project-pool`, level: "exec" },
  { method: "POST", path: `/submissions/${memberId}/picks`, level: "exec" },
  { method: "DELETE", path: `/submissions/${memberId}/picks/${memberId}`, level: "exec" },
  { method: "PUT", path: `/submissions/${memberId}/assignment`, level: "exec" },
  { method: "GET", path: "/positions", level: "exec" },
  { method: "GET", path: "/forms", level: "exec" },
  { method: "PATCH", path: `/forms/${memberId}`, level: "superuser" },
  { method: "GET", path: "/interest-checkins", level: "exec" },
  { method: "GET", path: "/submissions", level: "exec" },
  { method: "GET", path: "/submissions/export.csv", level: "exec" },
  { method: "GET", path: `/submissions/${memberId}`, level: "exec" },
  { method: "PATCH", path: `/submissions/${memberId}`, level: "exec" },
  { method: "PUT", path: `/submissions/${memberId}/status`, level: "exec" },
  { method: "PUT", path: `/submissions/${memberId}/my-review`, level: "exec" },
  { method: "GET", path: "/audit-log", level: "superuser" },
  { method: "POST", path: "/semesters", level: "superuser" },
  {
    method: "GET",
    path: `/semesters/${memberId}/recruiting/preview?step=exec`,
    level: "superuser",
  },
  { method: "POST", path: `/semesters/${memberId}/recruiting/exec-done`, level: "superuser" },
  { method: "GET", path: `/semesters/${memberId}/recruiting/sends`, level: "superuser" },
  { method: "POST", path: `/semesters/${memberId}/recruiting/resend`, level: "superuser" },
  { method: "POST", path: `/semesters/${memberId}/recruiting/done`, level: "superuser" },
];

function request(member: AccessMember | null, method: string, path: string) {
  return appAs(member).request(`/api/v1${path}`, {
    method,
    headers: { "content-type": "application/json" },
    body: method === "GET" ? undefined : "{}",
  });
}

describe("API access guards (TDD 3.2)", () => {
  for (const { method, path, level } of routes) {
    it(`${method} ${path} returns 401 when signed out`, async () => {
      const response = await request(null, method, path);
      expect(response.status).toBe(401);
      expect(((await response.json()) as { error: { code: string } }).error.code).toBe(
        "UNAUTHORIZED"
      );
    });

    const tooLow =
      level === "superuser" ? EXEC_MEMBER : level === "exec" ? PROJECT_MEMBER : undefined;
    if (tooLow) {
      it(`${method} ${path} returns 403 below ${level}`, async () => {
        const response = await request(tooLow, method, path);
        expect(response.status).toBe(403);
      });
    }
  }

  it("treats a member with no current positions as signed in but not exec", async () => {
    const noPositions: AccessMember = { id: memberId, isSuperuser: false, positions: [] };
    expect((await request(noPositions, "GET", "/members")).status).toBe(403);
  });

  it("lets a superuser through exec routes", async () => {
    // Fails validation (400) rather than access (401/403).
    expect((await request(SUPERUSER_MEMBER, "POST", "/members")).status).toBe(400);
  });
});

describe("members self-service", () => {
  const self: AccessMember = { ...PROJECT_MEMBER, id: memberId };

  it("forbids reading or editing another member", async () => {
    const other = "22222222-2222-4222-8222-222222222222";
    expect((await request(self, "GET", `/members/${other}`)).status).toBe(403);
    expect((await request(self, "PATCH", `/members/${other}`)).status).toBe(403);
  });

  it("forbids a member editing their own non-profile fields", async () => {
    const response = await appAs(self).request(`/api/v1/members/${memberId}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email: "new@example.com" }),
    });
    expect(response.status).toBe(403);
  });
});

describe("GET /projects for non-exec members", () => {
  const semesterId = "33333333-3333-4333-8333-333333333333";
  const project = (id: string, name: string): Project => ({
    id,
    semesterId,
    name,
    slug: name.toLowerCase(),
    description: null,
    notionUrl: null,
    status: "active",
    createdAt: "2026-09-01T00:00:00.000Z",
    updatedAt: "2026-09-01T00:00:00.000Z",
  });
  const mine = project("44444444-4444-4444-8444-444444444444", "Mine");
  const theirs = project("55555555-5555-4555-8555-555555555555", "Theirs");
  const projectsService = createProjectsService({
    listProjects: async () => [mine, theirs],
  } as unknown as ProjectsStore);

  it("shows a project member only their own project, and exec every project", async () => {
    const developer: AccessMember = {
      ...PROJECT_MEMBER,
      positions: [
        { name: "Developer", category: "project", grantsExec: false, projectId: mine.id },
      ],
    };
    const own = await appAs(developer, { projectsService }).request("/api/v1/projects");
    expect(((await own.json()) as Project[]).map((p) => p.name)).toEqual(["Mine"]);

    const all = await appAs(EXEC_MEMBER, { projectsService }).request("/api/v1/projects");
    expect(((await all.json()) as Project[]).map((p) => p.name)).toEqual(["Mine", "Theirs"]);
  });
});
