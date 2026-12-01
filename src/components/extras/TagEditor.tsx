"use client";

import Link from "next/link";
import { useState } from "react";
import { Plus, Tag, X } from "lucide-react";
import { setTagsAction } from "@/app/extras-actions";
import { toast } from "../commands";

export function TagEditor({ orgId, kind, id, initial, suggestions, canEdit }: { orgId: string; kind: string; id: string; initial: string[]; suggestions: string[]; canEdit: boolean }) {
  const [tags, setTags] = useState(initial);
  const [adding, setAdding] = useState(false);
  const [value, setValue] = useState("");
  const save = async (next: string[]) => {
    const before = tags; setTags(next);
    const r = await setTagsAction(orgId, kind, id, next);
    if (r.tags) setTags(r.tags); else { setTags(before); toast(r.error ?? "Could not save tags.", "error"); }
  };
  if (!tags.length && !canEdit) return null;
  return (
    <div className="tag-row">
      <Tag size={14} className="muted" aria-hidden />
      {tags.map((t) => (
        <span key={t} className="tag">
          <Link href={`/search?q=%23${encodeURIComponent(t)}`}>#{t}</Link>
          {canEdit ? <button type="button" aria-label={`Remove tag ${t}`} onClick={() => save(tags.filter((x) => x !== t))}><X size={11} /></button> : null}
        </span>
      ))}
      {canEdit ? (adding ? (
        <form onSubmit={(e) => { e.preventDefault(); const parts = value.split(/[,\s]+/).filter(Boolean); setValue(""); setAdding(false); if (parts.length) void save([...tags, ...parts]); }}>
          <input autoFocus list="tag-suggestions" value={value} onChange={(e) => setValue(e.target.value)} onBlur={() => { if (!value) setAdding(false); }}
            placeholder="tag, another" aria-label="New tags" className="tag-input" />
          <datalist id="tag-suggestions">{suggestions.filter((s) => !tags.includes(s)).map((s) => <option key={s} value={s} />)}</datalist>
        </form>
      ) : <button type="button" className="link-btn" onClick={() => setAdding(true)}><Plus size={12} />{tags.length ? "Add" : "Add tags"}</button>) : null}
    </div>
  );
}
