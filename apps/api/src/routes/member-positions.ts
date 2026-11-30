import {
  assignPositionRequestSchema,
  deleteMemberPositionResponseSchema,
  memberPositionSchema,
} from "@internal-tool/shared";
import type { Context } from "hono";
import { Hono } from "hono";
import { z } from "zod";
import { ApiError } from "../lib/errors";
import type { AppEnv } from "../lib/session";
import { validate } from "../lib/validation";
import { auditActor, currentMember, requireAccess } from "../middleware/access";
import type { AssignmentCaller, ProjectsService } from "../services/projects";

const uuidSchema = z.uuid();

function routeId(value: string): string {
  if (!uuidSchema.safeParse(value).success) {
    throw new ApiError(400, "VALIDATION", "Invalid member or assignment id.", {
      id: "Expected a UUID.",
    });
  }
  return value;
}

// Exec may assign and remove positions; the service requires a superuser for
// exec-granting ones (TDD 2.1, TDD 3.2 Positions).
function caller(c: Context<AppEnv>): AssignmentCaller {
  return { isSuperuser: currentMember(c).isSuperuser, actor: auditActor(c) };
}

export function createMemberPositionRoutes(service: ProjectsService) {
  return new Hono<AppEnv>()
    .post(
      "/members/:id/positions",
      requireAccess("exec"),
      validate("json", assignPositionRequestSchema),
      async (c) => {
        const result = await service.assignPosition(
          routeId(c.req.param("id")),
          c.req.valid("json"),
          caller(c)
        );
        return c.json(memberPositionSchema.parse(result), 201);
      }
    )
    .delete("/member-positions/:id", requireAccess("exec"), async (c) => {
      const result = await service.removePositionAssignment(routeId(c.req.param("id")), caller(c));
      return c.json(deleteMemberPositionResponseSchema.parse(result), 200);
    });
}
