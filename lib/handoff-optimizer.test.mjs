import test from "node:test";
import assert from "node:assert/strict";
import {
  redactSensitiveText,
  sanitizeDomContext,
  sanitizeRecentErrors,
  sanitizeResponsiveMeta,
  sanitizeUtilityDiff,
  sanitizeTokenDriftPlan,
  sanitizeAnimationFrame,
  resolvePinGroupInfo,
  clusterPinsForHandoff,
  formatDomContextLines,
  formatRecentErrorLines,
  formatUtilityDiffLines,
  formatResponsiveCssLines,
  formatTokenDriftPlanLines,
  formatAnimationFrameLines,
} from "./handoff-optimizer.js";
import { formatContext, buildSections, startServer, globalPending } from "./index.js";

test("resolvePinGroupInfo and clusterPinsForHandoff group pins by source file, component, or semantic UI area", () => {
  const pins = [
    {
      id: "p1",
      tag: "h3",
      selector: "#plan-team > h3.title",
      source: { component: "PricingCard", file: "src/components/PricingCard.tsx", line: 18 },
      comment: "Tighten heading tracking",
    },
    {
      id: "p2",
      tag: "button",
      selector: "#plan-team > button.cta",
      source: { component: "PricingCard", file: "src/components/PricingCard.tsx", line: 44 },
      comment: "Increase button contrast",
    },
    {
      id: "p3",
      tag: "span",
      selector: "section#hero > span.badge",
      comment: "Standalone hero tweak",
    },
    {
      id: "p4",
      tag: "input",
      selector: "section#checkout-lab > form#coupon-form > input#coupon",
      comment: "Add aria-invalid",
    },
    {
      id: "p5",
      tag: "button",
      selector: "section#checkout-lab > form#coupon-form > button#pay-btn",
      comment: "Show inline error below button",
    },
  ];

  const info1 = resolvePinGroupInfo(pins[0]);
  assert.equal(info1.kind, "file");
  assert.equal(info1.label, "<PricingCard> (src/components/PricingCard.tsx)");

  const clusters = clusterPinsForHandoff(pins, { groupByComponent: true });
  assert.equal(clusters.length, 3);
  assert.equal(clusters[0].kind, "component-group");
  assert.equal(clusters[0].pins.length, 2);
  assert.equal(clusters[0].file, "src/components/PricingCard.tsx");
  assert.equal(clusters[1].kind, "single");
  assert.equal(clusters[1].pins[0].id, "p3");
  assert.equal(clusters[2].kind, "component-group");
  assert.equal(clusters[2].groupKind, "area");
  assert.equal(clusters[2].areaSelector, "form#coupon-form");
  assert.equal(clusters[2].pins.length, 2);

  // When disabled, every non-manual-group pin stays standalone
  const ungrouped = clusterPinsForHandoff(pins, { groupByComponent: false });
  assert.equal(ungrouped.length, 5);
  assert.ok(ungrouped.every((c) => c.kind === "single"));
});

test("Smart Context Budget omits bulky computed styles in favor of minimal HTML subtree, tokens, and exact CSS diff", () => {
  const samplePin = {
    id: "p-smart",
    tag: "button",
    selector: "#plan-team > button.cta",
    comment: "Make CTA punchier",
    changes: [
      { prop: "background-color", before: "#c81424", after: "#a60e1c" },
      { prop: "border-radius", before: "8px", after: "12px" },
    ],
    domContext: {
      mode: "full",
      parentTag: '<article id="plan-team" class="pricing-card">',
      html: '<button class="cta btn-primary">Start Free Trial</button>',
      classes: ["cta", "btn-primary"],
      tokens: ["--brand-vermilion: #c81424", "--radius-sm: 8px"],
      computed: {
        display: "inline-flex",
        position: "relative",
        width: "212px",
        height: "44px",
        padding: "10px 18px",
        "font-family": '"DM Sans", sans-serif',
        "font-size": "14px",
        "font-weight": "600",
        color: "rgb(255, 255, 255)",
        "background-color": "rgb(200, 20, 36)",
        "border-radius": "8px",
      },
    },
  };

  const smartLines = formatDomContextLines(samplePin, { smartContextBudget: true }).join("\n");
  const fullLines = formatDomContextLines(samplePin, { smartContextBudget: false }).join("\n");

  assert.ok(smartLines.includes("Minimal HTML subtree: <button"));
  assert.ok(smartLines.includes("Relevant classes: cta btn-primary"));
  assert.ok(smartLines.includes("Design tokens: --brand-vermilion: #c81424"));
  assert.equal(smartLines.includes("Computed styles:"), false, "smart budget must omit full computed styles dump");
  assert.ok(fullLines.includes("Computed styles:"), "verbose mode must include computed styles");
  assert.ok(smartLines.length < fullLines.length, "smart context budget must produce smaller payload");

  const smartCtx = formatContext({ pageUrl: "http://127.0.0.1:3000/", pageTitle: "Demo", pins: [samplePin] }, null, {
    smartContextBudget: true,
    groupByComponent: true,
  });
  const fullCtx = formatContext({ pageUrl: "http://127.0.0.1:3000/", pageTitle: "Demo", pins: [samplePin] }, null, {
    smartContextBudget: false,
    groupByComponent: true,
  });
  assert.ok(smartCtx.text.length < fullCtx.text.length);
  assert.ok(smartCtx.text.includes("Requested CSS:"));
  assert.ok(smartCtx.text.includes("background-color: #c81424 -> #a60e1c"));
});

test("formatContext clusters component pins into one coherent patch and attaches redacted 10s console/network errors", () => {
  const snapshot = {
    pageUrl: "http://127.0.0.1:3000/",
    pageTitle: "Playground",
    pins: [
      {
        id: "p1",
        tag: "h3",
        selector: "#plan-team > h3",
        source: { component: "PricingCard", file: "src/components/PricingCard.tsx", line: 20 },
        comment: "Tighten title spacing",
        domContext: {
          html: '<h3 class="plan-title">Atelier Studio Team</h3>',
          classes: ["plan-title"],
          tokens: ["--font-display: Bricolage Grotesque"],
        },
        recentErrors: [
          {
            kind: "network",
            ageMs: 1800,
            method: "POST",
            url: "/api/demo/checkout?api_key=AIzaSySecretKey1234567890",
            status: 422,
            message: "HTTP 422 Unprocessable Entity — Bearer eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIn0.abcdef",
          },
          {
            kind: "console",
            ageMs: 900,
            message: "Coupon validation failed: password=my_top_secret",
          },
        ],
      },
      {
        id: "p2",
        tag: "button",
        selector: "#plan-team > button.cta",
        source: { component: "PricingCard", file: "src/components/PricingCard.tsx", line: 48 },
        comment: "Deepen button color",
        changes: [{ prop: "background-color", before: "#c81424", after: "#a60e1c" }],
        recentErrors: [
          {
            kind: "console",
            ageMs: 900,
            message: "Coupon validation failed: password=my_top_secret",
          },
        ],
      },
    ],
  };

  const formatted = formatContext(snapshot, null, { smartContextBudget: true, groupByComponent: true });
  assert.equal(formatted.blocks.length, 1, "two pins in PricingCard.tsx must cluster into 1 component group block");
  assert.ok(formatted.text.includes("## Component Group 1: <PricingCard> (src/components/PricingCard.tsx) (2 pins)"));
  assert.ok(formatted.text.includes("apply one coherent patch addressing all 2 pins together"));
  assert.ok(formatted.text.includes("### Pin 1 of 2"));
  assert.ok(formatted.text.includes("### Pin 2 of 2"));
  assert.ok(formatted.text.includes("Recent console & network errors (last 10s before click"));
  assert.ok(formatted.text.includes("[HTTP 422] POST /api/demo/checkout"));
  assert.ok(formatted.text.includes("[CONSOLE.ERROR] Coupon validation failed"));
  // Deduplicated: console error appears only once in the group block
  assert.equal(formatted.text.split("[CONSOLE.ERROR] Coupon validation failed").length - 1, 1);
  // Secrets scrubbed server-side defense-in-depth
  assert.equal(formatted.text.includes("AIzaSySecretKey"), false);
  assert.equal(formatted.text.includes("eyJhbGciOi"), false);
  assert.equal(formatted.text.includes("my_top_secret"), false);

  const sections = buildSections(formatted.blocks);
  assert.equal(sections[1].name, "Component Group 1: <PricingCard> (src/components/PricingCard.tsx) (2 pins)");
});

test("clusterPinsForHandoff Pass 2 clusters sibling sub-components inside the same UI region using shared stack parent", () => {
  const clusters = clusterPinsForHandoff(
    [
      {
        id: "s1",
        tag: "h3",
        selector: '[data-testid="plan-title-heading"]',
        source: {
          component: "PlanHeading",
          file: "app/billing/PlanHeading.tsx",
          stack: ["PlanHeading", "PlanCard", "BillingSection"],
        },
        domContext: { regionSelector: "article#billing-card" },
      },
      {
        id: "s2",
        tag: "button",
        selector: '[data-testid="upgrade-workspace-btn"]',
        source: {
          component: "UpgradeButton",
          file: "app/billing/UpgradeButton.tsx",
          stack: ["UpgradeButton", "PlanCard", "BillingSection"],
        },
        domContext: { regionSelector: "article#billing-card" },
      },
    ],
    { groupByComponent: true }
  );
  assert.equal(clusters.length, 1);
  assert.equal(clusters[0].kind, "component-group");
  assert.equal(clusters[0].groupLabel, "<PlanCard> (article#billing-card)");
  assert.equal(clusters[0].pins.length, 2);
});

test("sanitizeDomContext, sanitizeRecentErrors, and redactSensitiveText enforce bounds and redaction", () => {
  assert.equal(sanitizeDomContext(null), null);
  assert.equal(sanitizeDomContext({}), null);
  const cleanDom = sanitizeDomContext({
    html: "<div>hi</div>",
    classes: ["card", "dsh-redline-foo", "lr-bar"],
    tokens: ["--ink: #111"],
  });
  assert.deepEqual(cleanDom.classes, ["card"]);

  const errs = sanitizeRecentErrors([
    { kind: "network", ageMs: 500, method: "post", url: "/api?token=abc123", status: 500, message: "sk-live-1234567890abcdef" },
  ]);
  assert.equal(errs.length, 1);
  assert.equal(errs[0].method, "POST");
  assert.equal(errs[0].url.includes("abc123"), false);
  assert.equal(errs[0].message.includes("sk-live-"), false);
  assert.equal(redactSensitiveText("Bearer mySecretToken123").includes("mySecretToken123"), false);
  assert.equal(formatRecentErrorLines([]).length, 0);
});

test("HTTP /.lr/bridge persists handoff settings and /.lr/settings enforces auth while /.lr/preview returns grouped smart context", async () => {
  const server = await startServer({ port: 0 });
  const base = `http://127.0.0.1:${server.port}`;
  let initialSettings = null;
  try {
    // Unauthenticated /.lr/settings must remain protected (401)
    const unauthRes = await fetch(`${base}/.lr/settings`);
    assert.equal(unauthRes.status, 401);

    // Bridge state.get exposes current handoff settings
    const stateRes = await fetch(`${base}/.lr/bridge`, {
      method: "POST",
      headers: { "content-type": "application/json", origin: base },
      body: JSON.stringify({ type: "state.get", payload: {} }),
    });
    assert.equal(stateRes.status, 200);
    const stateJson = await stateRes.json();
    initialSettings = stateJson.settings;
    assert.equal(typeof initialSettings.smartContextBudget, "boolean");
    assert.equal(typeof initialSettings.autoCaptureErrors, "boolean");
    assert.equal(typeof initialSettings.groupByComponent, "boolean");

    // Update handoff settings via bridge
    const updRes = await fetch(`${base}/.lr/bridge`, {
      method: "POST",
      headers: { "content-type": "application/json", origin: base },
      body: JSON.stringify({
        type: "settings.update",
        payload: {
          smartContextBudget: true,
          autoCaptureErrors: true,
          groupByComponent: true,
        },
      }),
    });
    assert.equal(updRes.status, 200);
    const updJson = await updRes.json();
    assert.equal(updJson.ok, true);
    assert.equal(updJson.settings.smartContextBudget, true);
    assert.equal(updJson.settings.groupByComponent, true);

    // Submit 2 pins in the same component with recent 422 error + domContext
    const submitRes = await fetch(`${base}/.lr/bridge`, {
      method: "POST",
      headers: { "content-type": "application/json", origin: base },
      body: JSON.stringify({
        type: "annotations.submit",
        payload: {
          pageUrl: `${base}/`,
          pageTitle: "Playground",
          annotations: [
            {
              id: "http-p1",
              kind: "comment",
              tag: "h3",
              selector: "article#plan-team > h3",
              comment: "Tighten title margin",
              domContext: {
                parentTag: '<article id="plan-team" class="pricing-card">',
                html: '<h3 class="plan-name">Atelier Studio Team</h3>',
                classes: ["plan-name"],
                tokens: ["--font-display: Bricolage Grotesque"],
              },
              recentErrors: [
                {
                  kind: "network",
                  ageMs: 1200,
                  method: "POST",
                  url: "/api/demo/checkout?token=secret999",
                  status: 422,
                  message: "HTTP 422 Unprocessable Entity",
                },
              ],
            },
            {
              id: "http-p2",
              kind: "style",
              tag: "button",
              selector: "article#plan-team > button.cta",
              comment: "Stronger CTA color",
              changes: [{ prop: "background-color", before: "#c81424", after: "#a60e1c" }],
              domContext: {
                parentTag: '<article id="plan-team" class="pricing-card">',
                html: '<button class="cta">Start Trial</button>',
                classes: ["cta"],
                tokens: ["--brand-vermilion: #c81424"],
              },
            },
          ],
        },
      }),
    });
    assert.equal(submitRes.status, 200);

    // Unauthenticated /.lr/preview must also remain protected (401)
    const unauthPreview = await fetch(`${base}/.lr/preview`, {
      headers: { origin: base },
    });
    assert.equal(unauthPreview.status, 401);

    // Server-formatted pending context reflects component grouping, minimal HTML, and redacted 10s errors
    const formattedText = String(globalPending.context || "");
    assert.ok(formattedText.includes("## Component Group 1: article#plan-team (2 pins)"));
    assert.ok(formattedText.includes("Minimal HTML subtree: <h3"));
    assert.ok(formattedText.includes("[HTTP 422] POST /api/demo/checkout"));
    assert.equal(formattedText.includes("secret999"), false);

    // Restore original settings and clear pending
    await fetch(`${base}/.lr/bridge`, {
      method: "POST",
      headers: { "content-type": "application/json", origin: base },
      body: JSON.stringify({
        type: "settings.update",
        payload: {
          smartContextBudget: initialSettings.smartContextBudget,
          autoCaptureErrors: initialSettings.autoCaptureErrors,
          groupByComponent: initialSettings.groupByComponent,
        },
      }),
    });
    await fetch(`${base}/.lr/bridge`, {
      method: "POST",
      headers: { "content-type": "application/json", origin: base },
      body: JSON.stringify({ type: "annotations.submit", payload: { cleared: true, annotations: [] } }),
    });
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test("formatContext emits Tailwind utility class diff and @media (max-width: ...) responsive CSS when simulated viewport width is active", () => {
  const resp = sanitizeResponsiveMeta(null, 390);
  assert.equal(resp.mediaQuery, "@media (max-width: 390px)");
  assert.equal(resp.viewportWidth, 390);

  const cleanUtil = sanitizeUtilityDiff({
    framework: "tailwind",
    replacements: [
      { from: "px-3", to: "px-5", prop: "padding-inline" },
      { from: "gap-2", to: "gap-4", prop: "gap" },
      { from: "bad class with spaces", to: "ignored" },
    ],
    added: ["backdrop-blur-md", "max-[390px]:grid-cols-1"],
  });
  assert.equal(cleanUtil.replacements.length, 2);
  assert.deepEqual(cleanUtil.added, ["backdrop-blur-md", "max-[390px]:grid-cols-1"]);

  const utilLines = formatUtilityDiffLines({ utilityDiff: cleanUtil }).join("\n");
  assert.ok(utilLines.includes("Requested utility class diff (Tailwind"));
  assert.ok(utilLines.includes("- Replace: px-3 -> px-5"));
  assert.ok(utilLines.includes("- Replace: gap-2 -> gap-4"));
  assert.ok(utilLines.includes("- Add: backdrop-blur-md max-[390px]:grid-cols-1"));

  const cssLines = formatResponsiveCssLines("section#hero > div.card", "gap: 16px", resp).join("\n");
  assert.ok(cssLines.includes("@media (max-width: 390px) {"));
  assert.ok(cssLines.includes("section#hero > div.card { gap: 16px; }"));

  const ctx = formatContext({
    pageUrl: "http://127.0.0.1:3000/",
    pageTitle: "Tailwind App",
    pins: [
      {
        id: "tw-resp-1",
        tag: "div",
        selector: "section#hero > div.card",
        viewportWidth: 390,
        responsive: resp,
        utilityDiff: cleanUtil,
        comment: "Tighten mobile card spacing",
        changes: [
          { prop: "padding-left", before: "12px", after: "20px" },
          { prop: "padding-right", before: "12px", after: "20px" },
          { prop: "gap", before: "8px", after: "16px" },
        ],
      },
    ],
  });

  assert.ok(ctx.text.includes("Responsive scope: @media (max-width: 390px)"));
  assert.ok(ctx.text.includes("Requested utility class diff (Tailwind"));
  assert.ok(ctx.text.includes("- Replace: px-3 -> px-5"));
  assert.ok(ctx.text.includes("@media (max-width: 390px) {"));
});

test("formatContext emits Instant Replay Micro-Repro with GraphQL 200, Web Vitals (CLS/INP), and Playwright E2E test block", () => {
  const ctx = formatContext({
    pageUrl: "http://127.0.0.1:3000/checkout",
    pageTitle: "Checkout",
    pins: [
      {
        id: "repro-instant-1",
        tag: "button",
        selector: "#checkout-btn",
        comment: "UI freezes and GraphQL mutation silently fails",
        repro: {
          id: "replay_1",
          durationMs: 7800,
          captureMode: "replay+keyframes",
          retroactive: true,
          summary: {
            interactions: 2,
            consoleErrors: 0,
            failedRequests: 1,
            graphqlErrors: 1,
            perfIssues: 2,
            totalCls: 0.16,
            maxJankMs: 265,
            mutations: 1,
            anomalies: ["GraphQL error (HTTP 200) on POST /graphql: [OUT_OF_STOCK] Out of stock"],
          },
          events: [
            { tMs: 200, kind: "click", selector: "#checkout-btn", label: "Checkout" },
            { tMs: 420, kind: "network", method: "POST", url: "/graphql", status: 200, failed: true, errorKind: "graphql", durationMs: 95, detail: "[OUT_OF_STOCK] Out of stock" },
            { tMs: 560, kind: "perf", metric: "CLS", value: 0.16, selector: "#cart-summary", detail: "layout shift CLS 0.160" },
            { tMs: 710, kind: "perf", metric: "INP", durationMs: 265, selector: "#checkout-btn", detail: "click latency 265ms" },
          ],
          playwrightTest: 'import { test, expect } from "@playwright/test";\ntest("repro", async ({ page }) => {\n  await page.locator("#checkout-btn").first().click();\n});',
        },
      },
    ],
  });

  assert.ok(ctx.text.includes("Instant Replay"));
  assert.ok(ctx.text.includes("1 GraphQL/RPC 200 error(s)"));
  assert.ok(ctx.text.includes("2 Web Vitals marker(s) (CLS 0.16, max 265ms)"));
  assert.ok(ctx.text.includes("[NET HTTP 200·GQL] POST /graphql"));
  assert.ok(ctx.text.includes("[PERF CLS 0.160]"));
  assert.ok(ctx.text.includes("[PERF INP 265ms]"));
  assert.ok(ctx.text.includes("Playwright E2E reproduction test:"));
  assert.ok(ctx.text.includes('await page.locator("#checkout-btn").first().click();'));
});

test("sanitizeTokenDriftPlan and formatContext emit one unified Design System Token Drift Refactoring Plan", () => {
  const cleanPlan = sanitizeTokenDriftPlan({
    consistencyScore: 76,
    rootTokenCount: 22,
    affectedElements: 9,
    clusters: [
      {
        category: "color",
        subCategory: "color",
        kind: "near-duplicate",
        props: ["color"],
        variants: [
          { value: "#6b7280", count: 3 },
          { value: "#6d7280", count: 2 },
          { value: "#717684", count: 1 },
        ],
        targetToken: "--ink-muted",
        targetCss: "var(--ink-muted)",
        targetValue: "#767d8b",
        deltaLabel: "ΔE 0.018",
        elementCount: 6,
        selectors: [".qa-drift-chip-a", ".qa-drift-chip-b", ".qa-drift-chip-c"],
      },
      {
        category: "radius",
        subCategory: "border-radius",
        kind: "near-duplicate",
        props: ["border-radius"],
        variants: [
          { value: "9px", count: 2 },
          { value: "10px", count: 1 },
        ],
        targetToken: "--radius-sm",
        targetCss: "var(--radius-sm)",
        targetValue: "8px",
        deltaLabel: "±1.5px",
        elementCount: 3,
        selectors: [".cta-handoff", ".btn-primary"],
      },
    ],
  });

  assert.ok(cleanPlan);
  assert.equal(cleanPlan.clusterCount, 2);
  assert.equal(cleanPlan.driftedVariantCount, 5);
  assert.equal(sanitizeTokenDriftPlan({ clusters: [] }), null);

  const lines = formatTokenDriftPlanLines({ tokenDriftPlan: cleanPlan }).join("\n");
  assert.ok(lines.includes("Design System Token Drift Refactoring Plan"));
  assert.ok(lines.includes("#6b7280 (3×), #6d7280 (2×), #717684 -> var(--ink-muted) (#767d8b)"));
  assert.ok(lines.includes("9px (2×), 10px -> var(--radius-sm) (8px)"));

  const ctx = formatContext({
    pageUrl: "http://127.0.0.1:3000/",
    pageTitle: "Playground",
    pins: [
      {
        id: "drift-plan-1",
        kind: "group",
        tag: "token-drift",
        selector: ".qa-drift-chip-a",
        label: "Token Drift Plan (2 clusters)",
        comment: "Align off-standard colors and border-radii to :root tokens.",
        tokenDriftPlan: cleanPlan,
        changes: [
          { prop: "color (6×)", before: "#6b7280, #6d7280, #717684", after: "var(--ink-muted) (#767d8b)" },
        ],
      },
    ],
  });

  assert.equal(ctx.blocks.length, 1, "token drift plan must emit as a single unified block");
  assert.ok(ctx.text.includes("Design System Token Drift Refactoring Plan (consistency 76%"));
  assert.ok(ctx.text.includes("var(--ink-muted) (#767d8b)"));
  assert.ok(ctx.text.includes("var(--radius-sm) (8px)"));
  assert.ok(ctx.text.includes("Selectors: .qa-drift-chip-a, .qa-drift-chip-b, .qa-drift-chip-c"));
});

test("sanitizeAnimationFrame and formatAnimationFrameLines serialize frozen glitch frame evidence into handoff", () => {
  const clean = sanitizeAnimationFrame({
    name: "tooltipPopGlitch",
    kind: "css-animation",
    playState: "paused",
    playbackRate: 0.1,
    currentTimeMs: 270,
    durationMs: 600,
    progressPct: 45,
    easing: "cubic-bezier(0.34, 1.56, 0.64, 1)",
    selector: "#glitch-tooltip",
    properties: ["transform", "opacity", "clip-path"],
    keyframes: ["0%: opacity=0", "45%: transform=translateY(-14px) skewX(-6deg)", "100%: opacity=1"],
    computedAtFrame: {
      transform: "matrix(1.08, 0, -0.1, 1.08, 0, -14)",
      opacity: "0.72",
      rect: { x: 120, y: 240, width: 280, height: 92 },
    },
    frozen: true,
    trackedCount: 3,
  });

  assert.ok(clean);
  assert.equal(clean.name, "tooltipPopGlitch");
  assert.equal(clean.playbackRate, 0.1);
  assert.equal(clean.progressPct, 45);
  assert.equal(sanitizeAnimationFrame(null), null);

  const lines = formatAnimationFrameLines({ animationFrame: clean }).join("\n");
  assert.ok(lines.includes("Frozen animation / transition frame (CSS @keyframes): `tooltipPopGlitch` at 270ms / 600ms (45%) · speed 0.1× · state: paused"));
  assert.ok(lines.includes("easing: cubic-bezier(0.34, 1.56, 0.64, 1)"));
  assert.ok(lines.includes("Computed mid-frame state: transform=matrix(1.08, 0, -0.1, 1.08, 0, -14) · opacity=0.72"));
  assert.ok(lines.includes("Keyframes:"));

  const ctx = formatContext({
    pageUrl: "http://127.0.0.1:3000/",
    pageTitle: "Playground",
    pins: [
      {
        id: "motion-pin-1",
        tag: "div",
        selector: "#glitch-tooltip",
        comment: "Tooltip skews and clips mid-transition at 45%",
        animationFrame: clean,
      },
    ],
  });
  assert.ok(ctx.text.includes("Frozen animation / transition frame (CSS @keyframes)"));
  assert.ok(ctx.text.includes("tooltipPopGlitch"));
  assert.ok(ctx.text.includes("270ms / 600ms (45%)"));
});




