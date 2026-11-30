import { positionListQuerySchema, positionListSchema } from "@internal-tool/shared";
import { asc, eq } from "drizzle-orm";
import { Hono } from "hono";
import { positions } from "../db/schema";
import type { AppEnv } from "../lib/session";
import { validate } from "../lib/validation";
import { requireAccess } from "../middleware/access";

// GET /positions (exec, TDD 3.2): the superuser-managed positions list.
export const positionRoutes = new Hono<AppEnv>().get(
  "/",
  requireAccess("exec"),
  validate("query", positionListQuerySchema),
  async (c) => {
    const { db } = await import("../db");
    const items = await db
      .select({
        id: positions.id,
        name: positions.name,
        category: positions.category,
        grantsExec: positions.grantsExec,
        seatLimit: positions.seatLimit,
        perProject: positions.perProject,
        requiresAccount: positions.requiresAccount,
        isArchived: positions.isArchived,
      })
      .from(positions)
      .where(
        c.req.valid("query").includeArchived === "true"
          ? undefined
          : eq(positions.isArchived, false)
      )
      .orderBy(asc(positions.category), asc(positions.name));
    return c.json(positionListSchema.parse({ items, total: items.length }), 200);
  }
);
