import { test } from "node:test";
import assert from "node:assert/strict";
import { renderMarkdown } from "../src/lib/md/render";

test("==highlight== becomes a mark, and not inside code", () => {
  assert.match(renderMarkdown("a ==b== c"), /a <mark>b<\/mark> c/);
  assert.match(renderMarkdown("`==b==`"), /<code>==b==<\/code>/);
});

test("[[links]] go to the entry by name, with an optional label", () => {
  assert.match(renderMarkdown("see [[Domain administrator]]"), /<a class="wikilink" href="\/search\?q=Domain%20administrator">Domain administrator<\/a>/);
  assert.match(renderMarkdown("[[CON-DC01|the server]]"), /href="\/search\?q=CON-DC01">the server<\/a>/);
});

test("#tags link to their entries; numbers, mid-word hashes and headings are left alone", () => {
  assert.match(renderMarkdown("rotate #break-glass monthly"), /<a class="tag-link" href="\/search\?q=%23break-glass">#break-glass<\/a>/);
  assert.doesNotMatch(renderMarkdown("issue #123"), /tag-link/);
  assert.doesNotMatch(renderMarkdown("https://x.example/#top"), /tag-link/);
  assert.match(renderMarkdown("# Heading"), /<h1>Heading<\/h1>/);
});

test("callouts render with their kind and title", () => {
  const html = renderMarkdown("> [!warning] Before you start\n> Take a snapshot.");
  assert.match(html, /<div class="callout callout-warning"><div class="callout-title">Before you start<\/div><p>Take a snapshot.<\/p>\s*<\/div>/);
  assert.match(renderMarkdown("> [!note] **Read** first\n> y"), /callout-title"><strong>Read<\/strong> first<\/div>/);
  assert.match(renderMarkdown("> [!tip]\n> Use the RMM."), /callout-tip"><div class="callout-title">Tip<\/div>/);
  assert.match(renderMarkdown("> just a quote"), /<blockquote>/);
});

test("task boxes are marks, not form controls", () => {
  const html = renderMarkdown("- [x] done\n- [ ] not yet");
  assert.match(html, /md-check on/);
  assert.match(html, /md-check" role="img" aria-label="Not done"/);
  assert.doesNotMatch(html, /<input/);
});

test("link labels and targets are escaped", () => {
  assert.doesNotMatch(renderMarkdown("[[<img src=x>]]"), /<img/);
  assert.match(renderMarkdown('[[a" onclick="x]]'), /href="\/search\?q=a%22%20onclick%3D%22x">a&quot; onclick=&quot;x<\/a>/);
});
