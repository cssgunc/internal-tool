import {
  formListQuerySchema,
  formListSchema,
  formSummarySchema,
  updateFormScheduleSchema,
} from "@internal-tool/shared";
import { Hono } from "hono";
import { z } from "zod";
import { ApiError } from "../lib/errors";
import type { AppEnv } from "../lib/session";
import { validate } from "../lib/validation";
import { auditActor, requireAccess } from "../middleware/access";
import { listForms, updateFormSchedule } from "../services/forms";

function formId(value: string): string {
  if (!z.uuid().safeParse(value).success) {
    throw new ApiError(400, "VALIDATION", "Invalid form id.", { id: "Expected a UUID." });
  }
  return value;
}

// TDD 3.2 Forms & Submissions: exec read, superuser schedule.
export const formRoutes = new Hono<AppEnv>()
  .get("/", requireAccess("exec"), validate("query", formListQuerySchema), async (c) => {
    return c.json(formListSchema.parse(await listForms(c.req.valid("query").semester)), 200);
  })
  .patch(
    "/:id",
    requireAccess("superuser"),
    validate("json", updateFormScheduleSchema),
    async (c) => {
      const form = await updateFormSchedule(
        formId(c.req.param("id")),
        c.req.valid("json"),
        auditActor(c)
      );
      return c.json(formSummarySchema.parse(form), 200);
    }
  );
