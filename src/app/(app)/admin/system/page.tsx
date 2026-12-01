import { sql } from "drizzle-orm";
import { db } from "@/db";
import { requireAdmin } from "@/lib/auth";
import { masterKeyConfigured } from "@/lib/crypto";

export default async function SystemPage() {
  await requireAdmin();
  const keyOk = masterKeyConfigured();
  const appUrl = (process.env.APP_URL ?? "http://localhost:3000").replace(/\/$/, "");
  const [{ size, version }] = await db.execute<{ size: string; version: string }>(sql`select pg_size_pretty(pg_database_size(current_database())) as size, current_setting('server_version') as version`);
  const rows: [string, string, string?][] = [
    ["Encryption key", keyOk ? "Loaded" : "Missing", keyOk ? "Passwords, secrets and files are encrypted with MUNKIVAULT_MASTER_KEY. Keep a copy somewhere safe and separate from your backups." : "Set MUNKIVAULT_MASTER_KEY to 32 random bytes, base64 encoded."],
    ["Address", appUrl, appUrl.startsWith("https://") ? "Cookies are marked Secure." : "Plain http: fine when used only on this computer. Put it behind HTTPS before sharing it on a network."],
    ["Timezone", process.env.TZ || Intl.DateTimeFormat().resolvedOptions().timeZone, "Used for times shown on pages and change schedules. Set TZ to change it."],
    ["Attachments folder", process.env.MUNKIVAULT_DATA_DIR || "./data", "Encrypted files. Included by scripts/backup.sh when running in Docker."],
    ["Database", `PostgreSQL ${version}, ${size}`],
    ["Running in", process.env.MUNKIVAULT_DATA_DIR === "/app/data" ? "Docker" : "npm"],
  ];
  return (
    <section className="card card-body" style={{ maxWidth: 900 }}>
      <dl className="fields">
        {rows.map(([label, value, help]) => (
          <div key={label} className="wide"><dt>{label}</dt><dd><span className={label === "Encryption key" ? `badge ${keyOk ? "badge-ok" : "badge-expired"}` : undefined}>{value}</span>{help ? <div className="muted small">{help}</div> : null}</dd></div>
        ))}
      </dl>
    </section>
  );
}
