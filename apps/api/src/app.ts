import { Hono } from "hono";
import type { MiddlewareHandler } from "hono";
import type { ApplyGlobalResponse } from "hono/client";
import type { ErrorResponse } from "@internal-tool/shared";
import { handleError, handleNotFound } from "./lib/errors";
import type { ApiErrorStatus } from "./lib/errors";
import { sessionMiddleware } from "./lib/session";
import type { AppEnv } from "./lib/session";
import { auditLogRoutes } from "./routes/audit-log";
import { authRoutes } from "./routes/auth";
import { health } from "./routes/health";
import { emailTemplateRoutes } from "./routes/email-templates";
import { me } from "./routes/me";
import { members } from "./routes/members";
import { semesters } from "./routes/semesters";
import { createInterestMeetingRoutes, createPublicCheckinRoutes } from "./routes/interest-meetings";
import { createInterestMeetingService } from "./services/interest-meetings";
import type { InterestMeetingService } from "./services/interest-meetings";
import { createPublicInterestRoutes } from "./routes/public-interest";
import { createPublicFormRoutes } from "./routes/public-forms";
import { formRoutes } from "./routes/forms";
import { submissionRoutes } from "./routes/submissions";
import { recruitingRoutes } from "./routes/recruiting";
import { educationRoutes } from "./routes/education";
import { projectPoolRoutes } from "./routes/project-pool";
import { positionRoutes } from "./routes/positions";
import { interestCheckinRoutes } from "./routes/interest-checkins";
import { createInterestService } from "./services/interest";
import type { InterestService } from "./services/interest";
import { createProjectsService } from "./services/projects";
import type { ProjectsService } from "./services/projects";
import { createProjectRoutes } from "./routes/projects";
import { createMemberPositionRoutes } from "./routes/member-positions";
import { loadMember } from "./middleware/load-member";

// All API routes live under /api/v1 (TDD 3.2). Better Auth mounts its own routes
// under /api/auth. Every /api/v1 route gets the signed-in user (or null) from
// sessionMiddleware and their active member record (or undefined) from loadMember;
// each route then declares its minimum access with requireAccess / requireSignedIn.
// Add each new resource as its own file in src/routes and chain it here.
// Tests create an isolated instance so test routes exercise the real error setup.
export function createApp({
  meetingService = createInterestMeetingService(),
  interestService = createInterestService(),
  projectsService = createProjectsService(),
  memberLoader = loadMember,
  interestLimiter,
  applicationLimiter,
}: {
  meetingService?: InterestMeetingService;
  interestService?: InterestService;
  projectsService?: ProjectsService;
  // Tests swap in fixedMember(...) to make requests as a given member.
  memberLoader?: MiddlewareHandler;
  interestLimiter?: MiddlewareHandler;
  applicationLimiter?: MiddlewareHandler;
} = {}) {
  return new Hono<AppEnv>()
    .onError(handleError)
    .notFound(handleNotFound)
    .route("/api/auth", authRoutes)
    .basePath("/api/v1")
    .use(sessionMiddleware)
    .use(memberLoader)
    .route("/health", health)
    .route("/semesters", semesters)
    .route("/semesters", recruitingRoutes)
    .route("/semesters", educationRoutes)
    .route("/semesters", projectPoolRoutes)
    .route("/me", me)
    .route("/members", members)
    .route("/projects", createProjectRoutes(projectsService))
    .route("/", createMemberPositionRoutes(projectsService))
    .route("/interest-meetings", createInterestMeetingRoutes(meetingService))
    .route("/public/checkin", createPublicCheckinRoutes(meetingService))
    .route("/public/interest", createPublicInterestRoutes(interestService, interestLimiter))
    .route("/public/forms", createPublicFormRoutes(applicationLimiter))
    .route("/positions", positionRoutes)
    .route("/forms", formRoutes)
    .route("/submissions", submissionRoutes)
    .route("/interest-checkins", interestCheckinRoutes)
    .route("/audit-log", auditLogRoutes)
    .route("/email-templates", emailTemplateRoutes);
}

export const app = createApp();

// Imported by apps/web for Hono's typed client (see apps/web/src/lib/api.ts).
// Hono does not infer onError responses automatically. Include the shared envelope
// for each supported error status while preserving each route's successful response.
export type AppType = ApplyGlobalResponse<
  typeof app,
  { [Status in ApiErrorStatus]: { json: ErrorResponse } }
>;
