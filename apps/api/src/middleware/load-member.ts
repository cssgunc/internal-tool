import { and, eq } from "drizzle-orm";
import type { MiddlewareHandler } from "hono";
import { createMiddleware } from "hono/factory";
import { memberPositions, members, positions, semesters } from "../db/schema";
import type { AppEnv } from "../lib/session";
import type { AccessEnv, AccessMember } from "./access";

// Loads the active member for the signed-in user, with the positions they hold in the
// current semester, since access is derived from those (TDD 2.1, TDD 3 Authorization).
// Alumni and users without member records receive no member access.
export const loadMember = createMiddleware<AppEnv & AccessEnv>(async (c, next) => {
  c.set("member", undefined);

  const user = c.get("user");
  if (user) {
    const member = await findAccessMember(user.id);
    if (member) c.set("member", member);
  }

  await next();
});

export async function findAccessMember(userId: string): Promise<AccessMember | undefined> {
  const { db } = await import("../db");

  const [member] = await db
    .select({
      id: members.id,
      isSuperuser: members.isSuperuser,
      firstName: members.firstName,
      lastName: members.lastName,
      displayName: members.displayName,
    })
    .from(members)
    .where(and(eq(members.userId, userId), eq(members.status, "active")))
    .limit(1);
  if (!member) return undefined;

  const held = await db
    .select({
      name: positions.name,
      category: positions.category,
      grantsExec: positions.grantsExec,
      projectId: memberPositions.projectId,
    })
    .from(memberPositions)
    .innerJoin(positions, eq(positions.id, memberPositions.positionId))
    .innerJoin(semesters, eq(semesters.id, memberPositions.semesterId))
    .where(and(eq(memberPositions.memberId, member.id), eq(semesters.isCurrent, true)));

  return {
    id: member.id,
    isSuperuser: member.isSuperuser,
    label: member.displayName ?? `${member.firstName} ${member.lastName}`,
    positions: held,
  };
}

// For tests: every request is made as this member (or signed out when undefined).
export function fixedMember(member: AccessMember | undefined): MiddlewareHandler<AccessEnv> {
  return async (c, next) => {
    c.set("member", member);
    await next();
  };
}
