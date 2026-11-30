"use client";

import Link from "next/link";
import { FolderPlus, Plus } from "lucide-react";
import { openAddEntry } from "./commands";

export function AddEntryButton({ orgId, folderId }: { orgId: string; folderId: string | null }) {
  return (
    <div className="row">
      <Link href={`/orgs/${orgId}/folders/new${folderId ? `?parent=${folderId}` : ""}`} className="btn btn-sm"><FolderPlus size={14} />New folder</Link>
      <button type="button" className="btn btn-primary btn-sm" onClick={() => openAddEntry(orgId, folderId)}><Plus size={14} />Add entry</button>
    </div>
  );
}
