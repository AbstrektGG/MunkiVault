import Link from "next/link";
import { min } from "drizzle-orm";
import { db } from "@/db";
import { trash } from "@/db/schema";
import { saveRetentionAction } from "@/app/settings-actions";
import { requireAdmin } from "@/lib/auth";
import { retentionSettings, RETENTION_DEFAULTS } from "@/lib/settings";
import { fmtDateTime } from "@/lib/format";
import { ActionForm, Submit } from "@/components/ui";
import { RetentionField } from "@/components/RetentionField";
import { EmptyTrashButton } from "@/components/TrashButtons";

export const metadata = { title: "Recycle bin settings" };

export default async function RecycleBinSettingsPage() {
  await requireAdmin();
  const s = await retentionSettings();
  const [count, [{ oldest }]] = await Promise.all([db.$count(trash), db.select({ oldest: min(trash.deletedAt) }).from(trash)]);
  return (
    <div className="stack" style={{ maxWidth: 820 }}>
      <section className="card">
        <div className="card-head">
          <h2>Recycle bin</h2>
          <span className="row" style={{ gap: 8 }}>
            <Link href="/trash" className="btn btn-sm">Open the recycle bin</Link>
            {count ? <EmptyTrashButton count={count} /> : null}
          </span>
        </div>
        <div className="card-body stack" style={{ gap: 16 }}>
          <p className="muted">
            Deleting an entry moves it to the recycle bin with its history, tags and attachments, until it is restored or removed for good.
            Everyone can open the bin from the account menu, and sees what was deleted from the organizations they can access.
          </p>
          <dl className="fields">
            <div><dt>In the bin now</dt><dd>{count.toLocaleString("en")} entr{count === 1 ? "y" : "ies"}</dd></div>
            <div><dt>Oldest</dt><dd>{oldest ? fmtDateTime(oldest) : "Nothing"}</dd></div>
          </dl>
          <ActionForm action={saveRetentionAction} className="stack">
            <div className="form-grid">
              <RetentionField name="binDays" label="Keep deleted entries for" unit="days" value={s.binDays} fallback={RETENTION_DEFAULTS.binDays!} max={3650}
                offLabel="Keep until emptied" help="Older entries are removed for good, once a day." />
              <RetentionField name="binMaxItems" label="Most entries kept, per organization" unit="entries" value={s.binMaxItems} fallback={RETENTION_DEFAULTS.binMaxItems!} max={100000}
                offLabel="No limit" help="Beyond this, the oldest are removed first." />
            </div>
            <div><Submit>Save and apply</Submit></div>
          </ActionForm>
          <p className="muted small">Saving applies the new limits straight away, and removal cannot be undone. Retention also runs once a day.</p>
        </div>
      </section>
    </div>
  );
}
