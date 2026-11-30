import { z } from "zod";
import { EMAIL_KINDS } from "./enums";

// GET /semesters/:id/recruiting/preview (superuser): every email the step would send and
// how many people get it, shown before confirming (TDD 2.3 Recruiting Emails).
export const RECRUITING_STEPS = ["exec", "all"] as const;
export type RecruitingStep = (typeof RECRUITING_STEPS)[number];

export const recruitingPreviewQuerySchema = z.object({ step: z.enum(RECRUITING_STEPS) });

export const recruitingPreviewSchema = z.object({
  step: z.enum(RECRUITING_STEPS),
  emails: z.array(
    z.object({ kind: z.enum(EMAIL_KINDS), label: z.string(), recipientCount: z.number().int() })
  ),
  // Problems that stop the step; the button stays disabled until they're fixed.
  blockers: z.array(z.string()),
  // Worth a look, but don't stop the step.
  warnings: z.array(z.string()),
  // What else the step does, in plain words.
  notes: z.array(z.string()).default([]),
  alreadyDone: z.boolean(),
});
export type RecruitingPreview = z.infer<typeof recruitingPreviewSchema>;

// POST /semesters/:id/recruiting/exec-done
export const execRoundDoneResponseSchema = z.object({
  execRejections: z.number().int(),
  invited: z.number().int(),
  // Emails the provider rejected; the round is still done.
  failed: z.number().int(),
});
export type ExecRoundDoneResponse = z.infer<typeof execRoundDoneResponseSchema>;

// POST /semesters/:id/education/accept-all
export const acceptAllResponseSchema = z.object({ accepted: z.number().int() });
export type AcceptAllResponse = z.infer<typeof acceptAllResponseSchema>;

// GET /semesters/:id/recruiting/sends (superuser): the recruiting emails already sent,
// with how many the provider rejected.
export const emailSendListSchema = z.object({
  items: z.array(
    z.object({
      id: z.uuid(),
      kind: z.enum(EMAIL_KINDS),
      recipientCount: z.number().int(),
      failedCount: z.number().int(),
      sentAt: z.iso.datetime({ offset: true }),
    })
  ),
  total: z.number().int(),
});
export type EmailSendList = z.infer<typeof emailSendListSchema>;

// POST /semesters/:id/recruiting/resend (superuser): retries the failed emails.
export const resendFailedResponseSchema = z.object({
  retried: z.number().int(),
  stillFailed: z.number().int(),
});
export type ResendFailedResponse = z.infer<typeof resendFailedResponseSchema>;
// POST /semesters/:id/recruiting/done: TDD 3.2's example, plus how many emails the
// provider rejected (they can be resent with POST .../recruiting/resend).
export const recruitingDoneResponseSchema = z.object({
  invited: z.number().int(),
  returnerCongrats: z.number().int(),
  educationCongrats: z.number().int(),
  rejected: z.number().int(),
  failed: z.number().int(),
});
export type RecruitingDoneResponse = z.infer<typeof recruitingDoneResponseSchema>;
