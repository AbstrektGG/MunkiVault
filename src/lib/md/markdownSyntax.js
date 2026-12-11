// The Markdown the scratchpad understands, as parser extensions.
//
// CommonMark and GitHub's additions (tables, task lists, strikethrough,
// autolinks) come with @lezer/markdown. These three are the Obsidian ones on
// top, which people who keep notes in Obsidian will type out of habit:
//
//   ==highlight==       a marker-pen highlight
//   [[Note title]]      a link to another note, optionally [[Title|shown as]]
//   #tag                a tag, which a click turns into a search
//
// They are parse-tree nodes rather than regular expressions over the text so
// that code is left alone for free: `==x==` inside backticks or a fenced block
// is never a highlight, because the parser never looks for inline syntax there.

import { tags as t } from '@lezer/highlight';

const Punctuation = /[!"#$%&'()*+,\-./:;<=>?@[\\\]^_`{|}~\xA1‐-‧]/;

const HighlightDelim = { resolve: 'Highlight', mark: 'HighlightMark' };

/** ==text==, delimiter rules copied from GFM's ~~strikethrough~~. */
export const Highlight = {
  defineNodes: [
    { name: 'Highlight', style: { 'Highlight/...': t.special(t.content) } },
    { name: 'HighlightMark', style: t.processingInstruction },
  ],
  parseInline: [{
    name: 'Highlight',
    parse(cx, next, pos) {
      if (next !== 61 /* = */ || cx.char(pos + 1) !== 61 || cx.char(pos + 2) === 61) return -1;
      const before = cx.slice(pos - 1, pos);
      const after = cx.slice(pos + 2, pos + 3);
      const sBefore = /\s|^$/.test(before);
      const sAfter = /\s|^$/.test(after);
      const pBefore = Punctuation.test(before);
      const pAfter = Punctuation.test(after);
      return cx.addDelimiter(HighlightDelim, pos, pos + 2,
        !sAfter && (!pAfter || sBefore || pBefore),
        !sBefore && (!pBefore || sAfter || pAfter));
    },
    after: 'Emphasis',
  }],
};

/** [[Target]] or [[Target|Alias]], on one line. */
export const WikiLink = {
  defineNodes: [
    { name: 'WikiLink', style: t.link },
    { name: 'WikiLinkMark', style: t.processingInstruction },
    { name: 'WikiLinkTarget' },
    { name: 'WikiLinkAlias' },
  ],
  parseInline: [{
    name: 'WikiLink',
    parse(cx, next, pos) {
      if (next !== 91 /* [ */ || cx.char(pos + 1) !== 91) return -1;
      let end = pos + 2;
      let pipe = -1;
      for (; end < cx.end; end++) {
        const ch = cx.char(end);
        if (ch === 10 || ch === 91) return -1;
        if (ch === 124 /* | */ && pipe < 0) pipe = end;
        if (ch === 93 /* ] */) break;
      }
      if (end >= cx.end - 1 || cx.char(end + 1) !== 93) return -1;
      const targetEnd = pipe < 0 ? end : pipe;
      if (!cx.slice(pos + 2, targetEnd).trim()) return -1;
      const children = [
        cx.elt('WikiLinkMark', pos, pos + 2),
        cx.elt('WikiLinkTarget', pos + 2, targetEnd),
      ];
      if (pipe >= 0) {
        children.push(cx.elt('WikiLinkMark', pipe, pipe + 1));
        children.push(cx.elt('WikiLinkAlias', pipe + 1, end));
      }
      children.push(cx.elt('WikiLinkMark', end, end + 2));
      return cx.addElement(cx.elt('WikiLink', pos, end + 2, children));
    },
    before: 'Link',
  }],
};

const TAG_CHAR = /[\p{L}\p{N}_/-]/u;
const TAG_NON_DIGIT = /[\p{L}_/-]/u;

/** #tag: after a space or the start of a line, and not all digits. */
export const Tag = {
  defineNodes: [{ name: 'Tag', style: t.labelName }],
  parseInline: [{
    name: 'Tag',
    parse(cx, next, pos) {
      if (next !== 35 /* # */) return -1;
      const before = cx.slice(pos - 1, pos);
      if (before && !/[\s(]/.test(before)) return -1;
      let end = pos + 1;
      let sawNonDigit = false;
      while (end < cx.end) {
        const ch = cx.slice(end, end + 1);
        if (!TAG_CHAR.test(ch)) break;
        if (TAG_NON_DIGIT.test(ch)) sawNonDigit = true;
        end++;
      }
      if (end === pos + 1 || !sawNonDigit) return -1;
      return cx.addElement(cx.elt('Tag', pos, end));
    },
    before: 'Emphasis',
  }],
};

export const OBSIDIAN_EXTENSIONS = [Highlight, WikiLink, Tag];
