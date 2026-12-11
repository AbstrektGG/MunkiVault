import {
  type AnyPgColumn, pgTable, uuid, text, timestamp, integer, boolean, jsonb, date, primaryKey, index, uniqueIndex,
} from "drizzle-orm/pg-core";

const id = () => uuid("id").primaryKey().defaultRandom();
const ts = (name: string) => timestamp(name, { withTimezone: true });

export const users = pgTable("users", {
  id: id(),
  email: text("email").notNull().unique(),
  name: text("name").notNull(),
  passwordHash: text("password_hash"),
  ssoSubject: text("sso_subject").unique(),
  role: text("role").notNull().default("member"), // admin | member
  disabled: boolean("disabled").notNull().default(false),
  createdAt: ts("created_at").notNull().defaultNow(),
  lastLoginAt: ts("last_login_at"),
  // Two-factor sign-in for local passwords: encrypted TOTP secret, the last time-step used (so a
  // code cannot be replayed) and hashed one-time recovery codes.
  totpSecret: text("totp_secret"),
  totpEnabled: boolean("totp_enabled").notNull().default(false),
  totpLastStep: integer("totp_last_step"),
  recoveryCodes: text("recovery_codes").array().notNull().default([]),
});

export const sessions = pgTable("sessions", {
  id: text("id").primaryKey(), // sha256 of the cookie token
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  expiresAt: ts("expires_at").notNull(),
  createdAt: ts("created_at").notNull().defaultNow(),
});

export const organizations = pgTable("organizations", {
  id: id(),
  name: text("name").notNull(),
  kind: text("kind").notNull().default("customer"), // customer | internal | personal
  description: text("description"),
  // Set only for personal vaults: the one user who can open it. Administrators cannot.
  ownerId: uuid("owner_id").references(() => users.id, { onDelete: "cascade" }),
  createdAt: ts("created_at").notNull().defaultNow(),
  updatedAt: ts("updated_at").notNull().defaultNow(),
}, (t) => [uniqueIndex("organizations_owner_idx").on(t.ownerId)]);

// Access is granted per organization, to a user or to a group, as a role. A role is a set of
// permissions (see PERMISSIONS in src/lib/permissions.ts).
export const roles = pgTable("roles", {
  id: id(),
  name: text("name").notNull().unique(),
  description: text("description"),
  permissions: text("permissions").array().notNull(),
  builtIn: boolean("built_in").notNull().default(false),
  createdAt: ts("created_at").notNull().defaultNow(),
});

export const groups = pgTable("groups", {
  id: id(),
  name: text("name").notNull().unique(),
  description: text("description"),
  createdAt: ts("created_at").notNull().defaultNow(),
});

export const groupMembers = pgTable("group_members", {
  groupId: uuid("group_id").notNull().references(() => groups.id, { onDelete: "cascade" }),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
}, (t) => [primaryKey({ columns: [t.groupId, t.userId] }), index("group_members_user_idx").on(t.userId)]);

export const grants = pgTable("grants", {
  id: id(),
  orgId: uuid("org_id").notNull().references(() => organizations.id, { onDelete: "cascade" }),
  userId: uuid("user_id").references(() => users.id, { onDelete: "cascade" }),
  groupId: uuid("group_id").references(() => groups.id, { onDelete: "cascade" }),
  roleId: uuid("role_id").notNull().references(() => roles.id, { onDelete: "restrict" }),
  createdAt: ts("created_at").notNull().defaultNow(),
}, (t) => [
  uniqueIndex("grants_org_user_idx").on(t.orgId, t.userId),
  uniqueIndex("grants_org_group_idx").on(t.orgId, t.groupId),
  index("grants_user_idx").on(t.userId),
  index("grants_group_idx").on(t.groupId),
]);

// Folders nest inside an organization; entries of any type can live in a folder or at the root.
export const folders = pgTable("folders", {
  id: id(),
  orgId: uuid("org_id").notNull().references(() => organizations.id, { onDelete: "cascade" }),
  parentId: uuid("parent_id").references((): AnyPgColumn => folders.id, { onDelete: "set null" }),
  name: text("name").notNull(),
  icon: text("icon").notNull().default("folder"),
  createdAt: ts("created_at").notNull().defaultNow(),
  updatedAt: ts("updated_at").notNull().defaultNow(),
}, (t) => [index("folders_org_idx").on(t.orgId), index("folders_parent_idx").on(t.parentId)]);

// Columns shared by every vault entry type.
const entry = () => ({
  id: id(),
  orgId: uuid("org_id").notNull().references(() => organizations.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  folderId: uuid("folder_id").references(() => folders.id, { onDelete: "set null" }),
  version: integer("version").notNull().default(1),
  createdAt: ts("created_at").notNull().defaultNow(),
  updatedAt: ts("updated_at").notNull().defaultNow(),
  updatedBy: uuid("updated_by").references(() => users.id, { onDelete: "set null" }),
});

export const assets = pgTable("assets", {
  ...entry(),
  type: text("type").notNull().default("server"),
  status: text("status").notNull().default("active"),
  hostname: text("hostname"),
  ipAddress: text("ip_address"),
  os: text("os"),
  manufacturer: text("manufacturer"),
  model: text("model"),
  serialNumber: text("serial_number"),
  location: text("location"),
  protocol: text("protocol").notNull().default("none"),
  // none | linked (credentials linked from this vault) | user (each user's personal vault, matched by name)
  // | custom (a username and password kept on the system itself)
  credentialSource: text("credential_source").notNull().default("none"),
  userVaultKey: text("user_vault_key"),
  // Only for credentialSource "custom". The password is encrypted like every other secret.
  username: text("username"),
  password: text("password"),
  port: integer("port"),
  warrantyExpires: date("warranty_expires"),
  notes: text("notes"),
}, (t) => [index("assets_org_idx").on(t.orgId)]);

export const credentials = pgTable("credentials", {
  ...entry(),
  username: text("username"),
  password: text("password"), // AES-256-GCM ciphertext
  url: text("url"),
  totp: text("totp"), // AES-256-GCM ciphertext of the base32 seed
  expiresAt: date("expires_at"),
  notes: text("notes"),
}, (t) => [index("credentials_org_idx").on(t.orgId)]);

// Authenticator (MFA) entries: a TOTP secret plus the settings needed to generate codes.
export const otps = pgTable("otps", {
  ...entry(),
  issuer: text("issuer"),
  account: text("account"),
  totp: text("totp"), // AES-256-GCM ciphertext of the base32 secret key
  algorithm: text("algorithm").notNull().default("SHA1"),
  digits: integer("digits").notNull().default(6),
  period: integer("period").notNull().default(30),
  url: text("url"),
  notes: text("notes"),
}, (t) => [index("otps_org_idx").on(t.orgId)]);

// Every other entry type (API key, SSH key, contact, VPN, domain, ...). Field values live in `data`;
// secret fields are AES-256-GCM ciphertext there. `expiresAt` and `searchText` are derived on save.
export const items = pgTable("items", {
  ...entry(),
  type: text("type").notNull(),
  data: jsonb("data").notNull().default({}).$type<Record<string, string | number | null>>(),
  expiresAt: date("expires_at"),
  searchText: text("search_text"),
}, (t) => [index("items_org_idx").on(t.orgId), index("items_expires_idx").on(t.expiresAt)]);

// A device can use several credentials and a credential can serve many devices. The lowest position is the default.
export const assetCredentials = pgTable("asset_credentials", {
  assetId: uuid("asset_id").notNull().references(() => assets.id, { onDelete: "cascade" }),
  credentialId: uuid("credential_id").notNull().references(() => credentials.id, { onDelete: "cascade" }),
  position: integer("position").notNull().default(0),
}, (t) => [primaryKey({ columns: [t.assetId, t.credentialId] }), index("asset_credentials_credential_idx").on(t.credentialId)]);

// Credentials linked to an entry of another type that signs in somewhere (Web login), like a system's.
export const itemCredentials = pgTable("item_credentials", {
  itemId: uuid("item_id").notNull().references(() => items.id, { onDelete: "cascade" }),
  credentialId: uuid("credential_id").notNull().references(() => credentials.id, { onDelete: "cascade" }),
  position: integer("position").notNull().default(0),
}, (t) => [primaryKey({ columns: [t.itemId, t.credentialId] }), index("item_credentials_credential_idx").on(t.credentialId)]);

export const certificates = pgTable("certificates", {
  ...entry(),
  assetId: uuid("asset_id").references(() => assets.id, { onDelete: "set null" }),
  host: text("host"),
  port: integer("port"),
  subject: text("subject"),
  issuer: text("issuer"),
  sans: text("sans"),
  serialNumber: text("serial_number"),
  fingerprint: text("fingerprint"),
  notBefore: date("not_before"),
  notAfter: date("not_after"),
  notes: text("notes"),
}, (t) => [index("certificates_org_idx").on(t.orgId)]);

export const documents = pgTable("documents", {
  ...entry(),
  content: text("content"),
}, (t) => [index("documents_org_idx").on(t.orgId)]);

export const revisions = pgTable("revisions", {
  id: id(),
  orgId: uuid("org_id").notNull().references(() => organizations.id, { onDelete: "cascade" }),
  entityType: text("entity_type").notNull(),
  entityId: uuid("entity_id").notNull(),
  version: integer("version").notNull(),
  action: text("action").notNull(), // create | update | restore | delete
  snapshot: jsonb("snapshot").notNull().$type<Record<string, unknown>>(),
  userId: uuid("user_id").references(() => users.id, { onDelete: "set null" }),
  createdAt: ts("created_at").notNull().defaultNow(),
}, (t) => [uniqueIndex("revisions_entity_idx").on(t.entityType, t.entityId, t.version)]);

export const auditLog = pgTable("audit_log", {
  id: id(),
  userId: uuid("user_id").references(() => users.id, { onDelete: "set null" }),
  actor: text("actor"), // email at the time of the event, kept if the user is removed
  orgId: uuid("org_id").references(() => organizations.id, { onDelete: "set null" }),
  action: text("action").notNull(),
  entityType: text("entity_type"),
  entityId: uuid("entity_id"),
  detail: text("detail"),
  ip: text("ip"),
  createdAt: ts("created_at").notNull().defaultNow(),
}, (t) => [index("audit_created_idx").on(t.createdAt), index("audit_org_idx").on(t.orgId)]);

// ---------- Procedures ----------

export type ChecklistStep = { id: string; text: string; notes?: string };
export type ChecklistRunStep = ChecklistStep & { done: boolean; doneBy?: string; doneByName?: string; doneAt?: string; comment?: string };

// Reusable lists of steps, shared across organizations.
export const checklistTemplates = pgTable("checklist_templates", {
  id: id(),
  name: text("name").notNull(),
  description: text("description"),
  steps: jsonb("steps").notNull().default([]).$type<ChecklistStep[]>(),
  createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
  createdAt: ts("created_at").notNull().defaultNow(),
  updatedAt: ts("updated_at").notNull().defaultNow(),
});

// A checklist being worked through for one organization. Steps are copied from the template at start.
export const checklistRuns = pgTable("checklist_runs", {
  id: id(),
  orgId: uuid("org_id").notNull().references(() => organizations.id, { onDelete: "cascade" }),
  templateId: uuid("template_id").references(() => checklistTemplates.id, { onDelete: "set null" }),
  name: text("name").notNull(),
  assetId: uuid("asset_id").references(() => assets.id, { onDelete: "set null" }),
  assigneeId: uuid("assignee_id").references(() => users.id, { onDelete: "set null" }),
  dueDate: date("due_date"),
  status: text("status").notNull().default("open"), // open | completed | cancelled
  steps: jsonb("steps").notNull().default([]).$type<ChecklistRunStep[]>(),
  createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
  createdAt: ts("created_at").notNull().defaultNow(),
  completedAt: ts("completed_at"),
}, (t) => [index("checklist_runs_org_idx").on(t.orgId), index("checklist_runs_status_idx").on(t.status)]);

// Change register.
export const changes = pgTable("changes", {
  id: id(),
  ref: integer("ref").generatedAlwaysAsIdentity().notNull().unique(),
  orgId: uuid("org_id").notNull().references(() => organizations.id, { onDelete: "cascade" }),
  title: text("title").notNull(),
  category: text("category").notNull().default("normal"), // standard | normal | emergency
  risk: text("risk").notNull().default("medium"), // low | medium | high
  status: text("status").notNull().default("draft"),
  description: text("description"),
  plan: text("plan"),
  rollback: text("rollback"),
  outcome: text("outcome"),
  assetIds: uuid("asset_ids").array().notNull().default([]),
  requestedBy: text("requested_by"),
  ownerId: uuid("owner_id").references(() => users.id, { onDelete: "set null" }),
  approverId: uuid("approver_id").references(() => users.id, { onDelete: "set null" }),
  approvedAt: ts("approved_at"),
  scheduledStart: ts("scheduled_start"),
  scheduledEnd: ts("scheduled_end"),
  completedAt: ts("completed_at"),
  createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
  createdAt: ts("created_at").notNull().defaultNow(),
  updatedAt: ts("updated_at").notNull().defaultNow(),
}, (t) => [index("changes_org_idx").on(t.orgId), index("changes_status_idx").on(t.status), index("changes_start_idx").on(t.scheduledStart)]);

// ---------- Entry extras: tags, favourites, recently used, related items, attachments ----------
// These refer to an entry of any kind by (kind, entityId); rows are removed when the entry is deleted.

export const entryTags = pgTable("entry_tags", {
  orgId: uuid("org_id").notNull().references(() => organizations.id, { onDelete: "cascade" }),
  kind: text("kind").notNull(),
  entityId: uuid("entity_id").notNull(),
  tag: text("tag").notNull(),
}, (t) => [primaryKey({ columns: [t.kind, t.entityId, t.tag] }), index("entry_tags_org_tag_idx").on(t.orgId, t.tag)]);

export const favourites = pgTable("favourites", {
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  orgId: uuid("org_id").notNull().references(() => organizations.id, { onDelete: "cascade" }),
  kind: text("kind").notNull(),
  entityId: uuid("entity_id").notNull(),
  createdAt: ts("created_at").notNull().defaultNow(),
}, (t) => [primaryKey({ columns: [t.userId, t.kind, t.entityId] })]);

export const recentItems = pgTable("recent_items", {
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  orgId: uuid("org_id").notNull().references(() => organizations.id, { onDelete: "cascade" }),
  kind: text("kind").notNull(),
  entityId: uuid("entity_id").notNull(),
  viewedAt: ts("viewed_at").notNull().defaultNow(),
}, (t) => [primaryKey({ columns: [t.userId, t.kind, t.entityId] }), index("recent_items_user_idx").on(t.userId, t.viewedAt)]);

export const relations = pgTable("relations", {
  id: id(),
  orgId: uuid("org_id").notNull().references(() => organizations.id, { onDelete: "cascade" }),
  aKind: text("a_kind").notNull(),
  aId: uuid("a_id").notNull(),
  bKind: text("b_kind").notNull(),
  bId: uuid("b_id").notNull(),
  note: text("note"),
  createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
  createdAt: ts("created_at").notNull().defaultNow(),
}, (t) => [uniqueIndex("relations_pair_idx").on(t.aKind, t.aId, t.bKind, t.bId), index("relations_a_idx").on(t.aId), index("relations_b_idx").on(t.bId)]);

// Files are stored encrypted on disk (MUNKIVAULT_DATA_DIR); this is their record.
export const attachments = pgTable("attachments", {
  id: id(),
  orgId: uuid("org_id").notNull().references(() => organizations.id, { onDelete: "cascade" }),
  kind: text("kind").notNull(),
  entityId: uuid("entity_id").notNull(),
  filename: text("filename").notNull(),
  contentType: text("content_type").notNull(),
  size: integer("size").notNull(),
  sha256: text("sha256").notNull(),
  // Sensitive files (the default) need "Use secrets" to download; others only "View entries".
  sensitive: boolean("sensitive").notNull().default(true),
  uploadedBy: uuid("uploaded_by").references(() => users.id, { onDelete: "set null" }),
  createdAt: ts("created_at").notNull().defaultNow(),
}, (t) => [index("attachments_entity_idx").on(t.entityId), index("attachments_org_idx").on(t.orgId)]);

// Second step of a sign-in with two-factor: the password was right, a code is still needed.
export const loginChallenges = pgTable("login_challenges", {
  id: text("id").primaryKey(), // sha256 of the cookie token
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  expiresAt: ts("expires_at").notNull(),
  attempts: integer("attempts").notNull().default(0),
});

// Settings changed in the admin Settings page. Values here win over environment variables.
export const appSettings = pgTable("app_settings", {
  key: text("key").primaryKey(),
  value: jsonb("value").notNull().$type<Record<string, unknown>>(),
  updatedAt: ts("updated_at").notNull().defaultNow(),
  updatedBy: uuid("updated_by").references(() => users.id, { onDelete: "set null" }),
});

// Icon images people uploaded, shared by everyone (for example customer logos). Small raster images only.
export const iconImages = pgTable("icon_images", {
  id: id(),
  name: text("name").notNull(),
  contentType: text("content_type").notNull(),
  data: text("data").notNull(), // base64
  size: integer("size").notNull(),
  createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
  createdAt: ts("created_at").notNull().defaultNow(),
});

// A custom icon for one entry: a library icon and/or a colour, or an uploaded image.
export const entryIcons = pgTable("entry_icons", {
  orgId: uuid("org_id").notNull().references(() => organizations.id, { onDelete: "cascade" }),
  kind: text("kind").notNull(),
  entityId: uuid("entity_id").notNull(),
  icon: text("icon"),
  color: text("color"),
  imageId: uuid("image_id").references(() => iconImages.id, { onDelete: "set null" }),
}, (t) => [primaryKey({ columns: [t.kind, t.entityId] }), index("entry_icons_org_idx").on(t.orgId)]);

// Result of the last breached-password check for one secret field. `cipherHash` is a SHA-256 of the
// stored ciphertext, so a changed password is checked again; the password itself is never stored here.
export const breachChecks = pgTable("breach_checks", {
  kind: text("kind").notNull(),
  entityId: uuid("entity_id").notNull(),
  field: text("field").notNull(),
  orgId: uuid("org_id").notNull().references(() => organizations.id, { onDelete: "cascade" }),
  cipherHash: text("cipher_hash").notNull(),
  count: integer("count").notNull(),
  checkedAt: ts("checked_at").notNull().defaultNow(),
}, (t) => [primaryKey({ columns: [t.kind, t.entityId, t.field] }), index("breach_checks_org_idx").on(t.orgId)]);

// Entries created by an integration, keyed by the outside system's id, so a sync updates them instead of adding copies.
export const integrationLinks = pgTable("integration_links", {
  source: text("source").notNull(), // for example "entra:<connection id>"
  externalId: text("external_id").notNull(),
  orgId: uuid("org_id").notNull().references(() => organizations.id, { onDelete: "cascade" }),
  kind: text("kind").notNull(),
  entityId: uuid("entity_id").notNull(),
  updatedAt: ts("updated_at").notNull().defaultNow(),
}, (t) => [primaryKey({ columns: [t.source, t.externalId] }), index("integration_links_entity_idx").on(t.kind, t.entityId)]);

// The recycle bin. A deleted entry's stored row is moved here, secrets still encrypted, and taken out of
// its table, so nothing that lists or searches the vault sees it. What depends on it by id (tags,
// attachments, favourites, version history) is left where it is, so restoring puts it all back;
// emptying the bin, or its retention running out, removes those too. See lib/trash.ts.
export type TrashLinks = {
  // A system's or Web login's linked credentials, in order; or the systems and Web logins a credential was linked to.
  credentialIds?: string[];
  assetIds?: string[];
  itemIds?: string[];
  // Certificates and checklists that pointed at a deleted system (their link is cleared on delete).
  linkedCertificates?: string[];
  checklistRuns?: string[];
};

export const trash = pgTable("trash", {
  id: id(),
  orgId: uuid("org_id").notNull().references(() => organizations.id, { onDelete: "cascade" }),
  kind: text("kind").notNull(),
  entityId: uuid("entity_id").notNull(),
  name: text("name").notNull(),
  type: text("type"),
  // No foreign key: the folder may be deleted while the entry waits. It is restored to the top level then.
  folderId: uuid("folder_id"),
  row: jsonb("row").notNull().$type<Record<string, unknown>>(),
  links: jsonb("links").notNull().default({}).$type<TrashLinks>(),
  deletedBy: uuid("deleted_by").references(() => users.id, { onDelete: "set null" }),
  deletedAt: ts("deleted_at").notNull().defaultNow(),
}, (t) => [index("trash_org_idx").on(t.orgId, t.deletedAt), uniqueIndex("trash_entity_idx").on(t.kind, t.entityId)]);

// Keys for the REST API (/api/v1). Only a SHA-256 of the key is stored; the key is shown once when created.
// A key acts as the person who created it, narrowed by its scopes and (optionally) a list of organizations.
export const apiKeys = pgTable("api_keys", {
  id: id(),
  name: text("name").notNull(),
  prefix: text("prefix").notNull(), // first characters, to recognise a key in lists and logs
  hash: text("hash").notNull().unique(),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  scopes: jsonb("scopes").notNull().$type<string[]>(), // read | secrets | write
  orgIds: jsonb("org_ids").$type<string[] | null>(), // null: every organization the person can access
  expiresAt: ts("expires_at"),
  lastUsedAt: ts("last_used_at"),
  lastUsedIp: text("last_used_ip"),
  revokedAt: ts("revoked_at"),
  createdAt: ts("created_at").notNull().defaultNow(),
});

// Markdown pages kept inside an entry (for example "IP table", "DHCP ranges", "Installed applications").
// Each save is a version in `revisions` with entity type "notes".
export const entryNotes = pgTable("entry_notes", {
  id: id(),
  orgId: uuid("org_id").notNull().references(() => organizations.id, { onDelete: "cascade" }),
  kind: text("kind").notNull(),
  entityId: uuid("entity_id").notNull(),
  title: text("title").notNull(),
  content: text("content").notNull().default(""),
  position: integer("position").notNull().default(0),
  version: integer("version").notNull().default(1),
  createdAt: ts("created_at").notNull().defaultNow(),
  updatedAt: ts("updated_at").notNull().defaultNow(),
  updatedBy: uuid("updated_by").references(() => users.id, { onDelete: "set null" }),
}, (t) => [index("entry_notes_entity_idx").on(t.kind, t.entityId), index("entry_notes_org_idx").on(t.orgId)]);
