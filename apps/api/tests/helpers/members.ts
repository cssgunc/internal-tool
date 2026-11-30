import type { MiddlewareHandler } from "hono";
import { createApp } from "../../src/app";
import type { AccessMember } from "../../src/middleware/access";
import { fixedMember } from "../../src/middleware/load-member";

// Fake signed-in members for route tests. Real sessions are covered by the
// *-authorization tests; these skip Better Auth and set the member directly.
export const EXEC_MEMBER: AccessMember = {
  id: "00000000-0000-4000-8000-0000000000e1",
  isSuperuser: false,
  label: "Test Exec",
  positions: [{ name: "VP of Strategy", category: "exec", grantsExec: true, projectId: null }],
};

export const SECOND_EXEC_MEMBER: AccessMember = {
  id: "00000000-0000-4000-8000-0000000000e2",
  isSuperuser: false,
  label: "Second Exec",
  positions: [{ name: "Treasurer", category: "exec", grantsExec: true, projectId: null }],
};

export const SUPERUSER_MEMBER: AccessMember = {
  id: "00000000-0000-4000-8000-0000000000a1",
  isSuperuser: true,
  label: "Test Superuser",
  positions: [],
};

export const PROJECT_MEMBER: AccessMember = {
  id: "00000000-0000-4000-8000-0000000000b1",
  isSuperuser: false,
  label: "Test Developer",
  positions: [{ name: "Developer", category: "project", grantsExec: false, projectId: null }],
};

export function asMember(member: AccessMember | undefined): MiddlewareHandler {
  return fixedMember(member) as MiddlewareHandler;
}

type AppOptions = NonNullable<Parameters<typeof createApp>[0]>;

// The real app, with every request made as `member` (exec by default; null = signed out).
export function appAs(
  member: AccessMember | null = EXEC_MEMBER,
  options: Omit<AppOptions, "memberLoader"> = {}
) {
  return createApp({ ...options, memberLoader: asMember(member ?? undefined) });
}

// Member rows for the fake exec and superuser, for database tests whose writes reference
// the actor (e.g. email_templates.updated_by). Idempotent; the rows are fake data.
export async function ensureTestMembers(): Promise<void> {
  const { db } = await import("../../src/db");
  const { members } = await import("../../src/db/schema");
  await db
    .insert(members)
    .values([
      {
        id: EXEC_MEMBER.id,
        firstName: "Test",
        lastName: "Exec",
        email: "fixture-exec@example.com",
      },
      {
        id: SECOND_EXEC_MEMBER.id,
        firstName: "Second",
        lastName: "Exec",
        email: "fixture-exec-2@example.com",
      },
      {
        id: SUPERUSER_MEMBER.id,
        firstName: "Test",
        lastName: "Superuser",
        email: "fixture-superuser@example.com",
        isSuperuser: true,
      },
    ])
    .onConflictDoNothing();
}
