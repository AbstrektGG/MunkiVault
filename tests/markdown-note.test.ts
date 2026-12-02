// @ts-nocheck -- ported as-is from MunkiWho's plain JavaScript tests.
// MunkiWho's tests for the Markdown editor logic MunkiVault shares (src/lib/md, copied from
// MunkiSee munkiwho/src/lib). Keep the two in step.
import test from 'node:test';
import assert from 'node:assert/strict';

import { parser, GFM } from '@lezer/markdown';
import {
  htmlToMarkdown, markdownToText, extractWikiLinks, extractTags, linkKey, parseTable,
  toggleWrap, insertLink, setBlock, toggleTask, insertBlock, mapPos, SNIPPETS,
} from '../src/lib/md/markdownNote.js';
import { OBSIDIAN_EXTENSIONS } from '../src/lib/md/markdownSyntax.js';

// The Scratchpad's notes are Markdown now, edited the way Obsidian edits them.
// These pin the parts that are text rather than editor: converting the old
// HTML notes, reading a note's words for search and titles, links and tags,
// and every formatting command as a transform on a string.

/** Apply a transform's changes to the document, as the editor would. */
function applied(doc, r) {
  let out = '';
  let at = 0;
  for (const c of r.changes) { out += doc.slice(at, c.from) + c.insert; at = c.to; }
  return { text: out + doc.slice(at), sel: out.length >= 0 ? [r.anchor, r.head] : null };
}

// ── Old notes ───────────────────────────────────────────────────────────────

test('a formatted HTML note becomes the Markdown it was written as', () => {
  const html = '<h2>Leavers</h2><p>Disable <b>six</b> accounts on <i>Friday</i></p>'
    + '<ul><li>ana<ul><li>mailbox</li></ul></li><li>bo</li></ul><ol><li>one</li><li>two</li></ol>'
    + '<p><br></p><blockquote>quoted <u>under</u></blockquote><pre>a &lt;b&gt;\nc</pre><p>x &amp; y <s>gone</s></p>';
  assert.equal(htmlToMarkdown(html), [
    '## Leavers',
    'Disable **six** accounts on *Friday*',
    '- ana',
    '  - mailbox',
    '- bo',
    '1. one',
    '2. two',
    '',
    '> quoted <u>under</u>',
    '```',
    'a <b>',
    'c',
    '```',
    'x & y ~~gone~~',
  ].join('\n'));
});

test('markers hug the words, so space inside a bold run does not break it', () => {
  assert.equal(htmlToMarkdown('<p>a<b> bold </b>b</p>'), 'a **bold** b');
  assert.ok(!htmlToMarkdown('<p><b> </b>x</p>').includes('**'), 'bold around nothing but a space is no bold');
});

test('empty and malformed HTML do not throw', () => {
  assert.equal(htmlToMarkdown(''), '');
  assert.equal(htmlToMarkdown('<p>unclosed <b>bold'), 'unclosed **bold**');
  assert.equal(htmlToMarkdown('</b>stray close'), 'stray close');
});

test('wikilinks are found with and without an alias, and not inside code', () => {
  const md = 'See [[Runbook]] and [[Leavers list|the list]].\n`[[not this]]`\n```\n[[nor this]]\n```\n[[ Spaced  Out ]]';
  assert.deepEqual(extractWikiLinks(md), [
    { target: 'Runbook', alias: '' },
    { target: 'Leavers list', alias: 'the list' },
    { target: 'Spaced  Out', alias: '' },
  ]);
  assert.equal(linkKey(' Spaced  Out '), linkKey('spaced out'));
});

test('tags follow Obsidian: not headings, not numbers, not mid-word', () => {
  assert.deepEqual(extractTags('# Heading\n#ops and #On-Call/pager but not #123, a#b or `#code`'), ['ops', 'on-call/pager']);
});

test('a GFM table parses with its alignments, short rows padded', () => {
  assert.deepEqual(parseTable('| a | b | c |\n| :-- | :-: | --: |\n| 1 | 2 |\n| x \\| y | z | w |'), {
    header: ['a', 'b', 'c'],
    align: ['left', 'center', 'right'],
    rows: [['1', '2', ''], ['x | y', 'z', 'w']],
  });
  assert.equal(parseTable('| a |\n| not a rule |'), null);
});

// ── Formatting commands ─────────────────────────────────────────────────────

test('bold wraps a selection, and the same command unwraps it', () => {
  const on = applied('make bold', toggleWrap('make bold', 5, 9, '**'));
  assert.equal(on.text, 'make **bold**');
  assert.deepEqual(on.sel, [7, 11], 'the words stay selected');
  const off = applied(on.text, toggleWrap(on.text, 7, 11, '**'));
  assert.equal(off.text, 'make bold');
  assert.equal(applied('**x**', toggleWrap('**x**', 0, 5, '**')).text, 'x', 'selecting the markers too also unwraps');
});

test('with nothing selected, an empty pair goes in with the caret between', () => {
  const r = toggleWrap('ab', 1, 1, '==');
  assert.equal(applied('ab', r).text, 'a====b');
  assert.deepEqual([r.anchor, r.head], [3, 3]);
  assert.equal(applied('x', toggleWrap('x', 0, 1, '<u>', '</u>')).text, '<u>x</u>');
});

test('a link selects the part still to be typed', () => {
  const r = insertLink('see docs', 4, 8);
  assert.equal(applied('see docs', r).text, 'see [docs](https://)');
  assert.equal('see [docs](https://)'.slice(r.anchor, r.head), 'https://');
  assert.equal(applied('https://a.b', insertLink('https://a.b', 0, 11)).text, '[](https://a.b)');
});

test('headings and lists apply to every line touched, and toggle off', () => {
  assert.equal(applied('one\ntwo', setBlock('one\ntwo', 0, 7, 'ordered')).text, '1. one\n2. two');
  assert.equal(applied('- a\n- b', setBlock('- a\n- b', 0, 7, 'bullet')).text, 'a\nb', 'all bullets: toggled off');
  assert.equal(applied('## old', setBlock('## old', 3, 3, 'h1')).text, '# old', 'one heading level replaces another');
  assert.equal(applied('# one', setBlock('# one', 2, 2, 'h1')).text, 'one');
  assert.equal(applied('- [x] a', setBlock('- [x] a', 0, 0, 'bullet')).text, '- a');
  assert.equal(applied('\t- nested', setBlock('\t- nested', 3, 3, 'task')).text, '\t- [ ] nested', 'indent kept');
  assert.equal(applied('a', setBlock('a', 0, 1, 'quote')).text, '> a');
});

test('the caret moves with the text a prefix pushed along', () => {
  const r = setBlock('hello', 2, 2, 'h2');
  assert.equal(applied('hello', r).text, '## hello');
  assert.deepEqual([r.anchor, r.head], [5, 5]);
  assert.equal(mapPos(1, [{ from: 0, to: 3, insert: '' }]), 0, 'a caret inside removed text lands at its start');
});

test('Ctrl+Enter ticks and unticks, and makes a task of a plain line', () => {
  assert.equal(applied('- [ ] a', toggleTask('- [ ] a', 6)).text, '- [x] a');
  assert.equal(applied('- [X] a', toggleTask('- [X] a', 6)).text, '- [ ] a');
  assert.equal(applied('a', toggleTask('a', 1)).text, '- [ ] a');
});

test('blocks land on their own lines, replacing an empty one', () => {
  const r = insertBlock('text', 4, SNIPPETS.table);
  const out = applied('text', r).text;
  assert.equal(out, 'text\n| Column | Column |\n| --- | --- |\n|  |  |');
  assert.equal(out.slice(r.anchor, r.head), 'Column', 'the first header is selected to type over');
  assert.equal(applied('a\n\nb', insertBlock('a\n\nb', 2, SNIPPETS.divider)).text, 'a\n---\n\nb');
  assert.equal(applied('a\n> ', insertBlock('a\n> ', 4, SNIPPETS.divider)).text, 'a\n---\n', 'a bare marker counts as empty');
  assert.ok(Object.values(SNIPPETS).every(s => !s.includes('\u0001\u0001')));
});

// ── The parser extensions ───────────────────────────────────────────────────

const parse = doc => {
  const names = [];
  parser.configure([GFM, ...OBSIDIAN_EXTENSIONS]).parse(doc).iterate({
    enter(n) { names.push(`${n.name}:${doc.slice(n.from, n.to)}`); },
  });
  return names;
};

test('==highlight==, [[links]] and #tags parse, and not inside code', () => {
  const n = parse('a ==hi== [[Note|alias]] #ops `==no== [[no]] #no`');
  assert.ok(n.includes('Highlight:==hi=='));
  assert.ok(n.includes('WikiLinkTarget:Note'));
  assert.ok(n.includes('WikiLinkAlias:alias'));
  assert.ok(n.includes('Tag:#ops'));
  assert.ok(!n.some(x => x.includes('Tag:#no') || x.includes('Highlight:==no')));
});

test('what is not a tag or a link stays text', () => {
  const n = parse('# Heading #real\n#123 a#b [[]] [[a\nb]] == spaced ==');
  assert.ok(n.includes('Tag:#real'));
  assert.ok(!n.some(x => /^Tag:#(123|b)/.test(x)));
  assert.ok(!n.some(x => x.startsWith('WikiLink:')));
  assert.ok(!n.some(x => x.startsWith('Highlight:')));
});

// ── .md files ───────────────────────────────────────────────────────────────

