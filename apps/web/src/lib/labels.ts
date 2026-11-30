import type { ApplicationTrack, RolePreference, SubmissionStatus } from "@internal-tool/shared";

// What exec see for stored enum values.
export const STATUS_LABELS: Record<SubmissionStatus, string> = {
  submitted: "Applied",
  interviewed: "Interviewed",
  selected: "Selected",
  not_selected: "Not selected",
  accepted: "Accepted",
  rejected: "Rejected",
};

export const TRACK_LABELS: Record<ApplicationTrack, string> = {
  project: "Project",
  education: "Education",
  both: "Both",
};

export const ROLE_LABELS: Record<RolePreference, string> = {
  backend: "Backend",
  frontend: "Frontend",
  fullstack: "Fullstack",
  ui: "UI",
};
