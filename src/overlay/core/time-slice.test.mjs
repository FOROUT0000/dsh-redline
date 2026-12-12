import test from "node:test";
import assert from "node:assert/strict";
import {
  DEFAULT_SLICE_BUDGET_MS,
  detectYieldStrategy,
  shouldYieldSlice,
  yieldToMain,
  runTimeSliced,
} from "./time-slice.js";

test("detectYieldStrategy follows priority order: scheduler.yield -> requestIdleCallback -> messageChannel -> timeout", () => {
  assert.equal(DEFAULT_SLICE_BUDGET_MS, 4);
  assert.equal(
    detectYieldStrategy({
      scheduler: { yield: () => Promise.resolve() },
      requestIdleCallback: () => 1,
      MessageChannel: class {},
    }),
    "scheduler.yield"
  );
  assert.equal(
    detectYieldStrategy({
      requestIdleCallback: () => 1,
      MessageChannel: class {},
    }),
    "requestIdleCallback"
  );
  assert.equal(
    detectYieldStrategy({
      MessageChannel: class {},
    }),
    "messageChannel"
  );
  assert.equal(detectYieldStrategy({}), "timeout");
});

test("runTimeSliced uses scheduler.yield() and slices 5,000 items into ~4ms chunks", async () => {
  let virtualClock = 0;
  let yieldCalls = 0;
  const mockEnv = {
    performance: { now: () => virtualClock },
    scheduler: {
      yield: async () => {
        yieldCalls += 1;
        // Simulate event loop tick between slices
        virtualClock += 1;
      },
    },
  };

  const items = Array.from({ length: 5000 }, (_, i) => i);
  const visited = [];
  const sliceEvents = [];

  const result = await runTimeSliced({
    items,
    budgetMs: 4,
    checkInterval: 4,
    env: mockEnv,
    processItem: (item) => {
      visited.push(item);
      // Each item costs 0.05ms -> ~80 items per 4ms slice
      virtualClock += 0.05;
    },
    onSlice: (evt) => sliceEvents.push(evt),
  });

  assert.equal(result.completed, true);
  assert.equal(result.cancelled, false);
  assert.equal(result.strategy, "scheduler.yield");
  assert.equal(result.processed, 5000);
  assert.equal(visited.length, 5000);
  assert.ok(result.slices >= 50, `expected >= 50 slices for 250ms total work at 4ms budget, got ${result.slices}`);
  assert.equal(yieldCalls, result.slices - 1);
  assert.ok(result.maxSliceMs <= 4.25, `expected every slice <= 4.25ms, got ${result.maxSliceMs}ms`);
  assert.equal(sliceEvents.length, result.slices);
  assert.equal(sliceEvents[sliceEvents.length - 1].ratio, 1);
});

test("runTimeSliced falls back to requestIdleCallback and respects IdleDeadline.timeRemaining()", async () => {
  let virtualClock = 0;
  let idleCalls = 0;
  let receivedTimeout = null;
  const mockEnv = {
    performance: { now: () => virtualClock },
    requestIdleCallback: (cb, opts) => {
      idleCalls += 1;
      receivedTimeout = opts?.timeout;
      const startAt = virtualClock;
      queueMicrotask(() => {
        cb({
          didTimeout: false,
          // Simulate browser granting only 2ms of idle time remaining
          timeRemaining: () => Math.max(0, 2 - (virtualClock - startAt)),
        });
      });
      return idleCalls;
    },
    cancelIdleCallback: () => {},
  };

  const items = Array.from({ length: 400 }, (_, i) => i);
  const result = await runTimeSliced({
    items,
    budgetMs: 4,
    idleTimeoutMs: 45,
    checkInterval: 2,
    env: mockEnv,
    processItem: () => {
      virtualClock += 0.25;
    },
  });

  assert.equal(result.completed, true);
  assert.equal(result.strategy, "requestIdleCallback");
  assert.equal(result.processed, 400);
  assert.equal(receivedTimeout, 45);
  assert.ok(idleCalls >= 20, `expected requestIdleCallback yielding multiple times, got ${idleCalls}`);
  assert.ok(result.maxSliceMs <= 4.5);
});

test("shouldYieldSlice yields early when navigator.scheduling.isInputPending() reports pending user input", () => {
  let pending = false;
  const env = {
    performance: { now: () => 1 },
    navigator: {
      scheduling: {
        isInputPending: () => pending,
      },
    },
  };

  assert.equal(shouldYieldSlice(0, 4, { env }), false);
  pending = true;
  assert.equal(shouldYieldSlice(0, 4, { env }), true);
});

test("runTimeSliced aborts immediately on AbortSignal and stops processing further items", async () => {
  let virtualClock = 0;
  const ac = new AbortController();
  let cancelledIdleId = null;
  const mockEnv = {
    performance: { now: () => virtualClock },
    requestIdleCallback: (cb) => {
      const id = 42;
      const timer = setTimeout(() => cb({ didTimeout: false, timeRemaining: () => 4 }), 30);
      mockEnv._timer = timer;
      return id;
    },
    cancelIdleCallback: (id) => {
      cancelledIdleId = id;
      if (mockEnv._timer) clearTimeout(mockEnv._timer);
    },
  };

  const items = Array.from({ length: 2000 }, (_, i) => i);
  let processedCount = 0;

  const result = await runTimeSliced({
    items,
    budgetMs: 4,
    checkInterval: 4,
    signal: ac.signal,
    env: mockEnv,
    processItem: () => {
      processedCount += 1;
      virtualClock += 0.2;
    },
    onSlice: ({ slices }) => {
      if (slices === 1) {
        // Schedule abort while waiting on requestIdleCallback
        queueMicrotask(() => ac.abort());
      }
    },
  });

  assert.equal(result.completed, false);
  assert.equal(result.cancelled, true);
  assert.equal(result.processed, processedCount);
  assert.ok(processedCount > 0 && processedCount < 100, `expected early abort after first slice, processed ${processedCount}`);
  assert.equal(cancelledIdleId, 42, "aborting during requestIdleCallback must cancel the pending idle handle");
});

test("yieldToMain falls back cleanly to setTimeout when scheduler and requestIdleCallback are unavailable", async () => {
  const deadline = await yieldToMain({ env: {} });
  assert.equal(deadline, null);
});

test("runTimeSliced interleaves scheduler.yield() with requestAnimationFrame every frameBudgetMs to prevent paint starvation", async () => {
  let virtualClock = 0;
  let yieldCalls = 0;
  let rafCalls = 0;
  const mockEnv = {
    performance: { now: () => virtualClock },
    document: { visibilityState: "visible" },
    scheduler: {
      yield: async () => {
        yieldCalls += 1;
        virtualClock += 0.5;
      },
    },
    requestAnimationFrame: (cb) => {
      rafCalls += 1;
      queueMicrotask(() => {
        virtualClock += 8;
        cb(virtualClock);
      });
      return rafCalls;
    },
    cancelAnimationFrame: () => {},
  };

  const items = Array.from({ length: 1000 }, (_, i) => i);
  const result = await runTimeSliced({
    items,
    budgetMs: 4,
    frameBudgetMs: 8,
    checkInterval: 4,
    env: mockEnv,
    processItem: () => {
      virtualClock += 0.05; // 50ms total work -> ~12-13 slices -> ~6 scheduler.yield + ~6 rAF
    },
  });

  assert.equal(result.completed, true);
  assert.equal(result.processed, 1000);
  assert.equal(result.strategy, "scheduler.yield");
  assert.ok(yieldCalls >= 5, `expected intra-frame scheduler.yield() calls >= 5, got ${yieldCalls}`);
  assert.ok(rafCalls >= 5, `expected frame-boundary rAF yields >= 5, got ${rafCalls}`);
  assert.equal(result.frameYields, rafCalls);
  assert.ok(result.maxSliceMs <= 4.25, `expected every slice <= 4.25ms, got ${result.maxSliceMs}ms`);
});

test("detectYieldStrategy and runTimeSliced with priority='user-visible' skip requestIdleCallback stalls in favor of MessageChannel", async () => {
  let virtualClock = 0;
  let idleCalls = 0;
  let mcCalls = 0;

  class FakeMessageChannel {
    constructor() {
      mcCalls += 1;
      this.port1 = { onmessage: null };
      this.port2 = {
        postMessage: () => {
          queueMicrotask(() => {
            virtualClock += 0.25;
            if (typeof this.port1.onmessage === "function") this.port1.onmessage();
          });
        },
      };
    }
  }

  const mockEnv = {
    performance: { now: () => virtualClock },
    requestIdleCallback: () => {
      idleCalls += 1;
      throw new Error("user-visible priority must not stall on requestIdleCallback");
    },
    MessageChannel: FakeMessageChannel,
  };

  assert.equal(detectYieldStrategy(mockEnv), "requestIdleCallback");
  assert.equal(detectYieldStrategy(mockEnv, { priority: "user-visible" }), "messageChannel");

  const items = Array.from({ length: 300 }, (_, i) => i);
  const result = await runTimeSliced({
    items,
    priority: "user-visible",
    budgetMs: 8,
    frameBudgetMs: 0,
    checkInterval: 10,
    env: mockEnv,
    processItem: () => {
      virtualClock += 0.125; // 37.5ms total -> ~4-5 slices via MessageChannel
    },
  });

  assert.equal(result.completed, true);
  assert.equal(result.strategy, "messageChannel");
  assert.equal(idleCalls, 0);
  assert.ok(mcCalls >= 3, `expected MessageChannel yields >= 3, got ${mcCalls}`);
  assert.ok(result.maxSliceMs <= 9.25, `expected max slice <= 9.25ms, got ${result.maxSliceMs}ms`);
});


