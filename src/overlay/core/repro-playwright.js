// Pure zero-dep Playwright E2E snippet generator for Micro-Repro traces (lazy repro chunk)

const MAX_PLAYWRIGHT_STEPS = 28;
const MAX_PLAYWRIGHT_CHARS = 5800;

function sanitizeTestTitle(raw) {
  const clean = String(raw || "micro-repro verification")
    .replace(/[\r\n\t]+/g, " ")
    .replace(/\s{2,}/g, " ")
    .trim()
    .slice(0, 72);
  return clean || "micro-repro verification";
}

function safeComment(raw, maxLen = 110) {
  return String(raw || "")
    .replace(/[\r\n]+/g, " ")
    .replace(/\s{2,}/g, " ")
    .trim()
    .slice(0, maxLen);
}

function normalizePlaywrightKey(rawKey) {
  const k = String(rawKey || "").trim();
  if (!k) return "Enter";
  if (k === " ") return "Space";
  return k;
}

function sampleInputForEvent(ev) {
  const detail = String(ev?.detail || "");
  if (/secret/i.test(detail)) {
    return { value: "TEST_SECRET_VALUE", isSecret: true };
  }
  const lenMatch = /length=(\d+)/.exec(detail);
  const targetLen = lenMatch ? Math.max(1, Math.min(24, Number(lenMatch[1]) || 4)) : 4;
  const label = `${ev?.label || ""} ${ev?.selector || ""}`.toLowerCase();
  if (label.includes("email")) return { value: "test@example.com", isSecret: false };
  if (label.includes("search") || label.includes("query")) return { value: "sample query", isSecret: false };
  if (label.includes("phone") || label.includes("tel")) return { value: "5550100", isSecret: false };
  if (label.includes("url") || label.includes("link")) return { value: "https://example.com", isSecret: false };
  return { value: "test".repeat(Math.ceil(targetLen / 4)).slice(0, targetLen), isSecret: false };
}

export function generatePlaywrightReproTest(repro, opts = {}) {
  if (!repro || typeof repro !== "object") return "";
  const events = Array.isArray(repro.events) ? repro.events : [];
  const summary = repro.summary || {};

  const fallbackUrl =
    typeof window !== "undefined" && window.location && window.location.href
      ? window.location.href
      : "http://localhost:3000/";
  const pageUrl = String(opts.pageUrl || repro.pageUrl || fallbackUrl).slice(0, 320);

  const primaryLabel = summary.primaryTarget?.label || summary.primaryTarget?.selector || "";
  const titleHint = opts.testName || (primaryLabel ? `repro: ${primaryLabel}` : "repro: user interaction trace");
  const testTitle = sanitizeTestTitle(titleHint);

  const hasGraphqlOrRpc = events.some(
    (ev) => ev && ev.kind === "network" && ev.failed && (ev.errorKind === "graphql" || ev.errorKind === "rpc")
  );
  const perfEvents = events.filter((ev) => ev && ev.kind === "perf");
  const failedNetUrls = events
    .filter((ev) => ev && ev.kind === "network" && ev.failed && ev.url)
    .slice(0, 4);

  const lines = [
    'import { test, expect } from "@playwright/test";',
    "",
    `test(${JSON.stringify(testTitle)}, async ({ page }) => {`,
    "  const consoleErrors: string[] = [];",
    "  const failedRequests: string[] = [];",
    "",
    '  page.on("console", (msg) => {',
    '    if (msg.type() === "error") consoleErrors.push(msg.text());',
    "  });",
    '  page.on("pageerror", (err) => consoleErrors.push(err.message));',
    '  page.on("response", async (res) => {',
    "    if (res.status() >= 400) {",
    '      failedRequests.push(`${res.status()} ${res.request().method()} ${res.url()}`);',
    "      return;",
    "    }",
  ];

  if (hasGraphqlOrRpc) {
    lines.push(
      '    const ct = res.headers()["content-type"] || "";',
      '    if (res.status() < 300 && /json|graphql/i.test(ct)) {',
      "      try {",
      "        const body = await res.json();",
      "        if (Array.isArray(body?.errors) && body.errors.length > 0) {",
      '          failedRequests.push(`GQL 200 ${res.url()}: ${body.errors[0]?.message || "errors"}`);',
      "        } else if (body?.error) {",
      '          failedRequests.push(`RPC 200 ${res.url()}: ${typeof body.error === "string" ? body.error : body.error?.message || "error"}`);',
      "        }",
      "      } catch {",
      "      }",
      "    }"
    );
  }
  lines.push("  });");

  const vp = repro.viewport;
  if (vp && Number.isFinite(Number(vp.width)) && Number.isFinite(Number(vp.height)) && vp.width >= 200 && vp.height >= 200) {
    lines.push(
      `  await page.setViewportSize({ width: ${Math.round(vp.width)}, height: ${Math.round(vp.height)} });`
    );
  }

  lines.push(`  await page.goto(${JSON.stringify(pageUrl)}, { waitUntil: "domcontentloaded" });`);

  let stepCount = 0;
  let lastInputSel = "";
  for (const ev of events) {
    if (!ev || typeof ev !== "object") continue;
    if (stepCount >= MAX_PLAYWRIGHT_STEPS) break;

    if (ev.kind === "click" && ev.selector) {
      lastInputSel = "";
      lines.push(`  await page.locator(${JSON.stringify(ev.selector)}).first().click();`);
      stepCount += 1;
    } else if (ev.kind === "dblclick" && ev.selector) {
      lastInputSel = "";
      lines.push(`  await page.locator(${JSON.stringify(ev.selector)}).first().dblclick();`);
      stepCount += 1;
    } else if (ev.kind === "input" && ev.selector) {
      if (lastInputSel === ev.selector) continue;
      lastInputSel = ev.selector;
      const sample = sampleInputForEvent(ev);
      if (sample.isSecret) {
        lines.push("  // Replace with test fixture credential (original secret redacted)");
      }
      lines.push(
        `  await page.locator(${JSON.stringify(ev.selector)}).first().fill(${JSON.stringify(sample.value)});`
      );
      stepCount += 1;
    } else if (ev.kind === "key") {
      lastInputSel = "";
      const key = normalizePlaywrightKey(ev.detail);
      if (ev.selector && (key === "Enter" || key === "Escape" || key === "Tab")) {
        lines.push(`  await page.locator(${JSON.stringify(ev.selector)}).first().press(${JSON.stringify(key)});`);
      } else {
        lines.push(`  await page.keyboard.press(${JSON.stringify(key)});`);
      }
      stepCount += 1;
    } else if (ev.kind === "scroll") {
      lastInputSel = "";
      const sx = Number.isFinite(Number(ev.scrollX)) ? Math.round(Number(ev.scrollX)) : 0;
      const sy = Number.isFinite(Number(ev.scrollY)) ? Math.round(Number(ev.scrollY)) : 0;
      lines.push(`  await page.evaluate(() => window.scrollTo(${sx}, ${sy}));`);
      stepCount += 1;
    } else if (ev.kind === "network" && ev.failed) {
      const tag = ev.errorKind === "graphql" ? "GraphQL HTTP 200" : ev.errorKind === "rpc" ? "RPC HTTP 200" : `HTTP ${ev.status || "ERR"}`;
      lines.push(`  // Observed failure: [${tag}] ${safeComment(`${ev.method || "GET"} ${ev.url || ""} ${ev.detail || ""}`, 96)}`);
    } else if (ev.kind === "error" || (ev.kind === "console" && ev.level === "error")) {
      lines.push(`  // Observed error: ${safeComment(ev.detail, 96)}`);
    } else if (ev.kind === "perf") {
      const perfLabel =
        ev.metric === "CLS"
          ? `CLS ${Number(ev.value || 0).toFixed(3)}`
          : `${ev.metric || "JANK"} ${Math.round(Number(ev.durationMs) || 0)}ms`;
      lines.push(`  // Observed Web Vitals: ${safeComment(`${perfLabel} ${ev.detail || ""}`, 96)}`);
    }
  }

  if (stepCount === 0) {
    lines.push("  // No pointer/keyboard steps recorded — verify page load and runtime health");
  }

  if (failedNetUrls.length > 0) {
    lines.push('  await page.waitForLoadState("networkidle").catch(() => {});');
  }

  lines.push(
    "",
    '  expect(consoleErrors, "Expected zero console/runtime errors").toEqual([]);',
    '  expect(failedRequests, "Expected zero failed HTTP/GraphQL/RPC responses").toEqual([]);'
  );

  if (perfEvents.length > 0) {
    const clsTotal = perfEvents
      .filter((e) => e.metric === "CLS")
      .reduce((acc, e) => acc + (Number(e.value) || 0), 0);
    const maxJank = perfEvents
      .filter((e) => e.metric !== "CLS")
      .reduce((acc, e) => Math.max(acc, Number(e.durationMs) || 0), 0);
    const parts = [];
    if (clsTotal > 0) parts.push(`CLS=${clsTotal.toFixed(3)} (target < 0.10)`);
    if (maxJank > 0) parts.push(`max jank=${Math.round(maxJank)}ms (target < 200ms)`);
    if (parts.length > 0) {
      lines.push(`  // Verify Web Vitals regression resolved: ${parts.join(", ")}`);
    }
  }

  lines.push("});");

  const code = lines.join("\n");
  return code.length > MAX_PLAYWRIGHT_CHARS ? `${code.slice(0, MAX_PLAYWRIGHT_CHARS - 20)}\n  // truncated\n});` : code;
}
