"use client";

import { revealForEntryAction } from "@/app/actions";
import { copyText } from "@/lib/clipboard";

export type Field = string;
export type Target = { orgId: string; kind: string; id: string; name: string };

export type ToastAction = { label: string; run: () => void | Promise<void> };

/** A short message at the bottom of the screen, optionally with one button (such as Undo). */
export function toast(text: string, tone: "ok" | "error" = "ok", action?: ToastAction) {
  window.dispatchEvent(new CustomEvent("mv:toast", { detail: { text, tone, action } }));
}

export async function copyPlain(text: string, label: string) {
  if (await copyText(text)) toast(`${label} copied`); else toast("Your browser blocked the clipboard.", "error");
}

export async function copySecret(t: Target, field: Field, label = "Password") {
  const r = await revealForEntryAction(t.orgId, t.kind, t.id, field, "copy");
  if (!r.value) { toast(r.error ?? "Could not copy.", "error"); return; }
  if (!(await copyText(r.value))) { toast("Your browser blocked the clipboard.", "error"); return; }
  toast(field === "totp" ? `One-time code copied, valid for ${r.remaining}s` : `${label} copied`);
}

// The dialog lives in <Overlays/>; this asks it to open.
export function viewSecret(t: Target, field: Field, label = "Password", multiline = false) {
  window.dispatchEvent(new CustomEvent("mv:view-secret", { detail: { ...t, field, label, multiline } }));
}

// Opens the "Add entry" picker for a vault, optionally inside a folder.
export function openAddEntry(orgId: string, folderId: string | null) {
  window.dispatchEvent(new CustomEvent("mv:add-entry", { detail: { orgId, folderId } }));
}

const FAV_KEY = "mv_favourite_entries";
export function readFavourites(fallback: string[]): string[] {
  try { const v = localStorage.getItem(FAV_KEY); return v ? (JSON.parse(v) as string[]) : fallback; } catch { return fallback; }
}
export function writeFavourites(ids: string[]) {
  try { localStorage.setItem(FAV_KEY, JSON.stringify(ids)); } catch { /* storage unavailable */ }
  window.dispatchEvent(new CustomEvent("mv:favourites"));
}

// Where a catalogue choice leads.
export function catalogHref(entry: { kind: string; query?: Record<string, string> }, orgId: string, folderId: string | null) {
  if (entry.kind === "folder") return `/orgs/${orgId}/folders/new${folderId ? `?parent=${folderId}` : ""}`;
  const q = new URLSearchParams({ ...(entry.query ?? {}), ...(folderId ? { folder: folderId } : {}) }).toString();
  return `/orgs/${orgId}/${entry.kind}/new${q ? `?${q}` : ""}`;
}

// Opens the icon picker for an entry. `defaultKey` is the icon its type uses when nothing is chosen.
export function openIconPicker(t: { orgId: string; kind: string; id: string; name: string; defaultKey: string }) {
  window.dispatchEvent(new CustomEvent("mv:icon-picker", { detail: t }));
}
