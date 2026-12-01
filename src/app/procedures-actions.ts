"use server";

import { randomUUID } from "node:crypto";
import { later, notifyChangeSubmitted, notifyChecklistAssigned } from "@/lib/notify";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { and, eq, inArray } from "drizzle-orm";
import { db } from "@/db";
import { assets, changes, checklistRuns, checklistTemplates, type ChecklistRunStep, type ChecklistStep } from "@/db/schema";
import { requireUser } from "@/lib/auth";
import { requireLicensed } from "@/lib/licence";
import { audit, has, isUuid, requireOrg } from "@/lib/access";
import { CHANGE_CATEGORIES, CHANGE_RISKS, changeRef, isChangeStatus, transitions } from "@/lib/procedures";
import type { FormState } from "./actions";

const str = (form: FormData, key: string) => String(form.get(key) ?? "").trim();
const fail = (err: unknown): FormState => ({ error: err instanceof Error ? err.message : "Something went wrong." });
const isRedirect = (err: unknown) => typeof (err as { digest?: unknown })?.digest === "string" && String((err as { digest: string }).digest).startsWith("NEXT_");
const dateOrNull = (v: string, label: string) => {
  if (!v) return null;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v) || Number.isNaN(Date.parse(v))) throw new Error(`${label} is not a valid date.`);
  return v;
};
const dateTimeOrNull = (v: string, label: string) => {
  if (!v) return null;
  const d = new Date(v);
  if (Number.isNaN(d.getTime())) throw new Error(`${label} is not a valid date and time.`);
  return d;
};

// ---------- Checklist templates ----------

function parseSteps(raw: string): ChecklistStep[] {
  let list: unknown;
  try { list = JSON.parse(raw || "[]"); } catch { throw new Error("The steps could not be read."); }
  if (!Array.isArray(list)) throw new Error("The steps could not be read.");
  const steps = list.map((s) => ({
    id: typeof s?.id === "string" && s.id.length <= 64 ? s.id : randomUUID(),
    text: String(s?.text ?? "").trim().slice(0, 500),
    notes: String(s?.notes ?? "").trim().slice(0, 2000) || undefined,
  })).filter((s) => s.text);
  if (!steps.length) throw new Error("Add at least one step.");
  if (steps.length > 200) throw new Error("A checklist can have at most 200 steps.");
  return steps;
}

export async function saveTemplateAction(templateId: string | null, _prev: FormState, form: FormData): Promise<FormState> {
  let id = templateId;
  try {
    const user = await requireUser();
    await requireLicensed();
    const name = str(form, "name"), description = str(form, "description") || null;
    if (!name || name.length > 150) return { error: "Enter a name (up to 150 characters)." };
    const steps = parseSteps(String(form.get("steps") ?? ""));
    if (templateId) {
      const [t] = isUuid(templateId) ? await db.select().from(checklistTemplates).where(eq(checklistTemplates.id, templateId)).limit(1) : [];
      if (!t) return { error: "This template no longer exists." };
      if (t.createdBy !== user.id && user.role !== "admin") return { error: "Only the person who created this template, or an administrator, can change it." };
      await db.update(checklistTemplates).set({ name, description, steps, updatedAt: new Date() }).where(eq(checklistTemplates.id, templateId));
      await audit(user, "checklist_template.updated", { entityType: "checklist_templates", entityId: templateId, detail: name });
    } else {
      const [row] = await db.insert(checklistTemplates).values({ name, description, steps, createdBy: user.id }).returning({ id: checklistTemplates.id });
      id = row.id;
      await audit(user, "checklist_template.created", { entityType: "checklist_templates", entityId: id, detail: name });
    }
  } catch (err) { if (isRedirect(err)) throw err; return fail(err); }
  redirect(`/checklists/templates/${id}`);
}

export async function deleteTemplateAction(templateId: string) {
  const user = await requireUser();
  await requireLicensed();
  const [t] = isUuid(templateId) ? await db.select().from(checklistTemplates).where(eq(checklistTemplates.id, templateId)).limit(1) : [];
  if (!t) redirect("/checklists");
  if (t.createdBy !== user.id && user.role !== "admin") throw new Error("Only the creator or an administrator can delete this template.");
  await db.delete(checklistTemplates).where(eq(checklistTemplates.id, templateId));
  await audit(user, "checklist_template.deleted", { detail: `${t.name} (checklists already started keep their steps)` });
  redirect("/checklists");
}

// ---------- Checklist runs ----------

export async function startRunAction(_prev: FormState, form: FormData): Promise<FormState> {
  let id: string;
  try {
    const orgId = str(form, "orgId");
    if (!isUuid(orgId)) return { error: "Choose an organization." };
    const { user } = await requireOrg(orgId, "edit");
    const templateId = str(form, "templateId");
    const [t] = isUuid(templateId) ? await db.select().from(checklistTemplates).where(eq(checklistTemplates.id, templateId)).limit(1) : [];
    if (!t) return { error: "Choose a checklist template." };
    const name = str(form, "name") || t.name;
    const assigneeId = str(form, "assigneeId");
    if (assigneeId && !isUuid(assigneeId)) return { error: "Unknown assignee." };
    const steps: ChecklistRunStep[] = t.steps.map((s) => ({ ...s, id: randomUUID(), done: false }));
    const [row] = await db.insert(checklistRuns).values({
      orgId, templateId: t.id, name: name.slice(0, 200), assigneeId: assigneeId || null, dueDate: dateOrNull(str(form, "dueDate"), "Due date"), steps, createdBy: user.id,
    }).returning({ id: checklistRuns.id });
    id = row.id;
    await audit(user, "checklist.started", { orgId, entityType: "checklist_runs", entityId: id, detail: name });
    if (assigneeId) { const runId = id; later(() => notifyChecklistAssigned(runId, user.id)); }
  } catch (err) { if (isRedirect(err)) throw err; return fail(err); }
  redirect(`/checklists/${id}`);
}

async function loadRun(runId: string, need: "view" | "edit" | "delete" = "edit") {
  if (!isUuid(runId)) throw new Error("Unknown checklist.");
  const [run] = await db.select().from(checklistRuns).where(eq(checklistRuns.id, runId)).limit(1);
  if (!run) throw new Error("This checklist no longer exists.");
  const { user } = await requireOrg(run.orgId, need);
  return { run, user };
}

export async function updateStepAction(runId: string, stepId: string, patch: { done?: boolean; comment?: string }): Promise<{ steps?: ChecklistRunStep[]; error?: string }> {
  try {
    const { run, user } = await loadRun(runId);
    if (run.status !== "open") return { error: "This checklist is closed. Reopen it to make changes." };
    const step = run.steps.find((s) => s.id === stepId);
    if (!step) return { error: "That step no longer exists." };
    const steps = run.steps.map((s) => {
      if (s.id !== stepId) return s;
      const next = { ...s };
      if (patch.comment !== undefined) next.comment = patch.comment.trim().slice(0, 2000) || undefined;
      if (patch.done !== undefined && patch.done !== s.done) {
        next.done = patch.done;
        Object.assign(next, patch.done ? { doneBy: user.id, doneByName: user.name, doneAt: new Date().toISOString() } : { doneBy: undefined, doneByName: undefined, doneAt: undefined });
      }
      return next;
    });
    await db.update(checklistRuns).set({ steps }).where(eq(checklistRuns.id, runId));
    if (patch.done !== undefined && patch.done !== step.done) {
      await audit(user, patch.done ? "checklist.step_done" : "checklist.step_undone", { orgId: run.orgId, entityType: "checklist_runs", entityId: runId, detail: `${run.name}: ${step.text}` });
    }
    return { steps };
  } catch (err) { return { error: err instanceof Error ? err.message : "Something went wrong." }; }
}

export async function addStepAction(runId: string, _prev: FormState, form: FormData): Promise<FormState> {
  try {
    const { run, user } = await loadRun(runId);
    if (run.status !== "open") return { error: "This checklist is closed." };
    const text = str(form, "text").slice(0, 500);
    if (!text) return { error: "Describe the step." };
    await db.update(checklistRuns).set({ steps: [...run.steps, { id: randomUUID(), text, done: false }] }).where(eq(checklistRuns.id, runId));
    await audit(user, "checklist.step_added", { orgId: run.orgId, entityType: "checklist_runs", entityId: runId, detail: `${run.name}: ${text}` });
    revalidatePath(`/checklists/${runId}`);
    return { ok: "Step added." };
  } catch (err) { return fail(err); }
}

export async function setRunStatusAction(runId: string, status: "open" | "completed" | "cancelled") {
  const { run, user } = await loadRun(runId);
  if (status === "completed" && run.steps.some((s) => !s.done)) throw new Error("Tick every step before completing the checklist, or cancel it.");
  await db.update(checklistRuns).set({ status, completedAt: status === "completed" ? new Date() : null }).where(eq(checklistRuns.id, runId));
  await audit(user, `checklist.${status === "open" ? "reopened" : status}`, { orgId: run.orgId, entityType: "checklist_runs", entityId: runId, detail: run.name });
  revalidatePath(`/checklists/${runId}`);
}

export async function updateRunDetailsAction(runId: string, _prev: FormState, form: FormData): Promise<FormState> {
  try {
    const { run, user } = await loadRun(runId);
    const assetId = str(form, "assetId"), assigneeId = str(form, "assigneeId");
    if (assetId) {
      const [a] = isUuid(assetId) ? await db.select({ id: assets.id }).from(assets).where(and(eq(assets.id, assetId), eq(assets.orgId, run.orgId))).limit(1) : [];
      if (!a) return { error: "That system is not in this organization." };
    }
    if (assigneeId && !isUuid(assigneeId)) return { error: "Unknown assignee." };
    await db.update(checklistRuns).set({ assetId: assetId || null, assigneeId: assigneeId || null, dueDate: dateOrNull(str(form, "dueDate"), "Due date") }).where(eq(checklistRuns.id, runId));
    if (assigneeId && assigneeId !== run.assigneeId) later(() => notifyChecklistAssigned(runId, user.id));
    await audit(user, "checklist.updated", { orgId: run.orgId, entityType: "checklist_runs", entityId: runId, detail: run.name });
    revalidatePath(`/checklists/${runId}`);
    return { ok: "Saved." };
  } catch (err) { return fail(err); }
}

export async function deleteRunAction(runId: string) {
  const { run, user } = await loadRun(runId, "delete");
  await db.delete(checklistRuns).where(eq(checklistRuns.id, runId));
  await audit(user, "checklist.deleted", { orgId: run.orgId, detail: run.name });
  redirect("/checklists");
}

// ---------- Change register ----------

const PLAN_FIELDS = ["plan", "rollback", "scheduledStart", "scheduledEnd", "assetIds"] as const;

export async function saveChangeAction(changeId: string | null, orgIdIn: string, _prev: FormState, form: FormData): Promise<FormState> {
  let id = changeId;
  try {
    let orgId = orgIdIn;
    let existing: typeof changes.$inferSelect | undefined;
    if (changeId) {
      [existing] = isUuid(changeId) ? await db.select().from(changes).where(eq(changes.id, changeId)).limit(1) : [];
      if (!existing) return { error: "This change no longer exists." };
      orgId = existing.orgId;
    }
    const { user } = await requireOrg(orgId, "edit");
    const title = str(form, "title");
    if (!title || title.length > 200) return { error: "Enter a title (up to 200 characters)." };
    const category = str(form, "category"), risk = str(form, "risk");
    if (!CHANGE_CATEGORIES.some(([v]) => v === category)) return { error: "Choose a category." };
    if (!CHANGE_RISKS.some(([v]) => v === risk)) return { error: "Choose a risk level." };
    const assetIds = [...new Set(form.getAll("assetIds").map(String).filter(isUuid))];
    if (assetIds.length) {
      const found = await db.select({ id: assets.id }).from(assets).where(and(eq(assets.orgId, orgId), inArray(assets.id, assetIds)));
      if (found.length !== assetIds.length) return { error: "A selected system is not in this organization." };
    }
    const ownerId = str(form, "ownerId");
    if (ownerId && !isUuid(ownerId)) return { error: "Unknown owner." };
    const scheduledStart = dateTimeOrNull(str(form, "scheduledStart"), "Start"), scheduledEnd = dateTimeOrNull(str(form, "scheduledEnd"), "End");
    if (scheduledStart && scheduledEnd && scheduledEnd < scheduledStart) return { error: "The end must be after the start." };
    const text = (k: string, max = 100_000) => (String(form.get(k) ?? "").replace(/\r\n?/g, "\n").trim().slice(0, max) || null);
    const values = {
      title, category, risk, assetIds, ownerId: ownerId || null, scheduledStart, scheduledEnd,
      requestedBy: text("requestedBy", 200), description: text("description"), plan: text("plan"), rollback: text("rollback"), outcome: text("outcome"),
    };
    if (existing) {
      // Changing what was approved (plan, rollback, schedule or systems) sends it back for approval.
      const sameTime = (a: Date | null, b: Date | null) => (a?.getTime() ?? null) === (b?.getTime() ?? null);
      const planChanged = existing.status === "approved" && existing.category !== "standard" && PLAN_FIELDS.some((f) =>
        f === "scheduledStart" || f === "scheduledEnd" ? !sameTime(existing![f], values[f])
          : f === "assetIds" ? existing!.assetIds.slice().sort().join() !== values.assetIds.slice().sort().join() : existing![f] !== values[f]);
      await db.update(changes).set({ ...values, updatedAt: new Date(), ...(planChanged ? { status: "submitted", approverId: null, approvedAt: null } : {}) }).where(eq(changes.id, existing.id));
      if (planChanged) { const cid = existing.id; later(() => notifyChangeSubmitted(cid)); }
      await audit(user, "change.updated", { orgId, entityType: "changes", entityId: existing.id, detail: `${changeRef(existing.ref)}: ${title}${planChanged ? " (plan changed after approval, sent back for approval)" : ""}` });
    } else {
      const [row] = await db.insert(changes).values({ ...values, orgId, createdBy: user.id, ownerId: values.ownerId ?? user.id }).returning({ id: changes.id, ref: changes.ref });
      id = row.id;
      await audit(user, "change.created", { orgId, entityType: "changes", entityId: id, detail: `${changeRef(row.ref)}: ${title}` });
    }
  } catch (err) { if (isRedirect(err)) throw err; return fail(err); }
  redirect(`/registers/${id}`);
}

export async function transitionChangeAction(changeId: string, to: string, _prev: FormState, form: FormData): Promise<FormState> {
  try {
    const [c] = isUuid(changeId) ? await db.select().from(changes).where(eq(changes.id, changeId)).limit(1) : [];
    if (!c) return { error: "This change no longer exists." };
    const { user, perms } = await requireOrg(c.orgId);
    if (!isChangeStatus(to)) return { error: "Unknown status." };
    const t = transitions(c.status, c.category).find((x) => x.to === to);
    if (!t) return { error: "That step is not possible from the current status." };
    if (!has(perms, t.need)) return { error: t.approval ? "Approving changes needs the Manage access permission on this organization." : "You do not have permission to do that." };
    if (t.approval && c.createdBy === user.id && user.role !== "admin") return { error: "You cannot approve or reject a change you raised. Ask another approver." };
    const comment = str(form, "comment").slice(0, 2000);
    const now = new Date();
    await db.update(changes).set({
      status: to, updatedAt: now,
      ...(to === "approved" ? { approverId: c.category === "standard" && !t.approval ? null : user.id, approvedAt: now } : {}),
      ...(to === "rejected" ? { approverId: user.id, approvedAt: null } : {}),
      ...(["completed", "failed", "rolled_back"].includes(to) ? { completedAt: now } : {}),
      ...(to === "completed" || to === "failed" || to === "rolled_back") && comment && !c.outcome ? { outcome: comment } : {},
    }).where(eq(changes.id, c.id));
    if (to === "submitted") later(() => notifyChangeSubmitted(c.id));
    await audit(user, "change.status", { orgId: c.orgId, entityType: "changes", entityId: c.id, detail: `${changeRef(c.ref)}: ${c.status} -> ${to}${comment ? `. ${comment}` : ""}` });
    revalidatePath(`/registers/${c.id}`);
    return { ok: "Updated." };
  } catch (err) { return fail(err); }
}

export async function deleteChangeAction(changeId: string) {
  const [c] = isUuid(changeId) ? await db.select().from(changes).where(eq(changes.id, changeId)).limit(1) : [];
  if (!c) redirect("/registers");
  const { user } = await requireOrg(c.orgId, "delete");
  await db.delete(changes).where(eq(changes.id, c.id));
  await audit(user, "change.deleted", { orgId: c.orgId, detail: `${changeRef(c.ref)}: ${c.title}` });
  redirect("/registers");
}

