import {
  assignmentRequestSchema,
  assignmentResponseSchema,
  createPickSchema,
  myReviewSchema,
  submissionDetailSchema,
  submissionListQuerySchema,
  submissionListSchema,
  updateSubmissionSchema,
  updateSubmissionStatusSchema,
} from "@internal-tool/shared";
import type { SubmissionListItem } from "@internal-tool/shared";
import { Hono } from "hono";
import { z } from "zod";
import { csvResponse, toCsv } from "../lib/csv";
import type { CsvColumn } from "../lib/csv";
import { ApiError } from "../lib/errors";
import type { AppEnv } from "../lib/session";
import { validate } from "../lib/validation";
import { auditActor, currentMember, requireAccess } from "../middleware/access";
import {
  editSubmission,
  exportSubmissions,
  getSubmission,
  listSubmissions,
  saveMyReview,
  setExecStatus,
} from "../services/submissions";
import { setAssignment, setPick } from "../services/project-round";

function submissionId(value: string): string {
  if (!z.uuid().safeParse(value).success) {
    throw new ApiError(400, "VALIDATION", "Invalid application id.", { id: "Expected a UUID." });
  }
  return value;
}

const CSV_COLUMNS: CsvColumn<SubmissionListItem>[] = [
  { key: "firstName", header: "First name" },
  { key: "lastName", header: "Last name" },
  { key: "email", header: "Email" },
  { key: "formKey", header: "Form" },
  { key: "track", header: "Track" },
  { key: "rolePreference", header: "Preferred role" },
  { key: "status", header: "Status" },
  { key: "attended", header: "Attended interest meeting" },
  { key: "averageScore", header: "Average score" },
  { key: "reviewCount", header: "Scores" },
  { key: "submittedAt", header: "Submitted" },
];

// Applications (TDD 3.2 Forms & Submissions). Exec only, so applicants never see
// scores or notes (TDD 2.3).
export const submissionRoutes = new Hono<AppEnv>()
  .use(requireAccess("exec"))
  .get("/", validate("query", submissionListQuerySchema), async (c) => {
    const list = await listSubmissions(c.req.valid("query"), currentMember(c).id);
    return c.json(submissionListSchema.parse(list), 200);
  })
  .get("/export.csv", validate("query", submissionListQuerySchema), async (c) => {
    const rows = await exportSubmissions(c.req.valid("query"), currentMember(c).id);
    return csvResponse(c, "applications.csv", toCsv(rows, CSV_COLUMNS));
  })
  .get("/:id", async (c) => {
    const detail = await getSubmission(submissionId(c.req.param("id")), currentMember(c).id);
    return c.json(submissionDetailSchema.parse(detail), 200);
  })
  .patch("/:id", validate("json", updateSubmissionSchema), async (c) => {
    const detail = await editSubmission(
      submissionId(c.req.param("id")),
      c.req.valid("json").answers,
      auditActor(c)
    );
    return c.json(submissionDetailSchema.parse(detail), 200);
  })
  .put("/:id/status", validate("json", updateSubmissionStatusSchema), async (c) => {
    const detail = await setExecStatus(
      submissionId(c.req.param("id")),
      c.req.valid("json").status,
      auditActor(c)
    );
    return c.json(submissionDetailSchema.parse(detail), 200);
  })
  .put("/:id/my-review", validate("json", myReviewSchema), async (c) => {
    const detail = await saveMyReview(
      submissionId(c.req.param("id")),
      c.req.valid("json"),
      currentMember(c).id
    );
    return c.json(submissionDetailSchema.parse(detail), 200);
  })
  // Project round (TDD 3.2 Education & Project Rounds).
  .post("/:id/picks", validate("json", createPickSchema), async (c) => {
    await setPick(
      submissionId(c.req.param("id")),
      c.req.valid("json").projectId,
      true,
      auditActor(c)
    );
    return c.json({ picked: true }, 201);
  })
  .delete("/:id/picks/:projectId", async (c) => {
    const projectId = c.req.param("projectId");
    if (!z.uuid().safeParse(projectId).success) {
      throw new ApiError(400, "VALIDATION", "Invalid project id.", {
        projectId: "Expected a UUID.",
      });
    }
    await setPick(submissionId(c.req.param("id")), projectId, false, auditActor(c));
    return c.json({ picked: false }, 200);
  })
  .put("/:id/assignment", validate("json", assignmentRequestSchema), async (c) => {
    const result = await setAssignment(
      submissionId(c.req.param("id")),
      c.req.valid("json"),
      auditActor(c)
    );
    return c.json(assignmentResponseSchema.parse(result), 200);
  });
