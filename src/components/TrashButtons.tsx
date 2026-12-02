"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { RotateCcw, Trash2 } from "lucide-react";
import { emptyTrashAction, purgeTrashAction, restoreTrashAction } from "@/app/trash-actions";
import { toast } from "./commands";

// Restore and Delete forever for one recycle bin item.
export function TrashItemButtons({ id, name, canRestore, canPurge }: { id: string; name: string; canRestore: boolean; canPurge: boolean }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const restore = async () => {
    setBusy(true);
    const r = await restoreTrashAction(id);
    setBusy(false);
    if (r.error) { toast(r.error, "error"); return; }
    window.dispatchEvent(new Event("mv:tree-refresh"));
    router.refresh();
    toast(`"${name}" restored`, "ok", r.href ? { label: "Open", run: () => router.push(r.href!) } : undefined);
  };
  const purge = async () => {
    if (!window.confirm(`Delete "${name}" for good? Its history and attachments go with it. This cannot be undone.`)) return;
    setBusy(true);
    const r = await purgeTrashAction(id);
    setBusy(false);
    if (r.error) { toast(r.error, "error"); return; }
    router.refresh();
    toast(`"${name}" deleted for good`);
  };
  return (
    <div className="row" style={{ justifyContent: "flex-end" }}>
      <button type="button" className="btn btn-sm" disabled={!canRestore || busy} onClick={restore}
        title={canRestore ? undefined : "Your role does not include creating and editing here"}><RotateCcw size={13} />Restore</button>
      <button type="button" className="btn btn-sm btn-danger" disabled={!canPurge || busy} onClick={purge}
        title={canPurge ? undefined : "Your role does not include deleting here"}><Trash2 size={13} />Delete forever</button>
    </div>
  );
}

export function EmptyTrashButton({ count }: { count: number }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  return (
    <button type="button" className="btn btn-danger" disabled={busy} onClick={async () => {
      if (!window.confirm(`Delete everything in the recycle bin you are allowed to (${count} item${count === 1 ? "" : "s"}) for good? This cannot be undone.`)) return;
      setBusy(true);
      const r = await emptyTrashAction();
      setBusy(false);
      if (r.error) { toast(r.error, "error"); return; }
      router.refresh();
      toast(`${r.count} item${r.count === 1 ? "" : "s"} deleted for good`);
    }}><Trash2 size={15} />Empty recycle bin</button>
  );
}
