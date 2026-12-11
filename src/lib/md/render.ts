import { Marked, type TokenizerAndRendererExtension, type Tokens } from "marked";
import { withBase } from "../base-path";

// Markdown to HTML, understanding the Obsidian syntax the editor writes (see components/Markdown.tsx).
// Returns UNSANITISED HTML: the caller must sanitise it before it reaches a page.

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

const highlightExt: TokenizerAndRendererExtension = {
  name: "highlight", level: "inline",
  start: (src) => src.indexOf("=="),
  tokenizer(src) {
    const m = /^==(?!=)([^\n]*?[^=\s])==(?!=)/.exec(src);
    if (m) return { type: "highlight", raw: m[0], tokens: this.lexer.inlineTokens(m[1]) };
  },
  renderer(token) { return `<mark>${this.parser.parseInline((token as Tokens.Generic).tokens ?? [])}</mark>`; },
};

const wikiLinkExt: TokenizerAndRendererExtension = {
  name: "wikilink", level: "inline",
  start: (src) => src.indexOf("[["),
  tokenizer(src) {
    const m = /^\[\[([^[\]\n|]+)(?:\|([^[\]\n]+))?\]\]/.exec(src);
    if (m) return { type: "wikilink", raw: m[0], target: m[1].trim(), label: (m[2] ?? m[1]).trim() };
  },
  renderer(token) {
    const { target, label } = token as Tokens.Generic;
    return `<a class="wikilink" href="${esc(withBase(`/search?q=${encodeURIComponent(target)}`))}">${esc(label)}</a>`;
  },
};

// A tag starts a word and is not all digits, as in Obsidian (#123 is an issue number, not a tag).
const tagExt: TokenizerAndRendererExtension = {
  name: "tag", level: "inline",
  start(src) { const m = /(^|\s)#[\p{L}\p{N}_/-]/u.exec(src); return m ? m.index + m[1].length : undefined; },
  tokenizer(src) {
    const m = /^#([\p{L}\p{N}_/-]*[\p{L}_/-][\p{L}\p{N}_/-]*)/u.exec(src);
    if (m) return { type: "tag", raw: m[0], tag: m[1] };
  },
  renderer(token) {
    const { tag } = token as Tokens.Generic;
    return `<a class="tag-link" href="${esc(withBase(`/search?q=${encodeURIComponent(`#${tag}`)}`))}">#${esc(tag)}</a>`;
  },
};

const CALLOUT_KINDS: Record<string, string> = {
  note: "note", info: "note", abstract: "note", summary: "note", todo: "note",
  tip: "tip", hint: "tip", important: "tip", success: "tip", check: "tip", done: "tip",
  question: "question", help: "question", faq: "question",
  warning: "warning", caution: "warning", attention: "warning",
  danger: "danger", error: "danger", bug: "danger", failure: "danger", fail: "danger",
  example: "example", quote: "quote", cite: "quote",
};

const md = new Marked({ gfm: true, breaks: true });
md.use({
  extensions: [highlightExt, wikiLinkExt, tagExt],
  renderer: {
    // Task boxes as marks rather than inputs: nothing in shown Markdown is a form control.
    checkbox({ checked }) {
      return `<span class="md-check${checked ? " on" : ""}" role="img" aria-label="${checked ? "Done" : "Not done"}"></span>`;
    },
    blockquote({ tokens }) {
      const inner = this.parser.parse(tokens);
      // The title runs to the end of its line; marked has already rendered any formatting in it.
      const m = /^<p>\[!(\w+)\]([+-]?)[ \t]*((?:(?!<br>|<\/p>)[^\n])*)(?:<br>\n?|\n|(?=<\/p>))/i.exec(inner);
      if (!m) return `<blockquote>\n${inner}</blockquote>\n`;
      const kind = CALLOUT_KINDS[m[1].toLowerCase()] ?? "note";
      const title = m[3].trim() || m[1].charAt(0).toUpperCase() + m[1].slice(1).toLowerCase();
      const body = inner.slice(m[0].length).replace(/^<\/p>\n?/, "");
      const rest = body.trim() ? (inner.slice(m[0].length).startsWith("</p>") ? body : `<p>${body}`) : "";
      // Not escaped: the title is marked's own HTML, and every rendering is sanitised before display.
      return `<div class="callout callout-${kind}"><div class="callout-title">${title}</div>${rest}</div>\n`;
    },
  },
});


export function renderMarkdown(source: string): string {
  return md.parse(source, { async: false }) as string;
}
