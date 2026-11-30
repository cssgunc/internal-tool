import { z } from "zod";
import { APPLICATION_TRACKS, FORM_KEYS, ROLE_PREFERENCES } from "./enums";
import type { ApplicationTrack, RolePreference } from "./enums";
import { formDefinitionSchema } from "./forms/definition";
import type { FormDefinition } from "./forms/definition";
import { filterVisibleAnswers } from "./forms/validator";
import { honeypot } from "./forms/honeypot";

export const formKeySchema = z.enum(FORM_KEYS);

// The public forms (TDD 3 Public Forms). The returning-member form is behind login.
export const PUBLIC_FORM_KEYS = ["new_member", "exec"] as const;
export type PublicFormKey = (typeof PUBLIC_FORM_KEYS)[number];
export const publicFormKeySchema = z.enum(PUBLIC_FORM_KEYS);

// A form is open from opens_at until closes_at. No opens_at means it hasn't been opened;
// no closes_at means it stays open until a superuser closes it (TDD 2.3 Shared Form Behavior).
export function isFormOpen(
  form: { opensAt: Date | string | null; closesAt: Date | string | null },
  now: Date = new Date()
): boolean {
  if (!form.opensAt) return false;
  if (new Date(form.opensAt).getTime() > now.getTime()) return false;
  return !form.closesAt || now.getTime() < new Date(form.closesAt).getTime();
}

// GET /public/forms/:key
export const publicFormResponseSchema = z.object({
  key: publicFormKeySchema,
  title: z.string(),
  definition: formDefinitionSchema,
  closesAt: z.iso.datetime({ offset: true }).nullable(),
});
export type PublicFormResponse = z.infer<typeof publicFormResponseSchema>;

// POST /public/forms/:key/submissions. Answers are checked against the form's
// definition on the server; the body only bounds their size.
export const submitApplicationRequestSchema = z.object({
  answers: z.record(z.string().max(100), z.unknown()),
  turnstileToken: z.string().max(2048).optional(),
  website: honeypot,
});
export type SubmitApplicationRequest = z.infer<typeof submitApplicationRequestSchema>;

export const submitApplicationResponseSchema = z.object({
  id: z.string(),
  overwrote: z.boolean(),
});
export type SubmitApplicationResponse = z.infer<typeof submitApplicationResponseSchema>;

export type PromotedAnswers = {
  email: string;
  firstName: string;
  lastName: string;
  track: ApplicationTrack | null;
  rolePreference: RolePreference | null;
  gradYear: number | null;
};

// The visible answers, plus the promoted fields copied into their own columns
// (TDD 3.1 submissions). Call only after validateAnswers passes.
export function prepareAnswers(
  definition: FormDefinition,
  answers: Record<string, unknown>
): { answers: Record<string, unknown>; promoted: PromotedAnswers } {
  const visible = filterVisibleAnswers(definition, answers);
  const byPromote: Record<string, unknown> = {};
  for (const section of definition.sections) {
    for (const field of section.fields) {
      if (field.promote && field.id in visible) byPromote[field.promote] = visible[field.id];
    }
  }
  const text = (value: unknown) => (typeof value === "string" ? value.trim() : "");
  const email = text(byPromote.email).toLowerCase();
  if (typeof byPromote.email === "string") visible[findFieldId(definition, "email")!] = email;

  const track = byPromote.track;
  const role = byPromote.role_preference;
  return {
    answers: visible,
    promoted: {
      email,
      firstName: text(byPromote.first_name),
      lastName: text(byPromote.last_name),
      track: APPLICATION_TRACKS.includes(track as ApplicationTrack)
        ? (track as ApplicationTrack)
        : null,
      // Only Project and Both applicants answer the preferred-role question.
      rolePreference: ROLE_PREFERENCES.includes(role as RolePreference)
        ? (role as RolePreference)
        : null,
      gradYear: typeof byPromote.grad_year === "number" ? byPromote.grad_year : null,
    },
  };
}

function findFieldId(definition: FormDefinition, promote: string): string | undefined {
  for (const section of definition.sections) {
    for (const field of section.fields) if (field.promote === promote) return field.id;
  }
  return undefined;
}
