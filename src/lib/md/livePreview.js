// Live Preview: Markdown that looks formatted while it is being written.
//
// The note IS Markdown text. What this does is draw it: headings big, bold
// bold, a task as a checkbox, a table as a table -- and on the line the caret
// is on, the raw syntax comes back so it can be edited, the way Obsidian's
// Live Preview behaves. Three modes share it:
//
//   live     formatted, with the syntax showing only where the caret is
//   source   the raw text, syntax-highlighted, nothing hidden
//   reading  formatted everywhere, not editable (checkboxes still tick)
//
// SAFETY. Nothing here renders stored text as HTML. Formatting is CodeMirror
// decorations (classes on spans the editor already owns), and the handful of
// widgets -- checkbox, bullet, divider, callout header, table -- are built
// with createElement and textContent. A note cannot put markup into another
// administrator's page because there is no path by which markup is read.
// Links open only for http(s) and mailto, in a new tab, without an opener.

import { StateField, StateEffect, Facet } from '@codemirror/state';
import { EditorView, Decoration, WidgetType } from '@codemirror/view';
import { syntaxTree, ensureSyntaxTree } from '@codemirror/language';
import { parseTable, linkKey } from './markdownNote';

// ── Mode, focus, and what the editor is told from outside ───────────────────

export const setMode = StateEffect.define();
export const modeField = StateField.define({
  create: () => 'live',
  update(value, tr) {
    for (const e of tr.effects) if (e.is(setMode)) value = e.value;
    return value;
  },
});

// Whether the editor has focus. Without it, a note opened and not yet clicked
// would show its first line as raw syntax, because that is where the caret
// starts -- and nobody is editing it.
const setFocused = StateEffect.define();
const focusField = StateField.define({
  create: () => false,
  update(value, tr) {
    for (const e of tr.effects) if (e.is(setFocused)) value = e.value;
    return value;
  },
});
const focusTracking = EditorView.focusChangeEffect.of((state, focused) => setFocused.of(focused));

/** Link keys of the notes that exist, so a [[link]] to nothing can look unresolved. */
export const knownNotes = Facet.define({ combine: v => v[v.length - 1] || new Set() });

/** { openNote(title), openTag(tag), canEdit } -- supplied by the component. */
export const editorHooks = Facet.define({ combine: v => v[v.length - 1] || {} });

// ── Widgets ─────────────────────────────────────────────────────────────────

class CheckboxWidget extends WidgetType {
  constructor(checked, markerFrom) { super(); this.checked = checked; this.markerFrom = markerFrom; }
  eq(o) { return o.checked === this.checked && o.markerFrom === this.markerFrom; }
  toDOM(view) {
    const box = document.createElement('input');
    box.type = 'checkbox';
    box.checked = this.checked;
    box.className = 'cm-md-checkbox';
    box.setAttribute('aria-label', this.checked ? 'Done' : 'Not done');
    const canEdit = view.state.facet(editorHooks).canEdit !== false;
    box.disabled = !canEdit;
    box.addEventListener('mousedown', e => {
      e.preventDefault();
      if (!canEdit) return;
      const at = this.markerFrom + 1;
      view.dispatch({
        changes: { from: at, to: at + 1, insert: this.checked ? ' ' : 'x' },
        userEvent: 'input.toggle',
      });
    });
    return box;
  }
  ignoreEvent() { return true; }
}

class TextWidget extends WidgetType {
  constructor(text, className) { super(); this.text = text; this.className = className; }
  eq(o) { return o.text === this.text && o.className === this.className; }
  toDOM() {
    const el = document.createElement('span');
    el.className = this.className;
    el.textContent = this.text;
    return el;
  }
}

class RuleWidget extends WidgetType {
  eq() { return true; }
  toDOM() {
    const el = document.createElement('span');
    el.className = 'cm-md-hr';
    return el;
  }
}

const CALLOUTS = {
  note: 'note', info: 'note', todo: 'note', abstract: 'note', summary: 'note', tldr: 'note',
  tip: 'tip', hint: 'tip', important: 'tip', success: 'tip', check: 'tip', done: 'tip',
  question: 'question', help: 'question', faq: 'question',
  warning: 'warning', caution: 'warning', attention: 'warning',
  danger: 'danger', error: 'danger', failure: 'danger', fail: 'danger', missing: 'danger', bug: 'danger',
  example: 'example', quote: 'quote', cite: 'quote',
};

class CalloutWidget extends WidgetType {
  constructor(type, title) { super(); this.type = type; this.title = title; }
  eq(o) { return o.type === this.type && o.title === this.title; }
  toDOM() {
    const el = document.createElement('span');
    el.className = 'cm-md-callout-label';
    // null: the note wrote its own title, which follows this marker as text.
    // Otherwise the callout's type, as Obsidian shows it: "Warning".
    el.textContent = this.title === null ? '' : (this.title.charAt(0).toUpperCase() + this.title.slice(1));
    return el;
  }
}

// Inline syntax in a cell, reduced to its words: a table widget shows text,
// and a cell whose `**` shows literally would look broken.
const cellText = s => s
  .replace(/`([^`]*)`/g, '$1')
  .replace(/\[\[([^\]|]+)\|([^\]]+)\]\]/g, '$2').replace(/\[\[([^\]]+)\]\]/g, '$1')
  .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
  .replace(/(\*\*|__|~~|==)(.+?)\1/g, '$2').replace(/(\*|_)(.+?)\1/g, '$2')
  .replace(/<\/?u>/gi, '');

class TableWidget extends WidgetType {
  constructor(source, from) { super(); this.source = source; this.from = from; }
  eq(o) { return o.source === this.source && o.from === this.from; }
  toDOM(view) {
    const wrap = document.createElement('div');
    wrap.className = 'cm-md-table-wrap';
    const parsed = parseTable(this.source);
    if (!parsed) { wrap.textContent = this.source; return wrap; }
    const table = document.createElement('table');
    table.className = 'cm-md-table';
    const row = (cells, tag) => {
      const tr = document.createElement('tr');
      cells.forEach((text, i) => {
        const cell = document.createElement(tag);
        cell.textContent = cellText(text);
        if (parsed.align[i]) cell.style.textAlign = parsed.align[i];
        tr.appendChild(cell);
      });
      return tr;
    };
    const thead = document.createElement('thead');
    thead.appendChild(row(parsed.header, 'th'));
    const tbody = document.createElement('tbody');
    parsed.rows.forEach(r => tbody.appendChild(row(r, 'td')));
    table.append(thead, tbody);
    wrap.appendChild(table);
    // A click on the table is a request to edit it: put the caret inside, and
    // the table turns back into its text.
    wrap.addEventListener('mousedown', e => {
      if (view.state.field(modeField) === 'reading') return;
      e.preventDefault();
      view.dispatch({ selection: { anchor: this.from } });
      view.focus();
    });
    return wrap;
  }
  ignoreEvent() { return true; }
}

const SAFE_URL = /^(https?:\/\/|mailto:)/i;

// ── Building the decorations ────────────────────────────────────────────────

const hidden = Decoration.replace({});
const lineDeco = cls => Decoration.line({ class: cls });
const markDeco = (cls, attributes) => Decoration.mark({ class: cls, attributes });

const INLINE = {
  Emphasis: 'cm-md-em',
  StrongEmphasis: 'cm-md-strong',
  Strikethrough: 'cm-md-strike',
  Highlight: 'cm-md-mark',
  InlineCode: 'cm-md-code',
};
const INLINE_MARKS = new Set(['EmphasisMark', 'StrikethroughMark', 'HighlightMark']);

function build(state) {
  const mode = state.field(modeField);
  if (mode === 'source') return Decoration.none;

  const doc = state.doc;
  const tree = ensureSyntaxTree(state, doc.length, 200) || syntaxTree(state);
  const focused = state.field(focusField);
  const ranges = mode === 'live' && focused ? state.selection.ranges : [];
  const known = state.facet(knownNotes);

  const lineNo = pos => doc.lineAt(pos).number;
  // Syntax shows on any line the selection touches...
  const lineActive = (from, to) => {
    const a = lineNo(from);
    const b = lineNo(to);
    return ranges.some(r => lineNo(r.from) <= b && lineNo(r.to) >= a);
  };
  // ...and, for blocks drawn as one widget, anywhere inside them.
  const rangeActive = (from, to) => ranges.some(r => r.from <= to && r.to >= from);

  const out = [];
  const add = (from, to, deco) => { if (from <= to) out.push(deco.range(from, to)); };
  const hide = (from, to) => { if (from < to) out.push(hidden.range(from, to)); };
  const codeRanges = [];
  const labelledLines = new Set();

  tree.iterate({
    enter(node) {
      const { name, from, to } = node;

      // Headings: size by line, the #s hidden away from the caret.
      const heading = /^ATXHeading(\d)$/.exec(name);
      if (heading) {
        add(doc.lineAt(from).from, doc.lineAt(from).from, lineDeco(`cm-md-h${heading[1]}`));
        const mark = node.node.getChild('HeaderMark');
        if (mark && !lineActive(from, to)) {
          const after = doc.sliceString(mark.to, mark.to + 1) === ' ' ? mark.to + 1 : mark.to;
          hide(mark.from, after);
        }
        return;
      }

      if (INLINE[name]) {
        add(from, to, markDeco(INLINE[name]));
        if (name === 'InlineCode') {
          codeRanges.push([from, to]);
          if (!lineActive(from, to)) {
            for (const m of node.node.getChildren('CodeMark')) hide(m.from, m.to);
          }
          return false;
        }
        return;
      }
      if (INLINE_MARKS.has(name)) {
        if (!lineActive(from, to)) hide(from, to);
        return;
      }

      if (name === 'Link' || name === 'Image') {
        const url = node.node.getChild('URL');
        const marks = node.node.getChildren('LinkMark');
        if (!url || marks.length < 2) return false;
        const labelFrom = marks[0].to;
        const labelTo = marks[1].from;
        const href = doc.sliceString(url.from, url.to);
        const attrs = SAFE_URL.test(href) ? { 'data-href': href, title: href } : { title: href };
        if (labelTo > labelFrom) add(labelFrom, labelTo, markDeco('cm-md-link', attrs));
        if (!lineActive(from, to)) {
          hide(from, labelFrom);
          hide(labelTo, to);
        } else {
          add(url.from, url.to, markDeco('cm-md-url'));
        }
        return false;
      }

      if (name === 'Autolink' || (name === 'URL' && node.node.parent?.name !== 'Link')) {
        const href = doc.sliceString(from, to).replace(/^<|>$/g, '');
        add(from, to, markDeco('cm-md-link', SAFE_URL.test(href) ? { 'data-href': href } : {}));
        if (name === 'Autolink' && !lineActive(from, to)) {
          for (const m of node.node.getChildren('LinkMark')) hide(m.from, m.to);
        }
        return false;
      }

      if (name === 'WikiLink') {
        const target = node.node.getChild('WikiLinkTarget');
        const alias = node.node.getChild('WikiLinkAlias');
        if (!target) return false;
        const title = doc.sliceString(target.from, target.to).trim();
        const cls = known.has(linkKey(title)) ? 'cm-md-wikilink' : 'cm-md-wikilink cm-md-unresolved';
        const shown = alias || target;
        add(shown.from, shown.to, markDeco(cls, { 'data-note': title, title }));
        if (!lineActive(from, to)) {
          hide(from, shown.from);
          hide(shown.to, to);
        }
        return false;
      }

      if (name === 'Tag') {
        add(from, to, markDeco('cm-md-tag', { 'data-tag': doc.sliceString(from + 1, to) }));
        return false;
      }

      if (name === 'Blockquote') {
        const first = doc.lineAt(from);
        const callout = /^(\s*>\s?)\[!(\w+)\]([+-]?)[ \t]*(.*)$/.exec(first.text);
        const type = callout ? (CALLOUTS[callout[2].toLowerCase()] || 'note') : null;
        for (let n = first.number; n <= lineNo(to); n++) {
          const line = doc.line(n);
          const cls = type
            ? `cm-md-callout cm-md-callout-${type}${n === first.number ? ' cm-md-callout-head' : ''}`
            : 'cm-md-quote';
          add(line.from, line.from, lineDeco(cls));
        }
        if (callout && !lineActive(first.from, first.to)) {
          const titleText = callout[4].trim();
          const titleFrom = first.from + first.text.length - callout[4].length;
          // The marker and type become a label; a written title keeps its
          // own text (and any formatting in it), styled as the header.
          out.push(Decoration.replace({ widget: new CalloutWidget(type, titleText ? null : callout[2].toLowerCase()) })
            .range(first.from, titleText ? titleFrom : first.to));
          labelledLines.add(first.number);
        }
        return;
      }
      if (name === 'QuoteMark') {
        // The callout label already covers this line's marker.
        if (labelledLines.has(lineNo(from))) return;
        if (!lineActive(from, to)) {
          const after = doc.sliceString(to, to + 1) === ' ' ? to + 1 : to;
          hide(from, after);
        }
        return;
      }

      if (name === 'ListItem') {
        const mark = node.node.getChild('ListMark');
        const task = node.node.getChild('Task');
        const taskMarker = task?.getChild('TaskMarker');
        if (mark && taskMarker) {
          const checked = /x/i.test(doc.sliceString(taskMarker.from, taskMarker.to));
          if (!rangeActive(mark.from, taskMarker.to)) {
            out.push(Decoration.replace({ widget: new CheckboxWidget(checked, taskMarker.from) })
              .range(mark.from, Math.min(taskMarker.to + 1, doc.lineAt(taskMarker.from).to)));
          }
          if (checked) {
            const textFrom = Math.min(taskMarker.to + 1, doc.lineAt(taskMarker.from).to);
            add(textFrom, doc.lineAt(taskMarker.from).to, markDeco('cm-md-done'));
          }
        } else if (mark && node.node.parent?.name === 'BulletList') {
          if (!lineActive(mark.from, mark.to)) {
            out.push(Decoration.replace({ widget: new TextWidget('•', 'cm-md-bullet') }).range(mark.from, mark.to));
          }
        } else if (mark) {
          add(mark.from, mark.to, markDeco('cm-md-listmark'));
        }
        return;
      }

      if (name === 'HorizontalRule') {
        if (!lineActive(from, to)) out.push(Decoration.replace({ widget: new RuleWidget() }).range(from, to));
        return false;
      }

      if (name === 'FencedCode') {
        codeRanges.push([from, to]);
        const firstLine = lineNo(from);
        const lastLine = lineNo(to);
        const active = rangeActive(from, to);
        for (let n = firstLine; n <= lastLine; n++) {
          const line = doc.line(n);
          const edge = n === firstLine || (n === lastLine && /^\s*(`{3,}|~{3,})/.test(line.text));
          add(line.from, line.from, lineDeco(`cm-md-codeblock${edge ? ' cm-md-fence' : ''}`));
          if (edge && !active) {
            // The fence itself goes; a language name stays, small, as a label.
            const m = /^(\s*)(`{3,}|~{3,})\s*(.*)$/.exec(line.text);
            if (m) {
              const fenceFrom = line.from + m[1].length;
              hide(fenceFrom, fenceFrom + m[2].length);
              if (m[3]) add(fenceFrom + m[2].length, line.to, markDeco('cm-md-codelang'));
            }
          }
        }
        return false;
      }

      if (name === 'Table') {
        if (!rangeActive(from, to)) {
          const start = doc.lineAt(from).from;
          const end = doc.lineAt(to).to;
          out.push(Decoration.replace({ widget: new TableWidget(doc.sliceString(start, end), start), block: true })
            .range(start, end));
        } else {
          for (let n = lineNo(from); n <= lineNo(to); n++) add(doc.line(n).from, doc.line(n).from, lineDeco('cm-md-table-src'));
        }
        return false;
      }

      return undefined;
    },
  });

  // <u>underline</u>: the one bit of inline HTML a note may carry, because
  // Markdown has no underline and Obsidian users write it this way. Matched as
  // text, drawn as a class; the tags are never parsed as HTML.
  const text = doc.toString();
  for (const m of text.matchAll(/<u>(?=\S)([^<\n]*?\S)<\/u>/gi)) {
    const from = m.index;
    const to = from + m[0].length;
    if (codeRanges.some(([a, b]) => from >= a && to <= b)) continue;
    add(from + 3, to - 4, markDeco('cm-md-u'));
    if (!lineActive(from, to)) { hide(from, from + 3); hide(to - 4, to); }
  }

  return Decoration.set(out, true);
}

const decorations = StateField.define({
  create: build,
  update(value, tr) {
    const changed = tr.docChanged || tr.selection
      || tr.effects.some(e => e.is(setMode) || e.is(setFocused))
      || syntaxTree(tr.startState) !== syntaxTree(tr.state)
      || tr.startState.facet(knownNotes) !== tr.state.facet(knownNotes);
    return changed ? build(tr.state) : value.map(tr.changes);
  },
  provide: f => EditorView.decorations.from(f),
});

// ── Clicking things ─────────────────────────────────────────────────────────
//
// A rendered link opens on a plain click; one showing its raw syntax (the
// caret's line) needs Ctrl or Cmd, so clicking into it to edit still works.

const clicks = EditorView.domEventHandlers({
  mousedown(event, view) {
    const el = event.target?.closest?.('[data-href],[data-note],[data-tag]');
    if (!el || event.button !== 0) return false;
    const mode = view.state.field(modeField);
    const pos = view.posAtDOM(el);
    const raw = mode === 'live' && view.state.field(focusField)
      && view.state.selection.ranges.some(r => view.state.doc.lineAt(r.head).number === view.state.doc.lineAt(pos).number);
    const modifier = event.ctrlKey || event.metaKey;
    if (mode === 'source' || (raw && !modifier)) return false;

    const hooks = view.state.facet(editorHooks);
    event.preventDefault();
    if (el.dataset.href) window.open(el.dataset.href, '_blank', 'noopener,noreferrer');
    else if (el.dataset.note) hooks.openNote?.(el.dataset.note);
    else if (el.dataset.tag) hooks.openTag?.(el.dataset.tag);
    return true;
  },
});

// ── Looks ───────────────────────────────────────────────────────────────────

// MunkiWho's shadcn token names, mapped onto MunkiVault's --mv-* tokens (src/app/tokens.css).
const MV = {
  foreground: 'text', 'muted-foreground': 'text-muted', 'text-faint': 'text-faint', border: 'border',
  secondary: 'surface-2', popover: 'surface', accent: 'accent-soft', primary: 'accent-fill',
  'primary-strong': 'accent', attention: 'warning-fill',
};
const c = (v, a) => (a === undefined
  ? `var(--mv-${MV[v]})`
  : `color-mix(in srgb, var(--mv-${MV[v]}) ${Math.round(a * 100)}%, transparent)`);

const theme = EditorView.theme({
  '&': { fontSize: '14px', color: c('foreground'), backgroundColor: 'transparent' },
  '&.cm-focused': { outline: 'none' },
  '.cm-scroller': { fontFamily: 'var(--mv-font-sans)', lineHeight: '1.75', overflow: 'auto' },
  '.cm-content': { padding: '14px 18px 28px', caretColor: c('foreground') },
  '.cm-line': { padding: '0' },
  '.cm-placeholder': { color: c('text-faint') },
  '.cm-cursor': { borderLeftColor: c('foreground') },
  '&.cm-focused .cm-selectionBackground, .cm-selectionBackground, .cm-content ::selection': {
    backgroundColor: `${c('primary', 0.22)} !important`,
  },

  '.cm-md-h1': { fontSize: '1.9em', fontWeight: '800', letterSpacing: '-0.025em', lineHeight: '1.3', paddingTop: '0.4em !important' },
  '.cm-md-h2': { fontSize: '1.55em', fontWeight: '800', letterSpacing: '-0.02em', lineHeight: '1.35', paddingTop: '0.35em !important' },
  '.cm-md-h3': { fontSize: '1.3em', fontWeight: '700', letterSpacing: '-0.015em', paddingTop: '0.3em !important' },
  '.cm-md-h4': { fontSize: '1.12em', fontWeight: '700' },
  '.cm-md-h5': { fontSize: '1em', fontWeight: '700' },
  '.cm-md-h6': { fontSize: '0.9em', fontWeight: '700', color: c('muted-foreground') },

  '.cm-md-strong': { fontWeight: '700' },
  '.cm-md-em': { fontStyle: 'italic' },
  '.cm-md-strike': { textDecoration: 'line-through', color: c('muted-foreground') },
  '.cm-md-u': { textDecoration: 'underline', textUnderlineOffset: '3px' },
  '.cm-md-mark': { backgroundColor: c('attention', 0.32), borderRadius: '3px', padding: '1px 1px' },
  '.cm-md-code': {
    fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace', fontSize: '0.88em',
    backgroundColor: c('secondary'), border: `1px solid ${c('border')}`, borderRadius: '4px', padding: '1px 4px',
  },
  '.cm-md-link, .cm-md-wikilink': {
    color: c('primary-strong'), textDecoration: 'underline', textDecorationColor: c('primary', 0.45),
    textUnderlineOffset: '3px', cursor: 'pointer',
  },
  '.cm-md-unresolved': { opacity: '0.65', textDecorationStyle: 'dashed' },
  '.cm-md-url': { color: c('text-faint'), fontSize: '0.92em' },
  '.cm-md-tag': {
    color: c('primary-strong'), backgroundColor: c('accent'), borderRadius: '999px',
    padding: '1px 7px', fontSize: '0.88em', fontWeight: '600', cursor: 'pointer',
  },

  '.cm-md-quote': { borderLeft: `3px solid ${c('border')}`, paddingLeft: '14px !important', color: c('muted-foreground') },
  '.cm-md-callout': {
    borderLeft: '3px solid var(--callout)', backgroundColor: 'var(--callout-bg)', paddingLeft: '14px !important',
    paddingRight: '12px !important',
  },
  '.cm-md-callout-head': { fontWeight: '700', color: 'var(--callout)', paddingTop: '4px !important' },
  '.cm-md-callout-label': { fontWeight: '700', color: 'var(--callout)' },
  '.cm-md-callout-label::before': { content: '"●  "', fontSize: '0.75em', verticalAlign: '1px' },
  '.cm-md-callout-note': { '--callout': 'hsl(212 70% 50%)', '--callout-bg': 'hsl(212 70% 50% / 0.08)' },
  '.cm-md-callout-tip': { '--callout': 'hsl(148 44% 36%)', '--callout-bg': 'hsl(148 44% 40% / 0.09)' },
  '.cm-md-callout-question': { '--callout': 'hsl(268 50% 55%)', '--callout-bg': 'hsl(268 50% 55% / 0.08)' },
  '.cm-md-callout-warning': { '--callout': 'hsl(32 90% 42%)', '--callout-bg': 'hsl(38 92% 50% / 0.11)' },
  '.cm-md-callout-danger': { '--callout': 'hsl(0 62% 50%)', '--callout-bg': 'hsl(0 62% 50% / 0.08)' },
  '.cm-md-callout-example': { '--callout': 'hsl(190 60% 38%)', '--callout-bg': 'hsl(190 60% 40% / 0.08)' },
  '.cm-md-callout-quote': { '--callout': c('muted-foreground'), '--callout-bg': c('secondary') },

  '.cm-md-bullet': { color: c('muted-foreground'), fontWeight: '700', display: 'inline-block', width: '0.9em' },
  '.cm-md-listmark': { color: c('muted-foreground'), fontWeight: '600' },
  '.cm-md-checkbox': {
    width: '15px', height: '15px', margin: '0 7px 0 0', verticalAlign: '-2px', cursor: 'pointer',
    accentColor: c('primary'),
  },
  '.cm-md-done': { textDecoration: 'line-through', color: c('text-faint') },
  '.cm-md-hr': { display: 'inline-block', width: '100%', borderTop: `1px solid ${c('border')}`, verticalAlign: 'middle' },

  '.cm-md-codeblock': {
    fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace', fontSize: '0.88em',
    backgroundColor: c('secondary'), padding: '0 14px !important', lineHeight: '1.6',
  },
  '.cm-md-fence': { color: c('text-faint') },
  '.cm-md-codelang': { fontSize: '0.85em', color: c('text-faint') },

  '.cm-md-table-wrap': { overflowX: 'auto', margin: '6px 0', cursor: 'text' },
  '.cm-md-table': { borderCollapse: 'collapse', fontSize: '0.95em', minWidth: '50%' },
  '.cm-md-table th, .cm-md-table td': {
    border: `1px solid ${c('border')}`, padding: '5px 10px', textAlign: 'left', verticalAlign: 'top',
  },
  '.cm-md-table th': { backgroundColor: c('secondary'), fontWeight: '700' },
  '.cm-md-table-src': { fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace', fontSize: '0.88em' },

  '.cm-tooltip.cm-tooltip-autocomplete': {
    border: `1px solid ${c('border')}`, backgroundColor: c('popover'), borderRadius: '9px',
    boxShadow: '0 8px 24px rgba(0,0,0,.12)', overflow: 'hidden',
  },
  '.cm-tooltip-autocomplete > ul': { fontFamily: 'var(--mv-font-sans)', maxHeight: '260px' },
  '.cm-tooltip-autocomplete > ul > li': { padding: '5px 12px !important', fontSize: '12.5px', color: c('foreground') },
  '.cm-tooltip-autocomplete > ul > li[aria-selected]': { backgroundColor: c('accent'), color: c('primary-strong') },
  '.cm-completionDetail': { color: c('text-faint'), fontStyle: 'normal', marginLeft: '10px' },

  '.cm-panels': { backgroundColor: c('secondary'), color: c('foreground'), borderColor: c('border') },
  '.cm-panels input, .cm-panels button': { fontFamily: 'var(--mv-font-sans)', fontSize: '12px' },
  '.cm-searchMatch': { backgroundColor: c('attention', 0.3) },
  '.cm-searchMatch-selected': { backgroundColor: c('attention', 0.55) },
});

/** Everything Live Preview needs, as one extension. */
export function livePreview() {
  return [modeField, focusField, focusTracking, decorations, clicks, theme];
}
