import { Hono } from "hono";
import {
  createMemberRequestSchema,
  inviteMemberResponseSchema,
  memberIdSchema,
  memberListQuerySchema,
  updateMemberProfileRequestSchema,
  updateMemberRequestSchema,
} from "@internal-tool/shared";
import { ApiError } from "../lib/errors";
import type { AppEnv } from "../lib/session";
import { validate } from "../lib/validation";
import {
  auditActor,
  currentMember,
  hasAccess,
  requireAccess,
  requireSelfOrExec,
} from "../middleware/access";
import { createMember, getMember, listMembers, updateMember } from "../services/members";
import { inviteMember } from "../services/invites";

function routeId(value: string): string {
  const result = memberIdSchema.safeParse(value);
  if (!result.success) {
    throw new ApiError(400, "VALIDATION", "Request validation failed.", {
      id: result.error.issues[0]?.message ?? "Expected a member UUID.",
    });
  }
  return result.data;
}

// Access levels from TDD 3.2 Members.
export const members = new Hono<AppEnv>()
  .patch("/:id", requireSelfOrExec(), validate("json", updateMemberRequestSchema), async (c) => {
    const id = routeId(c.req.param("id"));
    const body = c.req.valid("json");
    // Exec may edit any field; a member editing themself may only edit profile fields.
    if (!hasAccess(currentMember(c), "exec")) {
      const profile = updateMemberProfileRequestSchema.safeParse(body);
      if (!profile.success) {
        throw new ApiError(403, "FORBIDDEN", "You can only edit your own profile fields.");
      }
    }
    return c.json(await updateMember(id, body, undefined, auditActor(c)), 200);
  })
  .post("/", requireAccess("exec"), validate("json", createMemberRequestSchema), async (c) => {
    return c.json(await createMember(c.req.valid("json"), undefined, auditActor(c)), 201);
  })
  .get("/", requireAccess("exec"), validate("query", memberListQuerySchema), async (c) => {
    return c.json(await listMembers(c.req.valid("query")), 200);
  })
  .get("/:id", requireSelfOrExec(), async (c) => {
    return c.json(await getMember(routeId(c.req.param("id"))), 200);
  })
  .post("/:id/invite", requireAccess("exec"), async (c) => {
    const result = await inviteMember(routeId(c.req.param("id")), auditActor(c));
    return c.json(inviteMemberResponseSchema.parse(result), 200);
  });
