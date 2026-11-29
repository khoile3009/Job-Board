// Job statuses, matching the user_jobs.status check constraint.
export const STATUSES = [
  "new",
  "interested",
  "applied",
  "screening",
  "interviewing",
  "offer",
  "rejected",
  "not-interested",
  "archived",
] as const;

export type Status = (typeof STATUSES)[number];

// Shown by default: everything still in play.
export const OPEN_STATUSES: Status[] = ["new", "interested", "applied", "screening", "interviewing", "offer"];

export const STATUS_LABELS: Record<Status, string> = {
  new: "New",
  interested: "Interested",
  applied: "Applied",
  screening: "Screening",
  interviewing: "Interviewing",
  offer: "Offer",
  rejected: "Rejected",
  "not-interested": "Not interested",
  archived: "Archived",
};

export function isStatus(value: string): value is Status {
  return (STATUSES as readonly string[]).includes(value);
}

export const NOTES_MAX = 5000;
