// Change register and checklist rules shared by pages and server actions. Client-safe.
import type { Perm } from "./permissions";

export const changeRef = (ref: number) => `CHG-${String(ref).padStart(4, "0")}`;

export const CHANGE_CATEGORIES = [
  ["standard", "Standard (pre-approved)"], ["normal", "Normal"], ["emergency", "Emergency"],
] as const;
export const CHANGE_RISKS = [["low", "Low"], ["medium", "Medium"], ["high", "High"]] as const;

export const CHANGE_STATUSES = {
  draft: { label: "Draft", tone: "" },
  submitted: { label: "Awaiting approval", tone: "badge-warning" },
  approved: { label: "Approved", tone: "badge-accent" },
  rejected: { label: "Rejected", tone: "badge-expired" },
  in_progress: { label: "In progress", tone: "badge-warning" },
  completed: { label: "Completed", tone: "badge-ok" },
  failed: { label: "Failed", tone: "badge-expired" },
  rolled_back: { label: "Rolled back", tone: "badge-expired" },
  cancelled: { label: "Cancelled", tone: "" },
} as const;
export type ChangeStatus = keyof typeof CHANGE_STATUSES;
export const isChangeStatus = (s: unknown): s is ChangeStatus => typeof s === "string" && s in CHANGE_STATUSES;
export const OPEN_CHANGE_STATUSES: ChangeStatus[] = ["draft", "submitted", "approved", "rejected", "in_progress"];

export type Transition = { to: ChangeStatus; label: string; need: Perm; tone?: "primary" | "danger"; approval?: boolean; comment?: boolean };

// What can happen next from each status. Approving needs "Manage access" on the organization.
export function transitions(status: string, category: string): Transition[] {
  switch (status) {
    case "draft":
      return [
        category === "standard"
          ? { to: "approved", label: "Approve as standard change", need: "edit", tone: "primary" }
          : { to: "submitted", label: "Submit for approval", need: "edit", tone: "primary" },
        { to: "cancelled", label: "Cancel change", need: "edit", tone: "danger", comment: true },
      ];
    case "submitted":
      return [
        { to: "approved", label: "Approve", need: "manage", tone: "primary", approval: true, comment: true },
        { to: "rejected", label: "Reject", need: "manage", tone: "danger", approval: true, comment: true },
        { to: "draft", label: "Withdraw to draft", need: "edit" },
      ];
    case "rejected": return [{ to: "draft", label: "Revise (back to draft)", need: "edit" }, { to: "cancelled", label: "Cancel change", need: "edit", tone: "danger" }];
    case "approved": return [{ to: "in_progress", label: "Start work", need: "edit", tone: "primary" }, { to: "cancelled", label: "Cancel change", need: "edit", tone: "danger", comment: true }];
    case "in_progress":
      return [
        { to: "completed", label: "Mark completed", need: "edit", tone: "primary", comment: true },
        { to: "failed", label: "Mark failed", need: "edit", tone: "danger", comment: true },
        { to: "rolled_back", label: "Mark rolled back", need: "edit", tone: "danger", comment: true },
      ];
    default: return [];
  }
}

export const RUN_STATUSES = { open: { label: "In progress", tone: "badge-warning" }, completed: { label: "Completed", tone: "badge-ok" }, cancelled: { label: "Cancelled", tone: "" } } as const;
export type RunStatus = keyof typeof RUN_STATUSES;
