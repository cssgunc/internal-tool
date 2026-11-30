import {
  APPLICATION_TRACKS,
  ASSIGNMENT_STATUSES,
  FORM_KEYS,
  ROLE_PREFERENCES,
  SUBMISSION_STATUSES,
} from "@internal-tool/shared";
import type { FormDefinition } from "@internal-tool/shared";
import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  customType,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  smallint,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { emailKindEnum } from "./email-templates";
import { devSubrole } from "./member-positions";
import { members } from "./members";
import { positions } from "./positions";
import { projects } from "./projects";
import { semesters } from "./semesters";

// Forms, applications, reviews, project picks and email sends (TDD 3.1 Recruiting).

const citext = customType<{ data: string }>({
  dataType: () => "citext",
});

export const formKey = pgEnum("form_key", FORM_KEYS);
export const applicationTrack = pgEnum("application_track", APPLICATION_TRACKS);
export const rolePreference = pgEnum("role_preference", ROLE_PREFERENCES);
export const submissionStatus = pgEnum("submission_status", SUBMISSION_STATUSES);
export const assignmentStatus = pgEnum("assignment_status", ASSIGNMENT_STATUSES);

export type SubmissionAnswers = Record<string, unknown>;

// A recruiting email the provider rejected, kept so a superuser can resend it.
// Invites store the login instead of the link, since resending makes a fresh link.
export type FailedRecipient = {
  email: string;
  vars: Record<string, string>;
  inviteUserId?: string;
};

export const forms = pgTable(
  "forms",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    key: formKey("key").notNull(),
    semesterId: uuid("semester_id")
      .notNull()
      .references(() => semesters.id),
    title: text("title").notNull(),
    version: integer("version").notNull().default(1),
    // Validated by packages/shared formDefinitionSchema.
    definition: jsonb("definition").$type<FormDefinition>().notNull(),
    isPublic: boolean("is_public").notNull(),
    requiresLogin: boolean("requires_login").notNull(),
    opensAt: timestamp("opens_at", { withTimezone: true }),
    closesAt: timestamp("closes_at", { withTimezone: true }),
    createdBy: uuid("created_by").references(() => members.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  // One of each built-in form per semester; custom forms can repeat.
  (t) => [
    uniqueIndex("forms_key_semester_unique")
      .on(t.key, t.semesterId)
      .where(sql`${t.key} <> 'custom'`),
  ]
);

export const submissions = pgTable(
  "submissions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    formId: uuid("form_id")
      .notNull()
      .references(() => forms.id),
    semesterId: uuid("semester_id")
      .notNull()
      .references(() => semesters.id),
    // Set for logged-in forms and once accepted.
    memberId: uuid("member_id").references(() => members.id, { onDelete: "cascade" }),
    email: citext("email").notNull(),
    firstName: text("first_name").notNull(),
    lastName: text("last_name").notNull(),
    // Promoted from answers for filtering.
    track: applicationTrack("track"),
    rolePreference: rolePreference("role_preference"),
    gradYear: integer("grad_year"),
    answers: jsonb("answers").$type<SubmissionAnswers>().notNull(),
    status: submissionStatus("status").notNull().default("submitted"),
    // Project round (new-member + returning).
    assignedProjectId: uuid("assigned_project_id").references(() => projects.id),
    assignmentStatus: assignmentStatus("assignment_status"),
    assignedPositionId: uuid("assigned_position_id").references(() => positions.id),
    assignedDevSubrole: devSubrole("assigned_dev_subrole"),
    interviewNotes: text("interview_notes"),
    decidedBy: uuid("decided_by").references(() => members.id, { onDelete: "set null" }),
    decidedAt: timestamp("decided_at", { withTimezone: true }),
    submittedAt: timestamp("submitted_at", { withTimezone: true }).notNull().defaultNow(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (t) => [
    // Resubmits overwrite until the form closes.
    unique("submissions_form_email_unique").on(t.formId, t.email),
    index("submissions_semester_idx").on(t.semesterId),
  ]
);

export const submissionReviews = pgTable(
  "submission_reviews",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    submissionId: uuid("submission_id")
      .notNull()
      .references(() => submissions.id, { onDelete: "cascade" }),
    reviewerId: uuid("reviewer_id")
      .notNull()
      .references(() => members.id, { onDelete: "cascade" }),
    score: smallint("score"),
    note: text("note"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (t) => [
    unique("submission_reviews_submission_reviewer_unique").on(t.submissionId, t.reviewerId),
    check("submission_reviews_score_range", sql`${t.score} IS NULL OR ${t.score} BETWEEN 1 AND 5`),
  ]
);

// A PM or Lead Engineer marks an applicant they want. Contested = picked by 2+ projects.
export const projectPicks = pgTable(
  "project_picks",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    submissionId: uuid("submission_id")
      .notNull()
      .references(() => submissions.id, { onDelete: "cascade" }),
    projectId: uuid("project_id")
      .notNull()
      .references(() => projects.id),
    pickedBy: uuid("picked_by")
      .notNull()
      .references(() => members.id),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [unique("project_picks_submission_project_unique").on(t.submissionId, t.projectId)]
);

// One row per send; recipients are resolved at send time (TDD 3.1). Prevents
// accidental double-sends of the recruiting emails.
export const emailSends = pgTable(
  "email_sends",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    semesterId: uuid("semester_id").references(() => semesters.id),
    kind: emailKindEnum("kind").notNull(),
    recipientCount: integer("recipient_count").notNull(),
    // NULL = system (invites, resets).
    sentBy: uuid("sent_by").references(() => members.id, { onDelete: "set null" }),
    sentAt: timestamp("sent_at", { withTimezone: true }).notNull().defaultNow(),
    // Emails the provider rejected, until they're resent (TDD 3.2: sends are retryable).
    failedRecipients: jsonb("failed_recipients")
      .$type<FailedRecipient[]>()
      .notNull()
      .default(sql`'[]'::jsonb`),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("email_sends_semester_kind_idx").on(t.semesterId, t.kind)]
);
