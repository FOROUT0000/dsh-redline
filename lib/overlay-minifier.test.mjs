// SPDX-License-Identifier: MIT
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import { splitChunkedCss, minifyCss, compactJs } from "./overlay-minifier.mjs";

describe("splitChunkedCss", () => {
  it("extracts core CSS and merges multiple non-contiguous chunk sections cleanly", () => {
    const css = [
      ":host { display: block; }",
      "/* @rl-chunk:pins */",
      ".rl-diff-table { display: flex; }",
      "/* @rl-chunk-end */",
      ".rl-dock { position: fixed; }",
      "/* @rl-chunk:style */",
      ".rl-boxmodel { padding: 10px; }",
      "/* @rl-chunk-end */",
      "/* @rl-chunk:pins */",
      ".rl-baseline-card { gap: 8px; }",
      "/* @rl-chunk-end */",
    ].join("\n");

    const { coreCss, chunkCss } = splitChunkedCss(css, ["pins", "style"]);
    assert.match(coreCss, /:host/);
    assert.match(coreCss, /\.rl-dock/);
    assert.doesNotMatch(coreCss, /\.rl-diff-table/);
    assert.doesNotMatch(coreCss, /\.rl-boxmodel/);
    assert.doesNotMatch(coreCss, /\.rl-baseline-card/);
    assert.match(chunkCss.pins, /\.rl-diff-table/);
    assert.match(chunkCss.pins, /\.rl-baseline-card/);
    assert.match(chunkCss.style, /\.rl-boxmodel/);
  });

  it("rejects nested, unclosed, stray-end, and unknown chunk markers", () => {
    assert.throws(() => splitChunkedCss("/* @rl-chunk:a */\n/* @rl-chunk:b */\n/* @rl-chunk-end */"), /Nested/);
    assert.throws(() => splitChunkedCss("/* @rl-chunk:a */\n.x{}"), /Unclosed/);
    assert.throws(() => splitChunkedCss(".x{}\n/* @rl-chunk-end */"), /Unexpected/);
    assert.throws(() => splitChunkedCss("/* @rl-chunk:evil */\n.x{}\n/* @rl-chunk-end */", ["pins"]), /Unknown/);
  });
});

describe("minifyCss", () => {
  it("compacts rules while preserving strings, calc() spacing, and descendant pseudo-selectors", () => {
    const input = `
      /* Header comment */
      .rl-card {
        width: calc(100vw - 24px);
        height: calc(50% + 12px);
        content: "a ; b : { c } /* keep */";
        color: var(--rl-text);
      }
      .rl-parent :hover > .rl-child {
        margin: 4px /* mid */ 8px;
      }
    `;
    const out = minifyCss(input);
    assert.doesNotMatch(out, /Header comment/);
    assert.ok(out.includes("width:calc(100vw - 24px)"), `calc minus corrupted: ${out}`);
    assert.ok(out.includes("height:calc(50% + 12px)"), `calc plus corrupted: ${out}`);
    assert.ok(out.includes('content:"a ; b : { c } /* keep */"'), `string literal corrupted: ${out}`);
    assert.ok(out.includes(".rl-parent :hover>.rl-child"), `descendant pseudo-selector corrupted: ${out}`);
    assert.ok(out.includes("margin:4px 8px}"), `trailing semicolon or mid-comment space broken: ${out}`);
  });
});

describe("compactJs", () => {
  it("strips comments/whitespace while preserving strings, templates, regexes, division, unary ops, and ASI", () => {
    const src = `
      // top comment
      const url = "https://example.com/*not-a-comment*/";
      /* block comment */
      function compute(a, b, reStr) {
        const ratio = (a + b) / 2;
        const matched = /\\/foo\\/[a-z]+/gi.test(reStr);
        if (matched) /bar/.test(reStr);
        const tpl = \`val=\${ { x: a + +b, y: a - -b }.x } / \${ratio}\`;
        const asi = a
        const next = b
        return { url, ratio, matched, tpl, asi, next };
      }
      compute(10, 4, "/foo/abc");
    `;

    const compacted = compactJs(src);
    assert.ok(compacted.length < src.length * 0.85, "should meaningfully shrink JS");
    assert.doesNotMatch(compacted, /top comment/);
    assert.doesNotMatch(compacted, /block comment/);

    const result = vm.runInNewContext(compacted);
    assert.equal(result.url, "https://example.com/*not-a-comment*/");
    assert.equal(result.ratio, 7);
    assert.equal(result.matched, true);
    assert.equal(result.tpl, "val=14 / 7");
    assert.equal(result.asi, 10);
    assert.equal(result.next, 4);
  });

  it("drops redundant trailing semicolons before closing braces while preserving empty control-flow bodies", () => {
    const src = `
      function f(n) {
        let i = 0;
        if (n < 0);
        else { while (i < n) { i += 1; } }
        return i;
      }
      f(4);
    `;
    const compacted = compactJs(src);
    assert.ok(compacted.includes("if(n<0);"), `empty if body semicolon must be preserved: ${compacted}`);
    assert.ok(compacted.includes("i+=1}"), `redundant semicolon before } should be dropped: ${compacted}`);
    assert.ok(compacted.includes("return i}"), `redundant return semicolon before } should be dropped: ${compacted}`);
    assert.equal(vm.runInNewContext(compacted), 4);
  });
});

