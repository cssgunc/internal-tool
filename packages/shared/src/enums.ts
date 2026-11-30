// Access roles are derived from positions, never stored (TDD 2.1).
export const ACCESS_ROLES = ["superuser", "exec", "project_member"] as const;
export type AccessRole = (typeof ACCESS_ROLES)[number];

export const POSITION_CATEGORIES = ["exec", "project", "education"] as const;
export type PositionCategory = (typeof POSITION_CATEGORIES)[number];

export const PROJECT_STATUSES = ["active", "archived"] as const;
export type ProjectStatus = (typeof PROJECT_STATUSES)[number];

export const DEV_SUBROLES = ["backend", "frontend", "fullstack"] as const;
export type DevSubrole = (typeof DEV_SUBROLES)[number];

export const INTEREST_KINDS = ["project", "education", "exec"] as const;
export type InterestKind = (typeof INTEREST_KINDS)[number];

export const EMAIL_KINDS = [
  "invite",
  "password_reset",
  "applications_open",
  "closing_reminder",
  "exec_rejection",
  "returner_congrats",
  "education_congrats",
  "rejection",
] as const;
export type EmailKind = (typeof EMAIL_KINDS)[number];

// Recruiting (TDD 3.1 Enums).
export const FORM_KEYS = [
  "interest_checkin",
  "new_member",
  "returning",
  "exec",
  "performance_review",
  "custom",
] as const;
export type FormKey = (typeof FORM_KEYS)[number];

export const APPLICATION_TRACKS = ["project", "education", "both"] as const;
export type ApplicationTrack = (typeof APPLICATION_TRACKS)[number];

export const ROLE_PREFERENCES = ["backend", "frontend", "fullstack", "ui"] as const;
export type RolePreference = (typeof ROLE_PREFERENCES)[number];

// Exec apps: submitted -> interviewed -> selected | not_selected.
// New-member / returning: submitted -> accepted | rejected (set by the recruiting buttons).
export const SUBMISSION_STATUSES = [
  "submitted",
  "interviewed",
  "selected",
  "not_selected",
  "accepted",
  "rejected",
] as const;
export type SubmissionStatus = (typeof SUBMISSION_STATUSES)[number];

export const ASSIGNMENT_STATUSES = ["assigned", "confirmed", "dropped"] as const;
export type AssignmentStatus = (typeof ASSIGNMENT_STATUSES)[number];
