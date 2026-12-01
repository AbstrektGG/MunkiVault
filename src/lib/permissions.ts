// Permissions a role can grant within an organization. Client-safe (no server imports).
export const PERMISSIONS = [
  { key: "view", label: "View entries", help: "See entries, folders and their non-secret fields, such as usernames and hostnames." },
  { key: "reveal", label: "Use secrets", help: "Reveal and copy passwords, keys and other secret fields, and generate one-time codes." },
  { key: "edit", label: "Create and edit", help: "Add, edit, move and restore entries and folders." },
  { key: "delete", label: "Delete", help: "Delete entries and folders." },
  { key: "manage", label: "Manage access", help: "Grant or remove access to this organization, and change its name." },
] as const;

export type Perm = (typeof PERMISSIONS)[number]["key"];
export const ALL_PERMS: Perm[] = PERMISSIONS.map((p) => p.key);
export const isPerm = (v: unknown): v is Perm => typeof v === "string" && (ALL_PERMS as string[]).includes(v);
export const has = (perms: readonly string[] | undefined, p: Perm) => Boolean(perms?.includes(p));

export const BUILT_IN_ROLE_IDS = {
  viewer: "00000000-0000-4000-8000-000000000001",
  viewerSecrets: "00000000-0000-4000-8000-000000000002",
  editor: "00000000-0000-4000-8000-000000000003",
  manager: "00000000-0000-4000-8000-000000000004",
} as const;
