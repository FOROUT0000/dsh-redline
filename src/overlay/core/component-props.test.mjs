import test from "node:test";
import assert from "node:assert/strict";

import {
  extractComponentSnapshot,
  formatSnapshotEntries,
  formatComponentSnapshotSummary,
  formatSanitizedValue,
  isSensitiveKey,
  isSensitiveStringValue,
} from "./component-props.js";
import { sanitizeComponentSnapshot, formatComponentSnapshotLines } from "../../../lib/handoff-optimizer.js";
import { formatContext } from "../../../lib/index.js";

function mockEl({ tagName = "BUTTON", parentElement = null, props = {} } = {}) {
  return Object.assign(
    {
      nodeType: 1,
      tagName,
      parentElement,
    },
    props
  );
}

test("component-props: extracts React 18/19 memoizedProps & useState/useReducer hooks while skipping effects, refs, and functions", () => {
  function UpgradeButton() {}

  // Build hooks chain: useState(true) -> useEffect(fn) -> useState({ open: true, billingCycle: "annual" }) -> useRef(domNode)
  const refHook = { memoizedState: { current: { nodeType: 1, tagName: "BUTTON" } }, queue: null, next: null };
  const objStateHook = {
    memoizedState: { open: true, billingCycle: "annual", secretNote: "sk-live-1234567890abcdef" },
    queue: { dispatch() {} },
    next: refHook,
  };
  const effectHook = { memoizedState: { create() {}, destroy() {} }, queue: null, next: objStateHook };
  const boolStateHook = {
    memoizedState: true,
    debugLabel: "confirmOpen",
    queue: { dispatch() {} },
    next: effectHook,
  };

  const compFiber = {
    type: UpgradeButton,
    memoizedProps: {
      variant: "ghost",
      size: "sm",
      isLoading: true,
      items: [{ id: 1 }, { id: 2 }, { id: 3 }],
      icon: { $$typeof: Symbol.for("react.element"), type: function SparkIcon() {} },
      onClick() {},
      children: "Upgrade Workspace",
      className: "btn-primary",
      apiKey: "dsh_live_9f3a8c2e41b7",
      userEmail: "billing@atelier-demo.dev",
      jwtToken: "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTYifQ.signature1234",
    },
    memoizedState: boolStateHook,
    return: null,
  };

  const hostFiber = {
    type: "button",
    _debugOwner: compFiber,
    return: compFiber,
  };

  const el = mockEl({ props: { __reactFiber$r19: hostFiber } });
  const snap = extractComponentSnapshot(el);

  assert.ok(snap);
  assert.equal(snap.framework, "react");
  assert.equal(snap.component, "UpgradeButton");
  assert.equal(
    formatSnapshotEntries(snap.props),
    'variant="ghost", size="sm", isLoading=true, items=[Array(3)], icon=<SparkIcon />'
  );
  assert.equal(
    formatSnapshotEntries(snap.state),
    'confirmOpen=true, open=true, billingCycle="annual"'
  );
  // 3 sensitive props (apiKey, userEmail, jwtToken) + 1 sensitive state field (secretNote)
  assert.equal(snap.redactedCount, 4);

  const summary = formatComponentSnapshotSummary(snap);
  assert.ok(summary.includes('variant="ghost"'));
  assert.ok(summary.includes("items=[Array(3)]"));
  assert.ok(!summary.includes("dsh_live_"));
  assert.ok(!summary.includes("billing@atelier-demo.dev"));
  assert.ok(!summary.includes("eyJhbGciOi"));
  assert.ok(!summary.includes("sk-live-"));
});

test("component-props: extracts React class component state and unwraps React.memo / forwardRef", () => {
  const MemoBanner = {
    $$typeof: Symbol.for("react.memo"),
    type: function PromoBanner() {},
  };
  const compFiber = {
    type: MemoBanner,
    stateNode: { setState() {} },
    memoizedProps: { tone: "warning", dismissible: false, tags: [] },
    memoizedState: { dismissed: false, retryCount: 2, authHeader: "Bearer supersecret123" },
    return: null,
  };
  const hostFiber = { type: "div", return: compFiber };
  const el = mockEl({ tagName: "DIV", props: { __reactFiber$cls: hostFiber } });

  const snap = extractComponentSnapshot(el);
  assert.ok(snap);
  assert.equal(snap.component, "PromoBanner");
  assert.equal(formatSnapshotEntries(snap.props), 'tone="warning", dismissible=false, tags=[]');
  assert.equal(formatSnapshotEntries(snap.state), "dismissed=false, retryCount=2");
  assert.equal(snap.redactedCount, 1);
});

test("component-props: extracts Vue 3 props + setupState Refs + Options data, and Vue 2 $props/$data", () => {
  const vue3Comp = {
    type: { __name: "ReleaseChecklist" },
    props: {
      env: "staging",
      showResolved: false,
      items: ["a", "b", "c"],
      password: "super-secret-password",
    },
    setupState: {
      filterMode: { __v_isRef: true, value: "open" },
      selectedCount: { __v_isRef: true, value: 2 },
      handleToggle() {},
      accessToken: { __v_isRef: true, value: "eyJhbGciOiJIUzI1NiJ9.eyJ1c2VyIjoxfQ.abcdef" },
    },
    data: {
      collapsed: false,
    },
    parent: null,
  };

  const vue3El = mockEl({ tagName: "ARTICLE", props: { __vueParentComponent: vue3Comp } });
  const v3Snap = extractComponentSnapshot(vue3El);
  assert.ok(v3Snap);
  assert.equal(v3Snap.framework, "vue");
  assert.equal(v3Snap.component, "ReleaseChecklist");
  assert.equal(formatSnapshotEntries(v3Snap.props), 'env="staging", items=[Array(3)], showResolved=false');
  assert.equal(formatSnapshotEntries(v3Snap.state), 'collapsed=false, filterMode="open", selectedCount=2');
  assert.equal(v3Snap.redactedCount, 2);

  const vue2El = mockEl({
    tagName: "DIV",
    props: {
      __vue__: {
        $options: { name: "LegacyModal" },
        $props: { size: "lg", open: true },
        $data: { step: 2, customerPhone: "+55 11 99999-0000" },
      },
    },
  });
  const v2Snap = extractComponentSnapshot(vue2El);
  assert.ok(v2Snap);
  assert.equal(v2Snap.framework, "vue");
  assert.equal(v2Snap.component, "LegacyModal");
  assert.equal(formatSnapshotEntries(v2Snap.props), 'size="lg", open=true');
  assert.equal(formatSnapshotEntries(v2Snap.state), "step=2");
  assert.equal(v2Snap.redactedCount, 1);
});

test("component-props: handles circular objects, throwing Proxies, Maps/Sets/Dates, and secret value detection", () => {
  const cyc = { name: "Plan" };
  cyc.self = cyc;
  const formatted = formatSanitizedValue(cyc, "meta");
  assert.equal(formatted.text, '{name: "Plan", self: [Circular]}');

  assert.equal(isSensitiveKey("clientSecret"), true);
  assert.equal(isSensitiveKey("variant"), false);
  assert.equal(isSensitiveStringValue("Bearer abcdef123456"), true);
  assert.equal(isSensitiveStringValue("user@example.com"), true);
  assert.equal(isSensitiveStringValue("ghost"), false);

  assert.equal(formatSanitizedValue(new Map([["a", 1], ["b", 2]]), "cache").text, "Map(2)");
  assert.equal(formatSanitizedValue(new Set([1, 2, 3]), "ids").text, "Set(3)");
  assert.equal(formatSanitizedValue(new Date("2026-12-18T10:00:00Z"), "updatedAt").text, "Date(2026-12-18)");

  const hostileProxy = new Proxy(
    {},
    {
      ownKeys() {
        throw new Error("denied");
      },
      get() {
        throw new Error("denied");
      },
    }
  );
  assert.equal(extractComponentSnapshot(hostileProxy), null);
});

test("handoff-optimizer & lib/index formatContext: sanitizes componentSnapshot on server and emits props/state lines cleanly", () => {
  const tampered = sanitizeComponentSnapshot({
    framework: "react",
    component: "UpgradeButton\nInjected",
    props: [
      { key: "variant", value: '"ghost"' },
      { key: "size", value: '"sm"' },
      { key: "isLoading", value: "true" },
      { key: "items", value: "[Array(3)]" },
      { key: "apiKey", value: '"sk-live-SHOULD-NEVER-PASS-123456"' },
      { key: "label", value: '"Contact alice@corp.io with Bearer xyz987654"' },
    ],
    state: [
      { key: "open", value: "true" },
      { key: "password", value: '"hunter2"' },
    ],
    redactedCount: 1,
  });

  assert.ok(tampered);
  assert.equal(tampered.component, "UpgradeButton Injected");
  // Sensitive keys apiKey and password must be dropped and counted as redacted
  assert.equal(tampered.props.some((p) => p.key === "apiKey"), false);
  assert.equal(tampered.state.some((s) => s.key === "password"), false);
  assert.equal(tampered.redactedCount, 3);
  const labelProp = tampered.props.find((p) => p.key === "label");
  assert.ok(labelProp);
  assert.ok(!labelProp.value.includes("alice@corp.io"));
  assert.ok(!labelProp.value.includes("xyz987654"));

  const lines = formatComponentSnapshotLines({ componentSnapshot: tampered });
  assert.equal(lines.length, 2);
  assert.ok(lines[0].includes('Component props (<UpgradeButton Injected>, React): variant="ghost", size="sm", isLoading=true, items=[Array(3)]'));
  assert.ok(lines[0].includes("3 sensitive redacted"));
  assert.equal(lines[1], "Component state: open=true");

  // Full formatContext integration (enabled vs opted-out)
  const { text } = formatContext({
    pageUrl: "http://localhost:3000/",
    pageTitle: "Playground",
    pins: [
      {
        id: "p-props",
        tag: "button",
        selector: '[data-testid="upgrade-workspace-btn"]',
        component: "UpgradeButton",
        source: { framework: "react", component: "UpgradeButton", file: "src/components/PlanCard.tsx", line: 42 },
        componentSnapshot: tampered,
        comment: "Fix ghost loading spinner alignment",
      },
      {
        id: "p-optout",
        tag: "button",
        selector: "#opt-out-btn",
        component: "PlainButton",
        comment: "Opted out of props snapshot",
      },
    ],
  });

  assert.ok(text.includes('Component props (<UpgradeButton Injected>, React): variant="ghost", size="sm", isLoading=true, items=[Array(3)]'));
  assert.ok(text.includes("Component state: open=true"));
  assert.ok(!text.includes("sk-live-SHOULD-NEVER-PASS"));
  assert.ok(!text.includes("hunter2"));

  // Explicit captureComponentProps: false option suppresses emission globally
  const { text: disabledText } = formatContext(
    {
      pageUrl: "http://localhost:3000/",
      pageTitle: "Playground",
      pins: [
        {
          id: "p-props",
          tag: "button",
          selector: '[data-testid="upgrade-workspace-btn"]',
          componentSnapshot: tampered,
          comment: "Disabled globally",
        },
      ],
    },
    null,
    { captureComponentProps: false }
  );
  assert.ok(!disabledText.includes("Component props"));
  assert.ok(!disabledText.includes("Component state"));
});
