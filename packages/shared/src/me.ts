import { z } from "zod";
import { ACCESS_ROLES, POSITION_CATEGORIES } from "./enums";

export const mePositionSchema = z.object({
  name: z.string(),
  category: z.enum(POSITION_CATEGORIES),
  grantsExec: z.boolean(),
  projectId: z.uuid().nullable(),
});

// GET /api/v1/me (TDD 3.2): the signed-in user, their member record, derived access
// role, and the positions they hold this semester. member is null for a login with no
// active member record (it then has no access).
export const meResponseSchema = z.object({
  id: z.string(), // Better Auth's user id (text, not a uuid)
  email: z.email(),
  name: z.string(),
  member: z
    .object({
      id: z.uuid(),
      label: z.string(),
      isSuperuser: z.boolean(),
    })
    .nullable(),
  accessRole: z.enum(ACCESS_ROLES).nullable(),
  positions: z.array(mePositionSchema),
});

export type MeResponse = z.infer<typeof meResponseSchema>;
export type MePosition = z.infer<typeof mePositionSchema>;
