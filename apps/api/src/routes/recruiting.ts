import {
  emailSendListSchema,
  execRoundDoneResponseSchema,
  resendFailedResponseSchema,
  recruitingDoneResponseSchema,
  recruitingPreviewQuerySchema,
  recruitingPreviewSchema,
} from "@internal-tool/shared";
import { Hono } from "hono";
import { z } from "zod";
import { ApiError } from "../lib/errors";
import type { AppEnv } from "../lib/session";
import { validate } from "../lib/validation";
import { auditActor, requireAccess } from "../middleware/access";
import { listEmailSends, resendFailedEmails } from "../services/email-retries";
import { execRoundDone, previewExecRound } from "../services/exec-round";
import { previewRecruitingDone, recruitingDone } from "../services/recruiting-done";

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
      const preview =
        step === "exec" ? await previewExecRound(id) : await previewRecruitingDone(id);
      return c.json(recruitingPreviewSchema.parse(preview), 200);
    }
  )
  .post("/:id/recruiting/exec-done", requireAccess("superuser"), async (c) => {
    const result = await execRoundDone(semesterId(c.req.param("id")), auditActor(c));
    return c.json(execRoundDoneResponseSchema.parse(result), 200);
  })
  .get("/:id/recruiting/sends", requireAccess("superuser"), async (c) => {
    const list = await listEmailSends(semesterId(c.req.param("id")));
    return c.json(emailSendListSchema.parse(list), 200);
  })
  .post("/:id/recruiting/resend", requireAccess("superuser"), async (c) => {
    const result = await resendFailedEmails(semesterId(c.req.param("id")), auditActor(c));
    return c.json(resendFailedResponseSchema.parse(result), 200);
  })
  .post("/:id/recruiting/done", requireAccess("superuser"), async (c) => {
    const result = await recruitingDone(semesterId(c.req.param("id")), auditActor(c));
    return c.json(recruitingDoneResponseSchema.parse(result), 200);
  });
