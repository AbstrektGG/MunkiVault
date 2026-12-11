import { requireAdmin } from "@/lib/auth";
import { ImportTool } from "@/components/ImportTool";

export const metadata = { title: "Import" };

export default async function SettingsImportPage({ searchParams }: { searchParams: Promise<{ org?: string }> }) {
  const user = await requireAdmin();
  const sp = await searchParams;
  return (
    <>
      <section className="card card-body">
        <h2>Import from Keeper</h2>
        <p className="muted" style={{ margin: "4px 0 0" }}>Bring entries in from a Keeper JSON or CSV export, keeping folders.</p>
      </section>
      <ImportTool user={user} org={sp.org} />
    </>
  );
}
