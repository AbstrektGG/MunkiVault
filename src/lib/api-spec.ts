import { defFor, ENTITIES, ITEM_TYPES, KINDS, type FieldDef } from "./entities";

// OpenAPI 3.1 description of /api/v1, built from the same field definitions the forms use.

function fieldSchema(f: FieldDef) {
  const base: Record<string, unknown> = { description: [f.label, f.help].filter(Boolean).join(". ") };
  if (f.kind === "number") return { ...base, type: ["integer", "null"] };
  if (f.kind === "date") return { ...base, type: ["string", "null"], format: "date" };
  if (f.kind === "select" && (f.name === "digits" || f.name === "period")) return { ...base, type: ["integer", "string", "null"] };
  if (f.kind === "select") return { ...base, type: ["string", "null"], enum: [...(f.options ?? []).map(([v]) => v), null] };
  if (f.kind === "asset") return { ...base, type: ["string", "null"], format: "uuid", description: `${base.description}. Id of a system (asset) in the same organization.` };
  if (f.kind === "secret") return { ...base, type: ["string", "null"], writeOnly: true, description: `${base.description}. Secret: encrypted at rest. Leave out to keep, null to clear.` };
  return { ...base, type: ["string", "null"] };
}

function inputSchema(fields: FieldDef[], extra: Record<string, unknown> = {}) {
  return {
    type: "object", additionalProperties: false,
    properties: {
      ...Object.fromEntries(fields.map((f) => [f.name, fieldSchema(f)])),
      folderId: { type: ["string", "null"], format: "uuid", description: "Folder to put the entry in; null for the top level." },
      ...extra,
    },
    required: fields.filter((f) => f.required && f.kind !== "select").map((f) => f.name),
  };
}

export function openApiSpec(origin: string) {
  const kinds = KINDS.map((k) => `\`${k}\` (${ENTITIES[k].plural})`).join(", ");
  const itemTypes = Object.values(ITEM_TYPES).map((t) => `\`${t.type}\` ${t.label}: ${t.fields.map((f) => f.name + (f.kind === "secret" ? " (secret)" : "")).join(", ")}`).join("\n- ");
  const schemas: Record<string, unknown> = {
    Error: { type: "object", properties: { error: { type: "object", properties: { code: { type: "string" }, message: { type: "string" } } } } },
    Organization: { type: "object", properties: { id: { type: "string", format: "uuid" }, name: { type: "string" }, kind: { enum: ["customer", "internal"] }, description: { type: ["string", "null"] }, createdAt: { type: "string" }, updatedAt: { type: "string" } } },
    Folder: { type: "object", properties: { id: { type: "string" }, name: { type: "string" }, parentId: { type: ["string", "null"] }, icon: { type: "string" }, path: { type: "string" } } },
    Note: { type: "object", properties: { id: { type: "string" }, title: { type: "string" }, content: { type: "string", description: "Markdown" }, position: { type: "integer" }, version: { type: "integer" }, createdAt: { type: "string" }, updatedAt: { type: "string" } } },
    Entry: {
      type: "object",
      properties: {
        id: { type: "string" }, kind: { enum: KINDS }, type: { type: "string", description: "items only" }, name: { type: "string" },
        folderId: { type: ["string", "null"] }, version: { type: "integer" }, createdAt: { type: "string" }, updatedAt: { type: "string" }, url: { type: "string" },
        fields: { type: "object", description: "Every non-secret field of the entry's kind or type." },
        secrets: { type: "object", description: "Secret fields: true/false (stored or not), or the values when include_secrets=true." },
        credentialIds: { type: "array", items: { type: "string" }, description: "assets only: linked credentials, default first." },
      },
    },
  };
  for (const k of KINDS) if (k !== "items") schemas[`${k}Input`] = inputSchema(defFor(k).fields, k === "assets" ? { credentialIds: { type: "array", items: { type: "string", format: "uuid" } } } : {});
  for (const t of Object.values(ITEM_TYPES)) schemas[`items_${t.type}Input`] = inputSchema(t.fields, { type: { const: t.type } });

  const err = (d: string) => ({ description: d, content: { "application/json": { schema: { $ref: "#/components/schemas/Error" } } } });
  const json = (ref: string, d = "OK") => ({ description: d, content: { "application/json": { schema: { $ref: `#/components/schemas/${ref}` } } } });
  const list = (ref: string) => ({ description: "A page of results", content: { "application/json": { schema: { type: "object", properties: { data: { type: "array", items: { $ref: `#/components/schemas/${ref}` } }, total: { type: "integer" }, limit: { type: "integer" }, offset: { type: "integer" } } } } } });
  const body = (schema: unknown) => ({ required: true, content: { "application/json": { schema } } });
  const p = (name: string, d: string, inn = "path", schema: unknown = { type: "string" }) => ({ name, in: inn, required: inn === "path", description: d, schema });
  const org = p("org", "Organization id");
  const kind = p("kind", `Entry kind: ${KINDS.join(", ")} (aliases: systems, passwords)`, "path", { enum: [...KINDS, "systems", "passwords"] });
  const id = p("id", "Entry id");
  const paging = [p("limit", "1 to 500, default 100", "query", { type: "integer" }), p("offset", "Default 0", "query", { type: "integer" })];
  const errors = { 401: err("Missing, invalid, expired or revoked key"), 403: err("The key or its owner lacks permission"), 404: err("Not found, or not reachable with this key"), 429: err("Rate limited") };
  const entryInput = { oneOf: [...KINDS.filter((k) => k !== "items").map((k) => ({ $ref: `#/components/schemas/${k}Input` })), ...Object.keys(ITEM_TYPES).map((t) => ({ $ref: `#/components/schemas/items_${t}Input` }))] };

  return {
    openapi: "3.1.0",
    info: {
      title: "MunkiVault API", version: "1",
      description: [
        "Create a key under Settings, API keys. Send it as `Authorization: Bearer mv_...` (or `X-API-Key`).",
        "A key acts as the administrator who created it, limited to its permissions (read, write, secrets) and, optionally, to chosen organizations. Personal vaults are never reachable.",
        "Writes are validated exactly like the web forms and saved as new versions in each entry's history. Everything is audited with the key's name.",
        `Entry kinds: ${kinds}. On create, required choice fields default to their first option.`,
        `Item types (kind \`items\`, set \`type\` on create):\n- ${itemTypes}`,
      ].join("\n\n"),
    },
    servers: [{ url: `${origin}/api/v1` }],
    security: [{ bearer: [] }],
    components: { securitySchemes: { bearer: { type: "http", scheme: "bearer" } }, schemas },
    paths: {
      "/me": { get: { summary: "The key and the account it acts as", responses: { 200: { description: "OK" }, ...errors } } },
      "/organizations": {
        get: { summary: "Organizations the key can reach", parameters: [p("q", "Name contains", "query"), ...paging], responses: { 200: list("Organization"), ...errors } },
        post: { summary: "Create an organization (write; keys not limited to organizations)", parameters: [p("allow_duplicate", "Allow a name that already exists", "query", { type: "boolean" })],
          requestBody: body({ type: "object", required: ["name"], properties: { name: { type: "string" }, kind: { enum: ["customer", "internal"] }, description: { type: "string" } } }),
          responses: { 201: json("Organization", "Created"), 409: err("Name already used"), ...errors } },
      },
      "/organizations/{org}": { get: { summary: "One organization with entry counts and your permissions", parameters: [org], responses: { 200: json("Organization"), ...errors } } },
      "/organizations/{org}/folders": {
        get: { summary: "Every folder, with its path", parameters: [org], responses: { 200: { description: "OK" }, ...errors } },
        post: { summary: "Create a folder", parameters: [org], requestBody: body({ type: "object", required: ["name"], properties: { name: { type: "string" }, parentId: { type: ["string", "null"] }, icon: { type: "string" } } }), responses: { 201: json("Folder", "Created"), ...errors } },
      },
      "/organizations/{org}/folders/{folder}": {
        get: { summary: "One folder", parameters: [org, p("folder", "Folder id")], responses: { 200: json("Folder"), ...errors } },
        patch: { summary: "Rename, move or change icon", parameters: [org, p("folder", "Folder id")], requestBody: body({ type: "object", properties: { name: { type: "string" }, parentId: { type: ["string", "null"] }, icon: { type: "string" } } }), responses: { 200: json("Folder"), ...errors } },
        delete: { summary: "Delete a folder; its contents move up one level", parameters: [org, p("folder", "Folder id")], responses: { 200: { description: "Deleted" }, ...errors } },
      },
      "/organizations/{org}/{kind}": {
        get: { summary: "List entries of a kind (no secret values)", parameters: [org, kind, p("q", "Name contains", "query"), p("folder_id", "Folder id, or root", "query"), p("type", "items: item type", "query"), p("updated_since", "ISO date-time", "query"), ...paging], responses: { 200: list("Entry"), ...errors } },
        post: { summary: "Create an entry", parameters: [org, kind], requestBody: body(entryInput), responses: { 201: json("Entry", "Created"), 400: err("Validation failed"), ...errors } },
      },
      "/organizations/{org}/{kind}/{id}": {
        get: { summary: "One entry", parameters: [org, kind, id, p("include_secrets", "Include decrypted secrets (needs the secrets permission; audited)", "query", { type: "boolean" })], responses: { 200: json("Entry"), ...errors } },
        patch: { summary: "Update fields; fields left out keep their value, null clears", parameters: [org, kind, id], requestBody: body({ allOf: [entryInput], properties: { version: { type: "integer", description: "Fail with 409 if the entry has changed since this version" } } }), responses: { 200: json("Entry"), 409: err("Version conflict"), ...errors } },
        delete: { summary: "Delete an entry (its history is kept)", parameters: [org, kind, id], responses: { 200: { description: "Deleted" }, ...errors } },
      },
      "/organizations/{org}/{kind}/{id}/otp": { get: { summary: "Current one-time code (credentials and otp; needs secrets)", parameters: [org, kind, id], responses: { 200: { description: "code, next, remaining, period, digits" }, ...errors } } },
      "/organizations/{org}/{kind}/{id}/notes": {
        get: { summary: "The entry's Markdown notes", parameters: [org, kind, id], responses: { 200: { description: "OK" }, ...errors } },
        post: { summary: "Add a note", parameters: [org, kind, id], requestBody: body({ type: "object", required: ["title"], properties: { title: { type: "string" }, content: { type: "string" } } }), responses: { 201: json("Note", "Created"), ...errors } },
      },
      "/organizations/{org}/{kind}/{id}/notes/{note}": {
        get: { summary: "One note", parameters: [org, kind, id, p("note", "Note id")], responses: { 200: json("Note"), ...errors } },
        patch: { summary: "Update a note's title or content", parameters: [org, kind, id, p("note", "Note id")], requestBody: body({ type: "object", properties: { title: { type: "string" }, content: { type: "string" }, version: { type: "integer" } } }), responses: { 200: json("Note"), 409: err("Version conflict"), ...errors } },
        delete: { summary: "Delete a note (its history is kept)", parameters: [org, kind, id, p("note", "Note id")], responses: { 200: { description: "Deleted" }, ...errors } },
      },
      "/expirations": { get: { summary: "Certificates, passwords, warranties and other dates due within N days (expired included)", parameters: [p("days", "Default 30", "query", { type: "integer" }), ...paging], responses: { 200: { description: "OK" }, ...errors } } },
    },
  };
}
