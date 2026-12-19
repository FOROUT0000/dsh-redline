import test from "node:test";
import assert from "node:assert/strict";

import {
  normalizeSourcePath,
  parseDebugStack,
  parseLocationString,
  componentNameFromFile,
  formatSourceLocation,
  formatSourceSummary,
  frameworkDisplayName,
  inspectElementSource,
  clearSourceCache,
} from "./component-source.js";
import { detectComponentName } from "./dom.js";
import { formatContext } from "../../../lib/index.js";

function mockEl({ tagName = "BUTTON", attrs = {}, parentElement = null, props = {} } = {}) {
  const attrMap = new Map(Object.entries(attrs));
  return Object.assign(
    {
      nodeType: 1,
      tagName,
      parentElement,
      getAttribute(name) {
        return attrMap.has(name) ? attrMap.get(name) : null;
      },
    },
    props
  );
}

test("component-source: normalizes bundler URLs, Windows/POSIX workspace paths, and filters node_modules", () => {
  assert.equal(
    normalizeSourcePath("webpack-internal:///(app-pages-browser)/./src/components/Button.tsx?t=1730000"),
    "src/components/Button.tsx"
  );
  assert.equal(
    normalizeSourcePath("turbopack:///[project]/app/billing/PlanCard.tsx"),
    "app/billing/PlanCard.tsx"
  );
  assert.equal(
    normalizeSourcePath("http://localhost:3000/@fs/Users/dev/my-app/src/components/Card.vue?v=1234"),
    "src/components/Card.vue"
  );
  assert.equal(
    normalizeSourcePath("C:\\Users\\alice\\repo\\src\\routes\\Checkout.svelte"),
    "src/routes/Checkout.svelte"
  );
  assert.equal(
    normalizeSourcePath("rsc://React/Server/file:///workspace/app/dashboard/page.tsx"),
    "app/dashboard/page.tsx"
  );
  assert.equal(normalizeSourcePath("http://localhost:3000/node_modules/react-dom/cjs/react-dom.development.js"), "");
  assert.equal(componentNameFromFile("src/app/billing/page.tsx"), "BillingPage");
  assert.equal(componentNameFromFile("src/components/upgrade-button.svelte"), "UpgradeButton");
  assert.deepEqual(parseLocationString("src/components/Button.tsx:42:13"), {
    file: "src/components/Button.tsx",
    line: 42,
    column: 13,
  });
});

test("component-source: extracts React 18 __reactFiber$ + _debugSource, unwraps memo/forwardRef, and skips Next internals", () => {
  function UpgradeButton() {}
  const MemoPlanCard = { $$typeof: Symbol.for("react.memo"), type: function PlanCard() {} };
  const ForwardSection = { $$typeof: Symbol.for("react.forward_ref"), render: function BillingSection() {} };
  function InnerLayoutRouter() {}

  const routerFiber = { type: InnerLayoutRouter, return: null };
  const sectionFiber = { type: ForwardSection, return: routerFiber };
  const cardFiber = { type: MemoPlanCard, return: sectionFiber };
  const buttonOwnerFiber = {
    type: UpgradeButton,
    _debugSource: {
      fileName: "/Users/dev/app/src/components/UpgradeButton.tsx",
      lineNumber: 42,
      columnNumber: 9,
    },
    return: cardFiber,
  };
  const hostFiber = {
    type: "button",
    _debugSource: {
      fileName: "/Users/dev/app/src/components/UpgradeButton.tsx",
      lineNumber: 42,
      columnNumber: 9,
    },
    _debugOwner: buttonOwnerFiber,
    return: buttonOwnerFiber,
  };

  const el = mockEl({
    attrs: { "data-testid": "upgrade-workspace-btn" },
    props: { __reactFiber$abc123: hostFiber },
  });

  const src = inspectElementSource(el, { fresh: true, win: {} });
  assert.equal(src.framework, "react");
  assert.equal(src.component, "UpgradeButton");
  assert.equal(src.file, "src/components/UpgradeButton.tsx");
  assert.equal(src.shortFile, "UpgradeButton.tsx");
  assert.equal(src.line, 42);
  assert.equal(src.column, 9);
  assert.equal(src.location, "src/components/UpgradeButton.tsx:42");
  assert.equal(src.shortLocation, "UpgradeButton.tsx:42");
  assert.equal(src.testId, "upgrade-workspace-btn");
  assert.equal(src.testIdAttr, "data-testid");
  assert.deepEqual(src.stack, ["UpgradeButton", "PlanCard", "BillingSection"]);
  assert.equal(detectComponentName(el), "UpgradeButton");
  assert.equal(formatSourceSummary(src), "<UpgradeButton> · UpgradeButton.tsx:42");
});

test("component-source: extracts React 19 _debugStack (V8 & Safari) and Next.js RSC owner boundaries", () => {
  const v8Stack = [
    "Error: react-stack-top-frame",
    "    at jsxDEV (http://localhost:3000/node_modules/react/cjs/react-jsx-dev-runtime.development.js:244:10)",
    "    at PlanHeading (http://localhost:3000/_next/static/chunks/app/billing/PlanCard.tsx:18:11)",
    "    at BillingPage (http://localhost:3000/_next/static/chunks/app/billing/page.tsx:55:5)",
  ].join("\n");

  const parsedV8 = parseDebugStack(new Error());
  assert.ok(parsedV8 === null || typeof parsedV8.file === "string");

  const hostFiber = {
    type: "h3",
    _debugStack: { stack: v8Stack },
    _debugOwner: {
      name: "PlanHeading",
      env: "Server",
      debugStack: { stack: v8Stack },
      owner: {
        name: "BillingPage",
        env: "Server",
      },
    },
    return: null,
  };

  const el = mockEl({ tagName: "H3", props: { __reactFiber$r19: hostFiber } });
  const src = inspectElementSource(el, { fresh: true, win: {} });
  assert.equal(src.framework, "next");
  assert.equal(src.rsc, true);
  assert.equal(src.component, "PlanHeading");
  assert.equal(src.file, "app/billing/PlanCard.tsx");
  assert.equal(src.line, 18);
  assert.equal(src.column, 11);
  assert.deepEqual(src.stack, ["PlanHeading", "BillingPage"]);
  assert.equal(frameworkDisplayName(src.framework, src.rsc), "Next.js · RSC");

  // Firefox / Safari format check
  const ffParsed = parseDebugStack(
    "HeroButton@http://localhost:5173/src/components/HeroButton.tsx?t=999:73:4\nApp@http://localhost:5173/src/App.tsx:12:2"
  );
  assert.deepEqual(
    { file: ffParsed.file, line: ffParsed.line, column: ffParsed.column, component: ffParsed.component },
    { file: "src/components/HeroButton.tsx", line: 73, column: 4, component: "HeroButton" }
  );
});

test("component-source: extracts Vue 3 __vueParentComponent, data-v-inspector, <script setup> basename, and Vue 2 __vue__", () => {
  const nuxtPage = { type: { name: "NuxtPage" }, parent: null };
  const releaseView = { type: { __file: "/workspace/src/views/ReleaseBoard.vue" }, parent: nuxtPage };
  const checklistCard = {
    type: { __name: "ReleaseChecklist", __file: "/workspace/src/components/ReleaseChecklist.vue" },
    parent: releaseView,
  };

  const vue3El = mockEl({
    tagName: "ARTICLE",
    attrs: {
      "data-v-inspector": "src/components/ReleaseChecklist.vue:27:5",
      "data-testid": "release-checklist-card",
    },
    props: {
      __vueParentComponent: checklistCard,
    },
  });

  const v3Src = inspectElementSource(vue3El, { fresh: true });
  assert.equal(v3Src.framework, "vue");
  assert.equal(v3Src.component, "ReleaseChecklist");
  assert.equal(v3Src.file, "src/components/ReleaseChecklist.vue");
  assert.equal(v3Src.line, 27);
  assert.equal(v3Src.column, 5);
  assert.equal(v3Src.testId, "release-checklist-card");
  assert.deepEqual(v3Src.stack, ["ReleaseChecklist", "ReleaseBoard"]);

  const vue2El = mockEl({
    tagName: "DIV",
    props: {
      __vue__: {
        $options: { name: "LegacyModal", __file: "src/legacy/LegacyModal.vue" },
        $parent: null,
      },
    },
  });
  const v2Src = inspectElementSource(vue2El, { fresh: true });
  assert.equal(v2Src.framework, "vue");
  assert.equal(v2Src.component, "LegacyModal");
  assert.equal(v2Src.file, "src/legacy/LegacyModal.vue");
});

test("component-source: extracts Svelte 4/5 __svelte_meta, Astro attributes, custom elements, and test IDs", () => {
  const svelteEl = mockEl({
    tagName: "DIV",
    attrs: { "data-cy": "metric-turnaround" },
    props: {
      __svelte_meta: {
        loc: { file: "src/lib/components/MetricTile.svelte", line: 19, column: 4 },
        parent: {
          loc: { file: "src/routes/MetricsStrip.svelte", line: 8, column: 2 },
          parent: null,
        },
      },
    },
  });

  const svelteSrc = inspectElementSource(svelteEl, { fresh: true });
  assert.equal(svelteSrc.framework, "svelte");
  assert.equal(svelteSrc.component, "MetricTile");
  assert.equal(svelteSrc.file, "src/lib/components/MetricTile.svelte");
  assert.equal(svelteSrc.line, 19);
  assert.equal(svelteSrc.column, 4);
  assert.equal(svelteSrc.testId, "metric-turnaround");
  assert.equal(svelteSrc.testIdAttr, "data-cy");
  assert.deepEqual(svelteSrc.stack, ["MetricTile", "MetricsStrip"]);

  const astroEl = mockEl({
    tagName: "SECTION",
    attrs: {
      "data-astro-source-file": "/repo/src/components/HeroBanner.astro",
      "data-astro-source-loc": "14:6",
    },
  });
  const astroSrc = inspectElementSource(astroEl, { fresh: true });
  assert.equal(astroSrc.framework, "astro");
  assert.equal(astroSrc.component, "HeroBanner");
  assert.equal(astroSrc.location, "src/components/HeroBanner.astro:14");

  const customEl = mockEl({ tagName: "ACME-PRICING-CARD" });
  const customSrc = inspectElementSource(customEl, { fresh: true });
  assert.equal(customSrc.framework, "web-component");
  assert.equal(customSrc.component, "acme-pricing-card");
});

test("component-source: WeakMap caching, fresh invalidation, and throwing Proxy resilience", () => {
  const el = mockEl({
    attrs: { "data-source": "src/components/Alert.tsx:10:2" },
  });
  const first = inspectElementSource(el);
  const second = inspectElementSource(el);
  assert.strictEqual(first, second);
  assert.equal(first.location, "src/components/Alert.tsx:10");

  clearSourceCache(el);
  const third = inspectElementSource(el);
  assert.notStrictEqual(first, third);
  assert.equal(third.location, "src/components/Alert.tsx:10");

  const hostileProxy = new Proxy(
    {},
    {
      ownKeys() {
        throw new Error("cross-origin");
      },
      get() {
        throw new Error("cross-origin");
      },
    }
  );
  assert.equal(inspectElementSource(hostileProxy, { fresh: true }), null);
  assert.equal(formatSourceLocation("src/App.tsx", 12, 4, { includeColumn: true }), "src/App.tsx:12:4");
});

test("lib/index formatContext: emits sanitized Component, Source file:line:col, Component stack, and Test ID", () => {
  const { text } = formatContext({
    pageUrl: "http://localhost:3000/",
    pageTitle: "Playground",
    pins: [
      {
        id: "p1",
        tag: "button",
        selector: '[data-testid="upgrade-workspace-btn"]',
        label: "button#hero-cta-btn",
        component: "UpgradeButton",
        source: {
          framework: "next",
          component: "UpgradeButton\nInjected",
          file: "src/components/PlanCard.tsx",
          shortFile: "PlanCard.tsx",
          line: 42,
          column: 8,
          location: "src/components/PlanCard.tsx:42",
          shortLocation: "PlanCard.tsx:42",
          testId: "upgrade-workspace-btn",
          testIdAttr: "data-testid",
          rsc: true,
          stack: ["UpgradeButton", "PlanCard", "BillingSection"],
        },
        comment: "Increase button radius to 12px",
      },
    ],
  });

  assert.ok(text.includes("Component: <UpgradeButton Injected> (Next.js · RSC)"));
  assert.ok(text.includes("Source: src/components/PlanCard.tsx:42:8"));
  assert.ok(text.includes("Component stack: UpgradeButton < PlanCard < BillingSection"));
  assert.ok(text.includes('Test ID: data-testid="upgrade-workspace-btn"'));
});

test("component-source: detects Angular (ng.getComponent + Ivy debugInfo + __ngContext__), SolidJS (_$owner), Qwik (QRL + qv), and climbs Shadow DOM hosts", () => {
  // 1. Angular via window.ng.getComponent + getOwningComponent + Ivy debugInfo
  class CheckoutSummaryComponent {}
  CheckoutSummaryComponent.ɵcmp = {
    debugInfo: {
      className: "CheckoutSummaryComponent",
      filePath: "src/app/checkout/checkout-summary.component.ts",
      lineNumber: 34,
    },
  };
  class CheckoutPageComponent {}
  CheckoutPageComponent.ɵcmp = {
    debugInfo: {
      className: "CheckoutPageComponent",
      filePath: "src/app/checkout/checkout-page.component.ts",
      lineNumber: 12,
    },
  };
  const summaryInst = new CheckoutSummaryComponent();
  const pageInst = new CheckoutPageComponent();
  const ngHost = mockEl({ tagName: "APP-CHECKOUT-SUMMARY" });
  const ngInner = mockEl({
    tagName: "BUTTON",
    props: {
      getRootNode: () => ({ host: ngHost }),
    },
  });
  const ngWin = {
    ng: {
      getComponent: (node) => (node === ngHost ? summaryInst : null),
      getOwningComponent: (node) => (node === ngHost ? pageInst : null),
      getHostElement: (inst) => (inst === summaryInst ? ngHost : null),
    },
  };

  const ngSrc = inspectElementSource(ngInner, { fresh: true, win: ngWin });
  assert.equal(ngSrc.framework, "angular");
  assert.equal(ngSrc.component, "CheckoutSummaryComponent");
  assert.equal(ngSrc.file, "src/app/checkout/checkout-summary.component.ts");
  assert.equal(ngSrc.line, 34);
  assert.deepEqual(ngSrc.stack, ["CheckoutSummaryComponent", "CheckoutPageComponent"]);
  assert.equal(frameworkDisplayName(ngSrc.framework), "Angular");

  // Angular fallback via __ngContext__ when window.ng is unavailable
  const ngCtxEl = mockEl({ tagName: "DIV", props: { __ngContext__: [null, null, null, null, null, null, null, null, summaryInst] } });
  const ngCtxSrc = inspectElementSource(ngCtxEl, { fresh: true, win: {} });
  assert.equal(ngCtxSrc.framework, "angular");
  assert.equal(ngCtxSrc.component, "CheckoutSummaryComponent");

  // 2. SolidJS via _$owner chain (skipping internal Show / c-1 computations)
  const solidEl = mockEl({
    tagName: "BUTTON",
    props: {
      _$owner: {
        name: "c-12",
        owner: {
          name: "Show",
          owner: {
            componentName: "CartCounter-1",
            location: "src/components/CartCounter.tsx:22:6",
            owner: {
              componentName: "HeaderBar",
              owner: null,
            },
          },
        },
      },
    },
  });
  const solidSrc = inspectElementSource(solidEl, { fresh: true, win: {} });
  assert.equal(solidSrc.framework, "solid");
  assert.equal(solidSrc.component, "CartCounter");
  assert.equal(solidSrc.file, "src/components/CartCounter.tsx");
  assert.equal(solidSrc.line, 22);
  assert.equal(solidSrc.column, 6);
  assert.deepEqual(solidSrc.stack, ["CartCounter", "HeaderBar"]);
  assert.equal(frameworkDisplayName(solidSrc.framework), "SolidJS");

  // 3. Qwik via QRL attribute + virtual <!--qv--> sibling comment + q:source
  const qwikParent = mockEl({
    tagName: "DIV",
    attrs: {
      "q:container": "paused",
      "q:renderFn": "/src/components/PricingCard.tsx#PricingCard_component_9xY2z[0]",
    },
  });
  const qwikBtn = mockEl({
    tagName: "BUTTON",
    parentElement: qwikParent,
    attrs: {
      "q:id": "7a",
      "on:click": "./q-abc123.js#BuyNowButton_onClick_k9P2m[0]",
      "q:source": "src/components/BuyNowButton.tsx:19:4",
    },
    props: {
      previousSibling: { nodeType: 8, data: "qv q:id=7a q:key=BuyNowButton:0" },
    },
  });
  const qwikSrc = inspectElementSource(qwikBtn, { fresh: true, win: {} });
  assert.equal(qwikSrc.framework, "qwik");
  assert.equal(qwikSrc.component, "BuyNowButton");
  assert.equal(qwikSrc.file, "src/components/BuyNowButton.tsx");
  assert.equal(qwikSrc.line, 19);
  assert.deepEqual(qwikSrc.stack, ["BuyNowButton", "PricingCard"]);
  assert.equal(frameworkDisplayName(qwikSrc.framework), "Qwik");

  // Verify formatContext formats Angular / SolidJS / Qwik cleanly
  const { text } = formatContext({
    pageUrl: "http://localhost:3000/",
    pins: [
      { id: "a1", tag: "button", selector: "app-checkout-summary >>> button", source: ngSrc, comment: "Angular" },
      { id: "s1", tag: "button", selector: "button.cart", source: solidSrc, comment: "Solid" },
      { id: "q1", tag: "button", selector: "button.buy", source: qwikSrc, comment: "Qwik" },
    ],
  });
  assert.ok(text.includes("Component: <CheckoutSummaryComponent> (Angular)"));
  assert.ok(text.includes("Component: <CartCounter> (SolidJS)"));
  assert.ok(text.includes("Component: <BuyNowButton> (Qwik)"));
});

test("dom + capture: Shadow DOM (>>>) and same-origin iframe piercing for cssPath, locate, getViewportRect, and pickPointAt", async () => {
  const { cssPath, locate, locateAll, countSelectorMatches, getViewportRect, ancestorTrail } = await import("./dom.js");
  const { pickPointAt } = await import("./capture.js");

  // Build lightweight DOM graph: topDoc -> shadowHost -> shadowRoot -> shadowBtn
  //                           and topDoc -> iframeEl -> frameDoc -> frameBtn
  const topDoc = { nodeType: 9, documentElement: {}, body: {} };
  const topWin = { document: topDoc };
  topDoc.defaultView = topWin;

  const shadowBtn = {
    nodeType: 1,
    tagName: "BUTTON",
    classList: ["cta-primary"],
    parentElement: null,
    ownerDocument: topDoc,
    getAttribute: (k) => (k === "data-testid" ? "shadow-upgrade" : null),
    getBoundingClientRect: () => ({ left: 100, top: 200, right: 240, bottom: 240, width: 140, height: 40 }),
  };
  const shadowRoot = {
    nodeType: 11,
    host: null,
    querySelectorAll: (sel) => (sel === '[data-testid="shadow-upgrade"]' ? [shadowBtn] : []),
    querySelector: (sel) => (sel === '[data-testid="shadow-upgrade"]' ? shadowBtn : null),
    elementsFromPoint: () => [shadowBtn, shadowHost],
  };
  const shadowHost = {
    nodeType: 1,
    tagName: "PRICING-WIDGET",
    classList: [],
    parentElement: topDoc.body,
    ownerDocument: topDoc,
    shadowRoot,
    getAttribute: (k) => (k === "id" ? "pricing-widget" : null),
    getRootNode: () => topDoc,
  };
  shadowRoot.host = shadowHost;
  shadowBtn.getRootNode = () => shadowRoot;

  const frameDoc = { nodeType: 9, documentElement: {}, body: {} };
  const frameBtn = {
    nodeType: 1,
    tagName: "BUTTON",
    classList: ["pay-btn"],
    parentElement: frameDoc.body,
    ownerDocument: frameDoc,
    getAttribute: (k) => (k === "id" ? "pay-now" : null),
    getRootNode: () => frameDoc,
    getBoundingClientRect: () => ({ left: 20, top: 30, right: 120, bottom: 70, width: 100, height: 40 }),
  };
  const iframeEl = {
    nodeType: 1,
    tagName: "IFRAME",
    classList: [],
    parentElement: topDoc.body,
    ownerDocument: topDoc,
    contentDocument: frameDoc,
    clientLeft: 2,
    clientTop: 2,
    clientWidth: 400,
    clientHeight: 300,
    getAttribute: (k) => (k === "id" ? "checkout-frame" : null),
    getRootNode: () => topDoc,
    getBoundingClientRect: () => ({ left: 50, top: 100, right: 454, bottom: 404, width: 404, height: 304 }),
  };
  frameDoc.defaultView = { frameElement: iframeEl };
  frameDoc.querySelectorAll = (sel) => (sel === "#pay-now" ? [frameBtn] : []);
  frameDoc.querySelector = (sel) => (sel === "#pay-now" ? frameBtn : null);
  frameDoc.elementsFromPoint = (x, y) => (x >= 20 && x <= 120 && y >= 30 && y <= 70 ? [frameBtn, frameDoc.body] : [frameDoc.body]);

  // Cross-origin iframe whose contentDocument getter throws SecurityError
  const xOriginIframe = {
    nodeType: 1,
    tagName: "IFRAME",
    classList: [],
    ownerDocument: topDoc,
    get contentDocument() {
      throw new Error("SecurityError: cross-origin");
    },
    getAttribute: () => null,
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 100, height: 100 }),
  };

  topDoc.querySelectorAll = (sel) => {
    if (sel === "#pricing-widget") return [shadowHost];
    if (sel === "#checkout-frame") return [iframeEl];
    return [];
  };
  topDoc.querySelector = (sel) => topDoc.querySelectorAll(sel)[0] || null;
  topDoc.elementsFromPoint = (x, y) => {
    if (x === 150 && y === 210) return [shadowHost, topDoc.body];
    if (x === 90 && y === 150) return [iframeEl, topDoc.body];
    if (x === 10 && y === 10) return [xOriginIframe, topDoc.body];
    return [topDoc.body];
  };

  // Shadow DOM piercing
  const sPath = cssPath(shadowBtn, topDoc);
  assert.equal(sPath, '#pricing-widget >>> [data-testid="shadow-upgrade"]');
  assert.strictEqual(locate(sPath, topDoc), shadowBtn);
  assert.equal(locateAll(sPath, topDoc).length, 1);
  assert.equal(countSelectorMatches(sPath, topDoc), 1);
  assert.strictEqual(pickPointAt(150, 210, topDoc), shadowBtn);
  const sTrail = ancestorTrail(shadowBtn, 5);
  assert.equal(sTrail[0].element, shadowHost);

  // Same-origin iframe piercing + coordinate translation
  const fPath = cssPath(frameBtn, topDoc);
  assert.equal(fPath, "#checkout-frame >>> #pay-now");
  assert.strictEqual(locate(fPath, topDoc), frameBtn);
  assert.strictEqual(pickPointAt(90, 150, topDoc), frameBtn);

  const translated = getViewportRect(frameBtn, topWin);
  assert.equal(translated.left, 72); // 50 + 2 + 20
  assert.equal(translated.top, 132); // 100 + 2 + 30
  assert.equal(translated.width, 100);
  assert.equal(translated.height, 40);

  // Cross-origin iframe degrades gracefully to returning the iframe element itself without throwing
  assert.strictEqual(pickPointAt(10, 10, topDoc), xOriginIframe);
});

test("component-source: caches active frameworks per document to skip absent extractors while auto-promoting lazy islands", () => {
  let docQsCalls = 0;
  let attrChecks = 0;
  let siblingChecks = 0;

  const plainWin = {};
  const plainDoc = {
    nodeType: 9,
    defaultView: plainWin,
    documentElement: { nodeType: 1, tagName: "HTML" },
    body: { nodeType: 1, tagName: "BODY", firstElementChild: null },
    getElementById: () => null,
    querySelector() {
      docQsCalls += 1;
      return null;
    },
  };

  function makePlainChain(depth) {
    let parent = plainDoc.body;
    for (let i = 0; i < depth; i += 1) {
      const node = {
        nodeType: 1,
        tagName: "DIV",
        ownerDocument: plainDoc,
        parentElement: parent,
        getAttribute() {
          attrChecks += 1;
          return null;
        },
        get previousSibling() {
          siblingChecks += 1;
          return null;
        },
      };
      parent = node;
    }
    return parent;
  }

  const leafA = makePlainChain(5);
  const leafB = makePlainChain(5);

  // 1st hover probes document once
  assert.equal(inspectElementSource(leafA), null);
  assert.ok(docQsCalls > 0, "initial document probe runs once");
  const firstProbeQs = docQsCalls;
  const firstAttrChecks = attrChecks;

  // 2nd hover on a brand-new element in the same plain HTML document:
  // ZERO extra document querySelector probes, ZERO previousSibling Qwik scans, and minimal attribute checks (only testId + q:id/q:container self-check)
  attrChecks = 0;
  siblingChecks = 0;
  assert.equal(inspectElementSource(leafB), null);
  assert.equal(docQsCalls, firstProbeQs, "document framework detection must be cached across hovers");
  assert.equal(siblingChecks, 0, "Qwik previousSibling scan must NOT run on non-Qwik documents");
  assert.ok(attrChecks <= 6, `expected <= 6 attribute checks on plain HTML hover (got ${attrChecks}, vs ~144 uncached)`);
  assert.ok(firstAttrChecks <= 6, "even first hover skips absent framework attribute crawlers");

  // Lazy React island mounted later on the same plain document must auto-promote and extract cleanly
  const lazyReactLeaf = {
    nodeType: 1,
    tagName: "BUTTON",
    ownerDocument: plainDoc,
    parentElement: plainDoc.body,
    getAttribute: () => null,
    __reactFiber$island: {
      type: "button",
      return: { type: function LazyWidgetButton() {}, return: null },
    },
  };
  const islandSrc = inspectElementSource(lazyReactLeaf);
  assert.equal(islandSrc.framework, "react");
  assert.equal(islandSrc.component, "LazyWidgetButton");
});


