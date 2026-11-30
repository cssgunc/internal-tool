import { z } from "zod";
import { FORM_KEYS } from "./enums";
import { pageQuerySchema } from "./lists";

const timestamp = z.iso.datetime({ offset: true });

// GET /forms (exec): a semester's forms, with counts for the Recruiting overview.
export const formSummarySchema = z.object({
  id: z.uuid(),
  key: z.enum(FORM_KEYS),
  title: z.string(),
  isPublic: z.boolean(),
  requiresLogin: z.boolean(),
  opensAt: timestamp.nullable(),
  closesAt: timestamp.nullable(),
  isOpen: z.boolean(),
  submissionCount: z.number().int().nonnegative(),
  // Submissions no exec has scored yet (TDD 2.3 Recruiting Overview).
  unscoredCount: z.number().int().nonnegative(),
});
export type FormSummary = z.infer<typeof formSummarySchema>;

export const formListSchema = z.object({
  items: z.array(formSummarySchema),
  total: z.number().int().nonnegative(),
});
export type FormList = z.infer<typeof formListSchema>;

export const formListQuerySchema = z.object({ semester: z.uuid().optional() });

// PATCH /forms/:id (superuser): open, close or reschedule. null clears a date.
export const updateFormScheduleSchema = z
  .strictObject({
    opensAt: timestamp.nullable().optional(),
    closesAt: timestamp.nullable().optional(),
  })
  .refine((body) => body.opensAt !== undefined || body.closesAt !== undefined, {
    message: "Send opensAt, closesAt, or both.",
  });
export type UpdateFormSchedule = z.infer<typeof updateFormScheduleSchema>;

// Where the semester is in the recruiting timeline (TDD 2.3 Recruiting Timeline).
export const RECRUITING_STAGES = [
  "not_started",
  "applications_open",
  "exec_round",
  "project_round",
  "done",
] as const;
export type RecruitingStage = (typeof RECRUITING_STAGES)[number];

export function recruitingStage(
  semester: { execRoundDoneAt: string | null; recruitingDoneAt: string | null },
  forms: readonly { key: string; opensAt: string | null; isOpen: boolean }[]
): RecruitingStage {
  if (semester.recruitingDoneAt) return "done";
  if (semester.execRoundDoneAt) return "project_round";
  const applications = forms.filter((form) => form.key === "new_member" || form.key === "exec");
  if (applications.some((form) => form.isOpen)) return "applications_open";
  if (applications.some((form) => form.opensAt)) return "exec_round";
  return "not_started";
}

export const RECRUITING_STAGE_COPY: Record<RecruitingStage, { label: string; next: string }> = {
  not_started: {
    label: "Not started",
    next: "A superuser opens the new-member and exec applications.",
  },
  applications_open: {
    label: "Applications open",
    next: "Review applications and interview exec candidates. Exec round done comes next.",
  },
  exec_round: {
    label: "Exec round",
    next: "Finish exec decisions and assign positions, then a superuser presses Exec round done.",
  },
  project_round: {
    label: "Project round",
    next: "PMs and Lead Engineers pick and confirm their teams. Recruiting done comes last.",
  },
  done: { label: "Recruiting done", next: "Results have gone out for this semester." },
};

// GET /interest-checkins (exec): the Interested list (TDD 3.2).
export const interestCheckinListQuerySchema = pageQuerySchema.extend({
  semester: z.uuid().optional(),
  interest: z.enum(["project", "education", "exec"]).optional(),
  attended: z.enum(["true", "false"]).optional(),
  includeCleared: z.enum(["true", "false"]).optional(),
});
export type InterestCheckinListQuery = z.infer<typeof interestCheckinListQuerySchema>;

export const interestCheckinSchema = z.object({
  id: z.uuid(),
  email: z.string(),
  firstName: z.string(),
  lastName: z.string(),
  interests: z.array(z.enum(["project", "education", "exec"])),
  attended: z.boolean(),
  submittedAt: timestamp,
  clearedAt: timestamp.nullable(),
});
export const interestCheckinListSchema = z.object({
  items: z.array(interestCheckinSchema),
  total: z.number().int().nonnegative(),
});
export type InterestCheckinList = z.infer<typeof interestCheckinListSchema>;
