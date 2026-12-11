import { accessibleOrgs, permsForOrgs } from "@/lib/access";
import type { User } from "@/lib/auth";
import { KeeperImport } from "@/components/KeeperImport";

// The Keeper export steps and the import form, shared by Settings > Import and the /import page.
export async function ImportTool({ user, org }: { user: User; org?: string }) {
  const orgs = await accessibleOrgs(user);
  const perms = await permsForOrgs(user, orgs);
  const vaults = orgs.filter((o) => perms[o.id]?.includes("edit"))
    .map((o) => ({ id: o.id, name: o.ownerId ? "My vault (private)" : o.name, personal: Boolean(o.ownerId) }))
    .sort((a, b) => Number(b.personal) - Number(a.personal) || a.name.localeCompare(b.name));
  return (
    <>
      <section className="card card-body">
        <h2 style={{ marginBottom: 8 }}>1. Export from Keeper</h2>
        <ol className="plain-list numbered">
          <li>In the Keeper web vault or desktop app: your account menu, <strong>Settings</strong>, <strong>Export</strong>.</li>
          <li>Choose <strong>JSON</strong> (best: keeps record types, one-time codes and custom fields). CSV also works for simple logins.</li>
          <li>Keeper Commander users can run <span className="mono">export --format json keeper.json</span>.</li>
        </ol>
        <p className="muted small" style={{ marginTop: 8 }}>The export holds every password in plain text. Delete it once the import is done. File attachments are not part of Keeper&apos;s export; add those again on each entry.</p>
      </section>
      <KeeperImport vaults={vaults} initialOrg={vaults.some((v) => v.id === org) ? org! : vaults[0]?.id ?? ""} />
    </>
  );
}
