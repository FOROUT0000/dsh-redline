// SPDX-License-Identifier: MIT
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import {
  decodeVlqMappings,
  parseSourceMap,
  originalPositionFor,
  extractSourceMappingUrl,
  isLoopbackHttpUrl,
  isLikelyCompiledSource,
  resolveSourceMetaViaMap,
  clearSourceMapCache,
} from "./source-map-resolver.js";
import { storeAnnotations, formatContext, globalPending } from "./index.js";

// Tiny VLQ encoder for deterministic test fixtures
const B64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
function encodeVlq(val) {
  let vlq = val < 0 ? ((-val) << 1) + 1 : val << 1;
  let out = "";
  do {
    let digit = vlq & 31;
    vlq >>>= 5;
    if (vlq > 0) digit |= 32;
    out += B64[digit];
  } while (vlq > 0);
  return out;
}

function buildMappingLine(segments) {
  // Each segment: [genCol, srcIdx, origLine, origCol, nameIdx?] (absolute 0-based)
  let prevGen = 0;
  let prevSrc = 0;
  let prevLine = 0;
  let prevCol = 0;
  let prevName = 0;
  return segments
    .map((s) => {
      let chunk =
        encodeVlq(s[0] - prevGen) +
        encodeVlq(s[1] - prevSrc) +
        encodeVlq(s[2] - prevLine) +
        encodeVlq(s[3] - prevCol);
      prevGen = s[0];
      prevSrc = s[1];
      prevLine = s[2];
      prevCol = s[3];
      if (s.length >= 5) {
        chunk += encodeVlq(s[4] - prevName);
        prevName = s[4];
      }
      return chunk;
    })
    .join(",");
}

test("source-map-resolver: decodes VLQ mappings and resolves exact line:col + indexed sections", () => {
  // Line 1 (0-based 0): genCol 0 -> src 0 line 0 col 0
  // Line 2 (0-based 1): genCol 4 -> src 0 line 41 col 12 name 0 ("UpgradeButton")
  const line0 = buildMappingLine([[0, 0, 0, 0]]);
  const line1 = buildMappingLine([
    [0, 0, 10, 2],
    [4, 0, 41, 12, 0],
    [20, 0, 41, 28],
  ]);
  const mapJson = {
    version: 3,
    sources: ["webpack://_N_E/./src/components/UpgradeButton.tsx"],
    names: ["UpgradeButton"],
    mappings: `${line0};${line1}`,
  };

  const decoded = decodeVlqMappings(mapJson.mappings);
  assert.equal(decoded.length, 2);

  const parsed = parseSourceMap(mapJson);
  const hit = originalPositionFor(parsed, 2, 10); // 1-based line 2, col 10 (0-based col 9 -> segment at genCol 4)
  assert.equal(hit.file, "src/components/UpgradeButton.tsx");
  assert.equal(hit.shortFile, "UpgradeButton.tsx");
  assert.equal(hit.line, 42);
  assert.equal(hit.column, 13);
  assert.equal(hit.name, "UpgradeButton");

  // Indexed Source Map (Next.js / Webpack / Turbopack sections format)
  const indexed = parseSourceMap({
    version: 3,
    sections: [
      {
        offset: { line: 100, column: 0 },
        map: {
          version: 3,
          sources: ["turbopack:///[project]/app/billing/PlanCard.tsx"],
          names: ["PlanCard"],
          mappings: buildMappingLine([[8, 0, 17, 6, 0]]),
        },
      },
    ],
  });
  const secHit = originalPositionFor(indexed, 101, 10);
  assert.equal(secHit.file, "app/billing/PlanCard.tsx");
  assert.equal(secHit.line, 18);
  assert.equal(secHit.column, 7);
});

test("source-map-resolver: resolves external .map on disk and inline base64 sourceMappingURL", async () => {
  clearSourceMapCache();
  const root = mkdtempSync(path.join(tmpdir(), "rl-sm-"));
  try {
    // 1. Next.js style .next/static/chunks/app/checkout/page.js.map
    const nextDir = path.join(root, ".next", "static", "chunks", "app", "checkout");
    mkdirSync(nextDir, { recursive: true });
    const map1 = {
      version: 3,
      sources: ["webpack://_N_E/./src/app/checkout/CheckoutForm.tsx"],
      names: ["CheckoutForm"],
      mappings: `;${buildMappingLine([[6, 0, 87, 14, 0]])}`,
    };
    writeFileSync(path.join(nextDir, "page.js.map"), JSON.stringify(map1), "utf8");

    const resolved1 = await resolveSourceMetaViaMap(
      {
        framework: "next",
        component: "CheckoutForm",
        file: "app/checkout/page.js",
        shortFile: "page.js",
        line: 2,
        column: 8,
        rawUrl: "http://localhost:3000/_next/static/chunks/app/checkout/page.js?v=123",
      },
      { roots: [root], allowLoopbackFetch: false }
    );
    assert.equal(resolved1.file, "src/app/checkout/CheckoutForm.tsx");
    assert.equal(resolved1.shortFile, "CheckoutForm.tsx");
    assert.equal(resolved1.line, 88);
    assert.equal(resolved1.column, 15);
    assert.equal(resolved1.location, "src/app/checkout/CheckoutForm.tsx:88");
    assert.equal(resolved1.sourceMapped, true);

    // 2. Vite inline base64 sourceMappingURL inside dist/assets/hero.js
    const distDir = path.join(root, "dist", "assets");
    mkdirSync(distDir, { recursive: true });
    const inlineMap = {
      version: 3,
      sources: ["file:///workspace/src/components/HeroCta.tsx"],
      names: ["HeroCta"],
      mappings: buildMappingLine([[2, 0, 24, 4, 0]]),
    };
    const b64 = Buffer.from(JSON.stringify(inlineMap), "utf8").toString("base64");
    const jsBody = `export function HeroCta(){return null;}\n//# sourceMappingURL=data:application/json;charset=utf-8;base64,${b64}\n`;
    assert.ok(extractSourceMappingUrl(jsBody).startsWith("data:application/json"));
    writeFileSync(path.join(distDir, "hero.js"), jsBody, "utf8");

    const resolved2 = await resolveSourceMetaViaMap(
      {
        framework: "react",
        component: "HeroCta",
        file: "assets/hero.js",
        shortFile: "hero.js",
        line: 1,
        column: 5,
        rawUrl: "http://localhost:5173/assets/hero.js",
      },
      { roots: [root], allowLoopbackFetch: false }
    );
    assert.equal(resolved2.file, "src/components/HeroCta.tsx");
    assert.equal(resolved2.line, 25);
    assert.equal(resolved2.column, 5);
    assert.equal(resolved2.sourceMapped, true);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("source-map-resolver: blocks path traversal and non-loopback SSRF URLs while supporting loopback dev fetch", async () => {
  clearSourceMapCache();
  const outer = mkdtempSync(path.join(tmpdir(), "rl-sm-sec-"));
  const inner = path.join(outer, "workspace");
  mkdirSync(inner, { recursive: true });
  try {
    // Place a secret map OUTSIDE workspace root
    const outsideMap = {
      version: 3,
      sources: ["src/SecretLeak.tsx"],
      names: [],
      mappings: buildMappingLine([[0, 0, 5, 1]]),
    };
    writeFileSync(path.join(outer, "secret.js.map"), JSON.stringify(outsideMap), "utf8");

    // Path traversal via ../ and encoded %2e%2e must be blocked
    const trav1 = await resolveSourceMetaViaMap(
      {
        framework: "react",
        file: "../secret.js",
        line: 1,
        column: 1,
        rawUrl: "http://localhost:3000/../secret.js",
      },
      { roots: [inner], allowLoopbackFetch: false }
    );
    assert.equal(trav1.file, "../secret.js");
    assert.equal(trav1.sourceMapped, undefined);

    const trav2 = await resolveSourceMetaViaMap(
      {
        framework: "react",
        file: "secret.js",
        line: 1,
        column: 1,
        rawUrl: "http://localhost:3000/%2e%2e/secret.js",
      },
      { roots: [inner], allowLoopbackFetch: false }
    );
    assert.equal(trav2.sourceMapped, undefined);

    // SSRF guard: non-loopback hosts & metadata IPs must never be fetched
    assert.equal(isLoopbackHttpUrl("http://localhost:5173/assets/app.js"), true);
    assert.equal(isLoopbackHttpUrl("http://127.0.0.1:3000/app.js"), true);
    assert.equal(isLoopbackHttpUrl("http://[::1]:3000/app.js"), true);
    assert.equal(isLoopbackHttpUrl("https://evil.example.com/app.js"), false);
    assert.equal(isLoopbackHttpUrl("http://169.254.169.254/latest/meta-data"), false);
    assert.equal(isLoopbackHttpUrl("file:///etc/passwd"), false);

    let fetchedUrls = [];
    const mockFetch = async (url) => {
      fetchedUrls.push(url);
      if (url === "http://127.0.0.1:5173/chunks/dashboard.js.map") {
        return {
          ok: true,
          headers: { get: () => null },
          text: async () =>
            JSON.stringify({
              version: 3,
              sources: ["src/pages/Dashboard.tsx"],
              names: ["Dashboard"],
              mappings: buildMappingLine([[0, 0, 31, 4, 0]]),
            }),
        };
      }
      return { ok: false };
    };

    const blockedExternal = await resolveSourceMetaViaMap(
      {
        framework: "react",
        file: "app.js",
        line: 1,
        column: 1,
        rawUrl: "https://evil.example.com/app.js",
      },
      { roots: [inner], allowLoopbackFetch: true, fetchImpl: mockFetch }
    );
    assert.equal(fetchedUrls.length, 0);
    assert.equal(blockedExternal.sourceMapped, undefined);

    const loopbackOk = await resolveSourceMetaViaMap(
      {
        framework: "react",
        file: "chunks/dashboard.js",
        line: 1,
        column: 2,
        rawUrl: "http://127.0.0.1:5173/chunks/dashboard.js?t=99",
      },
      { roots: [inner], allowLoopbackFetch: true, fetchImpl: mockFetch }
    );
    assert.equal(loopbackOk.file, "src/pages/Dashboard.tsx");
    assert.equal(loopbackOk.line, 32);
    assert.equal(loopbackOk.column, 5);
    assert.equal(loopbackOk.sourceMapped, true);
    assert.equal(isLikelyCompiledSource({ file: "src/App.tsx", line: 10 }), false);
    assert.equal(isLikelyCompiledSource({ file: "assets/chunk-1.js", line: 10 }), true);
  } finally {
    rmSync(outer, { recursive: true, force: true });
  }
});

test("lib/index storeAnnotations: resolves compiled React 19 _debugStack chunk via disk .map into agent handoff", async () => {
  clearSourceMapCache();
  const tmpDist = path.join(process.cwd(), "dist", "__rl_sm_test__");
  mkdirSync(tmpDist, { recursive: true });
  try {
    const mapObj = {
      version: 3,
      sources: ["src/components/PricingToggle.tsx"],
      names: ["PricingToggle"],
      mappings: `;;${buildMappingLine([[4, 0, 63, 8, 0]])}`,
    };
    writeFileSync(path.join(tmpDist, "bundle.js.map"), JSON.stringify(mapObj), "utf8");

    await storeAnnotations({
      pageUrl: "http://localhost:3000/pricing",
      pageTitle: "Pricing",
      pins: [
        {
          id: "pin_sm_1",
          tag: "button",
          selector: "pricing-card >>> button.toggle",
          label: "button.toggle",
          comment: "Switch toggle overlaps badge",
          source: {
            framework: "react",
            component: "PricingToggle",
            file: "__rl_sm_test__/bundle.js",
            shortFile: "bundle.js",
            line: 3,
            column: 6,
            rawUrl: "http://localhost:3000/__rl_sm_test__/bundle.js",
            stack: ["PricingToggle", "PricingPage"],
          },
        },
      ],
    });

    const ctx = globalPending.context || formatContext({ pageUrl: "http://localhost:3000/pricing", pins: [] }).text;
    assert.ok(ctx.includes("Source: src/components/PricingToggle.tsx:64:9"), `Expected mapped .tsx source in:\n${ctx}`);
    assert.ok(ctx.includes("pricing-card >>> button.toggle"));
  } finally {
    rmSync(tmpDist, { recursive: true, force: true });
  }
});
