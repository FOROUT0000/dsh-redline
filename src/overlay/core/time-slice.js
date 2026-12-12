// SPDX-License-Identifier: MIT
// Cooperative ~4ms time-slicing engine using scheduler.yield() with
// requestIdleCallback -> MessageChannel -> setTimeout fallback chain.

export const DEFAULT_SLICE_BUDGET_MS = 4;
export const DEFAULT_FRAME_BUDGET_MS = 8;
export const INTERACTIVE_SLICE_BUDGET_MS = 8;
export const INTERACTIVE_FRAME_BUDGET_MS = 14;
export const DEFAULT_IDLE_TIMEOUT_MS = 50;

function getNow(env) {
  if (env && env.performance && typeof env.performance.now === "function") {
    return () => env.performance.now();
  }
  return () => Date.now();
}

/**
 * Detects the best available cooperative main-thread yield mechanism.
 * When `options.priority === "user-visible"`, skips `requestIdleCallback` so
 * active animations or compositor frames never stall user-initiated UI scans.
 */
export function detectYieldStrategy(env = globalThis, options = {}) {
  const priority = options?.priority === "user-visible" ? "user-visible" : "background";
  if (env && env.scheduler && typeof env.scheduler.yield === "function") {
    return "scheduler.yield";
  }
  if (priority !== "user-visible" && env && typeof env.requestIdleCallback === "function") {
    return "requestIdleCallback";
  }
  if (env && typeof env.MessageChannel === "function") {
    return "messageChannel";
  }
  return "timeout";
}

/**
 * Checks whether the current time slice should yield back to the browser main thread.
 * Yields when the ~4ms budget is exhausted, when an active IdleDeadline runs out,
 * or when pending user input is detected via navigator.scheduling.isInputPending().
 */
export function shouldYieldSlice(sliceStart, budgetMs = DEFAULT_SLICE_BUDGET_MS, options = {}) {
  const env = options.env || globalThis;
  const now = options.now || getNow(env);
  const safeBudget = Number.isFinite(budgetMs) && budgetMs > 0 ? budgetMs : DEFAULT_SLICE_BUDGET_MS;

  if (now() - sliceStart >= safeBudget) {
    return true;
  }

  const idleDeadline = options.idleDeadline;
  if (idleDeadline && typeof idleDeadline.timeRemaining === "function") {
    try {
      if (idleDeadline.timeRemaining() <= 0.5 && !idleDeadline.didTimeout) {
        return true;
      }
    } catch {
      // Ignore host deadline errors
    }
  }

  const scheduling = env?.navigator?.scheduling;
  if (scheduling && typeof scheduling.isInputPending === "function") {
    try {
      if (scheduling.isInputPending({ includeContinuous: true })) {
        return true;
      }
    } catch {
      // Ignore unsupported options
    }
  }

  return false;
}

/**
 * Yields control back to the browser event loop so input, layout, and paint stay responsive.
 * Prefers Prioritized Task Scheduling (`scheduler.yield()`), falling back to
 * `requestIdleCallback`, `MessageChannel`, and finally `setTimeout(0)`.
 * Returns an optional `IdleDeadline` when resumed via `requestIdleCallback`.
 */
export function yieldToMain(options = {}) {
  const env = options.env || globalThis;
  const signal = options.signal || null;
  const idleTimeoutMs =
    Number.isFinite(options.idleTimeoutMs) && options.idleTimeoutMs > 0
      ? options.idleTimeoutMs
      : DEFAULT_IDLE_TIMEOUT_MS;

  if (signal && signal.aborted) {
    return Promise.resolve(null);
  }

  const strategy = options.strategy || detectYieldStrategy(env, { priority: options.priority });

  if (strategy === "scheduler.yield" && env?.scheduler && typeof env.scheduler.yield === "function") {
    return Promise.resolve()
      .then(() => env.scheduler.yield())
      .then(() => null)
      .catch(() => null);
  }

  if (strategy === "requestIdleCallback" && typeof env?.requestIdleCallback === "function") {
    return new Promise((resolve) => {
      let settled = false;
      let handle = null;
      const done = (deadline) => {
        if (settled) return;
        settled = true;
        if (signal && typeof signal.removeEventListener === "function") {
          signal.removeEventListener("abort", onAbort);
        }
        resolve(deadline || null);
      };
      const onAbort = () => {
        if (handle !== null && typeof env.cancelIdleCallback === "function") {
          try {
            env.cancelIdleCallback(handle);
          } catch {
            // Ignore cancel errors
          }
        }
        done(null);
      };
      if (signal && typeof signal.addEventListener === "function") {
        signal.addEventListener("abort", onAbort, { once: true });
      }
      handle = env.requestIdleCallback((deadline) => done(deadline), { timeout: idleTimeoutMs });
    });
  }

  if (strategy === "messageChannel" && typeof env?.MessageChannel === "function") {
    return new Promise((resolve) => {
      let settled = false;
      const channel = new env.MessageChannel();
      const done = () => {
        if (settled) return;
        settled = true;
        channel.port1.onmessage = null;
        if (signal && typeof signal.removeEventListener === "function") {
          signal.removeEventListener("abort", done);
        }
        resolve(null);
      };
      if (signal && typeof signal.addEventListener === "function") {
        signal.addEventListener("abort", done, { once: true });
      }
      channel.port1.onmessage = done;
      channel.port2.postMessage(null);
    });
  }

  return new Promise((resolve) => {
    let settled = false;
    let timer = null;
    const done = () => {
      if (settled) return;
      settled = true;
      if (signal && typeof signal.removeEventListener === "function") {
        signal.removeEventListener("abort", onAbort);
      }
      resolve(null);
    };
    const onAbort = () => {
      if (timer !== null) clearTimeout(timer);
      done();
    };
    if (signal && typeof signal.addEventListener === "function") {
      signal.addEventListener("abort", onAbort, { once: true });
    }
    timer = setTimeout(done, 0);
  });
}

/**
 * Yields across a rendering frame boundary so the browser can commit layout,
 * paint live progress updates, and run animations at 60fps even while
 * `scheduler.yield()` continuations are active. Falls back safely when the
 * tab is hidden or `requestAnimationFrame` is unavailable.
 */
export function yieldToFrame(options = {}) {
  const env = options.env || globalThis;
  const signal = options.signal || null;
  const timeoutMs =
    Number.isFinite(options.timeoutMs) && options.timeoutMs > 0 ? options.timeoutMs : 32;

  if (signal && signal.aborted) {
    return Promise.resolve();
  }

  const isHidden = env?.document?.visibilityState === "hidden";
  if (isHidden || typeof env?.requestAnimationFrame !== "function") {
    return yieldToMain(options).then(() => undefined);
  }

  return new Promise((resolve) => {
    let settled = false;
    let rafId = null;
    let timerId = null;

    const cleanup = () => {
      if (rafId !== null && typeof env.cancelAnimationFrame === "function") {
        try {
          env.cancelAnimationFrame(rafId);
        } catch {
          // Ignore cancel errors
        }
        rafId = null;
      }
      if (timerId !== null) {
        clearTimeout(timerId);
        timerId = null;
      }
      if (signal && typeof signal.removeEventListener === "function") {
        signal.removeEventListener("abort", done);
      }
    };

    const done = () => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve();
    };

    if (signal && typeof signal.addEventListener === "function") {
      signal.addEventListener("abort", done, { once: true });
    }

    rafId = env.requestAnimationFrame(() => {
      rafId = null;
      done();
    });
    timerId = setTimeout(() => {
      timerId = null;
      done();
    }, timeoutMs);
  });
}

/**
 * Processes an indexed collection incrementally in ~4ms time slices, yielding cooperatively
 * between slices so large DOM scans never freeze the UI or cause Long Tasks.
 * When `requestAnimationFrame` is available, also yields across a frame boundary after
 * `frameBudgetMs` (~8ms) of accumulated work so `scheduler.yield()` continuations never
 * starve rendering, animations, or live progress painting.
 */
export async function runTimeSliced(options = {}) {
  const {
    items,
    processItem,
    onSlice,
    budgetMs = DEFAULT_SLICE_BUDGET_MS,
    frameBudgetMs = DEFAULT_FRAME_BUDGET_MS,
    idleTimeoutMs = DEFAULT_IDLE_TIMEOUT_MS,
    minItemsPerSlice = 1,
    checkInterval = 4,
    signal = null,
    shouldContinue = null,
    priority = "background",
    env = globalThis,
  } = options;

  const list = Array.isArray(items) || (items && typeof items.length === "number") ? items : [];
  const total = Number.isFinite(options.total) ? Math.max(0, options.total) : list.length;
  const safeBudget = Number.isFinite(budgetMs) && budgetMs > 0 ? budgetMs : DEFAULT_SLICE_BUDGET_MS;
  const safeFrameBudget =
    Number.isFinite(frameBudgetMs) && frameBudgetMs > 0 ? frameBudgetMs : 0;
  const safeMinItems = Math.max(1, Math.floor(minItemsPerSlice) || 1);
  const safeCheckEvery = Math.max(1, Math.floor(checkInterval) || 1);
  const now = options.now || getNow(env);
  const strategy = options.strategy || detectYieldStrategy(env, { priority });
  const canYieldFrame =
    safeFrameBudget > 0 &&
    typeof env?.requestAnimationFrame === "function" &&
    env?.document?.visibilityState !== "hidden";

  const isCancelled = () => {
    if (signal && signal.aborted) return true;
    if (typeof shouldContinue === "function" && !shouldContinue()) return true;
    return false;
  };

  let cursor = 0;
  let slices = 0;
  let frameYields = 0;
  let maxSliceMs = 0;
  let totalWorkMs = 0;
  let workSincePaintMs = 0;
  let activeDeadline = null;

  if (total === 0) {
    return {
      completed: !isCancelled(),
      cancelled: isCancelled(),
      processed: 0,
      total: 0,
      slices: 0,
      frameYields: 0,
      maxSliceMs: 0,
      totalWorkMs: 0,
      strategy,
    };
  }

  while (cursor < total) {
    if (isCancelled()) {
      return {
        completed: false,
        cancelled: true,
        processed: cursor,
        total,
        slices,
        frameYields,
        maxSliceMs,
        totalWorkMs,
        strategy,
      };
    }

    const sliceStart = now();
    let processedInSlice = 0;
    const effectiveBudget =
      activeDeadline && typeof activeDeadline.timeRemaining === "function" && !activeDeadline.didTimeout
        ? Math.max(0.5, Math.min(safeBudget, activeDeadline.timeRemaining()))
        : safeBudget;

    while (cursor < total) {
      if (isCancelled()) {
        const elapsed = Math.max(0, now() - sliceStart);
        totalWorkMs += elapsed;
        if (elapsed > maxSliceMs) maxSliceMs = elapsed;
        return {
          completed: false,
          cancelled: true,
          processed: cursor,
          total,
          slices: slices + (processedInSlice > 0 ? 1 : 0),
          frameYields,
          maxSliceMs,
          totalWorkMs,
          strategy,
        };
      }

      processItem(list[cursor], cursor);
      cursor += 1;
      processedInSlice += 1;

      if (
        processedInSlice >= safeMinItems &&
        (processedInSlice % safeCheckEvery === 0 || cursor >= total) &&
        cursor < total
      ) {
        if (
          shouldYieldSlice(sliceStart, effectiveBudget, {
            now,
            env,
            idleDeadline: activeDeadline,
          })
        ) {
          break;
        }
      }
    }

    const sliceElapsed = Math.max(0, now() - sliceStart);
    slices += 1;
    totalWorkMs += sliceElapsed;
    workSincePaintMs += sliceElapsed;
    if (sliceElapsed > maxSliceMs) maxSliceMs = sliceElapsed;

    if (typeof onSlice === "function") {
      onSlice({
        processed: cursor,
        total,
        ratio: total > 0 ? cursor / total : 1,
        slices,
        sliceElapsed,
        now: now(),
        strategy,
      });
    }

    if (cursor < total) {
      if (isCancelled()) {
        return {
          completed: false,
          cancelled: true,
          processed: cursor,
          total,
          slices,
          frameYields,
          maxSliceMs,
          totalWorkMs,
          strategy,
        };
      }
      if (canYieldFrame && workSincePaintMs >= safeFrameBudget) {
        workSincePaintMs = 0;
        frameYields += 1;
        activeDeadline = null;
        await yieldToFrame({ env, signal, idleTimeoutMs, strategy });
      } else {
        activeDeadline = await yieldToMain({ env, signal, idleTimeoutMs, strategy });
      }
    }
  }

  return {
    completed: true,
    cancelled: false,
    processed: cursor,
    total,
    slices,
    frameYields,
    maxSliceMs,
    totalWorkMs,
    strategy,
  };
}
