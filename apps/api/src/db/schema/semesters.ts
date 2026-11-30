import { SEMESTER_TERMS } from "@internal-tool/shared";
import { members } from "./members";
import { sql } from "drizzle-orm";
import type { AnyPgColumn } from "drizzle-orm/pg-core";
import {
  boolean,
  date,
  integer,
  pgEnum,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

// `semesters` in TDD 3.1.
// Values come from packages/shared so the API's schema and the database can't drift apart.
export const semesterTerm = pgEnum("semester_term", SEMESTER_TERMS);

export const semesters = pgTable(
  "semesters",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    name: text("name").notNull().unique(), // "Fall 2026"
    term: semesterTerm("term").notNull(),
    year: integer("year").notNull(),
    startsOn: date("starts_on").notNull(), // retention rules count from this
    endsOn: date("ends_on").notNull(),
    isCurrent: boolean("is_current").notNull().default(false),
    // Superuser: exec rejections + invites, opens the project round (TDD 2.3).
    execRoundDoneAt: timestamp("exec_round_done_at", { withTimezone: true }),
    execRoundDoneBy: uuid("exec_round_done_by").references((): AnyPgColumn => members.id, {
      onDelete: "set null",
    }),
    // Superuser: invites, congrats, education placement, rejections (TDD 2.3).
    recruitingDoneAt: timestamp("recruiting_done_at", { withTimezone: true }),
    recruitingDoneBy: uuid("recruiting_done_by").references((): AnyPgColumn => members.id, {
      onDelete: "set null",
    }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  // Only one semester can be current at a time.
  (t) => [
    uniqueIndex("semesters_one_current")
      .on(t.isCurrent)
      .where(sql`${t.isCurrent}`),
  ]
);
