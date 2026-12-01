"use client";

import { EntryIcon } from "../icons";
import { openIconPicker } from "../commands";

// The icon in an entry's title. Clicking it opens the icon picker (for people who can edit).
export function EntryIconButton({ orgId, kind, id, name, defaultKey, spec, canEdit }: { orgId: string; kind: string; id: string; name: string; defaultKey: string; spec: string; canEdit: boolean }) {
  if (!canEdit) return <EntryIcon icon={spec} size={19} />;
  return (
    <button type="button" className="icon-button" title="Change icon" aria-label="Change icon" onClick={() => openIconPicker({ orgId, kind, id, name, defaultKey })}>
      <EntryIcon icon={spec} size={19} />
    </button>
  );
}
