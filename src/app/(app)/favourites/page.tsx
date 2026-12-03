import { requireUser } from "@/lib/auth";
import { accessibleOrgs } from "@/lib/access";
import { favouritesFor } from "@/lib/extras";
import { EntryRefList } from "@/components/EntryRefList";
import { Empty, PageHead } from "@/components/server";

export const metadata = { title: "Favourites" };

export default async function Page() {
  const user = await requireUser();
  const orgs = await accessibleOrgs(user);
  const rows = await favouritesFor(user.id, orgs.map((o) => o.id));
  return (
    <div className="stack">
      <PageHead eyebrow="Overview" back={["Dashboard", "/"]} title="Favourites" />
      <p className="muted">Entries you have starred, newest first.</p>
      <section className="card">{rows.length ? <EntryRefList rows={rows} /> : <Empty title="Star an entry to keep it here" />}</section>
    </div>
  );
}
