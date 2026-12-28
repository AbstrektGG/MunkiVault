import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { accessibleOrgs, permsForOrgs } from "@/lib/access";
import { ImportForm } from "@/components/ImportForm";
import { PageHead } from "@/components/server";

export const metadata = { title: "Import" };

const APPS = { keeper: "Keeper", bitwarden: "Bitwarden" } as const;

export default async function ImportPage({ searchParams }: { searchParams: Promise<{ org?: string; from?: string }> }) {
  const user = await requireUser();
  const sp = await searchParams;
  const source = sp.from === "bitwarden" ? "bitwarden" : "keeper";
  const orgs = await accessibleOrgs(user);
  const perms = await permsForOrgs(user, orgs);
  const vaults = orgs.filter((o) => perms[o.id]?.includes("edit"))
    .map((o) => ({ id: o.id, name: o.ownerId ? "My vault (private)" : o.name, personal: Boolean(o.ownerId) }))
    .sort((a, b) => Number(b.personal) - Number(a.personal) || a.name.localeCompare(b.name));
  const tab = (to: keyof typeof APPS, label: string) => (
    <Link href={`/import?from=${to}${sp.org ? `&org=${encodeURIComponent(sp.org)}` : ""}`} aria-current={source === to ? "page" : undefined}>{label}</Link>
  );
  return (
    <div className="stack" style={{ maxWidth: 860 }}>
      <PageHead eyebrow="Vault" back={["Organizations", "/orgs"]} title={`Import from ${APPS[source]}`} />
      <nav className="tabs" aria-label="Import from">
        {tab("keeper", "Keeper")}
        {tab("bitwarden", "Bitwarden or Vaultwarden")}
      </nav>
      {source === "bitwarden" ? (
        <section className="card card-body">
          <h2 style={{ marginBottom: 8 }}>1. Export from Bitwarden or Vaultwarden</h2>
          <ol className="plain-list numbered">
            <li>In the web vault: <strong>Tools</strong>, <strong>Export vault</strong> (for an organization: the organization&apos;s <strong>Settings</strong>, <strong>Export vault</strong>). In the desktop app: <strong>File</strong>, <strong>Export vault</strong>.</li>
            <li>Choose <strong>.json</strong> (best: keeps cards, identities, SSH keys, custom fields and one-time codes). CSV only carries logins and notes.</li>
            <li>To keep the file encrypted on its way here, choose <strong>.json (Encrypted)</strong>, then <strong>Password protected</strong>, and enter the same file password below. &quot;Account restricted&quot; exports cannot be read outside Bitwarden.</li>
            <li>The Bitwarden CLI works too: <span className="mono">bw export --format json</span> (or <span className="mono">--format encrypted_json --password ...</span>).</li>
          </ol>
          <p className="muted small" style={{ marginTop: 8 }}>
            Folders and organization collections become folders here. Items in the trash, attachments, passkeys and password history are not part of the import.
            An unencrypted export holds every password in plain text: delete it once the import is done.
          </p>
        </section>
      ) : (
        <section className="card card-body">
          <h2 style={{ marginBottom: 8 }}>1. Export from Keeper</h2>
          <ol className="plain-list numbered">
            <li>In the Keeper web vault or desktop app: your account menu, <strong>Settings</strong>, <strong>Export</strong>.</li>
            <li>Choose <strong>JSON</strong> (best: keeps record types, one-time codes and custom fields). CSV also works for simple logins.</li>
            <li>Keeper Commander users can run <span className="mono">export --format json keeper.json</span>.</li>
          </ol>
          <p className="muted small" style={{ marginTop: 8 }}>The export holds every password in plain text. Delete it once the import is done. File attachments are not part of Keeper&apos;s export; add those again on each entry.</p>
        </section>
      )}
      <ImportForm key={source} source={source} app={APPS[source]} vaults={vaults} initialOrg={vaults.some((v) => v.id === sp.org) ? sp.org! : vaults[0]?.id ?? ""} />
    </div>
  );
}
