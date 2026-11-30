import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import { and, eq, inArray } from "drizzle-orm";
import type { EmailSendList } from "@internal-tool/shared";
import { env } from "../src/env";
import type { EmailMessage } from "../src/email/types";
import { EXEC_MEMBER, SUPERUSER_MEMBER, appAs, ensureTestMembers } from "./helpers/members";
import { useTestSemester } from "./helpers/semester";

// Failed recruiting emails are kept and can be resent (TDD 3.2).
describe.skipIf(!env.DATABASE_URL)("resending failed recruiting emails", () => {
  const semester = useTestSemester();
  const superuser = appAs(SUPERUSER_MEMBER);
  const marker = crypto.randomUUID().slice(0, 8);
  const email = (name: string) => `${name}-${marker}@example.com`;
  const actor = { memberId: SUPERUSER_MEMBER.id, label: "Test Superuser" };

  async function load() {
    const { db } = await import("../src/db");
    return { db, ...(await import("../src/db/schema")) };
  }
  const sends = async () =>
    (await (
      await superuser.request(`/api/v1/semesters/${semester.state.id}/recruiting/sends`)
    ).json()) as EmailSendList;

  beforeAll(async () => {
    await ensureTestMembers();
    const semesterId = await semester.setup();
    const { db, forms, submissions } = await load();
    const { seedEmailTemplates } = await import("../src/db/seed-email-templates");
    const { seedForms } = await import("../src/db/seed-forms");
    await seedEmailTemplates(db);
    await seedForms(db, semesterId);
    const [form] = await db
      .select({ id: forms.id })
      .from(forms)
      .where(and(eq(forms.semesterId, semesterId), eq(forms.key, "exec")));
    await db.insert(submissions).values(
      (
        [
          ["rejected", "not_selected"],
          ["chosen", "selected"],
        ] as const
      ).map(([name, status]) => ({
        formId: form!.id,
        semesterId,
        email: email(name),
        firstName: name,
        lastName: "Applicant",
        status,
        answers: {},
      }))
    );
  });

  afterAll(async () => {
    await semester.cleanup();
    const { db, members, user } = await load();
    await db.delete(members).where(inArray(members.email, [email("chosen")]));
    await db.delete(user).where(inArray(user.email, [email("chosen")]));
  });

  it("keeps failed sends and resends them later", async () => {
    const { execRoundDone } = await import("../src/services/exec-round");
    const result = await execRoundDone(semester.state.id, actor, {
      send: async () => ({ ok: false, error: { kind: "provider_error", message: "down" } }),
    });
    expect(result).toEqual({ execRejections: 1, invited: 1, failed: 2 });

    const before = await sends();
    expect(Object.fromEntries(before.items.map((s) => [s.kind, s.failedCount]))).toEqual({
      exec_rejection: 1,
      invite: 1,
    });

    const sent: EmailMessage[] = [];
    const { resendFailedEmails } = await import("../src/services/email-retries");
    expect(
      await resendFailedEmails(semester.state.id, actor, {
        send: async (message) => {
          sent.push(message);
          return { ok: true };
        },
      })
    ).toEqual({ retried: 2, stillFailed: 0 });
    expect(sent.map((m) => m.to).sort()).toEqual([email("chosen"), email("rejected")]);
    expect(sent.find((m) => m.to === email("chosen"))!.text).toContain("/set-password?token=");
    expect((await sends()).items.every((s) => s.failedCount === 0)).toBe(true);

    // Nothing left to resend.
    const again = await superuser.request(
      `/api/v1/semesters/${semester.state.id}/recruiting/resend`,
      { method: "POST" }
    );
    expect(await again.json()).toEqual({ retried: 0, stillFailed: 0 });
  });

  it("is superuser only", async () => {
    const response = await appAs(EXEC_MEMBER).request(
      `/api/v1/semesters/${semester.state.id}/recruiting/resend`,
      { method: "POST" }
    );
    expect(response.status).toBe(403);
  });
});
