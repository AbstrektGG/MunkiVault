"use server";

import { revalidatePath } from "next/cache";
import { requireAdmin } from "@/lib/auth";
import { audit, isUuid } from "@/lib/access";
import { createApiKey, isScope, revokeApiKey } from "@/lib/api-keys";

export type KeyState = { error?: string; token?: string; name?: string } | null;

const EXPIRY_DAYS = new Set(["30", "90", "180", "365", "730", "never"]);

export async function createApiKeyAction(_prev: KeyState, form: FormData): Promise<KeyState> {
  try {
    const admin = await requireAdmin();
    const scopes = form.getAll("scopes").map(String).filter(isScope);
    const orgIds = form.get("orgMode") === "some" ? form.getAll("orgIds").map(String).filter(isUuid) : null;
    const exp = String(form.get("expires") ?? "365");
    if (!EXPIRY_DAYS.has(exp)) return { error: "Choose when the key expires." };
    const expiresAt = exp === "never" ? null : new Date(Date.now() + Number(exp) * 86_400_000);
    const { key, token } = await createApiKey({ name: String(form.get("name") ?? ""), userId: admin.id, scopes, orgIds, expiresAt });
    await audit(admin, "api_key.created", { detail: `${key.name} (${key.prefix}...): ${scopes.join(", ")}; ${orgIds ? `${orgIds.length} organization(s)` : "all organizations"}` });
    revalidatePath("/admin/api");
    return { token, name: key.name };
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Could not create the key." };
  }
}

export async function revokeApiKeyAction(id: string) {
  const admin = await requireAdmin();
  if (!isUuid(id)) return;
  const key = await revokeApiKey(id);
  if (key) await audit(admin, "api_key.revoked", { detail: `${key.name} (${key.prefix}...)` });
  revalidatePath("/admin/api");
}
