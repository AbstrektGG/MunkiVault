import type { ReactNode } from "react";
import { cookies } from "next/headers";
import { Search } from "lucide-react";
import { requireUser } from "@/lib/auth";
import { redirect } from "next/navigation";
import { needs2faSetup } from "@/lib/twofactor";
import { accessibleOrgs, permsForOrgs } from "@/lib/access";
import { ensurePersonalVault } from "@/lib/vault";
import { AppNav } from "@/components/AppNav";
import { TreePanel } from "@/components/TreePanel";
import { Overlays } from "@/components/Overlays";
import { AddEntryPicker } from "@/components/AddEntryPicker";
import { IconPicker } from "@/components/IconPicker";
import { LicenceNotice } from "@/components/LicenceNotice";
import { withBase } from "@/lib/base-path";

export const dynamic = "force-dynamic";

export default async function AppLayout({ children }: { children: ReactNode }) {
  const user = await requireUser();
  if (await needs2faSetup(user)) redirect("/setup-2fa");
  const vault = await ensurePersonalVault(user);
  const orgs = await accessibleOrgs(user);
  const perms = await permsForOrgs(user, orgs);
  const collapsed = (await cookies()).get("mv_sidebar")?.value === "collapsed";
  return (
    <div className="shell">
      <AppNav user={{ name: user.name, email: user.email, isAdmin: user.role === "admin" }} vaultId={vault.id} initialCollapsed={collapsed} />
      <TreePanel personalId={vault.id} vaults={orgs.filter((o) => perms[o.id]).map((o) => ({ id: o.id, name: o.name, kind: o.kind, perms: perms[o.id] }))} />
      <div className="main">
        <LicenceNotice isAdmin={user.role === "admin"} />
        <header className="topbar">
          <form action={withBase("/search")} className="search" role="search">
            <Search size={15} />
            <input type="search" name="q" placeholder="Search systems, credentials, certificates, documents and tags" aria-label="Search" />
          </form>
        </header>
        <div className="content">{children}</div>
      </div>
      <Overlays />
      <AddEntryPicker />
      <IconPicker />
    </div>
  );
}
