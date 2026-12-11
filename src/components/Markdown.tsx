"use client";

import { useEffect, useState } from "react";
import DOMPurify from "dompurify";
import { renderMarkdown } from "@/lib/md/render";

// Shows saved Markdown, understanding the same Obsidian syntax the editor writes:
//
//   ==highlight==          a marker-pen highlight
//   [[Entry name|label]]   a link to an entry, found by name through search
//   #tag                   a tag, linking to the entries that carry it
//   > [!warning] Title     a callout (note, tip, question, warning, danger, example, quote)
//   - [x] task             a ticked or unticked box
//
// Sanitised in the browser before it is inserted; nothing is shown until then.
export function Markdown({ source }: { source: string }) {
  const [html, setHtml] = useState<string | null>(null);
  useEffect(() => {
    setHtml(DOMPurify.sanitize(renderMarkdown(source), { USE_PROFILES: { html: true }, FORBID_TAGS: ["style", "form", "input", "button"] }));
  }, [source]);
  if (html === null) return <div className="md muted">Loading...</div>;
  if (!html.trim()) return <div className="md muted">Nothing to preview yet.</div>;
  return <div className="md" dangerouslySetInnerHTML={{ __html: html }} />;
}
