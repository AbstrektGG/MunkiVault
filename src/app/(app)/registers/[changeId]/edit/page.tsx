import { notFound } from "next/navigation";
import { asc, eq } from "drizzle-orm";
import { db } from "@/db";
import { assets, changes } from "@/db/schema";
import { isUuid, requireOrg } from "@/lib/access";
import { activeUsers } from "@/lib/procedures-server";
import { changeRef } from "@/lib/procedures";
import { toLocalInput } from "@/lib/format";
import { ChangeForm } from "@/components/procedures/ChangeForm";
import { PageHead } from "@/components/server";

export default async function EditChange({ params }: { params: Promise<{ changeId: string }> }) {
  const { changeId } = await params;
  if (!isUuid(changeId)) notFound();
  const [c] = await db.select().from(changes).where(eq(changes.id, changeId)).limit(1);
  if (!c) notFound();
  const { user } = await requireOrg(c.orgId, "edit");
  const [systems, people] = await Promise.all([
    db.select({ id: assets.id, name: assets.name }).from(assets).where(eq(assets.orgId, c.orgId)).orderBy(asc(assets.name)),
    activeUsers(),
  ]);
  return (
    <div className="stack" style={{ maxWidth: 980 }}>
      <PageHead title={`Edit ${changeRef(c.ref)}`} crumbs={[["Change register", "/registers"], [changeRef(c.ref), `/registers/${c.id}`]]} />
      <ChangeForm orgId={c.orgId} systems={systems} people={people} me={user.id} cancelHref={`/registers/${c.id}`}
        change={{ ...c, start: toLocalInput(c.scheduledStart), end: toLocalInput(c.scheduledEnd) }} />
    </div>
  );
}
