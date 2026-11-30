import { projectPoolSchema } from "@internal-tool/shared";
import { Hono } from "hono";
import { z } from "zod";
import { ApiError } from "../lib/errors";
import type { AppEnv } from "../lib/session";
import { currentMember, requireAccess } from "../middleware/access";
import { getProjectPool } from "../services/project-round";

// GET /semesters/:id/project-pool (exec, TDD 3.2).
export const projectPoolRoutes = new Hono<AppEnv>().get(
  "/:id/project-pool",
  requireAccess("exec"),
  async (c) => {
    const id = c.req.param("id");
    if (!z.uuid().safeParse(id).success) {
      throw new ApiError(400, "VALIDATION", "Invalid semester ID.", {
        id: "Must be a valid UUID.",
      });
    }
    return c.json(projectPoolSchema.parse(await getProjectPool(id, currentMember(c).id)), 200);
  }
);
