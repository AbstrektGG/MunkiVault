import type { ReactNode } from "react";
import { requireAdmin } from "@/lib/auth";
import { NavLink } from "@/components/ui";
import { PageHead } from "@/components/server";

export const metadata = { title: "Settings" };

// Every administrator-only setting, as tabs on one Settings page.
export default async function SettingsLayout({ children }: { children: ReactNode }) {
  await requireAdmin();
  const tabs: [string, string, boolean?][] = [
    ["/admin", "Overview", true], ["/admin/users", "Users"], ["/admin/groups", "Groups"], ["/admin/roles", "Roles"],
    ["/admin/sso", "Single sign-on"], ["/admin/security", "Security"], ["/admin/alerts", "Alerts"], ["/admin/integrations", "Integrations"], ["/admin/audit", "Audit log"],
    ["/admin/password-health", "Password health"], ["/admin/recycle-bin", "Recycle bin"], ["/admin/history", "Version history"], ["/admin/licence", "Licence and updates"], ["/admin/system", "System"],
  ];
  return (
    <div className="stack">
      <PageHead eyebrow="Administration" title="Settings" />
      <nav className="tabs settings-tabs" aria-label="Settings sections">
        {tabs.map(([href, label, exact]) => <NavLink key={href} href={href} exact={exact}>{label}</NavLink>)}
      </nav>
      {children}
    </div>
  );
}
