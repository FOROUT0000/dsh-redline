// SPDX-License-Identifier: MIT
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";
import {
  FEATURE_CHUNKS,
  SHARED_CHUNKS,
  LOCALE_CHUNKS,
  ALLOWED_CHUNK_NAMES,
  isAllowedChunkName,
  chunkUrlFor,
  localeChunkNameFor,
  createChunkLoader,
} from "./chunk-loader.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "..");

function createFakeRuntime() {
  const mods = Object.create(null);
  const loadedChunks = new Set();
  const locales = Object.create(null);
  return {
    register(name, modMap, extra) {
      if (modMap) Object.assign(mods, modMap);
      if (extra?.locales) Object.assign(locales, extra.locales);
      loadedChunks.add(name);
    },
    hasChunk(name) {
      return loadedChunks.has(name);
    },
    hasModule(id) {
      return Boolean(mods[id]);
    },
    req(id) {
      if (!mods[id]) throw new Error(`missing module: ${id}`);
      return mods[id];
    },
    loadedChunks,
    locales,
  };
}

function createFakeDom(onScriptAppended) {
  const appended = [];
  const head = {
    appendChild(node) {
      node.parentNode = head;
      appended.push(node);
      onScriptAppended(node);
      return node;
    },
    removeChild(node) {
      node.parentNode = null;
      node.removed = true;
    },
  };
  return {
    appended,
    document: {
      head,
      createElement(tag) {
        const attrs = Object.create(null);
        return {
          tagName: tag.toUpperCase(),
          src: "",
          async: false,
          onload: null,
          onerror: null,
          parentNode: null,
          removed: false,
          setAttribute(k, v) {
            attrs[k] = v;
          },
          getAttribute(k) {
            return attrs[k] ?? null;
          },
        };
      },
    },
  };
}

test("chunk-loader: strict allowlist blocks unknown and traversal chunk names", () => {
  assert.equal(isAllowedChunkName("draw"), true);
  assert.equal(isAllowedChunkName("audit"), true);
  assert.equal(isAllowedChunkName("tour"), true);
  assert.equal(isAllowedChunkName("html2canvas"), true);
  assert.equal(isAllowedChunkName("locale-pt"), true);
  assert.equal(isAllowedChunkName("../index"), false);
  assert.equal(isAllowedChunkName("audit.js"), false);
  assert.equal(isAllowedChunkName("evil"), false);
  assert.equal(isAllowedChunkName(""), false);

  assert.equal(chunkUrlFor("audit", "http://127.0.0.1:47477/"), "http://127.0.0.1:47477/.lr/chunks/audit.js");
  assert.equal(chunkUrlFor("html2canvas", ""), "/.lr/vendor/html2canvas.min.js");
  assert.equal(chunkUrlFor("../secret", ""), null);

  assert.equal(localeChunkNameFor("en"), null);
  assert.equal(localeChunkNameFor("pt"), "locale-pt");
  assert.equal(localeChunkNameFor("JA"), "locale-ja");
  assert.equal(localeChunkNameFor("xx"), null);
});

test("chunk-loader: direct mode deduplicates concurrent loads, cleans up script tag, and resolves module", async () => {
  const runtime = createFakeRuntime();
  const fakeDom = createFakeDom((script) => {
    setTimeout(() => {
      runtime.register("audit", { "ui/audit-drawer.js": { createAuditDrawer: () => "ok" } });
      script.onload();
    }, 5);
  });

  const loader = createChunkLoader({
    env: { document: fakeDom.document, window: {} },
    runtime,
    apiBase: "http://127.0.0.1:3000",
  });

  const [m1, m2] = await Promise.all([
    loader.loadModule("audit", "ui/audit-drawer.js"),
    loader.loadModule("audit", "ui/audit-drawer.js"),
  ]);

  assert.equal(fakeDom.appended.length, 1);
  assert.equal(fakeDom.appended[0].src, "http://127.0.0.1:3000/.lr/chunks/audit.js");
  assert.equal(fakeDom.appended[0].removed, true);
  assert.equal(m1.createAuditDrawer(), "ok");
  assert.equal(m1, m2);
  assert.equal(loader.isLoaded("audit"), true);
});

test("chunk-loader: client mode injects chunks and html2canvas via CSP-safe bridge without DOM script tags", async () => {
  const runtime = createFakeRuntime();
  const fakeWin = {};
  const fakeDom = createFakeDom(() => {
    throw new Error("should not inject DOM script tags when client bridge succeeds");
  });
  const sent = [];
  const bridge = {
    mode: "client",
    async send(type, payload) {
      sent.push({ type, payload });
      if (payload.name === "draw") {
        runtime.register("draw", { "ui/draw-studio.js": { createDrawStudio: () => "drawn" } });
        return { ok: true, name: "draw" };
      }
      if (payload.name === "html2canvas") {
        fakeWin.html2canvas = () => Promise.resolve(null);
        return { ok: true, name: "html2canvas" };
      }
      return { ok: false };
    },
  };

  const loader = createChunkLoader({
    env: { document: fakeDom.document, window: fakeWin },
    runtime,
    bridge,
  });

  const drawMod = await loader.loadModule("draw", "ui/draw-studio.js");
  assert.equal(drawMod.createDrawStudio(), "drawn");

  const h2cOk = await loader.load("html2canvas");
  assert.equal(h2cOk, true);
  assert.equal(loader.isLoaded("html2canvas"), true);
  assert.deepEqual(sent, [
    { type: "chunk.load", payload: { name: "draw" } },
    { type: "chunk.load", payload: { name: "html2canvas" } },
  ]);
});

test("chunk-loader: locale chunk triggers onLocaleLoaded callback and retries cleanly after failure", async () => {
  const runtime = createFakeRuntime();
  let attempts = 0;
  const loadedLocales = [];
  const fakeDom = createFakeDom((script) => {
    attempts += 1;
    setTimeout(() => {
      if (attempts === 1) {
        script.onerror();
      } else {
        runtime.register("locale-pt", null, { locales: { pt: { comment: "Comentar" } } });
        script.onload();
      }
    }, 2);
  });

  const loader = createChunkLoader({
    env: { document: fakeDom.document, window: {} },
    runtime,
    onLocaleLoaded: (lang, dict) => loadedLocales.push({ lang, dict }),
  });

  assert.equal(await loader.loadLocale("pt"), false);
  assert.equal(await loader.loadLocale("pt"), true);
  assert.equal(attempts, 2);
  assert.deepEqual(loadedLocales, [{ lang: "pt", dict: { comment: "Comentar" } }]);
});

test("built overlay bundle separates heavy modules, lazy CSS, and non-English locales into valid lazy chunks", () => {
  const corePath = path.join(ROOT, "lib", "overlay.js");
  assert.equal(existsSync(corePath), true, "lib/overlay.js must exist");
  const coreSrc = readFileSync(corePath, "utf8");

  // Core bundle must stay lean (< 485KB raw / ~120KB brotli, down from 683KB pre-optimization, incl. cssom-index, telemetry-bus & original-state baseline tracking)
  assert.ok(
    coreSrc.length < 485 * 1024,
    `Expected core lib/overlay.js < 485KB, got ${(coreSrc.length / 1024).toFixed(1)}KB`
  );

  // Heavy modules must NOT be statically embedded in core
  const forbiddenInCore = [
    '"core/css-engine.js"',
    '"core/state-simulator.js"',
    '"core/baseline-diff.js"',
    '"core/reference-overlay.js"',
    '"ui/pin-ledger.js"',
    '"ui/pin-inspector.js"',
    '"ui/draw-studio.js"',
    '"ui/audit-drawer.js"',
    '"ui/tour.js"',
    '"ui/style-inspector.js"',
    '"core/repro-recorder.js"',
    '"ui/repro-card.js"',
    '"ui/visual-diff.js"',
    '"ui/reference-overlay.js"',
    '"core/animation-inspector.js"',
    '"ui/animation-studio.js"',
  ];
  for (const modId of forbiddenInCore) {
    assert.equal(
      coreSrc.includes(`__mods[${modId}]`),
      false,
      `Heavy module ${modId} must not be embedded in core lib/overlay.js`
    );
  }

  // Lazy chunk CSS rules must NOT be statically embedded in core CSS
  const forbiddenCssInCore = [
    ".rl-tour-backdrop{",
    ".rl-diff-layer{",
    ".rl-ref-dropzone{",
    ".rl-boxmodel{",
    ".rl-draw-canvas{",
    ".rl-diff-table{",
    ".rl-motion-studio{",
  ];
  for (const selector of forbiddenCssInCore) {
    assert.equal(
      coreSrc.includes(selector),
      false,
      `Lazy chunk CSS selector ${selector} must not be embedded in core lib/overlay.js`
    );
  }

  // Built bundles must reflect latest motion-pick & component-props fixes (prevents stale lib/ artifacts)
  assert.ok(coreSrc.includes('"motion-pick"'), "lib/overlay.js must include dedicated motion-pick mode");
  const motionChunkSrc = readFileSync(path.join(ROOT, "lib", "chunks", "motion.js"), "utf8");
  assert.ok(motionChunkSrc.includes("pickElement"), "lib/chunks/motion.js must include pickElement");
  assert.ok(motionChunkSrc.includes("isHiddenOrDetachedTarget"), "lib/chunks/motion.js must include dormant/hidden animation filter");
  const pinsChunkSrc = readFileSync(path.join(ROOT, "lib", "chunks", "pins.js"), "utf8");
  assert.ok(pinsChunkSrc.includes("core/component-props.js"), "lib/chunks/pins.js must include component-props.js");

  // Every shared, feature, and locale chunk must exist and parse cleanly
  for (const name of [...SHARED_CHUNKS, ...FEATURE_CHUNKS, ...LOCALE_CHUNKS]) {
    const chunkFile = path.join(ROOT, "lib", "chunks", `${name}.js`);
    assert.equal(existsSync(chunkFile), true, `Missing chunk file: lib/chunks/${name}.js`);
    const chunkSrc = readFileSync(chunkFile, "utf8");
    assert.ok(chunkSrc.length > 50, `Chunk ${name} should be non-empty`);
    assert.doesNotThrow(() => new vm.Script(chunkSrc, { filename: `lib/chunks/${name}.js` }));
  }

  // Zero module duplication across shared chunks, feature chunks, and core
  assert.equal(coreSrc.includes('__mods["core/color-a11y.js"]'), false, "core/color-a11y.js must live in shared-a11y chunk");
  assert.equal(coreSrc.includes('__mods["core/css-patch.js"]'), false, "core/css-patch.js must live in shared-a11y chunk");
  const modOwners = new Map();
  for (const name of [...SHARED_CHUNKS, ...FEATURE_CHUNKS]) {
    const chunkSrc = readFileSync(path.join(ROOT, "lib", "chunks", `${name}.js`), "utf8");
    for (const match of chunkSrc.matchAll(/__mods\["([^"]+)"\]=/g)) {
      const modId = match[1];
      assert.equal(
        modOwners.has(modId),
        false,
        `Module "${modId}" is duplicated in both "${modOwners.get(modId)}" and "${name}"`
      );
      modOwners.set(modId, name);
    }
  }
  assert.equal(modOwners.get("core/color-a11y.js"), "shared-a11y");
  assert.equal(modOwners.get("core/css-patch.js"), "shared-a11y");
  assert.equal(modOwners.get("core/baseline-diff.js"), "shared-diff");

  // Verify feature chunks pass chunk-scoped CSS to __LR_RUNTIME__.register(name, mods, { css })
  const receivedStyles = new Map();
  const sandbox = {
    __LR_RUNTIME__: {
      register(name, _mods, extra) {
        if (extra && typeof extra.css === "string") {
          receivedStyles.set(name, extra.css);
        }
      },
    },
  };
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  for (const name of FEATURE_CHUNKS) {
    const chunkSrc = readFileSync(path.join(ROOT, "lib", "chunks", `${name}.js`), "utf8");
    vm.runInContext(chunkSrc, sandbox, { filename: `lib/chunks/${name}.js` });
    assert.ok(
      (receivedStyles.get(name) || "").length > 100,
      `Expected feature chunk "${name}" to register non-empty lazy CSS`
    );
  }

  assert.equal(ALLOWED_CHUNK_NAMES.length, FEATURE_CHUNKS.length + SHARED_CHUNKS.length + LOCALE_CHUNKS.length + 1);
});

test("chunk-loader: does not poison loaded cache when bridge returns ok without registering chunk, allowing subsequent retry", async () => {
  const runtime = createFakeRuntime();
  let calls = 0;
  const bridge = {
    mode: "client",
    async send(type, payload) {
      assert.equal(type, "chunk.load");
      calls += 1;
      if (calls === 1) {
        // Simulate a transient failure where bridge replied ok but chunk did not register
        return { ok: true, name: payload.name };
      }
      runtime.register("repro", { "core/repro-recorder.js": { createReproRecorder: () => ({ id: "ok" }) } });
      return { ok: true, name: payload.name };
    },
  };

  const loader = createChunkLoader({
    env: { window: {} },
    runtime,
    bridge,
  });

  const first = await loader.loadModule("repro", "core/repro-recorder.js");
  assert.equal(first, null);
  assert.equal(loader.isLoaded("repro"), false, "unregistered chunk must not poison isLoaded cache");

  const second = await loader.loadModule("repro", "core/repro-recorder.js");
  assert.ok(second, "subsequent click/retry must succeed cleanly");
  assert.equal(second.createReproRecorder().id, "ok");
  assert.equal(calls, 2);
});

test("chunk-loader: dynamically resolves globalThis.__LR_RUNTIME__ while keeping previously loaded modules accessible", async () => {
  const runtimeA = createFakeRuntime();
  const runtimeB = createFakeRuntime();
  const env = { window: {}, __LR_RUNTIME__: runtimeA };

  runtimeA.register("style", { "ui/style-inspector.js": { kind: "style-A" } });
  const loader = createChunkLoader({ env });
  assert.equal((await loader.loadModule("style", "ui/style-inspector.js")).kind, "style-A");

  // Even if external code replaced __LR_RUNTIME__, newly loaded chunks on runtimeB remain resolvable
  env.__LR_RUNTIME__ = runtimeB;
  runtimeB.register("audit", { "ui/audit-drawer.js": { kind: "audit-B" } });
  assert.equal((await loader.loadModule("audit", "ui/audit-drawer.js")).kind, "audit-B");
  assert.equal(loader.hasModule("ui/style-inspector.js"), true);
});

test("built overlay bundle: re-executing lib/overlay.js while already mounted preserves __LR_RUNTIME__ across sequential lazy features", () => {
  const coreSrc = readFileSync(path.join(ROOT, "lib", "overlay.js"), "utf8");
  const styleSrc = readFileSync(path.join(ROOT, "lib", "chunks", "style.js"), "utf8");
  const reproSrc = readFileSync(path.join(ROOT, "lib", "chunks", "repro.js"), "utf8");
  const auditSrc = readFileSync(path.join(ROOT, "lib", "chunks", "audit.js"), "utf8");
  const drawSrc = readFileSync(path.join(ROOT, "lib", "chunks", "draw.js"), "utf8");

  const fakeHost = { id: "dsh-redline-host" };
  let hostMounted = true;
  const fakeRuntime = createFakeRuntime();
  const sandbox = {
    window: { __LR_LOADED__: true },
    document: {
      getElementById(id) {
        return id === "dsh-redline-host" && hostMounted ? fakeHost : null;
      },
    },
    console,
  };
  sandbox.globalThis = sandbox;
  sandbox.__LR_RUNTIME__ = fakeRuntime;
  vm.createContext(sandbox);

  // Feature #1 loads before duplicate re-injection
  vm.runInContext(styleSrc, sandbox, { filename: "lib/chunks/style.js" });
  assert.equal(fakeRuntime.hasChunk("style"), true);
  assert.equal(fakeRuntime.hasModule("ui/style-inspector.js"), true);

  // Duplicate re-injection (e.g. Electron did-start-loading / pump-recovery on live page)
  vm.runInContext(coreSrc, sandbox, { filename: "lib/overlay.js" });
  assert.equal(
    sandbox.__LR_RUNTIME__,
    fakeRuntime,
    "re-executing lib/overlay.js on an already-mounted page must NOT overwrite globalThis.__LR_RUNTIME__"
  );

  // Features #2, #3, #4 load AFTER re-injection and must register on the SAME runtime
  vm.runInContext(reproSrc, sandbox, { filename: "lib/chunks/repro.js" });
  vm.runInContext(auditSrc, sandbox, { filename: "lib/chunks/audit.js" });
  vm.runInContext(drawSrc, sandbox, { filename: "lib/chunks/draw.js" });

  assert.equal(fakeRuntime.hasChunk("repro"), true);
  assert.equal(fakeRuntime.hasModule("core/repro-recorder.js"), true);
  assert.equal(fakeRuntime.hasModule("ui/repro-card.js"), true);
  assert.equal(fakeRuntime.hasChunk("audit"), true);
  assert.equal(fakeRuntime.hasModule("ui/audit-drawer.js"), true);
  assert.equal(fakeRuntime.hasChunk("draw"), true);
  assert.equal(fakeRuntime.hasModule("ui/draw-studio.js"), true);
});

test("chunk-loader: client mode loadMany/prefetch batches unloaded chunks into one IPC and deduplicates concurrent load()", async () => {
  const runtime = createFakeRuntime();
  const sent = [];
  let releaseBatch;
  const batchGate = new Promise((resolve) => {
    releaseBatch = resolve;
  });

  const bridge = {
    mode: "client",
    async send(type, payload) {
      sent.push({ type, payload });
      assert.equal(type, "chunk.load");
      assert.deepEqual(payload, { names: ["audit", "reference", "style"] });
      await batchGate;
      runtime.register("audit", { "ui/audit-drawer.js": { kind: "audit" } });
      runtime.register("reference", { "ui/reference-overlay.js": { kind: "reference" } });
      runtime.register("style", { "ui/style-inspector.js": { kind: "style" } });
      return { ok: true, names: payload.names };
    },
  };

  const loader = createChunkLoader({ env: { window: {} }, runtime, bridge });

  const prefetchTask = loader.prefetch(["audit", "reference", "style"]);
  // Simulate user clicking A11y while idle batch prefetch is in-flight
  const auditClickTask = loader.loadModule("audit", "ui/audit-drawer.js");
  const refClickTask = loader.loadModule("reference", "ui/reference-overlay.js");

  releaseBatch();
  const [prefetchRes, auditMod, refMod] = await Promise.all([prefetchTask, auditClickTask, refClickTask]);

  assert.equal(sent.length, 1, "must coalesce prefetch + concurrent user clicks into a single batch IPC");
  assert.deepEqual(prefetchRes, { audit: true, reference: true, style: true });
  assert.equal(auditMod.kind, "audit");
  assert.equal(refMod.kind, "reference");
  assert.equal(loader.isLoaded("style"), true);
});

test("chunk-loader: client mode loadMany falls back to individual { name } requests when host rejects batch { names }", async () => {
  const runtime = createFakeRuntime();
  const sent = [];
  const bridge = {
    mode: "client",
    async send(type, payload) {
      sent.push({ type, payload });
      if (Array.isArray(payload.names)) {
        return { ok: false, error: 'unsupported chunk ""' };
      }
      runtime.register(payload.name, { [`mod/${payload.name}`]: { ok: true } });
      return { ok: true, name: payload.name };
    },
  };

  const loader = createChunkLoader({ env: { window: {} }, runtime, bridge });
  const res = await loader.loadMany(["audit", "reference"]);

  assert.deepEqual(res, { audit: true, reference: true });
  assert.equal(sent.length, 3);
  assert.deepEqual(sent[0].payload, { names: ["audit", "reference"] });
  assert.deepEqual(
    sent.slice(1).map((x) => x.payload.name).sort(),
    ["audit", "reference"]
  );
});

test("chunk-loader: client mode loadMany respects batchSize, batchDelayMs, idle yielding, urgent clicks, and abort signal", async () => {
  const runtime = createFakeRuntime();
  const sent = [];
  const idleCallbacks = [];
  const bridge = {
    mode: "client",
    async send(type, payload) {
      sent.push({ type, payload });
      const list = Array.isArray(payload.names) ? payload.names : [payload.name];
      for (const n of list) {
        runtime.register(n, { [`mod/${n}`]: { name: n } });
      }
      return Array.isArray(payload.names) ? { ok: true, names: list } : { ok: true, name: payload.name };
    },
  };

  const env = {
    window: {},
    requestIdleCallback(cb, opts) {
      idleCallbacks.push({ cb, opts });
      return idleCallbacks.length;
    },
  };

  const loader = createChunkLoader({ env, runtime, bridge });
  const signal = { aborted: false };
  const task = loader.loadMany(["pins", "audit", "reference", "style", "draw"], {
    batchSize: 2,
    idle: true,
    idleTimeoutMs: 400,
    signal,
  });

  // Batch 1 executes immediately with ONLY 2 chunks (never all 5 concatenated)
  await new Promise((r) => setTimeout(r, 5));
  assert.equal(sent.length, 1);
  assert.deepEqual(sent[0].payload, { names: ["pins", "audit"] });
  assert.equal(idleCallbacks.length, 1, "must yield via requestIdleCallback before next client batch");

  // Simulate user urgently clicking "style" while loader is idle-yielding between batches
  const urgentOk = await loader.load("style");
  assert.equal(urgentOk, true);
  assert.equal(sent.length, 2);
  assert.deepEqual(sent[1].payload, { name: "style" });

  // Resume idle -> batch 2 should fetch ONLY "reference" (skipping already-loaded "style")
  idleCallbacks.shift().cb();
  await new Promise((r) => setTimeout(r, 5));
  assert.equal(sent.length, 3);
  assert.deepEqual(sent[2].payload, { name: "reference" });
  assert.equal(idleCallbacks.length, 1, "must yield again before batch 3");

  // Abort before batch 3 ("draw") -> "draw" must never be fetched
  signal.aborted = true;
  idleCallbacks.shift().cb();
  const res = await task;

  assert.equal(sent.length, 3, "aborted signal must stop remaining client batches");
  assert.deepEqual(res, { pins: true, audit: true, reference: true, style: true, draw: false });
  assert.equal(loader.isLoaded("draw"), false);
});

test("chunk-loader: automatically loads shared chunkDeps once and reuses them across feature chunks", async () => {
  // 1. Electron client mode
  const clientRt = createFakeRuntime();
  clientRt.chunkDeps = {
    pins: ["shared-a11y"],
    audit: ["shared-a11y"],
    style: ["shared-a11y"],
    diff: ["shared-diff"],
  };
  const clientSent = [];
  const bridge = {
    mode: "client",
    async send(type, payload) {
      clientSent.push({ type, payload });
      const list = Array.isArray(payload.names) ? payload.names : [payload.name];
      for (const n of list) {
        clientRt.register(n, { [`mod/${n}`]: { ok: n } });
      }
      return Array.isArray(payload.names) ? { ok: true, names: list } : { ok: true, name: payload.name };
    },
  };

  const clientLoader = createChunkLoader({ env: { window: {} }, runtime: clientRt, bridge });
  const styleMod = await clientLoader.loadModule("style", "mod/style");
  assert.equal(styleMod.ok, "style");
  assert.deepEqual(clientSent, [
    { type: "chunk.load", payload: { names: ["shared-a11y", "style"] } },
  ]);

  // Second feature sharing shared-a11y must NOT re-fetch shared-a11y
  const auditMod = await clientLoader.loadModule("audit", "mod/audit");
  assert.equal(auditMod.ok, "audit");
  assert.deepEqual(clientSent[1], { type: "chunk.load", payload: { name: "audit" } });

  // 2. Direct mode (<script> tags)
  const directRt = createFakeRuntime();
  directRt.chunkDeps = { diff: ["shared-diff"] };
  const fakeDom = createFakeDom((script) => {
    const chunkName = script.getAttribute("data-lr-chunk");
    setTimeout(() => {
      directRt.register(chunkName, { [`mod/${chunkName}`]: { ok: chunkName } });
      script.onload();
    }, 2);
  });
  const directLoader = createChunkLoader({
    env: { document: fakeDom.document, window: {} },
    runtime: directRt,
    apiBase: "http://127.0.0.1:3000",
  });

  const diffMod = await directLoader.loadModule("diff", "mod/diff");
  assert.equal(diffMod.ok, "diff");
  assert.deepEqual(
    fakeDom.appended.map((s) => s.getAttribute("data-lr-chunk")),
    ["shared-diff", "diff"]
  );
  assert.equal(directLoader.isLoaded("diff"), true);
});

test("overlay boot: removes unrestricted 8-chunk idle warmup and exposes chunkDeps in built core", () => {
  const indexSrc = readFileSync(path.join(ROOT, "src", "overlay", "index.js"), "utf8");
  const warmMatch = indexSrc.match(/const IDLE_WARM_CHUNKS\s*=\s*(\[[^\]]*\])/);
  assert.ok(warmMatch, "src/overlay/index.js must declare IDLE_WARM_CHUNKS");
  const warmList = JSON.parse(warmMatch[1]);
  assert.ok(warmList.length <= 1, `Expected idle warmup of at most 1 chunk (pins), got: ${warmList.join(", ")}`);
  if (warmList.length === 1) {
    assert.equal(warmList[0], "pins");
  }

  const coreSrc = readFileSync(path.join(ROOT, "lib", "overlay.js"), "utf8");
  assert.ok(coreSrc.includes('"shared-a11y"'), "lib/overlay.js must embed shared-a11y in runtime chunkDeps");
  assert.ok(coreSrc.includes('"shared-diff"'), "lib/overlay.js must embed shared-diff in runtime chunkDeps");
});



