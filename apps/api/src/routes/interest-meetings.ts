import {
  createInterestMeetingRequestSchema,
  createInterestMeetingResponseSchema,
  publicCheckinResponseSchema,
} from "@internal-tool/shared";
import { Hono } from "hono";
import type { AppEnv } from "../lib/session";
import { validate } from "../lib/validation";
import { auditActor, requireAccess } from "../middleware/access";
import type { InterestMeetingService } from "../services/interest-meetings";

export function createInterestMeetingRoutes(service: InterestMeetingService) {
  // Exec only (TDD 3.2); the creator is created_by and the audit actor.
  return new Hono<AppEnv>().post(
    "/",
    requireAccess("exec"),
    validate("json", createInterestMeetingRequestSchema),
    async (c) => {
      const meeting = await service.createMeeting(c.req.valid("json"), auditActor(c));
      return c.json(createInterestMeetingResponseSchema.parse(meeting), 201);
    }
  );
}

export function createPublicCheckinRoutes(service: InterestMeetingService) {
  return new Hono().get("/:token", async (c) => {
    const meeting = await service.getPublicMeeting(c.req.param("token"));
    return c.json(publicCheckinResponseSchema.parse(meeting), 200);
  });
}
