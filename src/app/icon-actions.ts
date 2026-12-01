"use server";

import { and, desc, eq } from "drizzle-orm";
import { db } from "@/db";
import { entryIcons, iconImages, users } from "@/db/schema";
import { requireUser } from "@/lib/auth";
import { audit, isUuid, requireOrg } from "@/lib/access";
import { isKind } from "@/lib/entities";
import { getEntry } from "@/lib/store";
import { iconChoice } from "@/lib/entry-icons";
import { isHexColour, isLibraryIcon, type IconChoice } from "@/lib/icon-library";

export async function getEntryIconAction(orgId: string, kind: string, id: string): Promise<IconChoice | null> {
  await requireOrg(orgId);
  return isKind(kind) && isUuid(id) ? iconChoice(kind, id) : null;
}

// Saves an entry's icon. `choice` null goes back to the default for its type.
export async function setEntryIconAction(orgId: string, kind: string, id: string, choice: IconChoice | null): Promise<{ error?: string }> {
  try {
    if (!isKind(kind) || !isUuid(id)) return { error: "Unknown entry." };
    const { user } = await requireOrg(orgId, "edit");
    const entry = await getEntry(kind, orgId, id);
    if (!entry) return { error: "This entry no longer exists." };
    const where = and(eq(entryIcons.kind, kind), eq(entryIcons.entityId, id));
    if (!choice || (!choice.icon && !choice.color && !choice.imageId)) {
      await db.delete(entryIcons).where(where);
      await audit(user, "entry.icon_changed", { orgId, entityType: kind, entityId: id, detail: `${entry.name}: default icon` });
      return {};
    }
    const icon = choice.icon && isLibraryIcon(choice.icon) ? choice.icon : null;
    const color = choice.color && isHexColour(choice.color) ? choice.color.toLowerCase() : null;
    let imageId: string | null = null;
    if (choice.imageId) {
      if (!isUuid(choice.imageId)) return { error: "Unknown image." };
      const [img] = await db.select({ id: iconImages.id }).from(iconImages).where(eq(iconImages.id, choice.imageId)).limit(1);
      if (!img) return { error: "That image no longer exists." };
      imageId = img.id;
    }
    await db.insert(entryIcons).values({ orgId, kind, entityId: id, icon, color, imageId })
      .onConflictDoUpdate({ target: [entryIcons.kind, entryIcons.entityId], set: { icon, color, imageId } });
    await audit(user, "entry.icon_changed", { orgId, entityType: kind, entityId: id, detail: `${entry.name}: ${imageId ? "uploaded image" : [icon, color].filter(Boolean).join(" ")}` });
    return {};
  } catch (err) { return { error: err instanceof Error ? err.message : "Could not save the icon." }; }
}

export async function listIconImagesAction() {
  const user = await requireUser();
  const rows = await db.select({ id: iconImages.id, name: iconImages.name, createdBy: iconImages.createdBy, author: users.name }).from(iconImages)
    .leftJoin(users, eq(users.id, iconImages.createdBy)).orderBy(desc(iconImages.createdAt)).limit(500);
  return rows.map((r) => ({ id: r.id, name: r.name, author: r.author, canDelete: r.createdBy === user.id || user.role === "admin" }));
}

// Entries that used the image go back to their default icon.
export async function deleteIconImageAction(imageId: string): Promise<{ error?: string }> {
  const user = await requireUser();
  if (!isUuid(imageId)) return { error: "Unknown image." };
  const [img] = await db.select().from(iconImages).where(eq(iconImages.id, imageId)).limit(1);
  if (!img) return {};
  if (img.createdBy !== user.id && user.role !== "admin") return { error: "Only the person who uploaded it, or an administrator, can delete it." };
  await db.delete(entryIcons).where(eq(entryIcons.imageId, imageId));
  await db.delete(iconImages).where(eq(iconImages.id, imageId));
  await audit(user, "icon_image.deleted", { detail: img.name });
  return {};
}
