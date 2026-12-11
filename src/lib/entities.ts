// Field definitions for the four vault entry types. Shared by forms, detail views, history and the store.
// This file must stay free of server-only imports because client components read it.

export type Kind = "assets" | "credentials" | "certificates" | "documents" | "otp" | "items";

export type FieldKind = "text" | "textarea" | "markdown" | "select" | "secret" | "date" | "number" | "asset" | "code";

export type FieldDef = {
  name: string;
  label: string;
  kind: FieldKind;
  options?: readonly (readonly [string, string])[];
  required?: boolean;
  help?: string;
  mono?: boolean;
  wide?: boolean;
  placeholder?: string;
  multiline?: boolean; // secrets such as private keys
  copy?: boolean; // offered as "Copy <label>" in the right-click menu
  expiry?: boolean; // tracked in the dashboard's expirations
};

export type EntityDef = {
  kind: Kind;
  singular: string;
  plural: string;
  fields: FieldDef[];
  // Columns shown in list tables (besides the name).
  columns: string[];
};

export const ASSET_TYPES = [
  ["server", "Server"], ["workstation", "Workstation"], ["laptop", "Laptop"], ["vm", "Virtual machine"],
  ["firewall", "Firewall"], ["switch", "Switch"], ["router", "Router"], ["access_point", "Access point"],
  ["storage", "Storage / NAS"], ["printer", "Printer"], ["ups", "UPS"], ["cloud", "Cloud service"],
  ["application", "Application"], ["website", "Website"], ["other", "Other"],
] as const;

export const PROTOCOLS = [
  ["none", "None"], ["rdp", "RDP"], ["ssh", "SSH"], ["https", "HTTPS"], ["http", "HTTP"], ["vnc", "VNC"],
] as const;

export const CREDENTIAL_SOURCES = [
  ["none", "None"],
  ["linked", "Linked credentials"],
  ["user", "Each user's personal vault"],
  ["custom", "Enter a username and password"],
] as const;

export const DEFAULT_PORTS: Record<string, number> = { rdp: 3389, ssh: 22, https: 443, http: 80, vnc: 5900 };

const name: FieldDef = { name: "name", label: "Name", kind: "text", required: true, wide: true };
const assetRef: FieldDef = { name: "assetId", label: "Linked system", kind: "asset", help: "Optional. Shows this entry on the system's page." };

export const OTP_ALGORITHM_OPTIONS = [["SHA1", "SHA-1 (most services)"], ["SHA256", "SHA-256"], ["SHA512", "SHA-512"]] as const;
export const OTP_DIGIT_OPTIONS = [["6", "6 digits"], ["7", "7 digits"], ["8", "8 digits"]] as const;
export const OTP_PERIOD_OPTIONS = [["30", "30 seconds"], ["60", "60 seconds"], ["15", "15 seconds"], ["90", "90 seconds"]] as const;

export const ENTITIES: Record<Kind, EntityDef> = {
  assets: {
    kind: "assets", singular: "System", plural: "Systems",
    columns: ["type", "hostname", "ipAddress", "os", "status"],
    fields: [
      name,
      { name: "type", label: "Type", kind: "select", options: ASSET_TYPES, required: true },
      { name: "status", label: "Status", kind: "select", required: true, options: [["active", "Active"], ["spare", "Spare"], ["retired", "Retired"]] },
      { name: "hostname", label: "Hostname / FQDN", kind: "text", mono: true },
      { name: "ipAddress", label: "IP address", kind: "text", mono: true },
      { name: "os", label: "Operating system / firmware", kind: "text" },
      { name: "location", label: "Location", kind: "text" },
      { name: "manufacturer", label: "Manufacturer", kind: "text" },
      { name: "model", label: "Model", kind: "text" },
      { name: "serialNumber", label: "Serial number", kind: "text", mono: true },
      { name: "warrantyExpires", label: "Warranty expires", kind: "date" },
      { name: "protocol", label: "Remote connection", kind: "select", options: PROTOCOLS, required: true },
      { name: "port", label: "Port", kind: "number", help: "Leave empty for the protocol default." },
      { name: "credentialSource", label: "Credentials", kind: "select", options: CREDENTIAL_SOURCES, required: true, wide: true },
      { name: "userVaultKey", label: "Credential name in each user's personal vault", kind: "text" },
      // Credentials entered on the system itself (credentialSource "custom"), shown in the Credentials box.
      { name: "username", label: "Username", kind: "text", mono: true },
      { name: "password", label: "Password", kind: "secret" },
      { name: "notes", label: "Notes", kind: "markdown", wide: true },
    ],
  },
  credentials: {
    kind: "credentials", singular: "Credential", plural: "Credentials",
    columns: ["username", "url", "expiresAt"],
    fields: [
      name,
      { name: "username", label: "Username", kind: "text", mono: true },
      { name: "password", label: "Password", kind: "secret" },
      { name: "url", label: "URL", kind: "text", mono: true, placeholder: "https://" },
      { name: "totp", label: "One-time code (TOTP)", kind: "secret", help: "Base32 seed or otpauth:// URI. MunkiVault generates the 6 digit codes." },
      { name: "expiresAt", label: "Password expires", kind: "date" },
      { name: "notes", label: "Notes", kind: "markdown", wide: true },
    ],
  },
  certificates: {
    kind: "certificates", singular: "Certificate", plural: "Certificates",
    columns: ["host", "issuer", "notAfter"],
    fields: [
      name,
      assetRef,
      { name: "host", label: "Host", kind: "text", mono: true, help: "Used to fetch the live certificate." },
      { name: "port", label: "Port", kind: "number", placeholder: "443" },
      { name: "subject", label: "Subject", kind: "text", mono: true },
      { name: "issuer", label: "Issuer", kind: "text" },
      { name: "notBefore", label: "Valid from", kind: "date" },
      { name: "notAfter", label: "Expires", kind: "date", required: true },
      { name: "serialNumber", label: "Serial number", kind: "text", mono: true },
      { name: "fingerprint", label: "SHA-256 fingerprint", kind: "text", mono: true },
      { name: "sans", label: "Subject alternative names", kind: "textarea", mono: true, wide: true },
      { name: "notes", label: "Notes", kind: "markdown", wide: true },
    ],
  },
  otp: {
    kind: "otp", singular: "OTP", plural: "OTPs",
    columns: ["issuer", "account"],
    fields: [
      name,
      { name: "issuer", label: "Issuer / service", kind: "text", placeholder: "Microsoft" },
      { name: "account", label: "Account", kind: "text", mono: true, placeholder: "admin@contoso.onmicrosoft.com" },
      { name: "totp", label: "Setup key", kind: "secret", required: true, help: "The secret key shown under \"Can't scan the QR code?\", or an otpauth:// link. Spaces and lower case are fine." },
      { name: "algorithm", label: "Algorithm", kind: "select", options: OTP_ALGORITHM_OPTIONS, required: true },
      { name: "digits", label: "Code length", kind: "select", options: OTP_DIGIT_OPTIONS, required: true },
      { name: "period", label: "New code every", kind: "select", options: OTP_PERIOD_OPTIONS, required: true },
      { name: "url", label: "Sign-in URL", kind: "text", mono: true, placeholder: "https://" },
      { name: "notes", label: "Notes", kind: "markdown", wide: true },
    ],
  },
  items: {
    kind: "items", singular: "Entry", plural: "Other entries",
    columns: [],
    fields: [name],
  },
  documents: {
    kind: "documents", singular: "Document", plural: "Documents",
    columns: [],
    fields: [
      { ...name, label: "Title" },
      { name: "content", label: "Content", kind: "markdown", wide: true },
    ],
  },
};

export const KINDS = Object.keys(ENTITIES) as Kind[];
export const isKind = (value: string): value is Kind => (KINDS as string[]).includes(value);

export function optionLabel(field: FieldDef, value: unknown): string {
  return field.options?.find(([v]) => v === String(value))?.[1] ?? String(value ?? "");
}


// Folder icons, in the order offered when creating a folder.
export const FOLDER_ICONS = [
  ["folder", "Folder"], ["site", "Site / location"], ["servers", "Servers"], ["virtual", "Virtual hosts / VMs"],
  ["network", "Network"], ["firewall", "Routers / firewalls"], ["switches", "Switches"], ["wireless", "Wireless"],
  ["storage", "Storage / NAS"], ["workstations", "Workstations"], ["printers", "Printers"], ["ups", "UPS / power"],
  ["vpn", "VPN"], ["cloud", "Cloud"], ["passwords", "Passwords and logins"], ["documents", "Documents"],
] as const;
export type FolderIcon = (typeof FOLDER_ICONS)[number][0];

// "System" -> "system" in running text, but acronyms such as "OTP" stay as they are.
export const lowerLabel = (label: string) => (label === label.toUpperCase() ? label : label.toLowerCase());

// ---------- Additional entry types ----------
// Stored in one table ("items"); each type defines its own fields. Secret fields are encrypted.

export type ItemType = {
  type: string; label: string; category: string; description: string; fields: FieldDef[]; columns: string[];
  /** Credential entries can be linked to it, as to a system (lib/credentials.ts). */
  linkCredentials?: boolean;
};

const notes: FieldDef = { name: "notes", label: "Notes", kind: "markdown", wide: true };
const url: FieldDef = { name: "url", label: "URL", kind: "text", mono: true, placeholder: "https://" };
const username: FieldDef = { name: "username", label: "Username", kind: "text", mono: true, copy: true };
const password: FieldDef = { name: "password", label: "Password", kind: "secret" };
const expires: FieldDef = { name: "expiresAt", label: "Expires", kind: "date", expiry: true };
const title = (label = "Name"): FieldDef => ({ name: "name", label, kind: "text", required: true, wide: true });

export const CONTACT_TYPES = [
  ["default", "Default"], ["company", "Company"], ["customer", "Customer"], ["employee", "Employee"],
  ["supplier", "Supplier"], ["support", "Support"], ["family", "Family"],
] as const;

const ITEM_LIST: ItemType[] = [
  // Credential management
  { type: "api_key", label: "API key", category: "Credential management", description: "Key ID and secret for an API", columns: ["keyId", "expiresAt"], fields: [
    title(), { name: "keyId", label: "Key ID / client ID", kind: "text", mono: true, copy: true }, { name: "apiKey", label: "API key", kind: "secret" },
    { name: "apiSecret", label: "API secret", kind: "secret" }, url, expires, notes] },
  { type: "secret", label: "Secret", category: "Credential management", description: "Any sensitive value or note", columns: [], fields: [
    title(), { name: "secret", label: "Secret", kind: "secret", multiline: true }, notes] },
  { type: "connection_string", label: "Connection string", category: "Credential management", description: "Database or service connection string", columns: ["server"], fields: [
    title(), { name: "server", label: "Server / service", kind: "text", mono: true, copy: true }, { name: "connectionString", label: "Connection string", kind: "secret", multiline: true }, notes] },
  { type: "azure_sp", label: "Azure service principal", category: "Credential management", description: "Entra ID app registration with client secret", columns: ["clientId", "expiresAt"], fields: [
    title(), { name: "tenantId", label: "Tenant ID", kind: "text", mono: true, copy: true }, { name: "clientId", label: "Application (client) ID", kind: "text", mono: true, copy: true },
    { name: "clientSecret", label: "Client secret", kind: "secret" }, { name: "subscriptionId", label: "Subscription ID", kind: "text", mono: true, copy: true },
    { ...expires, label: "Secret expires" }, notes] },
  { type: "web_login", label: "Web login", category: "Credential management", description: "Website sign-in with URL", columns: ["username", "url"], linkCredentials: true, fields: [
    title(), url, username, password, notes] },
  // Keys and certificates
  { type: "ssh_key", label: "SSH key", category: "Keys and certificates", description: "Private key, passphrase and public key", columns: ["username", "fingerprint"], fields: [
    title(), username, { name: "privateKey", label: "Private key", kind: "secret", multiline: true }, { name: "passphrase", label: "Passphrase", kind: "secret" },
    { name: "publicKey", label: "Public key", kind: "textarea", mono: true, wide: true, copy: true }, { name: "fingerprint", label: "Fingerprint", kind: "text", mono: true }, notes] },
  { type: "pgp_key", label: "PGP key", category: "Keys and certificates", description: "PGP/GPG key pair", columns: ["keyId", "expiresAt"], fields: [
    title(), { name: "keyId", label: "Key ID / fingerprint", kind: "text", mono: true, copy: true }, { name: "email", label: "User ID / email", kind: "text" },
    { name: "privateKey", label: "Private key", kind: "secret", multiline: true }, { name: "passphrase", label: "Passphrase", kind: "secret" },
    { name: "publicKey", label: "Public key", kind: "textarea", mono: true, wide: true, copy: true }, expires, notes] },
  { type: "jwt", label: "JWT (JSON Web Token)", category: "Keys and certificates", description: "Bearer token with expiry", columns: ["issuer", "expiresAt"], fields: [
    title(), { name: "issuer", label: "Issuer", kind: "text" }, { name: "audience", label: "Audience", kind: "text" },
    { name: "token", label: "Token", kind: "secret", multiline: true }, expires, notes] },
  // Information
  { type: "software_license", label: "Software license / serial number", category: "Information", description: "License key, seats and renewal date", columns: ["product", "expiresAt"], fields: [
    title(), { name: "product", label: "Product", kind: "text" }, { name: "vendor", label: "Vendor", kind: "text" }, { name: "version", label: "Version", kind: "text" },
    { name: "licenseKey", label: "License key / serial number", kind: "secret" }, { name: "seats", label: "Seats", kind: "text" },
    { name: "licensedTo", label: "Licensed to", kind: "text" }, { name: "purchaseDate", label: "Purchased", kind: "date" }, { ...expires, label: "Renewal / expiry" }, notes] },
  { type: "domain", label: "Domain name", category: "Information", description: "Registrar, nameservers and renewal date", columns: ["registrar", "expiresAt"], fields: [
    title("Domain"), { name: "registrar", label: "Registrar", kind: "text" }, { name: "registrarUrl", label: "Registrar sign-in URL", kind: "text", mono: true },
    { name: "autoRenew", label: "Auto-renew", kind: "select", options: [["yes", "Yes"], ["no", "No"], ["unknown", "Unknown"]] },
    { ...expires, label: "Renewal date" }, { name: "nameservers", label: "Nameservers", kind: "textarea", mono: true, wide: true }, notes] },
  { type: "wifi", label: "Wi-Fi network", category: "Information", description: "SSID, security and passphrase", columns: ["ssid", "security"], fields: [
    title(), { name: "ssid", label: "SSID", kind: "text", mono: true, copy: true },
    { name: "security", label: "Security", kind: "select", options: [["wpa3", "WPA3"], ["wpa2", "WPA2"], ["wpa2-enterprise", "WPA2/WPA3 Enterprise"], ["open", "Open"], ["other", "Other"]] },
    { name: "wifiPassword", label: "Passphrase", kind: "secret" }, { name: "vlan", label: "VLAN", kind: "text" }, notes] },
  { type: "email_account", label: "Email account", category: "Information", description: "Mailbox and server settings", columns: ["email"], fields: [
    title(), { name: "email", label: "Email address", kind: "text", mono: true, copy: true }, username, password,
    { name: "incoming", label: "Incoming server (IMAP/POP)", kind: "text", mono: true }, { name: "outgoing", label: "Outgoing server (SMTP)", kind: "text", mono: true }, notes] },
  { type: "alarm_code", label: "Alarm code", category: "Information", description: "Alarm panel codes and monitoring details", columns: ["site", "provider"], fields: [
    title(), { name: "site", label: "Site / area", kind: "text" }, { name: "code", label: "Code", kind: "secret" }, { name: "duressCode", label: "Duress code", kind: "secret" },
    { name: "provider", label: "Monitoring provider", kind: "text" }, { name: "providerPhone", label: "Provider phone", kind: "text", copy: true },
    { name: "accountNumber", label: "Account number", kind: "text", mono: true }, notes] },
  { type: "bank", label: "Bank information", category: "Information", description: "Bank account details", columns: ["bank"], fields: [
    title(), { name: "bank", label: "Bank", kind: "text" }, { name: "accountName", label: "Account name", kind: "text" },
    { name: "branch", label: "BSB / routing / sort code", kind: "text", mono: true }, { name: "accountNumber", label: "Account number", kind: "secret" },
    { name: "swift", label: "SWIFT / BIC", kind: "text", mono: true }, { name: "pin", label: "PIN", kind: "secret" }, notes] },
  { type: "credit_card", label: "Credit card", category: "Information", description: "Card number, expiry and security code", columns: ["cardholder", "expiresAt"], fields: [
    title(), { name: "cardholder", label: "Cardholder", kind: "text" }, { name: "cardNumber", label: "Card number", kind: "secret" },
    { ...expires, label: "Expires" }, { name: "cvv", label: "Security code (CVV)", kind: "secret" }, { name: "pin", label: "PIN", kind: "secret" },
    { name: "issuer", label: "Issuer / bank", kind: "text" }, notes] },
  // Contact
  { type: "contact", label: "Contact", category: "Contact", description: "Person or company, with phone and email", columns: ["contactType", "company", "email", "phone"], fields: [
    title("Full name"), { name: "contactType", label: "Contact type", kind: "select", options: CONTACT_TYPES }, { name: "company", label: "Company", kind: "text" },
    { name: "jobTitle", label: "Job title", kind: "text" }, { name: "email", label: "Email", kind: "text", copy: true }, { name: "phone", label: "Phone", kind: "text", copy: true },
    { name: "mobile", label: "Mobile", kind: "text", copy: true }, { name: "website", label: "Website", kind: "text", mono: true },
    { name: "address", label: "Address", kind: "textarea", wide: true }, notes] },
  // VPN
  { type: "vpn", label: "VPN", category: "VPN", description: "VPN server, credentials and configuration", columns: ["vpnType", "server"], fields: [
    title(), { name: "vpnType", label: "Type", kind: "select", options: [["wireguard", "WireGuard"], ["openvpn", "OpenVPN"], ["ipsec", "IPsec / IKEv2"], ["ssl", "SSL VPN (FortiClient, AnyConnect, GlobalProtect)"], ["l2tp", "L2TP"], ["sstp", "SSTP"], ["other", "Other"]] },
    { name: "server", label: "Server / gateway", kind: "text", mono: true, copy: true }, { name: "port", label: "Port", kind: "text", mono: true },
    username, password, { name: "psk", label: "Pre-shared key", kind: "secret" }, { name: "config", label: "Configuration file", kind: "secret", multiline: true }, notes] },
  // Scripts and tools
  { type: "script", label: "Script / command", category: "Scripts and tools", description: "PowerShell, shell or batch snippet", columns: ["language"], fields: [
    title(), { name: "language", label: "Language", kind: "select", options: [["powershell", "PowerShell"], ["bash", "Bash / shell"], ["cmd", "Batch / CMD"], ["python", "Python"], ["sql", "SQL"], ["other", "Other"]] },
    { name: "script", label: "Script", kind: "code", wide: true, copy: true }, notes] },
];

export const ITEM_TYPES: Record<string, ItemType> = Object.fromEntries(ITEM_LIST.map((t) => [t.type, t]));
export const isItemType = (t: unknown): t is string => typeof t === "string" && t in ITEM_TYPES;

// Field definitions for an entry: fixed per kind, or per type for "items".
export function defFor(kind: Kind, type?: unknown): EntityDef {
  if (kind !== "items") return ENTITIES[kind];
  const t = isItemType(type) ? ITEM_TYPES[type] : null;
  if (!t) return ENTITIES.items;
  return { kind: "items", singular: t.label, plural: t.label, fields: t.fields, columns: t.columns };
}

// ---------- The "Add entry" catalogue ----------

export type CatalogEntry = { id: string; label: string; category: string; description: string; icon: string; kind: Kind | "folder"; query?: Record<string, string> };

export const CATALOG_CATEGORIES = [
  "Sessions", "Credential management", "Keys and certificates", "Information", "Contact", "Document", "VPN", "Scripts and tools", "Folder",
] as const;

export const CATALOG: CatalogEntry[] = [
  { id: "system", label: "System / device", category: "Sessions", description: "Server, network device or workstation", icon: "server", kind: "assets" },
  { id: "rdp", label: "Remote Desktop (RDP)", category: "Sessions", description: "Windows remote desktop session", icon: "server", kind: "assets", query: { protocol: "rdp", type: "server" } },
  { id: "ssh", label: "SSH session", category: "Sessions", description: "Shell on a Linux host or network device", icon: "router", kind: "assets", query: { protocol: "ssh", type: "server" } },
  { id: "vnc", label: "VNC session", category: "Sessions", description: "Screen sharing session", icon: "workstation", kind: "assets", query: { protocol: "vnc", type: "workstation" } },
  { id: "web", label: "Web interface", category: "Sessions", description: "Management page over HTTPS", icon: "website", kind: "assets", query: { protocol: "https", type: "application" } },
  { id: "credential", label: "Username and password", category: "Credential management", description: "Login with optional one-time code", icon: "credential", kind: "credentials" },
  { id: "otp", label: "One-time password (OTP)", category: "Credential management", description: "MFA authenticator code", icon: "otp", kind: "otp" },
  { id: "certificate", label: "Certificate (X.509)", category: "Keys and certificates", description: "TLS certificate with expiry tracking", icon: "certificate", kind: "certificates" },
  ...ITEM_LIST.map((t) => ({ id: t.type, label: t.label, category: t.category, description: t.description, icon: `item:${t.type}`, kind: "items" as const, query: { type: t.type } })),
  { id: "document", label: "Document", category: "Document", description: "Markdown page: runbook, notes, procedure", icon: "document", kind: "documents" },
  { id: "folder", label: "Folder", category: "Folder", description: "Group entries together", icon: "folder", kind: "folder" },
];

export const DEFAULT_FAVOURITES = ["system", "credential", "otp"];

/** Whether credentials can be linked to an entry of this kind and type: systems, and Web logins. */
export const canLinkCredentials = (kind: Kind, type?: string | null) =>
  kind === "assets" || (kind === "items" && Boolean(type && ITEM_TYPES[type]?.linkCredentials));
