import type { AccessPosition, AccessRole } from "@internal-tool/shared";
import type { Context, MiddlewareHandler } from "hono";
import { ApiError } from "../lib/errors";
import { deriveAccessRole } from "../services/access";
import type { AuditActor } from "../services/audit";

export type AccessMember = {
  id: string;
  isSuperuser: boolean;
  // Name snapshot for audit entries. Optional so tests can build a member inline.
  label?: string;
  positions: readonly AccessPosition[];
};

export type AccessEnv = {
  Variables: {
    member?: AccessMember;
  };
};

type AccessContext = Context<AccessEnv>;
// Any route context whose env includes the member (AppEnv or AccessEnv).
type MemberContext = { var: { member?: AccessMember } };

const ACCESS_LEVEL: Record<AccessRole, number> = {
  project_member: 1,
  exec: 2,
  superuser: 3,
};

// Whether the member's access role is at least `minimumRole`.
export function hasAccess(member: AccessMember | undefined, minimumRole: AccessRole): boolean {
  if (!member) return false;
  const role = deriveAccessRole(member);
  return role !== null && ACCESS_LEVEL[role] >= ACCESS_LEVEL[minimumRole];
}

// The signed-in member as an audit actor (TDD 2.5). Only call it behind requireAccess.
export function auditActor(c: MemberContext): AuditActor {
  const member = c.var.member;
  if (!member) throw new ApiError(401, "UNAUTHORIZED", "Sign in to continue.");
  return { memberId: member.id, label: member.label ?? "Member" };
}

// The signed-in member. Only call it behind requireAccess.
export function currentMember(c: MemberContext): AccessMember {
  const member = c.var.member;
  if (!member) throw new ApiError(401, "UNAUTHORIZED", "Sign in to continue.");
  return member;
}

// TDD 3.2's `member` level: any signed-in, active member, whatever their positions.
export const requireSignedIn: MiddlewareHandler<AccessEnv> = async (c, next) => {
  if (!c.get("member")) throw new ApiError(401, "UNAUTHORIZED", "Sign in to continue.");
  await next();
};

export function requireAccess(minimumRole: AccessRole): MiddlewareHandler<AccessEnv> {
  return async (c, next) => {
    const member = c.get("member");
    if (!member) {
      throw new ApiError(401, "UNAUTHORIZED", "Sign in to continue.");
    }

    const role = deriveAccessRole(member);
    if (!role || ACCESS_LEVEL[role] < ACCESS_LEVEL[minimumRole]) {
      throw new ApiError(403, "FORBIDDEN", "You do not have access to this resource.");
    }

    await next();
  };
}

export function requireSelfOrExec(
  getTargetMemberId: (c: AccessContext) => string | undefined = (c) => c.req.param("id")
): MiddlewareHandler<AccessEnv> {
  return async (c, next) => {
    const member = c.get("member");
    if (!member) {
      throw new ApiError(401, "UNAUTHORIZED", "Sign in to continue.");
    }

    const role = deriveAccessRole(member);
    if (member.id !== getTargetMemberId(c) && (!role || ACCESS_LEVEL[role] < ACCESS_LEVEL.exec)) {
      throw new ApiError(403, "FORBIDDEN", "You do not have access to this resource.");
    }

    await next();
  };
}
