import {
  execRoundDoneResponseSchema,
  recruitingPreviewQuerySchema,
  recruitingPreviewSchema,
} from "@internal-tool/shared";
import { Hono } from "hono";
import { z } from "zod";
import { ApiError } from "../lib/errors";
import type { AppEnv } from "../lib/session";
import { validate } from "../lib/validation";
import { auditActor, requireAccess } from "../middleware/access";
import { execRoundDone, previewExecRound } from "../services/exec-round";

function semesterId(value: string): string {
  if (!z.uuid().safeParse(value).success) {
    throw new ApiError(400, "VALIDATION", "Invalid semester ID.", { id: "Must be a valid UUID." });
  }
  return value;
}

// The recruiting buttons (TDD 3.2 Positions & Semesters). Superuser only.
export const recruitingRoutes = new Hono<AppEnv>()
  .get(
    "/:id/recruiting/preview",
    requireAccess("superuser"),
    validate("query", recruitingPreviewQuerySchema),
    async (c) => {
      const id = semesterId(c.req.param("id"));
      const { step } = c.req.valid("query");
      if (step !== "exec") {
        throw new ApiError(400, "VALIDATION", "Only step=exec is supported so far.", {
          step: "Use exec.",
        });
      }
      return c.json(recruitingPreviewSchema.parse(await previewExecRound(id)), 200);
    }
  )
  .post("/:id/recruiting/exec-done", requireAccess("superuser"), async (c) => {
    const result = await execRoundDone(semesterId(c.req.param("id")), auditActor(c));
    return c.json(execRoundDoneResponseSchema.parse(result), 200);
  });
