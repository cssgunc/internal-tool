import { z } from "zod";
import {
  APPLICATION_TRACKS,
  ASSIGNMENT_STATUSES,
  FORM_KEYS,
  ROLE_PREFERENCES,
  SUBMISSION_STATUSES,
} from "./enums";
import { formDefinitionSchema } from "./forms/definition";
import { pageQuerySchema } from "./lists";

const timestamp = z.iso.datetime({ offset: true });

// The Applications page tabs (TDD 2.3 Reviewing Applications). Project: Project and Both
// new-member applicants plus returners. Education: Education and Both applicants.
export const APPLICATION_TABS = ["exec", "project", "education"] as const;
export type ApplicationTab = (typeof APPLICATION_TABS)[number];

export const SUBMISSION_SORTS = ["submitted", "name", "score"] as const;

// GET /submissions and /submissions/export.csv (exec).
export const submissionListQuerySchema = pageQuerySchema.extend({
  semester: z.uuid().optional(),
  tab: z.enum(APPLICATION_TABS).optional(),
  form: z.enum(FORM_KEYS).optional(),
  status: z.enum(SUBMISSION_STATUSES).optional(),
  track: z.enum(APPLICATION_TRACKS).optional(),
  rolePreference: z.enum(ROLE_PREFERENCES).optional(),
  attended: z.enum(["true", "false"]).optional(),
  search: z.string().trim().min(1).max(100).optional(),
  sort: z.enum(SUBMISSION_SORTS).default("submitted"),
});
export type SubmissionListQuery = z.infer<typeof submissionListQuerySchema>;

export const submissionListItemSchema = z.object({
  id: z.uuid(),
  formKey: z.enum(FORM_KEYS),
  email: z.string(),
  firstName: z.string(),
  lastName: z.string(),
  track: z.enum(APPLICATION_TRACKS).nullable(),
  rolePreference: z.enum(ROLE_PREFERENCES).nullable(),
  status: z.enum(SUBMISSION_STATUSES),
  // Set automatically from an attended interest check-in this semester (TDD 2.3).
  attended: z.boolean(),
  averageScore: z.number().nullable(),
  reviewCount: z.number().int().nonnegative(),
  myScore: z.number().int().nullable(),
  assignmentStatus: z.enum(ASSIGNMENT_STATUSES).nullable(),
  submittedAt: timestamp,
});
export type SubmissionListItem = z.infer<typeof submissionListItemSchema>;

export const submissionListSchema = z.object({
  items: z.array(submissionListItemSchema),
  total: z.number().int().nonnegative(),
});
export type SubmissionList = z.infer<typeof submissionListSchema>;

export const submissionReviewSchema = z.object({
  reviewerId: z.uuid(),
  reviewerName: z.string(),
  score: z.number().int().min(1).max(5).nullable(),
  note: z.string().nullable(),
  updatedAt: timestamp,
});
export type SubmissionReview = z.infer<typeof submissionReviewSchema>;

// GET /submissions/:id (exec).
export const submissionDetailSchema = submissionListItemSchema.extend({
  semesterId: z.uuid(),
  formTitle: z.string(),
  definition: formDefinitionSchema,
  answers: z.record(z.string(), z.unknown()),
  gradYear: z.number().int().nullable(),
  memberId: z.uuid().nullable(),
  // From before the current semester (TDD 2.3).
  isOutdated: z.boolean(),
  // Returning members' original application; the returning form isn't built yet.
  originalApplicationId: z.uuid().nullable(),
  // Exec applications can't change status after Exec round done.
  decisionsLocked: z.boolean(),
  reviews: z.array(submissionReviewSchema),
});
export type SubmissionDetail = z.infer<typeof submissionDetailSchema>;

// PATCH /submissions/:id (exec, 📝): correct answers. Checked against the definition.
export const updateSubmissionSchema = z.strictObject({
  answers: z.record(z.string().max(100), z.unknown()),
});

// PUT /submissions/:id/status (exec, 📝): exec applications only.
export const updateSubmissionStatusSchema = z.strictObject({
  status: z.enum(["interviewed", "selected", "not_selected"]),
});

// PUT /submissions/:id/my-review (exec): the caller's own score and note.
export const myReviewSchema = z
  .strictObject({
    score: z.number().int().min(1).max(5).nullable().optional(),
    note: z.string().trim().max(5000).nullable().optional(),
  })
  .refine((body) => body.score !== undefined || body.note !== undefined, {
    message: "Send a score, a note, or both.",
  });
export type MyReview = z.infer<typeof myReviewSchema>;
