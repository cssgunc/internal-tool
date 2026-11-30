import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import { and, eq } from "drizzle-orm";
import { app } from "../src/app";
import { env } from "../src/env";
import type { EmailMessage } from "../src/email/types";
import { EXEC_MEMBER, appAs, ensureTestMembers } from "./helpers/members";

// Invite → set password → sign in, end to end against the database (TDD 2.1 Invite →
// First Sign-In, TDD 3 Authentication).
describe.skipIf(!env.DATABASE_URL)("member invites", () => {
  const email = `invite-${crypto.randomUUID()}@example.com`;
  const password = "correct horse battery staple";
  const initialClientIpSource = env.CLIENT_IP_SOURCE;
  let memberId = "";
  let ip = 0;

  async function db() {
    const { db } = await import("../src/db");
    const schema = await import("../src/db/schema");
    return { db, ...schema };
  }

  beforeAll(async () => {
    env.CLIENT_IP_SOURCE = "railway";
    await ensureTestMembers();
    const { db: conn, members } = await db();
    const { seedEmailTemplates } = await import("../src/db/seed-email-templates");
    await seedEmailTemplates(conn);
    const [row] = await conn
      .insert(members)
      .values({ firstName: "Invitee", lastName: "Test", email })
      .returning({ id: members.id });
    memberId = row!.id;
  });

  afterAll(async () => {
    env.CLIENT_IP_SOURCE = initialClientIpSource;
    const { db: conn, members, user } = await db();
    await conn.delete(members).where(eq(members.email, email));
    await conn.delete(user).where(eq(user.email, email));
  });

  function authPost(path: string, body: unknown) {
    return app.request(`/api/auth${path}`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        origin: env.BETTER_AUTH_URL,
        "X-Real-IP": `198.51.100.${++ip}`,
      },
      body: JSON.stringify(body),
    });
  }

  it("emails a 7-day single-use set-password link that lets the member sign in", async () => {
    const { inviteMember, INVITE_TTL_MS } = await import("../src/services/invites");
    const sent: EmailMessage[] = [];
    const result = await inviteMember(
      memberId,
      { memberId: EXEC_MEMBER.id, label: "Test Exec" },
      {
        send: async (message) => {
          sent.push(message);
          return { ok: true };
        },
      }
    );
    expect(result.emailSent).toBe(true);
    expect(sent).toHaveLength(1);
    expect(sent[0]!.to).toBe(email);
    expect(sent[0]!.text).toContain("Hi Invitee");

    const link = /(\S+\/set-password\?token=\S+)/.exec(sent[0]!.text ?? "")?.[1];
    expect(link?.startsWith(new URL("/set-password", env.WEB_URL).toString())).toBe(true);
    const token = new URL(link!).searchParams.get("token")!;

    const { db: conn, verification, members, auditLog } = await db();
    const [stored] = await conn
      .select({ expiresAt: verification.expiresAt })
      .from(verification)
      .where(eq(verification.identifier, `reset-password:${token}`));
    const ttl = stored!.expiresAt.getTime() - Date.now();
    expect(ttl).toBeGreaterThan(INVITE_TTL_MS - 60_000);
    expect(ttl).toBeLessThanOrEqual(INVITE_TTL_MS);

    const [audit] = await conn
      .select()
      .from(auditLog)
      .where(and(eq(auditLog.action, "member.invite"), eq(auditLog.targetId, memberId)));
    expect(audit?.actorMemberId).toBe(EXEC_MEMBER.id);
    expect(audit?.actorLabel).toBe("Test Exec");

    expect((await authPost("/reset-password", { token, newPassword: password })).status).toBe(200);
    // Single use.
    expect((await authPost("/reset-password", { token, newPassword: password })).status).toBe(400);
    expect((await authPost("/sign-in/email", { email, password })).status).toBe(200);

    const [member] = await conn
      .select({ activatedAt: members.activatedAt, invitedAt: members.invitedAt })
      .from(members)
      .where(eq(members.id, memberId));
    expect(member?.invitedAt).not.toBeNull();
    expect(member?.activatedAt).not.toBeNull();
  });

  it("refuses to re-invite a member who already set a password", async () => {
    const response = await appAs(EXEC_MEMBER).request(`/api/v1/members/${memberId}/invite`, {
      method: "POST",
    });
    expect(response.status).toBe(409);
  });

  it("returns 404 for an unknown member", async () => {
    const response = await appAs(EXEC_MEMBER).request(
      `/api/v1/members/${crypto.randomUUID()}/invite`,
      { method: "POST" }
    );
    expect(response.status).toBe(404);
  });
});
