import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import { and, eq, inArray } from "drizzle-orm";
import type { RecruitingPreview } from "@internal-tool/shared";
import { env } from "../src/env";
import type { EmailMessage } from "../src/email/types";
import { EXEC_MEMBER, SUPERUSER_MEMBER, appAs, ensureTestMembers } from "./helpers/members";
import { useTestSemester } from "./helpers/semester";

describe.skipIf(!env.DATABASE_URL)("Exec round done", () => {
  const semester = useTestSemester();
  const superuser = appAs(SUPERUSER_MEMBER);
  const marker = crypto.randomUUID().slice(0, 8);
  const email = (name: string) => `${name}-${marker}@example.com`;
  const ids: Record<string, string> = {};

  async function load() {
    const { db } = await import("../src/db");
    return { db, ...(await import("../src/db/schema")) };
  }

  beforeAll(async () => {
    await ensureTestMembers();
    const semesterId = await semester.setup();
    const { db, forms, submissions, members, user } = await load();
    const { seedEmailTemplates } = await import("../src/db/seed-email-templates");
    const { seedForms } = await import("../src/db/seed-forms");
    await seedEmailTemplates(db);
    await seedForms(db, semesterId);
    const [form] = await db
      .select({ id: forms.id })
      .from(forms)
      .where(and(eq(forms.semesterId, semesterId), eq(forms.key, "exec")));

    // Carol already has an account, so she gets no invite.
    await db.insert(user).values({ id: `u-${marker}`, name: "Carol", email: email("carol") });
    const [carol] = await db
      .insert(members)
      .values({
        firstName: "Carol",
        lastName: "Current",
        email: email("carol"),
        userId: `u-${marker}`,
      })
      .returning({ id: members.id });

    const rows = await db
      .insert(submissions)
      .values(
        [
          ["alice", "not_selected", null],
          ["bob", "selected", null],
          ["carol", "selected", carol!.id],
          ["dana", "interviewed", null],
        ].map(([name, status, memberId]) => ({
          formId: form!.id,
          semesterId,
          email: email(name!),
          firstName: name!.charAt(0).toUpperCase() + name!.slice(1),
          lastName: "Applicant",
          status: status as "selected",
          memberId,
          answers: {},
        }))
      )
      .returning({ id: submissions.id, email: submissions.email });
    for (const row of rows) ids[row.email.split("-")[0]!] = row.id;
  });

  afterAll(async () => {
    await semester.cleanup();
    const { db, members, user } = await load();
    const emails = ["alice", "bob", "carol", "dana"].map(email);
    await db.delete(members).where(inArray(members.email, emails));
    await db.delete(user).where(inArray(user.email, emails));
  });

  const preview = async () =>
    (await (
      await superuser.request(`/api/v1/semesters/${semester.state.id}/recruiting/preview?step=exec`)
    ).json()) as RecruitingPreview;

  it("is superuser only", async () => {
    const response = await appAs(EXEC_MEMBER).request(
      `/api/v1/semesters/${semester.state.id}/recruiting/exec-done`,
      { method: "POST" }
    );
    expect(response.status).toBe(403);
  });

  it("is blocked while an exec application is undecided", async () => {
    const before = await preview();
    expect(before.blockers.join(" ")).toContain("Dana Applicant");
    const response = await superuser.request(
      `/api/v1/semesters/${semester.state.id}/recruiting/exec-done`,
      { method: "POST" }
    );
    expect(response.status).toBe(409);
  });

  it("sends exactly what the preview counted, once", async () => {
    const { db, submissions, emailSends, auditLog, semesters, members } = await load();
    await db
      .update(submissions)
      .set({ status: "not_selected" })
      .where(eq(submissions.id, ids.dana!));

    const counts = await preview();
    expect(counts.blockers).toEqual([]);
    expect(counts.emails).toEqual([
      { kind: "exec_rejection", label: "Exec rejections", recipientCount: 2 },
      { kind: "invite", label: "Exec invites (new accounts)", recipientCount: 1 },
    ]);
    // Bob and Carol have no exec position yet.
    expect(counts.warnings[0]).toContain("2 selected candidate(s)");

    const sent: EmailMessage[] = [];
    const { execRoundDone } = await import("../src/services/exec-round");
    const result = await execRoundDone(
      semester.state.id,
      { memberId: SUPERUSER_MEMBER.id, label: "Test Superuser" },
      {
        send: async (message) => {
          sent.push(message);
          return { ok: true };
        },
      }
    );
    expect(result).toEqual({ execRejections: 2, invited: 1, failed: 0 });
    expect(sent.map((m) => m.to).sort()).toEqual([email("alice"), email("bob"), email("dana")]);
    expect(sent.find((m) => m.to === email("bob"))!.text).toContain("/set-password?token=");

    // Bob now has a login with no password, and a member record.
    const [bob] = await db
      .select()
      .from(members)
      .where(eq(members.email, email("bob")));
    expect(bob?.userId).not.toBeNull();
    expect(bob?.invitedAt).not.toBeNull();

    const sends = await db
      .select({
        kind: emailSends.kind,
        recipientCount: emailSends.recipientCount,
        sentBy: emailSends.sentBy,
      })
      .from(emailSends)
      .where(eq(emailSends.semesterId, semester.state.id));
    expect(sends.sort((a, b) => a.kind.localeCompare(b.kind))).toEqual([
      { kind: "exec_rejection", recipientCount: 2, sentBy: SUPERUSER_MEMBER.id },
      { kind: "invite", recipientCount: 1, sentBy: SUPERUSER_MEMBER.id },
    ]);
    const [row] = await db.select().from(semesters).where(eq(semesters.id, semester.state.id));
    expect(row?.execRoundDoneBy).toBe(SUPERUSER_MEMBER.id);
    const audits = await db
      .select()
      .from(auditLog)
      .where(
        and(
          eq(auditLog.action, "recruiting.exec_round_done"),
          eq(auditLog.targetId, semester.state.id)
        )
      );
    expect(audits).toHaveLength(1);

    // Pressing it again sends nothing.
    const again = await superuser.request(
      `/api/v1/semesters/${semester.state.id}/recruiting/exec-done`,
      { method: "POST" }
    );
    expect(again.status).toBe(409);
    expect((await preview()).alreadyDone).toBe(true);
    const sendsAfter = await db
      .select()
      .from(emailSends)
      .where(eq(emailSends.semesterId, semester.state.id));
    expect(sendsAfter).toHaveLength(2);
  });

  it("locks exec decisions afterwards", async () => {
    const response = await appAs(EXEC_MEMBER).request(`/api/v1/submissions/${ids.alice}/status`, {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ status: "selected" }),
    });
    expect(response.status).toBe(409);
  });
});
