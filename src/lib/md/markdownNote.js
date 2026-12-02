// The scratchpad's Markdown model: everything about a Markdown note that is
// arithmetic on text rather than an editor.
//
// Notes are now Markdown, the way Obsidian keeps them: the stored body IS the
// text somebody typed, with its `**` and `- [ ]` in it, and formatting is a
// matter of how the editor draws that text rather than of markup hidden behind
// it. That buys three things the old HTML body could not:
//
//   * What you copy is what you wrote. Paste a note into a ticket, a chat or a
//     README and it is still readable, and still formatted wherever Markdown is
//     understood.
//   * Nothing is ever rendered from stored markup. The editor draws formatting
//     with decorations and builds its few widgets (a checkbox, a table, a
//     divider) from text through the DOM API. There is no innerHTML path from
//     one administrator's note into another administrator's session, which is
//     a stronger answer to stored XSS than any sanitiser.
//   * The format is not ours. A note can leave MunkiWho and open in Obsidian,
//     VS Code or GitHub without a converter.
//
// Older notes are converted on the way in (htmlToMarkdown for the formatted
// HTML ones, nothing at all for the plain-text ones, which are already valid
// Markdown) and saved as Markdown the first time somebody edits them.
//
// Everything here is pure, so node:test covers it without a DOM.

const NAMED = {
  '&nbsp;': ' ', '&amp;': '&', '&lt;': '<', '&gt;': '>',
  '&quot;': '"', '&#39;': "'", '&apos;': "'",
};

function decodeEntities(text) {
  return String(text)
    .replace(/&(?:nbsp|lt|gt|quot|#39|apos);/gi, m => NAMED[m.toLowerCase()] ?? m)
    .replace(/&#(\d+);/g, (m, n) => safeChar(Number(n), m))
    .replace(/&#x([0-9a-f]+);/gi, (m, n) => safeChar(parseInt(n, 16), m))
    .replace(/&amp;/gi, '&');
}

function safeChar(code, original) {
  if (!Number.isInteger(code) || code < 0 || code > 0x10ffff) return original;
  try { return String.fromCodePoint(code); } catch { return original; }
}

// ---------------------------------------------------------------------------
// HTML notes, to Markdown.
// ---------------------------------------------------------------------------
//
// The input is the old editor's output after the old sanitiser: a dozen tags
// and not one attribute. That is small and regular enough for a tokeniser and
// a stack rather than a DOM, which is what lets this run under node:test --
// and what it meets in practice is only ever what that editor produced.

const VOID = new Set(['br']);
const BLOCK = new Set(['p', 'div', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'ul', 'ol', 'li', 'blockquote', 'pre']);

function parseHtml(html) {
  const root = { tag: '#root', children: [] };
  const stack = [root];
  const re = /<(\/?)([a-zA-Z][a-zA-Z0-9]*)[^>]*>|([^<]+)|(<)/g;
  let m;
  while ((m = re.exec(String(html ?? '')))) {
    const top = stack[stack.length - 1];
    if (m[3] !== undefined || m[4] !== undefined) {
      top.children.push({ text: decodeEntities(m[3] ?? m[4]) });
      continue;
    }
    const tag = m[2].toLowerCase();
    if (m[1]) {
      // Close the nearest matching open tag; a stray close is ignored rather
      // than allowed to unwind the whole document.
      const at = stack.map(n => n.tag).lastIndexOf(tag);
      if (at > 0) stack.length = at;
      continue;
    }
    const node = { tag, children: [] };
    top.children.push(node);
    if (!VOID.has(tag)) stack.push(node);
  }
  return root;
}

function inline(node, inPre = false) {
  if (node.text !== undefined) return inPre ? node.text : node.text.replace(/\n/g, ' ');
  const inner = node.children.map(c => inline(c, inPre || node.tag === 'pre')).join('');
  switch (node.tag) {
    case 'br': return '\n';
    case 'b': case 'strong': return wrap(inner, '**');
    case 'i': case 'em': return wrap(inner, '*');
    case 's': case 'strike': case 'del': return wrap(inner, '~~');
    case 'u': return inner.trim() ? `<u>${inner}</u>` : inner;
    case 'code': return inPre ? inner : wrap(inner, '`');
    default: return inner;
  }
}

// Markers hug the words, not the spaces around them: "** bold **" is not
// bold in Markdown, so leading and trailing space is moved outside.
function wrap(text, marker) {
  const m = /^(\s*)([\s\S]*?)(\s*)$/.exec(text);
  return m[2] ? `${m[1]}${marker}${m[2]}${marker}${m[3]}` : text;
}

function blocks(node, out) {
  let run = '';
  const flush = () => {
    if (run) { out.push(...run.split('\n')); run = ''; }
  };
  for (const child of node.children) {
    if (child.text !== undefined || !BLOCK.has(child.tag)) { run += inline(child); continue; }
    flush();
    const t = child.tag;
    if (t === 'p' || t === 'div') {
      const text = inline(child);
      // An emptied paragraph is the blank line its author left; keep it.
      const nested = child.children.some(c => c.tag && BLOCK.has(c.tag));
      if (nested) blocks(child, out); else out.push(...(text.trim() ? text.split('\n') : ['']));
    } else if (/^h[1-6]$/.test(t)) {
      out.push(`${'#'.repeat(Number(t[1]))} ${inline(child).replace(/\n/g, ' ').trim()}`);
    } else if (t === 'ul' || t === 'ol') {
      list(child, out, '');
    } else if (t === 'blockquote') {
      const inner = [];
      blocks(child, inner);
      out.push(...inner.map(l => (l ? `> ${l}` : '>')));
    } else if (t === 'pre') {
      out.push('```', ...inline(child, true).replace(/\n$/, '').split('\n'), '```');
    } else if (t === 'li') {
      list({ tag: 'ul', children: [child] }, out, '');
    }
  }
  flush();
}

function list(node, out, indent) {
  let n = 1;
  for (const li of node.children) {
    if (li.tag !== 'li') continue;
    const marker = node.tag === 'ol' ? `${n++}. ` : '- ';
    const pad = indent + ' '.repeat(marker.length);
    const textParts = li.children.filter(c => !(c.tag === 'ul' || c.tag === 'ol'));
    const text = inline({ tag: 'span', children: textParts }).split('\n');
    out.push(`${indent}${marker}${text[0].trim()}`);
    for (const more of text.slice(1)) out.push(`${pad}${more.trim()}`);
    for (const sub of li.children.filter(c => c.tag === 'ul' || c.tag === 'ol')) list(sub, out, pad);
  }
}

/** A formatted (HTML) note's body, as Markdown. */
export function htmlToMarkdown(html) {
  if (!String(html ?? '').trim()) return '';
  const out = [];
  blocks(parseHtml(html), out);
  // Runs of blank lines are where emptied paragraphs piled up; two is plenty.
  return out.join('\n').replace(/\n{3,}/g, '\n\n').replace(/^\n+|\s+$/g, '');
}

// ---------------------------------------------------------------------------
// Markdown, to the words in it.
// ---------------------------------------------------------------------------

/**
 * What a Markdown note says, without its syntax: for the rail's heading and
 * preview, for search and for the word count. Searching for "x" should not
 * match every note with a ticked task in it.
 */
export function markdownToText(md) {
  const out = [];
  let fence = null;
  for (const raw of String(md ?? '').split('\n')) {
    const fenceMark = /^\s*(`{3,}|~{3,})/.exec(raw);
    if (fence) {
      if (fenceMark && fenceMark[1][0] === fence[0] && fenceMark[1].length >= fence.length) { fence = null; continue; }
      out.push(raw);
      continue;
    }
    if (fenceMark) { fence = fenceMark[1]; continue; }
    let line = raw;
    if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(line)) continue;                 // divider
    if (/^\s*\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)+\|?\s*$/.test(line)) continue; // table rule
    line = line.replace(/^\s*(>\s?)+/, '');                                 // quote
    line = line.replace(/^\[!\w+\][+-]?\s*/, '');                           // callout type
    line = line.replace(/^\s*#{1,6}\s+/, '');                               // heading
    line = line.replace(/^\s*([-*+]|\d+[.)])\s+(\[[ xX]\]\s+)?/, '');       // list, task
    const isRow = /^\s*\|/.test(line);
    line = inlineToText(line);
    // Table cells last, and only on a table row: a pipe inside [[a|b]] has
    // already gone by now, and one in ordinary prose is just a pipe.
    if (isRow) line = splitRow(line).join('  ');
    out.push(line);
  }
  return out.join('\n');
}

function inlineToText(line) {
  return line
    .replace(/`([^`]*)`/g, '$1')
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\[\[([^\]|]+)\|([^\]]+)\]\]/g, '$2')
    .replace(/\[\[([^\]]+)\]\]/g, '$1')
    .replace(/<\/?u>/gi, '')
    .replace(/(\*\*|__)(?=\S)([\s\S]*?\S)\1/g, '$2')
    .replace(/(\*|_)(?=\S)([\s\S]*?\S)\1/g, '$2')
    .replace(/~~(?=\S)([\s\S]*?\S)~~/g, '$1')
    .replace(/==(?=\S)([\s\S]*?\S)==/g, '$1');
}

// ---------------------------------------------------------------------------
// Links between notes, and tags.
// ---------------------------------------------------------------------------

const WIKILINK = /\[\[([^[\]|\n]+?)(?:\|([^[\]\n]+?))?\]\]/g;

/** Strip fenced and inline code, so a link written as an example is not a link. */
function withoutCode(md) {
  return String(md ?? '')
    .replace(/^\s*(`{3,}|~{3,})[^\n]*\n[\s\S]*?(^\s*\1[^\n]*$|$(?![\s\S]))/gm, '')
    .replace(/`[^`\n]*`/g, '');
}

/** [[Target]] and [[Target|shown as]] links in a note, in order. */
export function extractWikiLinks(md) {
  const found = [];
  for (const m of withoutCode(md).matchAll(WIKILINK)) {
    found.push({ target: m[1].trim(), alias: (m[2] || '').trim() });
  }
  return found;
}

/** Link targets compare the way people type them: case and spacing do not matter. */
export const linkKey = title => String(title ?? '').trim().replace(/\s+/g, ' ').toLowerCase();

// A tag is #word, not at the start of a heading ("# Heading" has a space) and
// not entirely digits (#1 is an issue number, not a tag). Obsidian's rule.
const TAG = /(^|[\s(])#([\p{L}\p{N}_/-]*[\p{L}_/-][\p{L}\p{N}_/-]*)/gu;

/** #tags in a note, lower-cased and without duplicates. */
export function extractTags(md) {
  const tags = new Set();
  for (const m of withoutCode(md).matchAll(TAG)) tags.add(m[2].toLowerCase());
  return [...tags];
}

// ---------------------------------------------------------------------------
// Tables.
// ---------------------------------------------------------------------------

export function splitRow(line) {
  let s = String(line).trim();
  if (s.startsWith('|')) s = s.slice(1);
  if (s.endsWith('|') && !s.endsWith('\\|')) s = s.slice(0, -1);
  const cells = [];
  let cur = '';
  for (let i = 0; i < s.length; i++) {
    if (s[i] === '\\' && s[i + 1] === '|') { cur += '|'; i++; continue; }
    if (s[i] === '|') { cells.push(cur.trim()); cur = ''; continue; }
    cur += s[i];
  }
  cells.push(cur.trim());
  return cells;
}

/** A GFM table's text, as header, alignments and rows. Null if it is not one. */
export function parseTable(text) {
  const lines = String(text).split('\n').filter(l => l.trim());
  if (lines.length < 2) return null;
  const header = splitRow(lines[0]);
  const rule = splitRow(lines[1]);
  if (!rule.every(c => /^:?-+:?$/.test(c))) return null;
  const align = rule.map(c => (c.startsWith(':') && c.endsWith(':') ? 'center' : c.endsWith(':') ? 'right' : c.startsWith(':') ? 'left' : ''));
  const rows = lines.slice(2).map(splitRow).map(r => header.map((_, i) => r[i] ?? ''));
  return { header, align, rows };
}

// ---------------------------------------------------------------------------
// Editing, as text transforms.
// ---------------------------------------------------------------------------
//
// Every toolbar button and shortcut is one of these: given the document and
// the selection, the changes to make and where the selection goes after.
// They know nothing about CodeMirror, which is what lets them be tested on
// strings; the editor applies the result as one transaction, so each is one
// step of undo.
//
// Positions are offsets into `doc`. Changes are { from, to, insert } against
// the ORIGINAL document, in ascending order, non-overlapping.

/**
 * Bold, italic and the rest: wrap the selection, or unwrap it if it is
 * already wrapped. With nothing selected, drop an empty pair at the caret and
 * put the caret between them, ready to type.
 */
export function toggleWrap(doc, from, to, open, close = open) {
  const before = doc.slice(Math.max(0, from - open.length), from);
  const after = doc.slice(to, to + close.length);
  if (from !== to && before === open && after === close) {
    return {
      changes: [{ from: from - open.length, to: from, insert: '' }, { from: to, to: to + close.length, insert: '' }],
      anchor: from - open.length, head: to - open.length,
    };
  }
  const sel = doc.slice(from, to);
  if (sel.length >= open.length + close.length && sel.startsWith(open) && sel.endsWith(close)) {
    return {
      changes: [{ from, to, insert: sel.slice(open.length, sel.length - close.length) }],
      anchor: from, head: to - open.length - close.length,
    };
  }
  return {
    changes: [{ from, to, insert: `${open}${sel}${close}` }],
    anchor: from + open.length, head: to + open.length,
  };
}

/** A link around the selection, with the URL placeholder selected for typing over. */
export function insertLink(doc, from, to) {
  const text = doc.slice(from, to);
  if (/^https?:\/\/\S+$/.test(text)) {
    return { changes: [{ from, to, insert: `[](${text})` }], anchor: from + 1, head: from + 1 };
  }
  const label = text || 'link text';
  const insert = `[${label}](https://)`;
  const urlAt = from + label.length + 3;
  return text
    ? { changes: [{ from, to, insert }], anchor: urlAt, head: urlAt + 8 }
    : { changes: [{ from, to, insert }], anchor: from + 1, head: from + 1 + label.length };
}

const PREFIX = /^(\s*)(?:(#{1,6})\s+|(>\s?)|([-*+])\s+\[([ xX])\]\s+|([-*+])\s+|(\d+)[.)]\s+)?/;

function lineRanges(doc, from, to) {
  const out = [];
  let start = doc.lastIndexOf('\n', from - 1) + 1;
  for (;;) {
    let end = doc.indexOf('\n', start);
    if (end === -1) end = doc.length;
    out.push({ from: start, to: end, text: doc.slice(start, end) });
    if (end >= to || end === doc.length) break;
    start = end + 1;
  }
  return out;
}

function kindOf(m) {
  if (m[2]) return `h${m[2].length}`;
  if (m[3]) return 'quote';
  if (m[4]) return 'task';
  if (m[6]) return 'bullet';
  if (m[7]) return 'ordered';
  return 'p';
}

/** Where a position lands after `changes` (sorted, against the original). */
export function mapPos(pos, changes) {
  let shift = 0;
  for (const c of changes) {
    if (pos >= c.to) shift += c.insert.length - (c.to - c.from);
    else if (pos > c.from) return c.from + shift + c.insert.length;
  }
  return pos + shift;
}

/**
 * Make every line the selection touches a heading, a list item, a task or a
 * quote -- or back to plain text if they all already are that. Indentation is
 * kept, so a nested list item stays nested.
 *
 * @param kind 'p' | 'h1'..'h6' | 'bullet' | 'ordered' | 'task' | 'quote'
 */
export function setBlock(doc, from, to, kind) {
  const parsed = lineRanges(doc, from, to).map(l => ({ ...l, m: PREFIX.exec(l.text) }));
  const target = parsed.every(p => kindOf(p.m) === kind) ? 'p' : kind;
  let n = 1;
  const changes = parsed.map(p => {
    let prefix = '';
    if (/^h[1-6]$/.test(target)) prefix = `${'#'.repeat(Number(target[1]))} `;
    else if (target === 'quote') prefix = '> ';
    else if (target === 'task') prefix = `- [${p.m[5] && p.m[5] !== ' ' ? 'x' : ' '}] `;
    else if (target === 'bullet') prefix = '- ';
    else if (target === 'ordered') prefix = `${n++}. `;
    return { from: p.from, to: p.from + p.m[0].length, insert: p.m[1] + prefix };
  });
  return { changes, anchor: mapPos(from, changes), head: mapPos(to, changes) };
}

/** Tick or untick the task on the caret's line; make it a task if it is not one. */
export function toggleTask(doc, pos) {
  const [line] = lineRanges(doc, pos, pos);
  const m = /^(\s*[-*+]\s+\[)([ xX])(\])/.exec(line.text);
  if (!m) return setBlock(doc, pos, pos, 'task');
  const at = line.from + m[1].length;
  return { changes: [{ from: at, to: at + 1, insert: m[2] === ' ' ? 'x' : ' ' }], anchor: pos, head: pos };
}

/** Marks the caret in a snippet; a second one marks the end of a selection. */
export const CARET = '\u0001';

/**
 * Put a block -- a table, a code fence, a callout, a divider -- on lines of
 * its own at the caret: in place of the caret's line if that line is empty,
 * on a new line after it if not.
 */
export function insertBlock(doc, pos, snippet) {
  const lineStart = doc.lastIndexOf('\n', pos - 1) + 1;
  let lineEnd = doc.indexOf('\n', pos);
  if (lineEnd === -1) lineEnd = doc.length;
  // A line holding only a list, task or quote marker counts as empty: that is
  // what Enter leaves behind in a list, and the block replaces it.
  const blank = /^\s*(>\s*)*([-*+]\s+(\[[ xX]\]\s*)?|\d+[.)]\s+)?$/.test(doc.slice(lineStart, lineEnd));
  const at = blank ? lineStart : lineEnd;
  const lead = blank ? '' : '\n';
  const first = snippet.indexOf(CARET);
  const second = snippet.indexOf(CARET, first + 1);
  const clean = snippet.split(CARET).join('');
  const base = at + lead.length;
  const anchor = base + (first === -1 ? clean.length : first);
  const head = second === -1 ? anchor : base + second - 1;
  return { changes: [{ from: at, to: blank ? lineEnd : at, insert: lead + clean }], anchor, head };
}

/** The snippets the toolbar and the / menu insert. */
export const SNIPPETS = {
  table: `| ${CARET}Column${CARET} | Column |\n| --- | --- |\n|  |  |`,
  code: `\`\`\`\n${CARET}\n\`\`\``,
  callout: `> [!note] ${CARET}Title${CARET}\n> `,
  divider: `---\n${CARET}`,
};
