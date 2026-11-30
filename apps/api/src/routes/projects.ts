import {
  createProjectRequestSchema,
  deleteProjectResponseSchema,
  patchProjectRequestSchema,
  projectListQuerySchema,
  projectListResponseSchema,
  projectSchema,
} from "@internal-tool/shared";
import { Hono } from "hono";
import { ApiError } from "../lib/errors";
import type { AppEnv } from "../lib/session";
import { validate } from "../lib/validation";
import { currentMember, hasAccess, requireAccess, requireSignedIn } from "../middleware/access";
import type { ProjectsService } from "../services/projects";
import { z } from "zod";

const uuidSchema = z.uuid();

function routeId(value: string): string {
  if (!uuidSchema.safeParse(value).success) {
    throw new ApiError(400, "VALIDATION", "Invalid project id.", { id: "Expected a UUID." });
  }
  return value;
}

export function createProjectRoutes(service: ProjectsService) {
  return new Hono<AppEnv>()
    .get("/", requireSignedIn, validate("query", projectListQuerySchema), async (c) => {
      // Exec see every project; anyone else sees only the projects they're on this
      // semester (TDD 3.2 Projects).
      const { semesterId } = c.req.valid("query");
      const member = currentMember(c);
      let projects = await service.listProjects(semesterId);
      if (!hasAccess(member, "exec")) {
        const own = new Set(member.positions.map((position) => position.projectId));
        projects = projects.filter((project) => own.has(project.id));
      }
      return c.json(projectListResponseSchema.parse(projects), 200);
    })
    .post("/", requireAccess("exec"), validate("json", createProjectRequestSchema), async (c) => {
      return c.json(projectSchema.parse(await service.createProject(c.req.valid("json"))), 201);
    })
    .patch(
      "/:id",
      requireAccess("exec"),
      validate("json", patchProjectRequestSchema),
      async (c) => {
        const id = routeId(c.req.param("id"));
        return c.json(
          projectSchema.parse(await service.patchProject(id, c.req.valid("json"))),
          200
        );
      }
    )
    .delete("/:id", requireAccess("exec"), async (c) => {
      return c.json(
        deleteProjectResponseSchema.parse(await service.deleteProject(routeId(c.req.param("id")))),
        200
      );
    });
}
