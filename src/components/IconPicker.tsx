"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Search, Trash2, Upload, X } from "lucide-react";
import { deleteIconImageAction, getEntryIconAction, listIconImagesAction, setEntryIconAction } from "@/app/icon-actions";
import { ICON_COLOURS, ICON_GROUPS, iconSpec, type IconChoice } from "@/lib/icon-library";
import { EntryIcon } from "./icons";
import { toast } from "./commands";
import { withBase } from "@/lib/base-path";

type Target = { orgId: string; kind: string; id: string; name: string; defaultKey: string };
type Image = { id: string; name: string; author: string | null; canDelete: boolean };
const EMPTY: IconChoice = { icon: null, color: null, imageId: null };

export function IconPicker() {
  const router = useRouter();
  const dialog = useRef<HTMLDialogElement>(null);
  const file = useRef<HTMLInputElement>(null);
  const [target, setTarget] = useState<Target | null>(null);
  const [choice, setChoice] = useState<IconChoice>(EMPTY);
  const [tab, setTab] = useState<"library" | "images">("library");
  const [q, setQ] = useState("");
  const [images, setImages] = useState<Image[]>([]);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const open = async (e: Event) => {
      const t = (e as CustomEvent).detail as Target;
      setTarget(t); setQ(""); setChoice(EMPTY);
      dialog.current?.showModal();
      const [current, imgs] = await Promise.all([getEntryIconAction(t.orgId, t.kind, t.id), listIconImagesAction()]);
      setChoice(current ?? EMPTY); setImages(imgs); setTab(current?.imageId ? "images" : "library");
    };
    window.addEventListener("mv:icon-picker", open);
    return () => window.removeEventListener("mv:icon-picker", open);
  }, []);

  const close = () => dialog.current?.close();
  async function save(next: IconChoice | null) {
    if (!target) return;
    setBusy(true);
    const r = await setEntryIconAction(target.orgId, target.kind, target.id, next);
    setBusy(false);
    if (r.error) { toast(r.error, "error"); return; }
    toast(next ? "Icon saved" : "Back to the default icon");
    close();
    window.dispatchEvent(new CustomEvent("mv:tree-refresh"));
    router.refresh();
  }
  async function upload(f: File) {
    const body = new FormData(); body.set("file", f); body.set("name", f.name);
    const r = await fetch(withBase("/api/icons"), { method: "POST", body });
    const json = (await r.json().catch(() => ({}))) as { id?: string; name?: string; error?: string };
    if (!r.ok || !json.id) { toast(json.error ?? "Could not upload the image.", "error"); return; }
    setImages([{ id: json.id, name: json.name ?? f.name, author: "You", canDelete: true }, ...images]);
    setChoice({ icon: null, color: null, imageId: json.id });
  }

  const ql = q.trim().toLowerCase();
  const groups = ICON_GROUPS.map(([g, list]) => [g, list.filter(([n]) => !ql || n.toLowerCase().includes(ql) || g.toLowerCase().includes(ql))] as const).filter(([, l]) => l.length);
  const preview = target ? iconSpec(target.defaultKey, choice) : "";

  return (
    <dialog ref={dialog} className="modal icon-picker" onClose={() => setTarget(null)} onClick={(e) => { if (e.target === dialog.current) close(); }}>
      {target ? (
        <div className="modal-body">
          <div className="modal-head">
            <div className="row" style={{ gap: 12 }}>
              <span className="icon-preview"><EntryIcon icon={preview} size={32} /></span>
              <div><div className="muted small">Icon for</div><h2>{target.name}</h2></div>
            </div>
            <button type="button" className="btn btn-ghost btn-icon" aria-label="Close" onClick={close}><X size={16} /></button>
          </div>
          <div className="kind-tabs" role="tablist" style={{ gridTemplateColumns: "1fr 1fr" }}>
            <button type="button" role="tab" aria-selected={tab === "library"} onClick={() => setTab("library")}>Icons</button>
            <button type="button" role="tab" aria-selected={tab === "images"} onClick={() => setTab("images")}>Uploaded images</button>
          </div>
          {tab === "library" ? (
            <>
              <div className="tree-search" style={{ margin: "10px 0" }}>
                <Search size={14} aria-hidden />
                <input type="search" placeholder="Search icons" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search icons" />
              </div>
              <div className="icon-grid-wrap">
                <button type="button" className={`icon-cell default${!choice.icon && !choice.imageId ? " on" : ""}`} title="Default for this type"
                  onClick={() => setChoice({ ...choice, icon: null, imageId: null })}><EntryIcon icon={iconSpec(target.defaultKey, { ...choice, icon: null, imageId: null })} size={20} /><span>Default</span></button>
                {groups.map(([g, list]) => (
                  <div key={g}>
                    <div className="icon-group">{g}</div>
                    <div className="icon-grid">
                      {list.map(([name]) => (
                        <button key={name} type="button" title={name.replace(/([a-z])([A-Z0-9])/g, "$1 $2")} aria-label={name}
                          className={`icon-cell${choice.icon === name && !choice.imageId ? " on" : ""}`} onClick={() => setChoice({ ...choice, icon: name, imageId: null })}>
                          <EntryIcon icon={iconSpec(target.defaultKey, { icon: name, color: choice.color, imageId: null })} size={20} />
                        </button>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
              <div className="label" style={{ marginTop: 12 }}>Colour</div>
              <div className="swatches">
                <button type="button" className={`swatch none${!choice.color ? " on" : ""}`} onClick={() => setChoice({ ...choice, color: null })} title="Default colour" aria-label="Default colour" />
                {ICON_COLOURS.map(([hex, label]) => (
                  <button key={hex} type="button" className={`swatch${choice.color === hex ? " on" : ""}`} style={{ background: hex }} title={label} aria-label={label}
                    onClick={() => setChoice({ ...choice, color: hex, imageId: null })} />
                ))}
                <label className="swatch custom" title="Any colour">
                  <input type="color" value={choice.color ?? "#2f6690"} onChange={(e) => setChoice({ ...choice, color: e.target.value, imageId: null })} aria-label="Custom colour" />
                </label>
              </div>
            </>
          ) : (
            <div className="stack" style={{ gap: 10, marginTop: 10 }}>
              <div className="row">
                <button type="button" className="btn btn-sm" onClick={() => file.current?.click()}><Upload size={14} />Upload an image</button>
                <span className="muted small">PNG, JPEG, WebP or GIF, up to 100 KB. Square images look best. Everyone can use uploaded images.</span>
                <input ref={file} type="file" accept="image/png,image/jpeg,image/webp,image/gif" hidden aria-label="Icon image"
                  onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) void upload(f); }} />
              </div>
              {images.length ? (
                <div className="icon-grid images">
                  {images.map((img) => (
                    <div key={img.id} className={`icon-cell image${choice.imageId === img.id ? " on" : ""}`}>
                      <button type="button" title={`${img.name}${img.author ? `, uploaded by ${img.author}` : ""}`} onClick={() => setChoice({ icon: null, color: null, imageId: img.id })}>
                        <EntryIcon icon={`img:${img.id}`} size={28} /><span>{img.name}</span>
                      </button>
                      {img.canDelete ? (
                        <button type="button" className="icon-delete" aria-label={`Delete ${img.name}`} title="Delete this image for everyone"
                          onClick={async () => {
                            if (!window.confirm(`Delete "${img.name}"? Entries using it go back to their default icon.`)) return;
                            const r = await deleteIconImageAction(img.id);
                            if (r.error) toast(r.error, "error"); else { setImages(images.filter((x) => x.id !== img.id)); if (choice.imageId === img.id) setChoice(EMPTY); }
                          }}><Trash2 size={12} /></button>
                      ) : null}
                    </div>
                  ))}
                </div>
              ) : <p className="muted">No images yet.</p>}
            </div>
          )}
          <div className="row" style={{ justifyContent: "space-between", marginTop: 16 }}>
            <button type="button" className="btn btn-ghost" disabled={busy} onClick={() => save(null)}>Use default</button>
            <div className="row">
              <button type="button" className="btn" onClick={close}>Cancel</button>
              <button type="button" className="btn btn-primary" disabled={busy} onClick={() => save(choice)}>{busy ? "Saving..." : "Save icon"}</button>
            </div>
          </div>
        </div>
      ) : null}
    </dialog>
  );
}
