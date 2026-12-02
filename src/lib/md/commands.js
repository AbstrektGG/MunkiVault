// What the toolbar buttons, the shortcuts and the / menu actually do.
//
// Each is a pure transform from lib/markdownNote.js applied as a single
// transaction, so one click is one step of undo and the logic is tested on
// strings rather than through a browser.

import { syntaxTree } from '@codemirror/language';
import {
  toggleWrap, insertLink, setBlock, toggleTask, insertBlock, SNIPPETS, linkKey,
} from './markdownNote';

function apply(view, result) {
  if (!result) return false;
  view.dispatch({
    changes: result.changes,
    selection: { anchor: result.anchor, head: result.head },
    scrollIntoView: true,
    userEvent: 'input.format',
  });
  view.focus();
  return true;
}

const run = fn => view => {
  if (view.state.readOnly) return false;
  const { from, to } = view.state.selection.main;
  return apply(view, fn(view.state.doc.toString(), from, to));
};

export const commands = {
  bold:      run((d, f, t) => toggleWrap(d, f, t, '**')),
  italic:    run((d, f, t) => toggleWrap(d, f, t, '*')),
  strike:    run((d, f, t) => toggleWrap(d, f, t, '~~')),
  highlight: run((d, f, t) => toggleWrap(d, f, t, '==')),
  underline: run((d, f, t) => toggleWrap(d, f, t, '<u>', '</u>')),
  code:      run((d, f, t) => toggleWrap(d, f, t, '`')),
  link:      run((d, f, t) => insertLink(d, f, t)),
  wikilink:  run((d, f, t) => toggleWrap(d, f, t, '[[', ']]')),
  paragraph: run((d, f, t) => setBlock(d, f, t, 'p')),
  bullet:    run((d, f, t) => setBlock(d, f, t, 'bullet')),
  ordered:   run((d, f, t) => setBlock(d, f, t, 'ordered')),
  task:      run((d, f, t) => setBlock(d, f, t, 'task')),
  quote:     run((d, f, t) => setBlock(d, f, t, 'quote')),
  toggleTask: run((d, f) => toggleTask(d, f)),
  table:     run((d, f) => insertBlock(d, f, SNIPPETS.table)),
  codeBlock: run((d, f) => insertBlock(d, f, SNIPPETS.code)),
  callout:   run((d, f) => insertBlock(d, f, SNIPPETS.callout)),
  divider:   run((d, f) => insertBlock(d, f, SNIPPETS.divider)),
};
for (let n = 1; n <= 6; n++) commands[`h${n}`] = run((d, f, t) => setBlock(d, f, t, `h${n}`));

/** Obsidian's shortcuts where it has them; the obvious ones where it does not. */
export const formattingKeymap = [
  { key: 'Mod-b', run: commands.bold },
  { key: 'Mod-i', run: commands.italic },
  { key: 'Mod-u', run: commands.underline },
  { key: 'Mod-k', run: commands.link },
  { key: 'Mod-Shift-x', run: commands.strike },
  { key: 'Mod-Shift-h', run: commands.highlight },
  { key: 'Mod-`', run: commands.code },
  { key: 'Mod-Enter', run: commands.toggleTask },
  { key: 'Mod-Shift-7', run: commands.ordered },
  { key: 'Mod-Shift-8', run: commands.bullet },
  { key: 'Mod-Shift-9', run: commands.task },
];

/**
 * What the caret is sitting in, for the toolbar to show as pressed. Read off
 * the parse tree, so it agrees with what the editor draws.
 */
export function formatsAt(state) {
  const head = state.selection.main.head;
  const marks = new Set();
  let block = 'p';
  for (let node = syntaxTree(state).resolveInner(head, -1); node; node = node.parent) {
    const n = node.name;
    if (n === 'StrongEmphasis') marks.add('bold');
    else if (n === 'Emphasis') marks.add('italic');
    else if (n === 'Strikethrough') marks.add('strike');
    else if (n === 'Highlight') marks.add('highlight');
    else if (n === 'InlineCode') marks.add('code');
    else if (n === 'Link') marks.add('link');
    else if (n === 'Blockquote' && block === 'p') block = 'quote';
    else if (n === 'Task') block = 'task';
    else if (n === 'BulletList' && block === 'p') block = 'bullet';
    else if (n === 'OrderedList' && block === 'p') block = 'ordered';
    const h = /^ATXHeading(\d)$/.exec(n);
    if (h) block = `h${h[1]}`;
  }
  const line = state.doc.lineAt(head).text;
  if (/<u>/i.test(line)) {
    const col = head - state.doc.lineAt(head).from;
    for (const m of line.matchAll(/<u>(.*?)<\/u>/gi)) {
      if (col >= m.index && col <= m.index + m[0].length) marks.add('underline');
    }
  }
  return { block, marks };
}

// ── Autocomplete ────────────────────────────────────────────────────────────

/** [[ followed by part of a title: offer the notes that match. */
export function wikiLinkCompletions(getTitles) {
  return context => {
    const m = context.matchBefore(/\[\[[^[\]\n|]*$/);
    if (!m) return null;
    const typed = m.text.slice(2);
    const key = linkKey(typed);
    const titles = getTitles().filter(t => !key || linkKey(t).includes(key));
    const from = m.from + 2;
    return {
      from,
      filter: false,
      options: titles.slice(0, 50).map(title => ({
        label: title,
        type: 'text',
        apply(view, _c, f, to) {
          // closeBrackets may already have put ]] after the caret.
          const after = view.state.doc.sliceString(to, to + 2) === ']]' ? to + 2 : to;
          view.dispatch({
            changes: { from: f, to: after, insert: `${title}]]` },
            selection: { anchor: f + title.length + 2 },
            userEvent: 'input.complete',
          });
        },
      })),
    };
  };
}

const SLASH = [
  ['Heading 1', 'h1', '#'], ['Heading 2', 'h2', '##'], ['Heading 3', 'h3', '###'],
  ['Bullet list', 'bullet', '-'], ['Numbered list', 'ordered', '1.'], ['Task', 'task', '- [ ]'],
  ['Quote', 'quote', '>'], ['Callout', 'callout', '> [!note]'], ['Code block', 'codeBlock', '```'],
  ['Table', 'table', '| |'], ['Divider', 'divider', '---'],
  ['Bold', 'bold', '**'], ['Italic', 'italic', '*'], ['Highlight', 'highlight', '=='],
  ['Strikethrough', 'strike', '~~'], ['Inline code', 'code', '`'], ['Link to a note', 'wikilink', '[[ ]]'],
];

/**
 * / at the start of a line or after a space opens a menu of blocks, like
 * Obsidian's slash commands. The typed "/word" is removed, then the command
 * runs where it was.
 */
export function slashCompletions() {
  return context => {
    const m = context.matchBefore(/(?:^|\s)\/[\w ]{0,20}$/);
    if (!m) return null;
    const slashAt = m.text.lastIndexOf('/') + m.from;
    // Inside code, a slash is a path.
    for (let n = syntaxTree(context.state).resolveInner(slashAt, 1); n; n = n.parent) {
      if (/Code/.test(n.name)) return null;
    }
    return {
      from: slashAt,
      filter: true,
      options: SLASH.map(([label, cmd, detail]) => ({
        label: `/${label}`,
        displayLabel: label,
        detail,
        type: 'keyword',
        apply(view, _c, f, to) {
          view.dispatch({ changes: { from: f, to, insert: '' }, selection: { anchor: f } });
          commands[cmd](view);
        },
      })),
    };
  };
}
