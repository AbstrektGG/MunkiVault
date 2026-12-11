"use client";

import { useEffect, useRef, useState } from "react";
import {
  Bold, BookOpen, Code, Columns2, FileSymlink, Heading1, Heading2, Heading3, Highlighter, Info, Italic, Link2,
  List, ListChecks, ListOrdered, Minus, PenLine, Quote, SquareCode, Strikethrough, Table,
} from "lucide-react";
import { EditorState, Compartment, type StateEffectType } from "@codemirror/state";
import { EditorView, keymap, drawSelection, placeholder as placeholderExt } from "@codemirror/view";
import { defaultKeymap, history, historyKeymap, indentWithTab } from "@codemirror/commands";
import { indentUnit, syntaxHighlighting, HighlightStyle } from "@codemirror/language";
import { markdown, markdownLanguage } from "@codemirror/lang-markdown";
import { autocompletion, closeBrackets, closeBracketsKeymap, completionKeymap } from "@codemirror/autocomplete";
import { search, searchKeymap } from "@codemirror/search";
import { tags as t } from "@lezer/highlight";
// The editor engine is MunkiWho's Scratchpad editor, shared as plain JavaScript (src/lib/md).
import { OBSIDIAN_EXTENSIONS } from "@/lib/md/markdownSyntax";
import { linkKey } from "@/lib/md/markdownNote";
import { livePreview, setMode as setModeEffect, knownNotes, editorHooks } from "@/lib/md/livePreview";

// Defined in plain JavaScript, so its value type is stated here.
const setMode = setModeEffect as unknown as StateEffectType<"live" | "source" | "reading">;
import { commands, formattingKeymap, formatsAt, wikiLinkCompletions, slashCompletions } from "@/lib/md/commands";
import { searchEntriesAction } from "@/app/extras-actions";
import { withBase } from "@/lib/base-path";

// A Markdown editor in the manner of Obsidian, on CodeMirror 6 (what Obsidian is built on):
//
//   Live      formatted as you type; the Markdown shows only on the line you are editing
//   Source    the plain Markdown, highlighted
//   Reading   formatted throughout, not editable (task boxes still tick)
//
// Plus [[links]] to other entries in the same organization (type [[ for suggestions), #tags,
// ==highlights==, callouts (> [!warning]), tables, task lists, / for a menu of blocks, Obsidian's
// keyboard shortcuts and find (Ctrl+F). The text stays plain Markdown, so it reads anywhere.
//
// It replaces a textarea in a form: the value is posted through a hidden input named `name`.

type Mode = "live" | "source" | "reading";
type Formats = { block: string; marks: Set<string> };
type Entry = { name: string; href: string };

const highlight = HighlightStyle.define([
  { tag: t.processingInstruction, color: "var(--mv-text-faint)" },
  { tag: t.heading, fontWeight: "700" },
  { tag: t.strong, fontWeight: "700" },
  { tag: t.emphasis, fontStyle: "italic" },
  { tag: t.strikethrough, textDecoration: "line-through" },
  { tag: t.link, color: "var(--mv-accent)" },
  { tag: t.url, color: "var(--mv-text-faint)" },
  { tag: t.monospace, fontFamily: "var(--mv-font-mono)", fontSize: "0.9em" },
  { tag: t.quote, color: "var(--mv-text-muted)" },
  { tag: t.labelName, color: "var(--mv-accent)" },
  { tag: t.special(t.content), backgroundColor: "color-mix(in srgb, var(--mv-warning-fill) 25%, transparent)" },
  { tag: t.contentSeparator, color: "var(--mv-text-faint)" },
]);

const TOOLS: { cmd: string; label: string; icon: typeof Bold; mark?: string; block?: string }[][] = [
  [
    { cmd: "h1", label: "Heading 1", icon: Heading1, block: "h1" },
    { cmd: "h2", label: "Heading 2", icon: Heading2, block: "h2" },
    { cmd: "h3", label: "Heading 3", icon: Heading3, block: "h3" },
  ],
  [
    { cmd: "bold", label: "Bold (Ctrl+B)", icon: Bold, mark: "bold" },
    { cmd: "italic", label: "Italic (Ctrl+I)", icon: Italic, mark: "italic" },
    { cmd: "strike", label: "Strikethrough (Ctrl+Shift+X)", icon: Strikethrough, mark: "strike" },
    { cmd: "highlight", label: "Highlight (Ctrl+Shift+H)", icon: Highlighter, mark: "highlight" },
    { cmd: "code", label: "Inline code (Ctrl+`)", icon: Code, mark: "code" },
  ],
  [
    { cmd: "link", label: "Link (Ctrl+K)", icon: Link2, mark: "link" },
    { cmd: "wikilink", label: "Link to an entry ([[ ]])", icon: FileSymlink },
  ],
  [
    { cmd: "bullet", label: "Bulleted list", icon: List, block: "bullet" },
    { cmd: "ordered", label: "Numbered list", icon: ListOrdered, block: "ordered" },
    { cmd: "task", label: "Task list (Ctrl+Enter ticks)", icon: ListChecks, block: "task" },
    { cmd: "quote", label: "Quote", icon: Quote, block: "quote" },
  ],
  [
    { cmd: "callout", label: "Callout", icon: Info },
    { cmd: "table", label: "Table", icon: Table },
    { cmd: "codeBlock", label: "Code block", icon: SquareCode },
    { cmd: "divider", label: "Divider", icon: Minus },
  ],
];

const MODES: [Mode, string, typeof Bold][] = [["live", "Live", PenLine], ["source", "Source", Columns2], ["reading", "Reading", BookOpen]];

export function MarkdownEditor({ name, defaultValue = "", rows = 14, orgId, placeholder = "Write in Markdown. Type / for blocks, [[ to link an entry." }: {
  name: string; defaultValue?: string; rows?: number; orgId?: string; placeholder?: string;
}) {
  const [value, setValue] = useState(defaultValue);
  const [mode, setModeState] = useState<Mode>("live");
  const [formats, setFormats] = useState<Formats>({ block: "p", marks: new Set() });
  const host = useRef<HTMLDivElement>(null);
  const view = useRef<EditorView | null>(null);
  const entries = useRef<Entry[]>([]);
  const parts = useRef({ editable: new Compartment(), known: new Compartment() });

  // Entries in the same organization, for [[link]] suggestions and for opening a link.
  useEffect(() => {
    if (!orgId) return;
    let alive = true;
    searchEntriesAction(orgId, "").then((rows) => {
      if (!alive) return;
      entries.current = rows.map((r) => ({ name: r.name, href: `/orgs/${r.orgId}/${r.kind}/${r.entityId}` }));
      view.current?.dispatch({ effects: parts.current.known.reconfigure(knownNotes.of(new Set(entries.current.map((e) => linkKey(e.name))))) });
    }).catch(() => { /* suggestions are a convenience */ });
    return () => { alive = false; };
  }, [orgId]);

  useEffect(() => {
    // Opens in a new tab, so a half-written form is never lost.
    const open = (href: string) => window.open(withBase(href), "_blank", "noopener");
    const openNote = (title: string) => {
      const hit = entries.current.find((e) => linkKey(e.name) === linkKey(title));
      open(hit ? hit.href : `/search?q=${encodeURIComponent(title)}`);
    };
    const state = EditorState.create({
      doc: defaultValue,
      extensions: [
        history(),
        drawSelection(),
        EditorView.lineWrapping,
        indentUnit.of("\t"),
        EditorState.tabSize.of(4),
        markdown({ base: markdownLanguage, extensions: OBSIDIAN_EXTENSIONS }),
        syntaxHighlighting(highlight),
        closeBrackets(),
        autocompletion({ override: [wikiLinkCompletions(() => entries.current.map((e) => e.name)), slashCompletions()], icons: false }),
        search({ top: true }),
        keymap.of([...formattingKeymap, ...closeBracketsKeymap, ...completionKeymap, ...searchKeymap, ...historyKeymap, indentWithTab, ...defaultKeymap]),
        placeholderExt(placeholder),
        livePreview(),
        parts.current.editable.of(EditorView.editable.of(true)),
        parts.current.known.of(knownNotes.of(new Set())),
        editorHooks.of({ canEdit: true, openNote, openTag: (tag: string) => open(`/search?q=${encodeURIComponent(`#${tag}`)}`) }),
        EditorView.updateListener.of((u) => {
          if (u.docChanged) setValue(u.state.doc.toString());
          if (u.docChanged || u.selectionSet) setFormats(formatsAt(u.state));
        }),
        EditorView.contentAttributes.of({ id: name, "aria-multiline": "true", spellcheck: "true" }),
      ],
    });
    const v = new EditorView({ state, parent: host.current! });
    v.dispatch({ effects: setMode.of("live") });
    view.current = v;
    return () => { v.destroy(); view.current = null; };
    // Seeded once: the editor owns the text from here, and reports every change up.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const changeMode = (m: Mode) => {
    setModeState(m);
    view.current?.dispatch({ effects: [setMode.of(m), parts.current.editable.reconfigure(EditorView.editable.of(m !== "reading"))] });
  };
  const run = (cmd: string) => {
    const v = view.current;
    if (v && mode !== "reading" && (commands as Record<string, (view: EditorView) => boolean>)[cmd]) {
      (commands as Record<string, (view: EditorView) => boolean>)[cmd](v);
    }
  };

  return (
    <div className="editor md-editor">
      <div className="editor-bar" role="toolbar" aria-label="Formatting">
        {TOOLS.map((group, i) => (
          <span key={i} className="editor-group">
            {group.map(({ cmd, label, icon: Icon, mark, block }) => {
              const on = (mark && formats.marks.has(mark)) || (block && formats.block === block);
              return (
                <button key={cmd} type="button" className={`btn btn-ghost btn-icon editor-tool${on ? " on" : ""}`} title={label} aria-label={label}
                  aria-pressed={mark || block ? Boolean(on) : undefined} disabled={mode === "reading"}
                  onMouseDown={(e) => e.preventDefault()} onClick={() => run(cmd)}>
                  <Icon size={15} />
                </button>
              );
            })}
          </span>
        ))}
        <span className="spacer" />
        <span className="theme-switch compact" role="radiogroup" aria-label="View">
          {MODES.map(([m, label, Icon]) => (
            <button key={m} type="button" role="radio" aria-checked={mode === m} title={`${label} view`} onClick={() => changeMode(m)}>
              <Icon size={13} /><span>{label}</span>
            </button>
          ))}
        </span>
      </div>
      <div ref={host} className="md-editor-host" style={{ minHeight: `${Math.max(4, rows) * 1.75 * 14 + 42}px` }} />
      <input type="hidden" name={name} value={value} />
    </div>
  );
}
