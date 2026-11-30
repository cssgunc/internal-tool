// Dev only: everything the recruiting demo needs (docs/demo.md), with fake people.
// Run from the repo root after bun run db:migrate:
//   bun run db:seed:demo               forms start closed (demo step 1 opens them)
//   bun run db:seed:demo --open-forms  opens the new-member and exec forms now
// Safe to rerun: existing rows are reused.
import { parseArgs } from "node:util";
import { and, eq, inArray } from "drizzle-orm";
import { env } from "../env";
import { createInterestMeetingService } from "../services/interest-meetings";
import { createPasswordUser } from "../services/users";
import { db } from "./index";
import { forms, memberPositions, members, positions, projects, semesters, user } from "./schema";
import { seedEmailTemplates } from "./seed-email-templates";
import { seedForms } from "./seed-forms";
import { seedPositions } from "./seed-positions";

if (env.NODE_ENV === "production") {
  console.error("Refusing to run: the demo seed is for local development only.");
  process.exit(1);
}

const { values: flags } = parseArgs({
  options: { "open-forms": { type: "boolean", default: false } },
});

// Fake accounts. One password for all of them; it's a local demo.
export const DEMO_PASSWORD = "demo-password-123";
const people = [
  {
    key: "superuser",
    first: "Sam",
    last: "Superuser",
    email: "superuser@demo.cssg.test",
    superuser: true,
  },
  {
    key: "exec1",
    first: "Ella",
    last: "Exec",
    email: "exec1@demo.cssg.test",
    position: "VP of Strategy",
  },
  {
    key: "exec2",
    first: "Theo",
    last: "Treasurer",
    email: "exec2@demo.cssg.test",
    position: "Treasurer",
  },
  {
    key: "pm",
    first: "Priya",
    last: "Manager",
    email: "pm@demo.cssg.test",
    position: "Project Manager (PM)",
    project: "demo-project",
  },
  {
    key: "lead",
    first: "Leo",
    last: "Lead",
    email: "lead@demo.cssg.test",
    position: "Lead Engineer (TL)",
    project: "demo-project",
  },
  // A second project's PM, so two projects can pick the same applicant (contested).
  {
    key: "pm2",
    first: "Cora",
    last: "Community",
    email: "pm2@demo.cssg.test",
    position: "Project Manager (PM)",
    project: "community-project",
  },
] as const;

const demoProjects = [
  { slug: "demo-project", name: "Demo Project" },
  { slug: "community-project", name: "Community Project" },
];

async function currentSemester(): Promise<{ id: string; name: string }> {
  const [current] = await db
    .select({ id: semesters.id, name: semesters.name })
    .from(semesters)
    .where(eq(semesters.isCurrent, true));
  if (current) return current;

  const now = new Date();
  const year = now.getFullYear();
  const fall = now.getMonth() >= 6;
  const values = fall
    ? {
        name: `Fall ${year}`,
        term: "fall" as const,
        year,
        startsOn: `${year}-08-17`,
        endsOn: `${year}-12-12`,
      }
    : {
        name: `Spring ${year}`,
        term: "spring" as const,
        year,
        startsOn: `${year}-01-10`,
        endsOn: `${year}-05-08`,
      };
  const [existing] = await db
    .select({ id: semesters.id })
    .from(semesters)
    .where(eq(semesters.name, values.name));
  if (existing) {
    await db.update(semesters).set({ isCurrent: true }).where(eq(semesters.id, existing.id));
    return { id: existing.id, name: values.name };
  }
  const [created] = await db
    .insert(semesters)
    .values({ ...values, isCurrent: true })
    .returning({ id: semesters.id });
  return { id: created!.id, name: values.name };
}

async function ensurePerson(person: (typeof people)[number]): Promise<string> {
  let [login] = await db.select({ id: user.id }).from(user).where(eq(user.email, person.email));
  if (!login) {
    login = await createPasswordUser({
      email: person.email,
      name: `${person.first} ${person.last}`,
      password: DEMO_PASSWORD,
    });
  }
  const [existing] = await db
    .select({ id: members.id })
    .from(members)
    .where(eq(members.email, person.email));
  if (existing) return existing.id;
  const [created] = await db
    .insert(members)
    .values({
      userId: login.id,
      firstName: person.first,
      lastName: person.last,
      email: person.email,
      isSuperuser: "superuser" in person,
      invitedAt: new Date(),
      activatedAt: new Date(),
    })
    .returning({ id: members.id });
  return created!.id;
}

try {
  await seedPositions(db);
  await seedEmailTemplates(db);
  const semester = await currentSemester();
  await seedForms(db, semester.id);

  const projectIds: Record<string, string> = {};
  for (const { slug, name } of demoProjects) {
    await db.insert(projects).values({ semesterId: semester.id, name, slug }).onConflictDoNothing();
    const [row] = await db
      .select({ id: projects.id })
      .from(projects)
      .where(and(eq(projects.semesterId, semester.id), eq(projects.slug, slug)));
    projectIds[slug] = row!.id;
  }

  const positionIds = Object.fromEntries(
    (await db.select({ id: positions.id, name: positions.name }).from(positions)).map((p) => [
      p.name,
      p.id,
    ])
  );
  const memberIds: Record<string, string> = {};
  for (const person of people) {
    memberIds[person.key] = await ensurePerson(person);
    if ("position" in person) {
      await db
        .insert(memberPositions)
        .values({
          memberId: memberIds[person.key]!,
          positionId: positionIds[person.position]!,
          semesterId: semester.id,
          projectId: "project" in person ? projectIds[person.project]! : null,
        })
        .onConflictDoNothing();
    }
  }

  if (flags["open-forms"]) {
    await db
      .update(forms)
      .set({ opensAt: new Date(), closesAt: null })
      .where(and(eq(forms.semesterId, semester.id), inArray(forms.key, ["new_member", "exec"])));
  }

  // An interest meeting starting now, so check-ins today count as attended.
  const meeting = await createInterestMeetingService().createMeeting(
    { title: "Demo interest meeting", startsAt: new Date().toISOString() },
    { memberId: memberIds.superuser!, label: "Sam Superuser" }
  );

  console.log(`
Demo data is ready for ${semester.name}.

Sign in at ${env.WEB_URL}/sign-in with password "${DEMO_PASSWORD}":
${people.map((p) => `  ${p.email.padEnd(28)} ${"superuser" in p ? "superuser" : p.position}`).join("\n")}

Interest meeting check-in: ${meeting.checkinUrl}
Applications: ${env.WEB_URL}/apply and ${env.WEB_URL}/apply/exec (${
    flags["open-forms"] ? "open now" : "closed until a superuser opens them on /recruitment"
  })
Walkthrough: docs/demo.md
`);
} finally {
  await db.$client.end();
}
