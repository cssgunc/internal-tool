import { and, count, desc, eq, isNull, sql } from "drizzle-orm";
import type { InterestCheckinList, InterestCheckinListQuery } from "@internal-tool/shared";
import type { db } from "../db";
import { interestCheckins } from "../db/schema";
import { resolveSemesterId } from "./forms";

// GET /interest-checkins (exec): the Interested list (TDD 2.3, 3.2). Cleared people are
// hidden unless includeCleared=true.
export async function listInterestCheckins(
  query: InterestCheckinListQuery,
  database?: Pick<typeof db, "select">
): Promise<InterestCheckinList> {
  const conn = database ?? (await import("../db")).db;
  const semesterId = await resolveSemesterId(query.semester, conn);
  const where = and(
    eq(interestCheckins.semesterId, semesterId),
    query.includeCleared === "true" ? undefined : isNull(interestCheckins.clearedAt),
    query.attended ? eq(interestCheckins.attended, query.attended === "true") : undefined,
    query.interest ? sql`${query.interest} = ANY(${interestCheckins.interests})` : undefined
  );
  const rows = await conn
    .select({
      id: interestCheckins.id,
      email: interestCheckins.email,
      firstName: interestCheckins.firstName,
      lastName: interestCheckins.lastName,
      interests: interestCheckins.interests,
      attended: interestCheckins.attended,
      submittedAt: interestCheckins.submittedAt,
      clearedAt: interestCheckins.clearedAt,
    })
    .from(interestCheckins)
    .where(where)
    .orderBy(desc(interestCheckins.submittedAt), interestCheckins.id)
    .limit(query.pageSize)
    .offset((query.page - 1) * query.pageSize);
  const [totals] = await conn.select({ total: count() }).from(interestCheckins).where(where);
  return {
    items: rows.map((row) => ({
      ...row,
      submittedAt: row.submittedAt.toISOString(),
      clearedAt: row.clearedAt?.toISOString() ?? null,
    })),
    total: totals?.total ?? 0,
  };
}
