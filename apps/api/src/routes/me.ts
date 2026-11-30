import { Hono } from "hono";
import type { MeResponse } from "@internal-tool/shared";
import { ApiError } from "../lib/errors";
import type { AppEnv } from "../lib/session";
import { deriveAccessRole } from "../services/access";

// GET /api/v1/me: the signed-in user, their member record, derived access role, and
// current positions (TDD 3.2). The web app uses it for the header and nav.
export const me = new Hono<AppEnv>().get("/", (c) => {
  const user = c.get("user");
  if (!user) throw new ApiError(401, "UNAUTHORIZED", "Sign in to continue.");

  const member = c.get("member");
  const body: MeResponse = {
    id: user.id,
    email: user.email,
    name: user.name,
    member: member
      ? { id: member.id, label: member.label ?? user.name, isSuperuser: member.isSuperuser }
      : null,
    accessRole: member ? deriveAccessRole(member) : null,
    positions: (member?.positions ?? []).map((position) => ({
      name: position.name ?? "",
      category: position.category,
      grantsExec: position.grantsExec,
      projectId: position.projectId ?? null,
    })),
  };
  return c.json(body, 200);
});
