import { z } from "zod";
import {
  APPLICATION_TRACKS,
  ASSIGNMENT_STATUSES,
  DEV_SUBROLES,
  FORM_KEYS,
  ROLE_PREFERENCES,
  SUBMISSION_STATUSES,
} from "./enums";

// GET /semesters/:id/project-pool (exec, TDD 2.3 Project Round): Project and Both
// applicants plus returners, with every project's picks.
export const projectPoolSchema = z.object({
  projects: z.array(z.object({ id: z.uuid(), name: z.string() })),
  // Positions an applicant can be confirmed into (Developer, UI).
  positions: z.array(z.object({ id: z.uuid(), name: z.string() })),
  // Projects the viewer can pick for (they're its PM or Lead Engineer).
  myProjectIds: z.array(z.uuid()),
  items: z.array(
    z.object({
      id: z.uuid(),
      formKey: z.enum(FORM_KEYS),
      firstName: z.string(),
      lastName: z.string(),
      email: z.string(),
      track: z.enum(APPLICATION_TRACKS).nullable(),
      rolePreference: z.enum(ROLE_PREFERENCES).nullable(),
      status: z.enum(SUBMISSION_STATUSES),
      attended: z.boolean(),
      averageScore: z.number().nullable(),
      picks: z.array(
        z.object({ projectId: z.uuid(), pickedBy: z.uuid(), pickedByName: z.string() })
      ),
      // Picked by two or more projects.
      isContested: z.boolean(),
      assignment: z
        .object({
          projectId: z.uuid(),
          status: z.enum(ASSIGNMENT_STATUSES),
          positionId: z.uuid().nullable(),
          devSubrole: z.enum(DEV_SUBROLES).nullable(),
          interviewNotes: z.string().nullable(),
        })
        .nullable(),
    })
  ),
});
export type ProjectPool = z.infer<typeof projectPoolSchema>;
export type ProjectPoolItem = ProjectPool["items"][number];

// POST /submissions/:id/picks
export const createPickSchema = z.strictObject({ projectId: z.uuid() });

// PUT /submissions/:id/assignment
export const assignmentRequestSchema = z.strictObject({
  projectId: z.uuid(),
  status: z.enum(ASSIGNMENT_STATUSES),
  interviewNotes: z.string().trim().max(5000).nullable().optional(),
  positionId: z.uuid().optional(),
  devSubrole: z.enum(DEV_SUBROLES).optional(),
});
export type AssignmentRequest = z.infer<typeof assignmentRequestSchema>;

export const assignmentResponseSchema = z.object({
  assignment: z.object({ projectId: z.uuid(), status: z.enum(ASSIGNMENT_STATUSES) }),
});
