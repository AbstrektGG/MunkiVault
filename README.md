# MunkiVault

IT documentation and asset management for managed service providers and internal IT teams.
Organizations (customers and your own infrastructure) hold systems, credentials, certificates and
Markdown documents, with version history, per-organization access control, an audit log and
single sign-on.

## Features

| Area | What it does |
| --- | --- |
| Layout | Remote Desktop Manager style: the app menu (collapsible to an icon rail), then a tree pane showing one vault at a time with a vault picker, filter and resizable width, then the selected item's details |
| Add entry picker | Right-click anything in the tree (or use Add entry) to choose from 28 entry types grouped like Remote Desktop Manager: Sessions, Credential management, Keys and certificates, Information, Contact, Document, VPN, Scripts and tools, Folder. Search, keyboard selection, and starred favourites that also appear directly in the right-click menu |
| Entry types | System (with RDP, SSH, VNC and web presets), Username and password, OTP, Certificate, Document, plus API key, Secret, Connection string, Azure service principal, Web login, SSH key, PGP key, JWT, Software license, Domain name, Wi-Fi, Email account, Alarm code, Bank information, Credit card, Contact, VPN and Script. Each has its own fields; secret fields are encrypted, viewable and copyable from the menu; expiry dates (licenses, domains, API keys, client secrets, cards) show in the dashboard's expirations |
| Right-click menu | On any tree item: Open, Connect, Copy username, Copy password, Copy OTP, View password, View OTP, Copy host, Edit properties. Folders offer New folder and New item. Shift+F10 opens it from the keyboard. The same actions sit in each item's header |
| Device credentials | Set on the device: none, one or more linked credentials (the first is the default), or each user's personal vault. One credential can serve many devices; its page lists them under Used by. RDP files carry the username, never the password |
| Web login credentials | A Web login can link one or more credential entries (the first is the default) as well as, or instead of, its own username and password. New credential from a Web login creates one already linked. With credentials linked, its Copy username, Copy password, View password and OTP actions use the default one A credential shows every system and Web login that uses it |
| Personal vaults | Every user has a private vault that nobody else, administrators included, can open. A device set to "each user's personal vault" uses the credential with a given name from whoever is signed in, and every use is audited under that person |
| Organizations | Customers and internal infrastructure, each with its own entries, activity and access list |
| Folders | Nest folders inside an organization (sites, servers, switches, passwords and so on), each with its own icon. Any item can live in any folder. Deleting a folder moves its contents up a level |
| Systems | Servers, network gear, cloud services and more, with hostname, IP, OS, serial, warranty and Markdown notes |
| Remote connections | One click connect: downloads a `.rdp` file, or opens `ssh://`, `https://`, `vnc://` links |
| Credentials | Passwords and TOTP seeds encrypted with AES-256-GCM. Hidden until revealed, auto-hide after 30 seconds, every reveal audited |
| OTP authenticators | A dedicated OTP entry type that works as an MFA authenticator app: live codes with a countdown that roll over by themselves, and the next code shown near expiry. Set up by scanning the service's QR code (upload an image, paste a screenshot, drop a file, or capture the screen), or by typing the setup key and settings manually. Supports SHA-1, SHA-256 and SHA-512, 6 to 8 digits, and any period from 10 to 300 seconds. Credentials can carry a one-time code too |
| Authenticator page | Every code in a vault in one list, like a phone authenticator app, with a filter and click-to-copy |
| Certificates | Fetch a live certificate from any host and port, track expiry, re-check on demand |
| Expirations | On the Dashboard: certificates, passwords and warranties that are expired or due within 30, 60, 90 days or a year, across all organizations |
| Runbooks | Documentation, Runbooks: every Markdown document across your organizations in one list, filterable by title and organization, with New runbook |
| Scripts | Tools, Scripts: a script repository of every Script entry (PowerShell, shell, batch, Python, SQL) across your organizations. Search titles, notes and the script text, filter by language and organization, copy or download each as a file with the right extension, and start a new one. Each script stays in its organization's vault, with its history and access |
| Documents | Markdown editor with toolbar, split preview and sanitised rendering |
| Password generator | Password (length, character sets, skip misread characters, never repeat, also include, never use), Passphrase (2,048-word list, separator, capitalisation, digits and symbol on the end) and Readable (two words, symbol and number, for temporary passwords). Strength in bits with a time-to-guess estimate, up to 20 at once with copy all, and settings remembered per browser. Runs in the browser; also on every credential form |
| Version history | Every save is a version. Field level changes, line diffs for Markdown, one click restore |
| Access control | Per organization, grant a role to a person or to a group. Roles are sets of permissions: View entries, Use secrets (view and copy passwords, keys and one-time codes), Create and edit, Delete, Manage access. Built-in roles: Viewer, Viewer + secrets, Editor, Manager; administrators can add custom roles such as "Edit without secrets". Someone in several groups gets everything those grants allow together, and each organization's Access tab shows exactly who can do what and through which grant |
| Password health | From the Dashboard. Settings, Password health sets when a password counts as old (365 days) and the minimum length (10), and turns on the breach check. Weak (with the reason), reused, old and expired passwords across every vault you can use secrets in. Passwords are compared in memory and never shown |
| Tags, favourites, recently used | Tag any entry and search with `#tag`; star entries (or right-click) to keep them on the dashboard with the entries you opened most recently |
| Dashboard | Counts, then the five nearest expiries, favourites, recently used entries, your open checklists and changes needing attention. Each list stops at five with View all for the rest |
| Entry icons | Click an entry's icon (or right-click, Change icon) to pick from about 130 icons and a colour, or upload your own PNG, JPEG, WebP or GIF (up to 100 KB, shared with everyone). Use default puts the type's icon back |
| Related items | Link any entry to any other in the same organization, with an optional note; shown on both |
| Notes | Any number of Markdown pages inside an entry, shown as tabs: for a server, say, an IP table, DHCP ranges and installed applications. Starter templates for common pages, reorder, copy, download as `.md`, open full width, search, and full version history with diffs and restore. Needs Create and edit to change; anyone who can view the entry can read them |
| Files | Attach files to any entry (up to 25 MB each), encrypted on disk with a key derived from MUNKIVAULT_MASTER_KEY. View images, PDFs, Markdown, CSV (as a table) and text files (configs, logs, scripts) right inside the entry, stepping through them with the arrow keys. The type is worked out from the file's content, not its name, and HTML, SVG and other files that could run script are never displayed, only downloaded. Files marked "contains secrets" need Use secrets to view or download; every view and download is audited |
| Two-factor sign-in | Authenticator-app codes for local passwords, with ten one-time recovery codes, replay protection and an admin reset. Make it compulsory under Settings, Security |
| Checklists | Reusable templates for repeatable work (new starters, patching, firewall changes). Start one for an organization, assign it with a due date and a related system, tick steps (recorded with who and when), comment, add one-off steps, complete when every step is done |
| Change register | Changes per organization with a CHG number, category (standard, normal, emergency), risk, affected systems, schedule, plan, rollback and outcome. Submit, approve or reject (needs Manage access, never your own change), start, complete, fail or roll back. Editing an approved plan sends it back for approval; standard changes are pre-approved. Every step is on the change's timeline |
| Groups | Administrators create groups (for example Helpdesk, Network team) and add people; changing someone's groups changes their access everywhere at once |
| Settings | One page for administrators with tabs: Overview, Users, Groups, Roles, Single sign-on, Security, Integrations, API keys, Audit log and System (key status, database size and version, how it is installed) |
| Keeper import | Organizations, Import: upload a Keeper JSON (best) or CSV export into any vault you can edit, including My vault. Shows what it will create first, keeps Keeper's folders (inside an optional "Keeper import" folder), maps logins (with one-time codes), SSH keys, cards, bank accounts, secure notes, licences, Wi-Fi, contacts and database/server logins to matching entry types, and skips records already there. Sensitive fields with no matching field go into an extra encrypted Secret entry |
| Bitwarden / Vaultwarden import | Same page, Bitwarden tab: upload a Bitwarden or Vaultwarden .json export (best), a ".json (Encrypted)" export made with "Password protected" (enter its file password; PBKDF2 and Argon2id are both supported, and the file is decrypted in memory only), or a CSV export. Folders and organization collections become folders; logins (all their website addresses and one-time codes), cards, identities, secure notes and SSH keys map to matching entry types; hidden custom fields go into an extra encrypted Secret entry. Items in the trash are left out. "Account restricted" exports cannot be read outside Bitwarden |
| Breached passwords | Optional (Settings, Password health). Checks stored passwords against Have I Been Pwned's Pwned Passwords using its k-anonymity range API: only the first 5 characters of the SHA-1 hash are sent, with padded responses. Daily, and again after a password changes. Breached passwords are flagged on Password health |
| Alerts | Microsoft Teams (Workflows or incoming webhook, Adaptive Card), Slack (incoming webhook) and email (SMTP, signing in with a password or OAuth 2.0: Microsoft 365 app-only, Google Workspace service account, or any provider's refresh token). A daily summary of what is expired or due, changes waiting for approval, and an email to whoever is assigned a checklist. Personal vaults are never included. Test buttons per channel; the last delivery problem is shown in Settings |
| Entra ID app registrations | One connection per tenant (Settings, Integrations). Daily, MunkiVault reads app registrations with Microsoft Graph and keeps an Azure service principal entry for each one that has a client secret or certificate, with the next expiry date and a table of every credential, so they appear in the dashboard's expirations and the daily summary. Re-syncs update the same entries and keep your own notes and any secret value you stored |
| REST API | JSON API at `/api/v1` with keys created under Settings, API keys. A key acts as the administrator who made it, limited to Read, Write and Secrets permissions and optionally to chosen organizations; personal vaults are never reachable. Organizations, folders, every entry kind, notes, one-time codes and expirations. Writes go through the same validation as the forms and are saved as versions; secret values only with the Secrets permission; everything audited with the key's name; 300 requests a minute per key. Only a hash of each key is stored. OpenAPI 3.1 description at `/api/v1/openapi.json`, with PowerShell and curl examples on the Settings page |
| Single sign-on | OpenID Connect (Microsoft Entra ID, Google Workspace, Okta, Keycloak, Authentik) alongside local accounts, set up and tested under Settings, Single sign-on |
| Audit log | Sign-ins, reveals, changes, access changes and RDP downloads, with actor and IP |
| Search | Across systems, credentials, certificates, documents, entry notes and tags you can access. Secrets are never searched |
| Recycle bin | In the account menu at the bottom of the sidebar. Deleting (from an entry, or Delete in the right-click menu, with Undo) moves it to the recycle bin with its history, tags and attachments. Restore puts it back with its links; Delete forever and Empty recycle bin remove it for good. Settings, Recycle bin sets how long the bin keeps entries and how many; Settings, Version history sets how long and how many versions are kept |

## Licensing

MunkiVault is included with MunkiWho Business and Enterprise and runs on your own server only. Under Settings,
Licence and updates, enter your MunkiWho licence key: the same key your MunkiWho server uses. It is
stored encrypted, or can be set with `MUNKIVAULT_LICENSE_KEY` instead.

Every 12 hours MunkiVault sends the key and its version number to the Munki licence server
(`https://api.munkisee.com`) and nothing else. It is licensed while that key's MunkiWho licence is
active and its plan includes MunkiVault (Business and Enterprise do; Starter, Team and the trial do not).

| State | What it means |
| --- | --- |
| Licensed | The last check-in confirmed the licence |
| Activating | A key is entered but has not checked in yet. Allowed for 7 days after install |
| Licensed, server unreachable | Check-ins are failing. Keeps working for 7 days after the last good one |
| Not licensed | No key, a key without MunkiWho, or an inactive licence |

When MunkiVault is not licensed it becomes **read-only**, and it never locks anybody out of what
is already stored. Everyone can still sign in, view, reveal, copy and export. Nobody can create,
edit or delete entries, folders, organizations, access grants or checklist templates until the
licence is fixed. A banner on every page says why.

## Update notices

Every 6 hours MunkiVault asks the Munki download server for the current release
(`GET /updates/munkivault`). When a newer version exists, administrators see a notice and Settings,
Licence and updates shows the command to run (see [Updating an existing install](#updating-an-existing-install)).
MunkiVault never installs anything by itself. Set `MUNKIVAULT_UPDATE_CHECK=off` to stop checking.

## Our hosted vault

MunkiVault is self-hosted, with one exception: we run one real install ourselves, for our own
internal MunkiWho tenant. It is a normal install (live data, nothing wiped, licensed with a
MunkiWho key, its own sign-in) but private: `MUNKIVAULT_GATE_SECRET` turns on a gate in
`src/middleware.ts` that answers only requests carrying it, and only the MunkiSee app server holds it. That server serves it at
`app.munkiwho.com/munkivault/` to the tenants on its `MUNKIVAULT_CLOUD_TENANTS` list, while signed in
(MunkiSee: `api/src/services/vaultGate.js`), and MunkiWho's sidebar shows a MunkiVault link to those
tenants only.

To run it on the shared server, from this repository:

```bash
./scripts/cloud-setup.sh
```

It builds under `/munkivault`, joins the `munkisee-edge` network with no published port, keeps its
own database and attachments volumes, and prints the three settings to add to the MunkiSee app's
`.env`. Open it from MunkiWho straight away to create the administrator, and keep a copy of
`MUNKIVAULT_MASTER_KEY` from `.env.cloud` away from the server. Updates and backups are in the
comments at the top of `docker-compose.cloud.yml`.

## Locked out

If an administrator forgets their password, give the account a temporary one from the server:

```bash
docker compose exec app npm run reset-password -- you@example.com
```

Add `--clear-2fa` if the authenticator is lost as well. It signs the account out everywhere,
re-enables it if it was disabled, and records the reset in the audit log. Run it without an email
to list the administrators. For our hosted vault, run it from the MunkiVault folder with
`docker compose -f docker-compose.cloud.yml -p munkivault-cloud --env-file .env.cloud exec app npm run reset-password -- you@example.com`.
Too many wrong passwords also blocks sign-in for 15 minutes; restarting the app clears that.

## Running with npm (development)

Requires Node 22 and PostgreSQL 14 or newer.

```bash
cp .env.example .env.local
```

```bash
npm run keygen
```

Put the generated key in `MUNKIVAULT_MASTER_KEY` and set `DATABASE_URL`, then:

```bash
npm install
```

```bash
npm run db:migrate
```

```bash
npm run dev
```

Open http://localhost:3000. The first visit asks you to create the administrator account.

## Installing on a Linux server with Docker

For a server that already has Docker Engine and the Compose plugin. Either unpack the release
(`munkivault-<version>.tar.gz`, from Downloads) and run the installer in it, or copy just
`install.sh` to the server and run that: on its own it downloads the latest release from the Munki
download server and checks it against its published SHA-256 first.

```bash
sudo ./install.sh
```

It asks for the install folder (default `/opt/munkivault`), the port (default 3000), whether other
computers may reach it, and the address people will open it at; then copies MunkiVault there, writes
`.env` with a new encryption key, and builds and starts it with its own PostgreSQL. It refuses a
folder that already has an install, and a port that is already in use. Open the address straight
away to create the administrator, and keep a copy of `MUNKIVAULT_MASTER_KEY` from `.env` away from
the server.

Without questions, for scripts:

```bash
sudo ./install.sh --dir /opt/munkivault --port 3000 --bind 0.0.0.0 \
  --url https://vault.example.com --licence-key YOUR-KEY --yes
```

`--file munkivault-<version>.tar.gz` installs from a release you downloaded yourself, for a server
that cannot reach the download server. `./install.sh --help` lists every option. Afterwards it is a
normal Docker install: update with `./scripts/update.sh` in its folder (below).

## Running with Docker (recommended)

Requires Docker: on Windows, Docker Desktop with WSL integration turned on for your distro
(Settings > Resources > WSL integration).

First time, from the repository folder:

```bash
./scripts/docker-setup.sh
```

This creates `.env` (reusing `MUNKIVAULT_MASTER_KEY` from `.env.local` if you ran MunkiVault with npm
before, so existing secrets stay readable), offers to copy your existing data across, builds the image
and starts MunkiVault and its own PostgreSQL at http://localhost:3000. Both restart by themselves when
Docker starts.

To update to the latest release (from the Munki download server), one command:

```bash
./scripts/update.sh
```

It pulls the code, rebuilds and restarts. Database changes are applied automatically on start.

Backups:

```bash
./scripts/backup.sh
```

writes a compressed database dump to `backups/`. The encryption key is not in the backup: keep a copy of
`MUNKIVAULT_MASTER_KEY` from `.env` somewhere safe and separate.

Notes:

- **Corporate networks that inspect HTTPS**: put the proxy's root certificate (`.pem` or `.crt`) in
  `certs/` before building. The setup script copies `~/windows-roots.pem` there if it exists.
- **Sharing on the network**: by default MunkiVault only listens on this computer. Set
  `MUNKIVAULT_BIND=0.0.0.0` in `.env` (and put it behind HTTPS, with `APP_URL` set to the https address).
- **Logs**: `docker compose logs -f app`. **Stop**: `docker compose stop`. **Start**: `docker compose start`.
- `docker compose down -v` deletes the database volume. Take a backup first.

## Configuration

| Variable | Purpose |
| --- | --- |
| `DATABASE_URL` | PostgreSQL connection string |
| `MUNKIVAULT_MASTER_KEY` | 32 random bytes, base64. Encrypts every stored secret |
| `APP_URL` | Public base URL. Used for SSO redirects and secure cookies |
| `SESSION_HOURS` | Session lifetime, default 12. Settings, Security overrides it once saved |
| `MUNKIVAULT_REQUIRE_2FA` | `true` makes two-factor sign-in compulsory for accounts with a local password. Settings, Security overrides it once saved |
| `MUNKIVAULT_DATA_DIR` | Where encrypted attachments are stored (default `./data`; `/app/data` in Docker, on its own volume) |
| `TZ` | Timezone for displayed times, for example `Australia/Sydney` (set automatically by the Docker scripts) |
| `OIDC_ISSUER`, `OIDC_CLIENT_ID`, `OIDC_CLIENT_SECRET` | Enables single sign-on when set. Optional: you can set SSO up under Settings instead, which then takes over from these |
| `OIDC_NAME` | Label on the sign-in button |
| `OIDC_ALLOWED_DOMAINS` | Comma separated email domains allowed through SSO. Empty allows any |
| `MUNKIVAULT_API_RATE_LIMIT` | Requests a minute allowed per API key, default 300 |
| `OIDC_AUTO_PROVISION` | `true` creates an account on first SSO sign-in, `false` requires an administrator to add the user first |
| `MUNKIVAULT_LICENSE_KEY` | Your MunkiWho licence key. Optional: a key saved under Settings, Licence and updates takes over from this |
| `MUNKIVAULT_LICENSE_SERVER_URL` | The licence and download server. Default `https://api.munkisee.com`; change only when told to |
| `MUNKIVAULT_UPDATE_CHECK` | `off` stops the update check |
| `MUNKIVAULT_GATE_SECRET` | Only for an install behind the MunkiSee server (our hosted vault): answer only requests carrying this secret. Leave unset on a normal install |

### Integrations

Set up under Settings: Alerts (Teams, Slack, email and the daily summary), Integrations (Entra ID) and Password health (the breach check). Scheduled work (the daily summary, breach checks and Entra
sync) runs inside the app every few minutes; set `MUNKIVAULT_JOBS=off` to stop it, for example on a
second copy of the app pointing at the same database. The daily summary goes out at the hour you
choose in the server's timezone (`TZ`).

The server needs outbound HTTPS to whatever you turn on: your Teams or Slack webhook host, your SMTP
server, `api.pwnedpasswords.com`, `login.microsoftonline.com` and `graph.microsoft.com`. Requests go
direct (an `HTTPS_PROXY` setting is not used). If your network inspects TLS, put its root CA in
`certs/` as for npm.

For Entra ID: register an app (single tenant), add the Microsoft Graph application permission
`Application.Read.All` and grant admin consent, create a client secret, then add the tenant ID,
client ID and secret as a connection. Apps deleted in Entra ID keep their entries in MunkiVault;
delete them yourself when you no longer need them. `ENTRA_LOGIN_URL` and `ENTRA_GRAPH_URL` change the
endpoints for national clouds (for example `https://login.microsoftonline.us` and
`https://graph.microsoft.us`).

### Single sign-on with Microsoft Entra ID

1. Register an application (single tenant) in Entra ID.
2. Add a Web redirect URI: `<APP_URL>/api/auth/sso/callback` (shown with a copy button under Settings, Single sign-on).
3. Create a client secret.
4. Under Settings, Single sign-on, turn it on and enter the issuer `https://login.microsoftonline.com/<tenant-id>/v2.0`, the client ID and the secret.
   Test connection checks the issuer before you save. The secret is stored encrypted with MUNKIVAULT_MASTER_KEY.
   (Setting the `OIDC_*` variables and restarting still works; whatever is saved in Settings wins.)

Accounts created by SSO are members with no organization access until an administrator or manager
grants it. An SSO identity is only ever linked by email to an account that has no local password,
so a local account (such as the first administrator) cannot be taken over through the identity
provider. To move a local account to SSO, tick "SSO only" for it under Settings, Users.
Keep one local administrator as a break-glass account.

## Security model

- **Secrets at rest**: passwords and TOTP seeds are encrypted with AES-256-GCM before they reach the
  database. The key lives only in the server environment. This protects a stolen database or backup;
  it does not protect against someone who controls the running server. Back the key up separately:
  without it the secrets are unrecoverable.
- **Secrets in transit to the browser**: never included in pages. A reveal is an explicit, audited
  server call that requires editor access.
- **Passwords**: scrypt (N=32768, r=8, p=3). Sign-in is throttled per email and address.
- **Sessions**: random 256 bit tokens, stored hashed, `HttpOnly` and `SameSite=Lax` cookies.
- **Authorization**: every organization page and action checks the caller's permissions on the
  server. Organizations a user cannot access respond with 404. Without "Use secrets" a person can see
  entries but not reveal or copy any secret; they can still use their own personal vault credential on
  devices set up for it. Managers who are not administrators can only grant roles within their own
  permissions and cannot change their own access, so "Manage access" cannot be used to gain more.
- **Personal vaults**: only the owner can open their vault. Administrators cannot open, search or
  reveal another user's vault. Administrators can still see in the audit log that someone used
  their personal credential on a device (never the secret itself).
- **Markdown**: sanitised with DOMPurify before rendering.
- **Forms**: every form posts to its server action even before the page's JavaScript has loaded,
  so a fast submit can never fall back to a GET that would put passwords in the URL.
- **One-time codes**: OTP setup keys are encrypted like passwords and never sent to the browser.
  Codes are generated on the server; QR codes are decoded in the browser and the result goes into
  the form like typed input. Viewing codes is logged once per five minutes per person and item (a
  live code refreshes every period); every copy is logged. Live codes stop refreshing after ten
  minutes or when the tab is hidden. Keeping the MFA codes for an account in the same vault as its
  password means one compromised vault account gives both factors, so restrict access to those
  vaults accordingly.

Known limits: counter-based (HOTP) codes and Google Authenticator export QR codes are not supported
(scan each service's own QR code instead). Other limits: sign-in throttling is held in memory (per process), there is no
second factor for local accounts (use SSO with MFA at the identity provider), certificate checks run
on demand rather than on a schedule, and there are no expiry notifications yet.

## Logo

The MunkiVault mark is `src/components/Logo.tsx` (inline, so it follows light and dark themes) and
`src/app/icon.svg` (the favicon). The accent colour is taken from the logo's teal.

## Design tokens

All colours, radii, fonts and shadows are CSS variables in `src/app/tokens.css`. That file is the
single place to apply the MunkiVault design system values.

## Project layout

```
src/db/schema.ts        Tables (Drizzle ORM)
src/lib/entities.ts     Field definitions for systems, credentials, certificates and documents
src/lib/store.ts        Create, update, delete and restore with version history
src/lib/folders.ts      Folders, folder paths and the navigation tree
src/lib/access.ts       Organization access checks and audit logging
src/lib/auth.ts         Sessions and sign-in throttling
src/lib/oidc.ts         OpenID Connect sign-in
src/lib/crypto.ts       Secret encryption, password hashing, TOTP
src/app/actions.ts      Server actions (all mutations)
src/app/(app)/          Signed-in pages
```

Moving an item between folders is recorded in the audit log but does not create a new version, since
it does not change the item itself.

Adding a field to a core entry type is a column in `schema.ts`, a line in `entities.ts` and
`npm run db:generate`; forms, detail pages and history pick it up. The additional entry types
(`ITEM_TYPES` in `src/lib/entities.ts`) share one table with their fields in a JSON column, so a new
type or field there needs no migration: add it to the list and it appears in the picker.

## Updating an existing install

Updates come from the Munki download server (the admin plane), the same place the MunkiWho Linux
server updates from, never from GitHub. Settings, Licence and updates says when a new version is out.

With Docker:

```bash
./scripts/update.sh
```

With npm, stop the server (Ctrl+C), then:

```bash
./scripts/update-local.sh
```

Both ask the server for the current release, download it, check it against its published SHA-256,
back up (Docker: the database and attachments too), install it and rebuild. If the new version does
not start or build, the previous code is put back. Your `.env` files, data, backups and your own
certificates in `certs/` are kept, and the replaced code is saved in `backups/`. Add `--check` to
only see whether a newer version exists.

### Publishing a release

Raise `version` in `package.json`, commit, then:

```bash
./scripts/make-release.sh
```

Upload the file it makes, `dist/munkivault-<version>.tar.gz`, in the admin console under Downloads,
on the MunkiVault row. Installs see it within 6 hours.

## Tests

```bash
npm test
```

```bash
npm run typecheck
```
