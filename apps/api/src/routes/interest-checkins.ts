import { interestCheckinListQuerySchema, interestCheckinListSchema } from "@internal-tool/shared";
import { Hono } from "hono";
import type { AppEnv } from "../lib/session";
import { validate } from "../lib/validation";
import { requireAccess } from "../middleware/access";
import { listInterestCheckins } from "../services/interest-checkins";

// GET /interest-checkins (exec, TDD 3.2).
export const interestCheckinRoutes = new Hono<AppEnv>().get(
  "/",
  requireAccess("exec"),
  validate("query", interestCheckinListQuerySchema),
  async (c) => {
    const list = await listInterestCheckins(c.req.valid("query"));
    return c.json(interestCheckinListSchema.parse(list), 200);
  }
);
