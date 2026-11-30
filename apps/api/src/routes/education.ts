import { acceptAllResponseSchema } from "@internal-tool/shared";
import { Hono } from "hono";
import { z } from "zod";
import { ApiError } from "../lib/errors";
import type { AppEnv } from "../lib/session";
import { auditActor, requireAccess } from "../middleware/access";
import { acceptAllEducation } from "../services/education-round";

// TDD 3.2 Education & Project Rounds.
export const educationRoutes = new Hono<AppEnv>().post(
  "/:id/education/accept-all",
  requireAccess("exec"),
  async (c) => {
    const id = c.req.param("id");
    if (!z.uuid().safeParse(id).success) {
      throw new ApiError(400, "VALIDATION", "Invalid semester ID.", {
        id: "Must be a valid UUID.",
      });
    }
    const result = await acceptAllEducation(id, auditActor(c));
    return c.json(acceptAllResponseSchema.parse(result), 200);
  }
);
