import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import { eq, inArray } from "drizzle-orm";
import { env } from "../src/env";

// loadMember derives access from the positions held in the current semester (TDD 2.1).
describe.skipIf(!env.DATABASE_URL)("findAccessMember", () => {
  const marker = crypto.randomUUID();
  const ids = {
    member: crypto.randomUUID(),
    current: crypto.randomUUID(),
    past: crypto.randomUUID(),
    execPosition: crypto.randomUUID(),
    devPosition: crypto.randomUUID(),
  };
  let userId = "";
  let previousCurrent: string | undefined;

  async function load() {
    const { db } = await import("../src/db");
    return { db, ...(await import("../src/db/schema")) };
  }

  beforeAll(async () => {
    const { db, members, positions, semesters, memberPositions, user } = await load();
    const [existing] = await db
      .select({ id: semesters.id })
      .from(semesters)
      .where(eq(semesters.isCurrent, true));
    previousCurrent = existing?.id;
    if (previousCurrent) {
      await db.update(semesters).set({ isCurrent: false }).where(eq(semesters.id, previousCurrent));
    }

    const [login] = await db
      .insert(user)
      .values({ id: `lm-${marker}`, name: "Load Member", email: `lm-${marker}@example.com` })
      .returning({ id: user.id });
    userId = login!.id;

    await db.insert(semesters).values([
      {
        id: ids.current,
        name: `LM current ${marker}`,
        term: "fall",
        year: 2990,
        startsOn: "2990-08-20",
        endsOn: "2990-12-10",
        isCurrent: true,
      },
      {
        id: ids.past,
        name: `LM past ${marker}`,
        term: "spring",
        year: 2990,
        startsOn: "2990-01-10",
        endsOn: "2990-05-01",
      },
    ]);
    await db.insert(positions).values([
      { id: ids.execPosition, name: `LM exec ${marker}`, category: "exec", grantsExec: true },
      { id: ids.devPosition, name: `LM dev ${marker}`, category: "education", grantsExec: false },
    ]);
    await db.insert(members).values({
      id: ids.member,
      userId,
      firstName: "Load",
      lastName: "Member",
      displayName: "LM",
      email: `lm-${marker}@example.com`,
    });
    // Exec last semester, not this one.
    await db.insert(memberPositions).values([
      { memberId: ids.member, positionId: ids.execPosition, semesterId: ids.past },
      { memberId: ids.member, positionId: ids.devPosition, semesterId: ids.current },
    ]);
  });

  afterAll(async () => {
    const { db, members, positions, semesters, user } = await load();
    await db.delete(members).where(eq(members.id, ids.member));
    await db.delete(positions).where(inArray(positions.id, [ids.execPosition, ids.devPosition]));
    await db.delete(semesters).where(inArray(semesters.id, [ids.current, ids.past]));
    await db.delete(user).where(eq(user.id, userId));
    if (previousCurrent) {
      await db.update(semesters).set({ isCurrent: true }).where(eq(semesters.id, previousCurrent));
    }
  });

  it("loads only current-semester positions, so a past exec isn't exec now", async () => {
    const { findAccessMember } = await import("../src/middleware/load-member");
    const { deriveAccessRole } = await import("../src/services/access");
    const member = await findAccessMember(userId);
    expect(member?.label).toBe("LM");
    expect(member?.positions.map((p) => p.name)).toEqual([`LM dev ${marker}`]);
    expect(deriveAccessRole(member!)).toBeNull();
  });

  it("grants exec once an exec-granting position is held this semester", async () => {
    const { db, memberPositions } = await load();
    await db
      .insert(memberPositions)
      .values({ memberId: ids.member, positionId: ids.execPosition, semesterId: ids.current });
    const { findAccessMember } = await import("../src/middleware/load-member");
    const { deriveAccessRole } = await import("../src/services/access");
    expect(deriveAccessRole((await findAccessMember(userId))!)).toBe("exec");
  });
});
