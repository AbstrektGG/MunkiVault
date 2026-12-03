import Link from "next/link";
import { licenceView } from "@/lib/licence";
import { reasonText } from "@/lib/licence-rules";
import { updateStatus } from "@/lib/updates";
import { isDemo, startDemoClock } from "@/lib/demo";

// A line above every page when MunkiVault is not fully licensed, or a newer version is out.
// Everyone sees the read-only notice, since it explains why nothing can be edited; the warnings that
// only an administrator can act on (activation, grace, updates) are shown to administrators only.
export async function LicenceNotice({ isAdmin }: { isAdmin: boolean }) {
  if (isDemo()) {
    // Signed in from an earlier visit, after the vault was refilled: this page view starts the clock.
    const nextReset = await startDemoClock(false);
    const mins = Math.max(1, Math.ceil((nextReset.getTime() - Date.now()) / 60_000));
    return (
      <div className="notice-bar info" role="status">
        <span>
          <strong>Demo.</strong> Everything here is made up, and shared with everyone on your team who opens it.
          {mins ? ` It is wiped and filled again in about ${mins} minute${mins === 1 ? "" : "s"}.` : null}
        </span>
      </div>
    );
  }
  const [l, u] = await Promise.all([licenceView(), isAdmin ? updateStatus() : null]);
  const fix = isAdmin ? <Link href="/admin/licence">Open Licence and updates</Link> : <span>Ask an administrator to check the licence.</span>;
  const days = (n: number | null) => `${n} day${n === 1 ? "" : "s"}`;
  if (l.state === "unlicensed") {
    return <div className="notice-bar bad" role="alert"><strong>Read-only.</strong> {reasonText(l.reason)} You can still view, reveal, copy and export. {fix}</div>;
  }
  if (isAdmin && l.state === "activating") {
    return <div className="notice-bar warn" role="status">MunkiVault has not checked in with the licence server yet. It becomes read-only in {days(l.daysLeft)} unless a MunkiWho licence key is verified. {fix}</div>;
  }
  if (isAdmin && l.state === "grace") {
    return <div className="notice-bar warn" role="status">The licence server has not been reachable. MunkiVault becomes read-only in {days(l.daysLeft)} if it stays that way. {fix}</div>;
  }
  if (u?.available && u.latest) {
    return <div className="notice-bar info" role="status">MunkiVault {u.latest.version} is available (you have {u.current}). <Link href="/admin/licence">How to update</Link></div>;
  }
  return null;
}
