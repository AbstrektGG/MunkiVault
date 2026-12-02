import { db } from "@/db";
import { revisions, trash } from "@/db/schema";
import { saveRetentionAction } from "@/app/settings-actions";
import { requireAdmin } from "@/lib/auth";
import { retentionSettings, RETENTION_DEFAULTS } from "@/lib/settings";
import { ActionForm, Submit } from "@/components/ui";
import { RetentionField } from "@/components/RetentionField";

export const metadata = { title: "Retention" };

export default async function RetentionPage() {
  await requireAdmin();
  const s = await retentionSettings();
  const [bin, versions] = await Promise.all([db.$count(trash), db.$count(revisions)]);
  return (
    <div className="stack" style={{ maxWidth: 820 }}>
      <ActionForm action={saveRetentionAction} className="stack">
        <section className="card">
          <div className="card-head"><h2>Recycle bin</h2><span className="muted small">{bin.toLocaleString("en")} item{bin === 1 ? "" : "s"} in it now</span></div>
          <div className="card-body stack" style={{ gap: 16 }}>
            <p className="muted">Deleted entries wait in the recycle bin, with their history, tags and attachments, until they are restored or removed for good.</p>
            <div className="form-grid">
              <RetentionField name="binDays" label="Keep deleted entries for" unit="days" value={s.binDays} fallback={RETENTION_DEFAULTS.binDays!} max={3650}
                offLabel="Keep until emptied" help="Older entries are removed for good, once a day." />
              <RetentionField name="binMaxItems" label="Most entries kept, per organization" unit="entries" value={s.binMaxItems} fallback={RETENTION_DEFAULTS.binMaxItems!} max={100000}
                offLabel="No limit" help="Beyond this, the oldest are removed first." />
            </div>
          </div>
        </section>
        <section className="card">
          <div className="card-head"><h2>Version history</h2><span className="muted small">{versions.toLocaleString("en")} version{versions === 1 ? "" : "s"} stored</span></div>
          <div className="card-body stack" style={{ gap: 16 }}>
            <p className="muted">Every save of an entry is kept as a version that can be compared and restored. The newest version of every entry is always kept, whatever these say.</p>
            <div className="form-grid">
              <RetentionField name="historyDays" label="Keep older versions for" unit="days" value={s.historyDays} fallback={365} max={36500}
                offLabel="Keep forever" help="Versions older than this are removed, once a day." />
              <RetentionField name="historyMaxVersions" label="Most versions kept per entry" unit="versions" value={s.historyMaxVersions} fallback={50} max={10000}
                offLabel="No limit" help="Beyond this, the oldest versions of an entry are removed." />
            </div>
          </div>
        </section>
        <div><Submit>Save and apply</Submit></div>
      </ActionForm>
      <p className="muted small">Saving applies the new limits straight away, and removal cannot be undone. Retention also runs once a day.</p>
    </div>
  );
}
