import { requireUser } from "@/lib/auth";
import { ImportTool } from "@/components/ImportTool";
import { PageHead } from "@/components/server";

export const metadata = { title: "Import" };

// Kept for people who can edit a vault but are not administrators (linked from Organizations).
export default async function ImportPage({ searchParams }: { searchParams: Promise<{ org?: string }> }) {
  const user = await requireUser();
  const sp = await searchParams;
  return (
    <div className="stack" style={{ maxWidth: 860 }}>
      <PageHead eyebrow="Vault" back={["Organizations", "/orgs"]} title="Import from Keeper" />
      <ImportTool user={user} org={sp.org} />
    </div>
  );
}
