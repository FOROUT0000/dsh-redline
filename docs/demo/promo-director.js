// SPDX-License-Identifier: MIT
// Real-UI choreographer driving the live dsh-redline Shadow DOM overlay inside the promo iframe
// across all 10 chapters with curved Bezier pointer motion, real clicks/drags/typing, and deterministic stepping.

import {
  PROMO_CHAPTERS,
  PROMO_TOTAL_FRAMES,
  EASING,
  clamp,
  interpolate,
  sampleCursorArc,
  resolvePromoChapter,
} from "./promo-timeline.js";

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function nextFrame(win) {
  return new Promise((resolve) => {
    if (win && typeof win.requestAnimationFrame === "function") {
      win.requestAnimationFrame(() => resolve());
    } else {
      setTimeout(resolve, 16);
    }
  });
}

export function createPromoDirector({
  iframe,
  captureMode = false,
  onCursor,
  onKeycap,
  onClickRipple,
}) {
  const state = {
    activeChapterId: null,
    lastFrame: -1,
    cursor: { x: 640, y: 420, visible: false, pressed: false, tiltDeg: 0 },
    fired: new Set(),
    mem: Object.create(null),
  };

  function getWin() {
    return iframe?.contentWindow || null;
  }

  function getDoc() {
    return iframe?.contentDocument || null;
  }

  function getShadow() {
    const doc = getDoc();
    return doc?.getElementById("dsh-redline-host")?.shadowRoot || null;
  }

  function getOverlay() {
    return getWin()?.__LR_OVERLAY__ || null;
  }

  function emitCursor(x, y, opts = {}) {
    state.cursor.x = x;
    state.cursor.y = y;
    if (typeof opts.visible === "boolean") state.cursor.visible = opts.visible;
    if (typeof opts.pressed === "boolean") state.cursor.pressed = opts.pressed;
    if (typeof opts.tiltDeg === "number") state.cursor.tiltDeg = opts.tiltDeg;
    if (onCursor) onCursor({ ...state.cursor });
  }

  function emitKeycap(label) {
    if (onKeycap && label) onKeycap(label);
  }

  function emitRipple(x, y) {
    if (onClickRipple) onClickRipple({ x, y });
  }

  function centerOf(el, fallback = { x: 640, y: 360 }) {
    if (!el || typeof el.getBoundingClientRect !== "function") return { ...fallback };
    const r = el.getBoundingClientRect();
    if (!r || (r.width === 0 && r.height === 0)) return { ...fallback };
    return {
      x: Number((r.left + r.width * 0.5).toFixed(2)),
      y: Number((r.top + r.height * 0.5).toFixed(2)),
      rect: r,
    };
  }

  function pointInRect(el, rx = 0.5, ry = 0.5, fallback = { x: 640, y: 360 }) {
    if (!el || typeof el.getBoundingClientRect !== "function") return { ...fallback };
    const r = el.getBoundingClientRect();
    if (!r || (r.width === 0 && r.height === 0)) return { ...fallback };
    return {
      x: Number((r.left + r.width * rx).toFixed(2)),
      y: Number((r.top + r.height * ry).toFixed(2)),
      rect: r,
    };
  }

  function findShadowBtn(predicate) {
    const sr = getShadow();
    if (!sr) return null;
    const btns = sr.querySelectorAll("button");
    for (const btn of btns) {
      if (predicate(btn)) return btn;
    }
    return null;
  }

  function findDockBtnByTitle(substr) {
    const sr = getShadow();
    if (!sr) return null;
    const lower = substr.toLowerCase();
    const btns = sr.querySelectorAll(".rl-dock button");
    for (const btn of btns) {
      const title = (btn.getAttribute("title") || btn.getAttribute("aria-label") || "").toLowerCase();
      if (title.includes(lower)) return btn;
    }
    return null;
  }

  function dispatchPointer(target, type, x, y, extra = {}) {
    const win = getWin();
    if (!win || !target) return;
    const Ctor = win.PointerEvent || win.MouseEvent;
    const ev = new Ctor(type, {
      bubbles: true,
      cancelable: true,
      composed: true,
      view: win,
      clientX: x,
      clientY: y,
      screenX: x,
      screenY: y,
      button: extra.button ?? 0,
      buttons: extra.buttons ?? (type === "pointerdown" || type === "mousedown" ? 1 : 0),
      pointerId: extra.pointerId ?? 1,
      pointerType: "mouse",
      isPrimary: true,
      altKey: Boolean(extra.altKey),
      shiftKey: Boolean(extra.shiftKey),
      ctrlKey: Boolean(extra.ctrlKey),
      metaKey: Boolean(extra.metaKey),
    });
    target.dispatchEvent(ev);
  }

  function dispatchMouse(target, type, x, y, extra = {}) {
    const win = getWin();
    if (!win || !target) return;
    const ev = new win.MouseEvent(type, {
      bubbles: true,
      cancelable: true,
      composed: true,
      view: win,
      clientX: x,
      clientY: y,
      screenX: x,
      screenY: y,
      button: extra.button ?? 0,
      buttons: extra.buttons ?? 0,
      altKey: Boolean(extra.altKey),
      shiftKey: Boolean(extra.shiftKey),
    });
    target.dispatchEvent(ev);
  }

  function dispatchKey(type, key, extra = {}) {
    const win = getWin();
    const doc = getDoc();
    if (!win || !doc) return;
    const ev = new win.KeyboardEvent(type, {
      key,
      code: extra.code || (key === "Alt" ? "AltLeft" : key === "Escape" ? "Escape" : `Key${key.toUpperCase()}`),
      bubbles: true,
      cancelable: true,
      composed: true,
      altKey: Boolean(extra.altKey),
      shiftKey: Boolean(extra.shiftKey),
    });
    (extra.target || win).dispatchEvent(ev);
  }

  function hoverPoint(x, y, opts = {}) {
    const doc = getDoc();
    const win = getWin();
    if (!doc || !win) return;
    const target = opts.target || doc.elementFromPoint(x, y) || doc.body;
    dispatchPointer(target, "pointermove", x, y, {
      buttons: opts.buttons ?? 0,
      altKey: opts.altKey,
      shiftKey: opts.shiftKey,
    });
    dispatchMouse(target, "mousemove", x, y, {
      buttons: opts.buttons ?? 0,
      altKey: opts.altKey,
      shiftKey: opts.shiftKey,
    });
    if (target !== win) {
      dispatchMouse(win, "mousemove", x, y, {
        buttons: opts.buttons ?? 0,
        altKey: opts.altKey,
        shiftKey: opts.shiftKey,
      });
    }
  }

  function moveArc(rawT, p0, p1, opts = {}) {
    const sample = sampleCursorArc(rawT, p0, p1, opts.bend ?? 0.16);
    emitCursor(sample.x, sample.y, {
      visible: true,
      pressed: Boolean(opts.pressed),
      tiltDeg: sample.tiltDeg,
    });
    if (opts.hover !== false) {
      hoverPoint(sample.x, sample.y, {
        target: opts.target,
        buttons: opts.pressed ? 1 : 0,
        altKey: opts.altKey,
        shiftKey: opts.shiftKey,
      });
    }
    return sample;
  }

  /**
   * Dispatch a real coordinate-accurate click.
   * Crucially uses MouseEvent('click', { clientX, clientY }) rather than el.click()
   * (which sends clientX: 0, clientY: 0 and causes overlay hit-testing to pick header.topbar!).
   */
  function clickElement(el, opts = {}) {
    if (!el) return;
    const pt = opts.point || centerOf(el);
    emitCursor(pt.x, pt.y, { visible: true, pressed: true, tiltDeg: 0 });
    emitRipple(pt.x, pt.y);
    dispatchPointer(el, "pointerdown", pt.x, pt.y, { buttons: 1 });
    dispatchMouse(el, "mousedown", pt.x, pt.y, { buttons: 1 });
    dispatchPointer(el, "pointerup", pt.x, pt.y, { buttons: 0 });
    dispatchMouse(el, "mouseup", pt.x, pt.y, { buttons: 0 });
    dispatchMouse(el, "click", pt.x, pt.y, { buttons: 0 });
    if (opts.keycap) emitKeycap(opts.keycap);
  }

  function setInputText(input, fullText, progress) {
    const win = getWin();
    if (!input || !win) return;
    const count = Math.round(clamp(progress, 0, 1) * fullText.length);
    const next = fullText.slice(0, count);
    if (input.value !== next) {
      input.value = next;
      input.dispatchEvent(new win.Event("input", { bubbles: true, composed: true }));
    }
  }

  function scrollYTo(y) {
    const win = getWin();
    if (!win) return;
    win.scrollTo({ top: Math.max(0, Math.round(y)), left: 0, behavior: "instant" });
  }

  function targetScrollTopFor(selector, topOffset = 84) {
    const doc = getDoc();
    const win = getWin();
    if (!doc || !win) return 0;
    const el = doc.querySelector(selector);
    if (!el) return 0;
    const r = el.getBoundingClientRect();
    return Math.max(0, Math.round(r.top + win.scrollY - topOffset));
  }

  function once(key, fn) {
    if (state.fired.has(key)) return false;
    state.fired.add(key);
    fn();
    return true;
  }

  function closeReferenceCompletely() {
    const sr = getShadow();
    const doc = getDoc();
    const ov = getOverlay();
    if (sr) {
      const clearBtn = sr.querySelector(
        ".rl-ref-panel .rl-icon-btn.is-danger, .rl-ref-panel button[title*='Remove'], .rl-ref-panel button[title*='Clear']"
      );
      if (clearBtn) clearBtn.click();
    }
    if (ov?.store?.getState?.()?.referenceOpen) {
      ov.actions?.toggleReferenceOverlay?.();
    }
    const layer = doc?.getElementById("dsh-redline-reference");
    const chrome = doc?.getElementById("dsh-redline-reference-chrome");
    if (layer) layer.style.display = "none";
    if (chrome) chrome.style.display = "none";
  }

  function closeHandoffDrawer() {
    const doc = getDoc();
    const drawer = doc?.getElementById("handoff-drawer");
    if (drawer) drawer.classList.remove("is-open");
  }

  function clearToastsQuietly() {
    const sr = getShadow();
    if (!sr) return;
    const toasts = sr.querySelectorAll(".rl-toast");
    for (const toast of toasts) toast.remove();
  }

  function isSimActiveNow(st) {
    const env = st?.envSim;
    return Boolean(
      st?.viewportWidth ||
        (env && (env.colorScheme !== "auto" || env.zoom !== 1 || env.textSpacing || env.reducedMotion))
    );
  }

  function resetOverlayTransient({ resetDock = false, resetSim = true, resetPins = false } = {}) {
    const ov = getOverlay();
    const sr = getShadow();
    const doc = getDoc();
    if (!ov) return;
    try {
      const st = ov.store?.getState?.() || {};
      if (st.reproRecording) {
        ov.actions?.cancelReproRecording?.();
      }
      ov.actions?.exitMode?.();
      if (ov.store?.getState?.()?.rulerOn) {
        ov.actions?.toggleRuler?.();
      }
      if (ov.store?.getState?.()?.ledgerOpen) {
        ov.actions?.toggleLedger?.();
      }
      if (ov.store?.getState?.()?.viewportMenuOpen) {
        ov.actions?.toggleEnvMenu?.();
      }
      if (ov.store?.getState?.()?.moreMenuOpen) {
        ov.store?.setState?.({ moreMenuOpen: false });
      }
      if (resetSim && isSimActiveNow(ov.store?.getState?.())) {
        ov.actions?.resetAllSimulations?.();
      }
      closeReferenceCompletely();
      closeHandoffDrawer();
      if (sr) {
        const cancelBtns = sr.querySelectorAll(".rl-card .rl-btn.is-ghost");
        for (const b of cancelBtns) b.click();
        const drawerClose = sr.querySelector(
          ".rl-drawer .rl-icon-btn[aria-label='Close'], .rl-drawer .rl-icon-btn[title*='Close']"
        );
        if (drawerClose) drawerClose.click();
      }
      if (resetDock && ov.store?.getState?.()?.settings?.dock !== "bottom-center") {
        ov.actions?.setDock?.("bottom-center");
      }
      if (resetPins && ov.store?.setState) {
        ov.store.setState({ annotations: [], groupSelection: [] });
      }
      if (resetPins && doc) {
        const qa = doc.getElementById("qa-contrast-target");
        if (qa) qa.removeAttribute("style");
        const bc = doc.getElementById("billing-card");
        if (bc) bc.removeAttribute("style");
      }
      clearToastsQuietly();
    } catch {
      // resilient promo reset
    }
  }

  function beginChapter(chapterId, { isSequential = false } = {}) {
    state.activeChapterId = chapterId;
    state.fired.clear();
    state.mem = Object.create(null);

    resetOverlayTransient({
      resetDock: chapterId !== "dock-handoff" && chapterId !== "outro",
      resetSim: true,
      resetPins: chapterId === "intro",
    });

    if (chapterId === "intro") {
      scrollYTo(0);
    }

    // Ensure Pin Ledger & Agent Handoff always display rich real pins even if user jumped straight to chapter 09
    if (chapterId === "dock-handoff") {
      const ov = getOverlay();
      const existing = ov?.store?.getState?.()?.annotations || [];
      if (existing.length < 2 && ov?.store?.setState) {
        const win = getWin();
        const seeded = [
          {
            id: "promo-seed-1",
            number: 1,
            selector: "#hero-cta-btn",
            tag: "button",
            label: "Upgrade Workspace",
            comment: "Raise hover contrast & tighten card padding",
            component: { name: "UpgradeButton", file: "src/components/UpgradeButton.tsx", line: 42 },
            relX: 0.5,
            relY: 0.5,
            pageX: 200,
            pageY: 860,
            status: "open",
          },
          {
            id: "promo-seed-2",
            number: 2,
            selector: "#billing-card",
            tag: "article",
            label: "PlanCard",
            comment: "Style diff: padding-top 24px → 40px, :hover inspected",
            component: { name: "PlanCard", file: "src/components/PlanCard.tsx", line: 18 },
            changes: [{ prop: "padding-top", before: "24px", after: "40px" }],
            relX: 0.9,
            relY: 0.14,
            pageX: 520,
            pageY: 620,
            status: "open",
          },
          {
            id: "promo-seed-3",
            number: 3,
            selector: "#repro-checkout-btn",
            tag: "button",
            label: "Apply Coupon & Pay",
            comment: "Double-submit race triggers HTTP 422 + 503",
            repro: {
              durationMs: 2400,
              steps: [{ type: "click" }, { type: "click" }],
              consoleErrors: [{ message: "Checkout failed (422 COUPON_INVALID)" }],
              networkErrors: [{ status: 422 }, { status: 503 }],
            },
            relX: 0.5,
            relY: 0.5,
            pageX: 220,
            pageY: 1460,
            status: "open",
          },
        ];
        ov.store.setState({ annotations: seeded });
        win?.__LR_BRIDGE__?.send?.("annotations.submit", { annotations: seeded });
      }
    }
  }

  async function runIntro(lf) {
    once("intro:init", () => {
      scrollYTo(0);
      emitCursor(640, 460, { visible: false, pressed: false, tiltDeg: 0 });
    });
    if (lf >= 74) {
      const t = interpolate(lf, [74, 89], [0, 1]);
      moveArc(t, { x: 860, y: 540 }, { x: 640, y: 610 }, { bend: 0.12, hover: false });
    }
  }

  async function runPin(lf) {
    const doc = getDoc();
    const sr = getShadow();
    const win = getWin();
    if (!doc || !sr || !win) return;

    once("pin:init", () => {
      state.mem.startScrollY = win.scrollY;
      state.mem.targetScrollY = targetScrollTopFor("#workspace", 76);
      state.mem.startPt = { x: state.cursor.x || 640, y: state.cursor.y || 610 };
      const cBtn = findDockBtnByTitle("Comment");
      state.mem.cBtnPt = centerOf(cBtn, { x: 315, y: 678 });
    });

    const billing = doc.getElementById("billing-card");
    const ctaBtn = doc.getElementById("hero-cta-btn");

    if (lf <= 16) {
      const t = EASING.easeInOutCubic(lf / 16);
      scrollYTo(state.mem.startScrollY + (state.mem.targetScrollY - state.mem.startScrollY) * t);
      moveArc(lf / 16, state.mem.startPt, state.mem.cBtnPt, { bend: -0.14 });
      if (lf === 16) {
        once("pin:clickC", () => {
          const cBtn = findDockBtnByTitle("Comment");
          clickElement(cBtn, { keycap: "C" });
          state.mem.afterC = centerOf(cBtn, state.mem.cBtnPt);
        });
      }
      return;
    }

    if (lf <= 32) {
      const pCard = pointInRect(billing, 0.42, 0.24, { x: 320, y: 260 });
      moveArc((lf - 16) / 16, state.mem.afterC || state.mem.cBtnPt, pCard, { bend: 0.18 });
      if (lf === 32) state.mem.pCard = pCard;
      return;
    }

    if (lf <= 50) {
      const pCta = centerOf(ctaBtn, { x: 175, y: 515 });
      moveArc((lf - 32) / 18, state.mem.pCard || { x: 320, y: 260 }, pCta, { bend: -0.16 });
      if (lf === 50) {
        once("pin:clickCta", () => {
          clickElement(ctaBtn, { point: pCta });
          state.mem.pCta = pCta;
        });
      }
      return;
    }

    if (lf <= 96) {
      const ta = sr.querySelector(".rl-card textarea.rl-textarea");
      const text = "Raise hover contrast & tighten card padding";
      setInputText(ta, text, (lf - 52) / 42);
      const rest = state.mem.pCta || { x: 175, y: 515 };
      emitCursor(rest.x + 26, rest.y - 16, { visible: true, pressed: false, tiltDeg: 0 });
      if (lf === 96) {
        const confirmBtn = sr.querySelector(".rl-card .rl-btn.is-primary");
        state.mem.confirmPt = centerOf(confirmBtn, { x: 540, y: 490 });
        state.mem.preConfirmPt = { x: rest.x + 26, y: rest.y - 16 };
      }
      return;
    }

    if (lf <= 114) {
      const confirmBtn = sr.querySelector(".rl-card .rl-btn.is-primary");
      const targetPt = centerOf(confirmBtn, state.mem.confirmPt || { x: 540, y: 490 });
      moveArc((lf - 96) / 18, state.mem.preConfirmPt || { x: 200, y: 495 }, targetPt, { bend: 0.14 });
      if (lf === 114) {
        once("pin:confirm", () => {
          clickElement(confirmBtn, { point: targetPt });
          state.mem.afterConfirm = targetPt;
        });
      }
      return;
    }

    emitCursor(state.cursor.x, state.cursor.y, { visible: true, pressed: false, tiltDeg: 0 });
  }

  async function runStyle(lf) {
    const doc = getDoc();
    const sr = getShadow();
    const win = getWin();
    if (!doc || !sr || !win) return;

    once("style:init", () => {
      scrollYTo(targetScrollTopFor("#workspace", 76));
      state.mem.startPt = { x: state.cursor.x || 540, y: state.cursor.y || 490 };
      const vBtn = findDockBtnByTitle("Style Workbench");
      state.mem.vBtnPt = centerOf(vBtn, { x: 420, y: 678 });
    });

    const billing = doc.getElementById("billing-card");

    if (lf <= 14) {
      moveArc(lf / 14, state.mem.startPt, state.mem.vBtnPt, { bend: 0.14 });
      if (lf === 14) {
        once("style:clickV", () => {
          const vBtn = findDockBtnByTitle("Style Workbench");
          clickElement(vBtn, { keycap: "V" });
          state.mem.afterV = centerOf(vBtn, state.mem.vBtnPt);
        });
      }
      return;
    }

    if (lf <= 28) {
      const pCard = pointInRect(billing, 0.34, 0.18, { x: 270, y: 240 });
      moveArc((lf - 14) / 14, state.mem.afterV || state.mem.vBtnPt, pCard, { bend: -0.15 });
      if (lf === 28) {
        once("style:clickCard", () => {
          clickElement(billing, { point: pCard });
          state.mem.pCard = pCard;
        });
      }
      return;
    }

    if (lf <= 40) {
      const layoutTab = findShadowBtn((b) => b.classList.contains("rl-tab-btn") && b.textContent.trim() === "Layout");
      const tabPt = centerOf(layoutTab, { x: 1030, y: 185 });
      moveArc((lf - 28) / 12, state.mem.pCard || { x: 270, y: 240 }, tabPt, { bend: 0.12 });
      if (lf === 40) {
        once("style:clickLayout", () => {
          clickElement(layoutTab);
          state.mem.afterTab = tabPt;
        });
      }
      return;
    }

    if (lf <= 52) {
      // Scroll workbench body down gently so the full Box Model diagram is centered in view
      const bodyEl = sr.querySelector(".rl-card.is-workbench .rl-wb-body, .rl-card.is-workbench .rl-pop-body");
      if (bodyEl) bodyEl.scrollTop = 140;
      const padInput = sr.querySelector(".rl-bm-pad-frame .rl-bm-input");
      const padPt = centerOf(padInput, { x: 1055, y: 410 });
      moveArc((lf - 40) / 12, state.mem.afterTab || { x: 1030, y: 185 }, padPt, { bend: 0.1 });
      if (lf === 52) {
        once("style:startScrub", () => {
          state.mem.padInput = padInput;
          state.mem.padStart = padPt;
          if (padInput) {
            emitCursor(padPt.x, padPt.y, { visible: true, pressed: true, tiltDeg: 0 });
            emitRipple(padPt.x, padPt.y);
            dispatchPointer(padInput, "pointerdown", padPt.x, padPt.y, { buttons: 1 });
          }
        });
      }
      return;
    }

    if (lf <= 84) {
      const t = EASING.easeInOutCubic((lf - 52) / 32);
      const base = state.mem.padStart || { x: 1055, y: 410 };
      const curX = base.x + t * 48;
      const curY = base.y;
      emitCursor(curX, curY, { visible: true, pressed: true, tiltDeg: 5 });
      dispatchPointer(win, "pointermove", curX, curY, { buttons: 1 });
      if (lf === 84) {
        once("style:endScrub", () => {
          dispatchPointer(win, "pointerup", curX, curY, { buttons: 0 });
          state.mem.afterScrub = { x: curX, y: curY };
        });
      }
      return;
    }

    if (lf <= 98) {
      const hoverBtn = findShadowBtn(
        (b) => b.classList.contains("rl-seg-btn") && b.textContent.trim() === ":hover"
      );
      const hPt = centerOf(hoverBtn, { x: 925, y: 106 });
      moveArc((lf - 84) / 14, state.mem.afterScrub || { x: 1100, y: 410 }, hPt, { bend: -0.14 });
      if (lf === 98) {
        once("style:clickHover", () => {
          clickElement(hoverBtn);
          state.mem.afterHover = hPt;
        });
      }
      return;
    }

    if (lf <= 116) {
      const confirmBtn = sr.querySelector(".rl-card.is-workbench .rl-btn.is-primary");
      const cPt = centerOf(confirmBtn, { x: 1185, y: 585 });
      moveArc((lf - 98) / 18, state.mem.afterHover || { x: 925, y: 106 }, cPt, { bend: 0.16 });
      if (lf === 116) {
        once("style:confirm", () => {
          clickElement(confirmBtn);
        });
      }
      return;
    }

    emitCursor(state.cursor.x, state.cursor.y, { visible: true, pressed: false, tiltDeg: 0 });
  }

  async function runRulerGroup(lf) {
    const doc = getDoc();
    const sr = getShadow();
    const win = getWin();
    if (!doc || !sr || !win) return;

    once("rg:init", () => {
      state.mem.startScrollY = win.scrollY;
      // Frame both Release Checklist rows AND the Box-Model Metric Tiles on screen together!
      state.mem.targetScrollY = targetScrollTopFor("#box-model", 350);
      state.mem.startPt = { x: state.cursor.x || 1185, y: state.cursor.y || 585 };
    });

    if (lf <= 16) {
      const t = EASING.easeInOutCubic(lf / 16);
      scrollYTo(state.mem.startScrollY + (state.mem.targetScrollY - state.mem.startScrollY) * t);
      const rBtn = findDockBtnByTitle("Ruler");
      const rPt = centerOf(rBtn, { x: 750, y: 678 });
      moveArc(lf / 16, state.mem.startPt, rPt, { bend: -0.1 });
      if (lf === 16) {
        once("rg:clickRuler", () => {
          clickElement(rBtn, { keycap: "R" });
          state.mem.afterRuler = rPt;
        });
      }
      return;
    }

    const tile1 = doc.getElementById("metric-tile-1");
    const tile2 = doc.getElementById("metric-tile-2");

    if (lf <= 36) {
      const p1 = centerOf(tile1, { x: 255, y: 470 });
      moveArc((lf - 16) / 20, state.mem.afterRuler || { x: 750, y: 678 }, p1, { bend: 0.16 });
      if (lf === 36) {
        state.mem.p1 = p1;
        once("rg:altDown", () => {
          dispatchKey("keydown", "Alt", { altKey: true });
          emitKeycap("Alt");
        });
      }
      return;
    }

    if (lf <= 58) {
      const p2 = centerOf(tile2, { x: 640, y: 470 });
      moveArc((lf - 36) / 22, state.mem.p1 || { x: 255, y: 470 }, p2, { bend: -0.1, altKey: true });
      if (lf === 58) {
        state.mem.p2 = p2;
        once("rg:altUp", () => {
          dispatchKey("keyup", "Alt", { altKey: false });
        });
      }
      return;
    }

    if (lf <= 70) {
      const gBtn = findDockBtnByTitle("Multi-element");
      const gPt = centerOf(gBtn, { x: 715, y: 678 });
      moveArc((lf - 58) / 12, state.mem.p2 || { x: 640, y: 470 }, gPt, { bend: 0.14 });
      if (lf === 70) {
        once("rg:clickGroup", () => {
          const ov = getOverlay();
          if (ov?.store?.getState?.()?.rulerOn) ov.actions?.toggleRuler?.();
          clickElement(gBtn, { keycap: "G" });
          state.mem.afterGroup = gPt;
        });
      }
      return;
    }

    const check1 = doc.getElementById("check-item-1") || tile1;
    const check2 = doc.getElementById("check-item-2") || tile2;

    if (lf <= 82) {
      const pC1 = centerOf(check1, { x: 910, y: 155 });
      moveArc((lf - 70) / 12, state.mem.afterGroup || { x: 715, y: 678 }, pC1, { bend: -0.14 });
      if (lf === 82) {
        once("rg:pick1", () => {
          clickElement(check1, { point: pC1 });
          state.mem.pC1 = pC1;
        });
      }
      return;
    }

    if (lf <= 94) {
      const pC2 = centerOf(check2, { x: 910, y: 210 });
      moveArc((lf - 82) / 12, state.mem.pC1 || { x: 910, y: 155 }, pC2, { bend: 0.16 });
      if (lf === 94) {
        once("rg:pick2", () => {
          clickElement(check2, { point: pC2 });
          state.mem.pC2 = pC2;
        });
      }
      return;
    }

    if (lf <= 106) {
      const confirmGroupBtn = sr.querySelector(".rl-ribbon-action.is-primary");
      const cgPt = centerOf(confirmGroupBtn, { x: 730, y: 626 });
      moveArc((lf - 94) / 12, state.mem.pC2 || { x: 910, y: 210 }, cgPt, { bend: -0.12 });
      if (lf === 106) {
        once("rg:confirmGroup", () => {
          clickElement(confirmGroupBtn);
        });
      }
      return;
    }

    emitCursor(state.cursor.x, state.cursor.y, { visible: true, pressed: false, tiltDeg: 0 });
  }

  async function runRepro(lf) {
    const doc = getDoc();
    const sr = getShadow();
    const win = getWin();
    const ov = getOverlay();
    if (!doc || !sr || !win) return;

    once("repro:init", () => {
      state.mem.startScrollY = win.scrollY;
      state.mem.targetScrollY = targetScrollTopFor("#repro-lab", 84);
      state.mem.startPt = { x: state.cursor.x || 730, y: state.cursor.y || 626 };
      // Give ample 8s recording window so slow headless frame capture never auto-stops early
      ov?.actions?.setReproDuration?.(8000);
    });

    if (lf <= 14) {
      const t = EASING.easeInOutCubic(lf / 14);
      scrollYTo(state.mem.startScrollY + (state.mem.targetScrollY - state.mem.startScrollY) * t);
      const recBtn = sr.querySelector(".rl-dock .rl-rec-btn");
      const recPt = centerOf(recBtn, { x: 640, y: 678 });
      moveArc(lf / 14, state.mem.startPt, recPt, { bend: 0.14 });
      if (lf === 14) {
        once("repro:startRec", () => {
          clickElement(recBtn, { keycap: "B" });
          state.mem.afterRec = recPt;
        });
      }
      return;
    }

    const raceBtn = doc.getElementById("repro-race-burst-btn");
    const checkoutBtn = doc.getElementById("repro-checkout-btn");

    if (lf <= 30) {
      const rPt = centerOf(raceBtn, { x: 340, y: 345 });
      moveArc((lf - 14) / 16, state.mem.afterRec || { x: 640, y: 678 }, rPt, { bend: -0.16 });
      if (lf === 30) {
        const triggered = once("repro:clickRace", () => {
          clickElement(raceBtn, { point: rPt });
          state.mem.afterRace = rPt;
        });
        if (triggered && captureMode) {
          await sleep(280);
        }
      }
      return;
    }

    if (lf <= 48) {
      const chPt = centerOf(checkoutBtn, { x: 165, y: 345 });
      moveArc((lf - 30) / 18, state.mem.afterRace || { x: 340, y: 345 }, chPt, { bend: 0.18 });
      if (lf === 48) {
        const triggered = once("repro:clickCheckout", () => {
          clickElement(checkoutBtn, { point: chPt });
          state.mem.afterCheckout = chPt;
        });
        if (triggered && captureMode) {
          await sleep(220);
        }
      }
      return;
    }

    if (lf <= 66) {
      const stopBtn = sr.querySelector(".rl-repro-hud .rl-ribbon-action.is-primary");
      const sPt = centerOf(stopBtn, { x: 755, y: 618 });
      moveArc((lf - 48) / 18, state.mem.afterCheckout || { x: 165, y: 345 }, sPt, { bend: -0.14 });
      if (lf === 66) {
        once("repro:stopRec", () => {
          if (stopBtn) clickElement(stopBtn);
          else if (ov?.store?.getState?.()?.reproRecording) ov.actions?.stopReproRecording?.();
          state.mem.afterStop = sPt;
        });
      }
      return;
    }

    if (lf <= 84) {
      const chPt = centerOf(checkoutBtn, { x: 165, y: 345 });
      moveArc((lf - 66) / 18, state.mem.afterStop || { x: 755, y: 618 }, chPt, { bend: 0.15 });
      if (lf === 84) {
        once("repro:attachTarget", () => {
          clickElement(checkoutBtn, { point: chPt });
          state.mem.attachPt = chPt;
        });
      }
      return;
    }

    if (lf <= 114) {
      const ta = sr.querySelector(".rl-card textarea.rl-textarea");
      setInputText(ta, "Double-submit race triggers 422 + 503", (lf - 86) / 26);
      emitCursor((state.mem.attachPt?.x || 165) + 34, (state.mem.attachPt?.y || 345) - 18, {
        visible: true,
        pressed: false,
        tiltDeg: 0,
      });
      if (lf === 114) {
        state.mem.preReproConfirm = { x: state.cursor.x, y: state.cursor.y };
      }
      return;
    }

    if (lf <= 126) {
      const confirmBtn = sr.querySelector(".rl-card .rl-btn.is-primary");
      const cPt = centerOf(confirmBtn, { x: 560, y: 520 });
      moveArc((lf - 114) / 12, state.mem.preReproConfirm || { x: 200, y: 330 }, cPt, { bend: 0.12 });
      if (lf === 126) {
        once("repro:confirm", () => {
          clickElement(confirmBtn);
        });
      }
      return;
    }

    emitCursor(state.cursor.x, state.cursor.y, { visible: true, pressed: false, tiltDeg: 0 });
  }

  async function runAudit(lf) {
    const doc = getDoc();
    const sr = getShadow();
    const win = getWin();
    if (!doc || !sr || !win) return;

    once("audit:init", () => {
      state.mem.startScrollY = win.scrollY;
      state.mem.targetScrollY = targetScrollTopFor("#a11y-lab", 84);
      state.mem.startPt = { x: state.cursor.x || 560, y: state.cursor.y || 520 };
    });

    if (lf <= 18) {
      const t = EASING.easeInOutCubic(lf / 18);
      scrollYTo(state.mem.startScrollY + (state.mem.targetScrollY - state.mem.startScrollY) * t);
      const aBtn = findDockBtnByTitle("Audit");
      const aPt = centerOf(aBtn, { x: 785, y: 678 });
      moveArc(lf / 18, state.mem.startPt, aPt, { bend: -0.14 });
      if (lf === 18) {
        const triggered = once("audit:clickA", () => {
          clickElement(aBtn, { keycap: "A" });
          state.mem.afterA = aPt;
        });
        if (triggered && captureMode) {
          for (let i = 0; i < 12; i += 1) {
            if (sr.querySelector(".rl-drawer button")) break;
            await sleep(45);
          }
        }
      }
      return;
    }

    // Filter directly to Contrast tab so Low-Contrast Caption (#qa-contrast-target) is right at the top!
    if (lf <= 36) {
      const contrastTab = findShadowBtn(
        (b) => b.closest(".rl-drawer") && (b.textContent || "").trim().toLowerCase().startsWith("contrast")
      );
      const tabPt = centerOf(contrastTab, { x: 960, y: 100 });
      moveArc((lf - 18) / 18, state.mem.afterA || { x: 785, y: 678 }, tabPt, { bend: 0.14 });
      if (lf === 36) {
        once("audit:filterContrast", () => {
          if (contrastTab) clickElement(contrastTab);
          state.mem.afterFilter = tabPt;
        });
      }
      return;
    }

    function findContrastFixTarget() {
      const items = sr.querySelectorAll(".rl-drawer .rl-list-item");
      for (const item of items) {
        const selText = (item.querySelector(".rl-list-selector")?.textContent || item.textContent || "").toLowerCase();
        if (selText.includes("qa-contrast-target")) {
          const btn = item.querySelector(".rl-btn.is-primary");
          if (btn) return { item, btn };
        }
      }
      // Fallback: pick the last low-contrast .rl-list-item in the Contrast tab if selector text differs
      for (let i = items.length - 1; i >= 0; i -= 1) {
        const btn = items[i].querySelector(".rl-btn.is-primary");
        if (btn) return { item: items[i], btn };
      }
      return { item: null, btn: null };
    }

    if (lf <= 58) {
      const qaTarget = doc.getElementById("qa-contrast-target");
      const qPt = centerOf(qaTarget, { x: 260, y: 235 });
      moveArc((lf - 36) / 22, state.mem.afterFilter || { x: 960, y: 100 }, qPt, { bend: -0.14 });
      if (lf === 58) state.mem.afterInspect = qPt;
      return;
    }

    if (lf <= 78) {
      const { item: qaCard, btn: fixBtn } = findContrastFixTarget();
      if (qaCard && typeof qaCard.scrollIntoView === "function") {
        qaCard.scrollIntoView({ block: "nearest" });
      }
      const fPt = centerOf(fixBtn, { x: 1210, y: 485 });
      moveArc((lf - 58) / 20, state.mem.afterInspect || { x: 260, y: 235 }, fPt, { bend: 0.12 });
      if (lf === 78) {
        const didFix = once("audit:clickFix", () => {
          if (fixBtn) {
            clickElement(fixBtn, { point: fPt });
          }
          state.mem.afterFix = fPt;
        });
        if (didFix && captureMode) {
          await sleep(220);
        }
      }
      return;
    }

    if (lf <= 104) {
      // Keep #a11y-lab cleanly framed so the newly repaired #qa-contrast-target + live pin badge remain in focus
      const qaTarget = doc.getElementById("qa-contrast-target");
      const qPt = pointInRect(qaTarget, 0.72, 0.5, { x: 340, y: 235 });
      moveArc((lf - 78) / 26, state.mem.afterFix || { x: 1210, y: 485 }, qPt, { bend: -0.12 });
      return;
    }

    emitCursor(state.cursor.x, state.cursor.y, { visible: true, pressed: false, tiltDeg: 0 });
  }

  async function runDraw(lf) {
    const doc = getDoc();
    const sr = getShadow();
    const win = getWin();
    if (!doc || !sr || !win) return;

    once("draw:init", () => {
      state.mem.startScrollY = win.scrollY;
      state.mem.targetScrollY = targetScrollTopFor("#workspace", 76);
      state.mem.startPt = { x: state.cursor.x || 340, y: state.cursor.y || 235 };
    });

    if (lf <= 16) {
      const t = EASING.easeInOutCubic(lf / 16);
      scrollYTo(state.mem.startScrollY + (state.mem.targetScrollY - state.mem.startScrollY) * t);
      const dBtn = findDockBtnByTitle("Draw Studio");
      const dPt = centerOf(dBtn, { x: 510, y: 678 });
      moveArc(lf / 16, state.mem.startPt, dPt, { bend: 0.15 });
      if (lf === 16) {
        once("draw:clickD", () => {
          clickElement(dBtn, { keycap: "D" });
          state.mem.afterD = dPt;
        });
      }
      return;
    }

    const canvas = sr.querySelector("canvas.rl-draw-canvas");
    const ctaBtn = doc.getElementById("hero-cta-btn");
    const apiToken = doc.getElementById("demo-api-token");

    if (lf <= 28) {
      const stepArrowBtn = sr.querySelector('[data-draw-tool="stepArrow"]');
      const sPt = centerOf(stepArrowBtn, { x: 405, y: 34 });
      moveArc((lf - 16) / 12, state.mem.afterD || { x: 510, y: 678 }, sPt, { bend: -0.18 });
      if (lf === 28) {
        once("draw:pickArrow", () => {
          clickElement(stepArrowBtn);
          state.mem.afterArrowTool = sPt;
        });
      }
      return;
    }

    const ctaPt = centerOf(ctaBtn, { x: 165, y: 580 });
    const arrowStart = { x: ctaPt.x + 225, y: ctaPt.y - 105 };
    const arrowEnd = { x: ctaPt.x + 86, y: ctaPt.y - 8 };

    if (lf <= 38) {
      moveArc((lf - 28) / 10, state.mem.afterArrowTool || { x: 405, y: 34 }, arrowStart, { bend: 0.14, hover: false });
      if (lf === 38) {
        once("draw:arrowDown", () => {
          emitCursor(arrowStart.x, arrowStart.y, { visible: true, pressed: true, tiltDeg: 0 });
          emitRipple(arrowStart.x, arrowStart.y);
          dispatchPointer(canvas, "pointerdown", arrowStart.x, arrowStart.y, { buttons: 1 });
        });
      }
      return;
    }

    if (lf <= 56) {
      const sample = moveArc((lf - 38) / 18, arrowStart, arrowEnd, { bend: 0, pressed: true, hover: false });
      dispatchPointer(win, "pointermove", sample.x, sample.y, { buttons: 1 });
      if (lf === 56) {
        once("draw:arrowUp", () => {
          dispatchPointer(win, "pointerup", arrowEnd.x, arrowEnd.y, { buttons: 0 });
          state.mem.afterArrow = arrowEnd;
        });
      }
      return;
    }

    const midPt = { x: (arrowStart.x + arrowEnd.x) * 0.5, y: (arrowStart.y + arrowEnd.y) * 0.5 };
    const bentPt = { x: midPt.x - 42, y: midPt.y - 52 };

    if (lf <= 66) {
      moveArc((lf - 56) / 10, state.mem.afterArrow || arrowEnd, midPt, { bend: -0.1, hover: false });
      if (lf === 66) {
        once("draw:bendDown", () => {
          const selBtn = findShadowBtn((b) => (b.getAttribute("title") || "").toLowerCase().includes("select"));
          if (selBtn) selBtn.click();
          emitCursor(midPt.x, midPt.y, { visible: true, pressed: true, tiltDeg: 0 });
          dispatchPointer(canvas, "pointerdown", midPt.x, midPt.y, { buttons: 1 });
        });
      }
      return;
    }

    if (lf <= 80) {
      const sample = moveArc((lf - 66) / 14, midPt, bentPt, { bend: 0.08, pressed: true, hover: false });
      dispatchPointer(win, "pointermove", sample.x, sample.y, { buttons: 1 });
      if (lf === 80) {
        once("draw:bendUp", () => {
          dispatchPointer(win, "pointerup", bentPt.x, bentPt.y, { buttons: 0 });
          state.mem.afterBend = bentPt;
        });
      }
      return;
    }

    if (lf <= 90) {
      const redactBtn = sr.querySelector('[data-draw-tool="redact"]');
      const rPt = centerOf(redactBtn, { x: 455, y: 34 });
      moveArc((lf - 80) / 10, state.mem.afterBend || bentPt, rPt, { bend: 0.14, hover: false });
      if (lf === 90) {
        once("draw:pickRedact", () => {
          clickElement(redactBtn);
          state.mem.afterRedactTool = rPt;
        });
      }
      return;
    }

    const tokR = apiToken?.getBoundingClientRect?.() || { left: 150, top: 515, width: 156, height: 24 };
    const redStart = { x: tokR.left - 8, y: tokR.top - 5 };
    const redEnd = { x: tokR.left + tokR.width + 8, y: tokR.top + tokR.height + 5 };

    if (lf <= 98) {
      moveArc((lf - 90) / 8, state.mem.afterRedactTool || { x: 455, y: 34 }, redStart, { bend: -0.14, hover: false });
      if (lf === 98) {
        once("draw:redactDown", () => {
          emitCursor(redStart.x, redStart.y, { visible: true, pressed: true, tiltDeg: 0 });
          emitRipple(redStart.x, redStart.y);
          dispatchPointer(canvas, "pointerdown", redStart.x, redStart.y, { buttons: 1 });
        });
      }
      return;
    }

    if (lf <= 114) {
      const sample = moveArc((lf - 98) / 16, redStart, redEnd, { bend: 0, pressed: true, hover: false });
      dispatchPointer(win, "pointermove", sample.x, sample.y, { buttons: 1 });
      if (lf === 114) {
        once("draw:redactUp", () => {
          dispatchPointer(win, "pointerup", redEnd.x, redEnd.y, { buttons: 0 });
          state.mem.afterRedact = redEnd;
        });
      }
      return;
    }

    if (lf <= 128) {
      const sendBtn = sr.querySelector(".rl-draw-bar .rl-btn.is-primary");
      const sPt = centerOf(sendBtn, { x: 910, y: 34 });
      moveArc((lf - 114) / 14, state.mem.afterRedact || redEnd, sPt, { bend: 0.14, hover: false });
      if (lf === 128) {
        once("draw:send", () => {
          clickElement(sendBtn);
        });
      }
      return;
    }

    emitCursor(state.cursor.x, state.cursor.y, { visible: true, pressed: false, tiltDeg: 0 });
  }

  async function runSpecSim(lf) {
    const doc = getDoc();
    const sr = getShadow();
    const win = getWin();
    if (!doc || !sr || !win) return;

    once("spec:init", () => {
      scrollYTo(targetScrollTopFor("#workspace", 76));
      state.mem.startPt = { x: state.cursor.x || 910, y: state.cursor.y || 34 };
    });

    const launchBtn = doc.getElementById("launch-reference-spec");

    if (lf <= 16) {
      const lPt = centerOf(launchBtn, { x: 890, y: 128 });
      moveArc(lf / 16, state.mem.startPt, lPt, { bend: 0.14 });
      if (lf === 16) {
        const triggered = once("spec:launch", () => {
          clickElement(launchBtn, { keycap: "O" });
          state.mem.afterLaunch = lPt;
        });
        if (triggered && captureMode) {
          for (let i = 0; i < 12; i += 1) {
            if (sr.querySelector(".rl-ref-split-btn") && doc.querySelector(".dsh-ref-split-line")) break;
            await sleep(40);
          }
        }
      }
      return;
    }

    if (lf <= 30) {
      const splitBtn = sr.querySelector(".rl-ref-split-btn");
      const sPt = centerOf(splitBtn, { x: 1170, y: 375 });
      moveArc((lf - 16) / 14, state.mem.afterLaunch || { x: 890, y: 128 }, sPt, { bend: -0.12 });
      if (lf === 30) {
        once("spec:enableSplit", () => {
          if (splitBtn) clickElement(splitBtn);
          state.mem.afterSplitBtn = sPt;
        });
      }
      return;
    }

    const splitLine = doc.querySelector(".dsh-ref-split-line");
    const chromeBox = doc.getElementById("dsh-redline-reference-chrome")?.getBoundingClientRect?.() || {
      left: 48,
      top: 170,
      width: 640,
      height: 414,
    };

    if (lf <= 40) {
      const kPt = centerOf(splitLine, {
        x: chromeBox.left + chromeBox.width * 0.5,
        y: chromeBox.top + chromeBox.height * 0.5,
      });
      moveArc((lf - 30) / 10, state.mem.afterSplitBtn || { x: 1170, y: 375 }, kPt, { bend: 0.14 });
      if (lf === 40) {
        once("spec:grabSplit", () => {
          state.mem.splitY = kPt.y;
          emitCursor(kPt.x, kPt.y, { visible: true, pressed: true, tiltDeg: 0 });
          emitRipple(kPt.x, kPt.y);
          if (splitLine) dispatchPointer(splitLine, "pointerdown", kPt.x, kPt.y, { buttons: 1 });
        });
      }
      return;
    }

    if (lf <= 78) {
      const y = state.mem.splitY || chromeBox.top + chromeBox.height * 0.5;
      const pct = interpolate(lf, [40, 52, 66, 78], [0.5, 0.88, 0.16, 0.62], EASING.easeInOutCubic);
      const x = chromeBox.left + chromeBox.width * pct;
      const tilt = lf < 52 ? 7 : lf < 66 ? -7 : 5;
      emitCursor(x, y, { visible: true, pressed: true, tiltDeg: tilt });
      dispatchPointer(win, "pointermove", x, y, { buttons: 1 });
      if (lf === 78) {
        once("spec:releaseSplit", () => {
          dispatchPointer(win, "pointerup", x, y, { buttons: 0 });
          state.mem.afterWipe = { x, y };
        });
      }
      return;
    }

    if (lf <= 94) {
      once("spec:closeRef", () => {
        closeReferenceCompletely();
        clearToastsQuietly();
      });
      const simBtn = findDockBtnByTitle("States & WCAG");
      const sPt = centerOf(simBtn, { x: 960, y: 678 });
      moveArc((lf - 78) / 16, state.mem.afterWipe || { x: 420, y: 360 }, sPt, { bend: 0.15 });
      if (lf === 94) {
        once("spec:openSim", () => {
          clickElement(simBtn, { keycap: "S" });
          state.mem.afterSimBtn = sPt;
        });
      }
      return;
    }

    if (lf <= 110) {
      const darkBtn = findShadowBtn(
        (b) => b.classList.contains("rl-env-seg-btn") && b.textContent.trim() === "Dark"
      );
      const dPt = centerOf(darkBtn, { x: 1045, y: 405 });
      moveArc((lf - 94) / 16, state.mem.afterSimBtn || { x: 960, y: 678 }, dPt, { bend: -0.14 });
      if (lf === 110) {
        once("spec:clickDark", () => {
          clickElement(darkBtn);
          state.mem.afterDark = dPt;
        });
      }
      return;
    }

    if (lf <= 126) {
      const z150Btn = findShadowBtn(
        (b) => b.classList.contains("rl-env-seg-btn") && b.textContent.trim() === "150%"
      );
      const zPt = centerOf(z150Btn, { x: 945, y: 472 });
      moveArc((lf - 110) / 16, state.mem.afterDark || { x: 1045, y: 405 }, zPt, { bend: 0.12 });
      if (lf === 126) {
        once("spec:clickZoom", () => {
          clickElement(z150Btn);
        });
      }
      return;
    }

    emitCursor(state.cursor.x, state.cursor.y, { visible: true, pressed: false, tiltDeg: 0 });
  }

  async function runDockHandoff(lf) {
    const doc = getDoc();
    const sr = getShadow();
    const win = getWin();
    if (!doc || !sr || !win) return;

    once("dh:init", () => {
      scrollYTo(0);
      state.mem.startPt = { x: state.cursor.x || 945, y: state.cursor.y || 472 };
    });

    if (lf <= 16) {
      const grip = sr.querySelector(".rl-dock .rl-grip");
      const gPt = centerOf(grip, { x: 205, y: 678 });
      moveArc(lf / 16, state.mem.startPt, gPt, { bend: 0.14 });
      if (lf === 16) {
        once("dh:grabDock", () => {
          state.mem.gripStart = gPt;
          emitCursor(gPt.x, gPt.y, { visible: true, pressed: true, tiltDeg: 0 });
          emitRipple(gPt.x, gPt.y);
          if (grip) dispatchPointer(grip, "pointerdown", gPt.x, gPt.y, { buttons: 1 });
        });
      }
      return;
    }

    const topTarget = { x: 640, y: 42 };
    if (lf <= 48) {
      const sample = moveArc((lf - 16) / 32, state.mem.gripStart || { x: 205, y: 678 }, topTarget, {
        bend: -0.18,
        pressed: true,
        hover: false,
      });
      dispatchPointer(win, "pointermove", sample.x, sample.y, { buttons: 1 });
      if (lf === 48) {
        once("dh:dropDock", () => {
          dispatchPointer(win, "pointerup", topTarget.x, topTarget.y, { buttons: 0 });
          state.mem.afterDrop = topTarget;
        });
      }
      return;
    }

    if (lf <= 66) {
      const ledgerBtn = findDockBtnByTitle("Pin Ledger");
      const lPt = centerOf(ledgerBtn, { x: 880, y: 42 });
      moveArc((lf - 48) / 18, state.mem.afterDrop || topTarget, lPt, { bend: 0.12 });
      if (lf === 66) {
        once("dh:openLedger", () => {
          clickElement(ledgerBtn, { keycap: "L" });
          state.mem.afterLedger = lPt;
        });
      }
      return;
    }

    if (lf <= 84) {
      const handoffBtn = doc.getElementById("handoff-toggle");
      const hPt = centerOf(handoffBtn, { x: 1140, y: 30 });
      moveArc((lf - 66) / 18, state.mem.afterLedger || { x: 880, y: 42 }, hPt, { bend: -0.12 });
      if (lf === 84) {
        once("dh:openHandoff", () => {
          const ov = getOverlay();
          if (ov?.store?.getState?.()?.ledgerOpen) ov.actions?.toggleLedger?.();
          clickElement(handoffBtn);
        });
      }
      return;
    }

    emitCursor(state.cursor.x, state.cursor.y, { visible: true, pressed: false, tiltDeg: 0 });
  }

  async function runOutro() {
    emitCursor(state.cursor.x, state.cursor.y, { visible: false, pressed: false, tiltDeg: 0 });
  }

  async function stepFrame(frame) {
    const f = clamp(Math.round(Number(frame) || 0), 0, PROMO_TOTAL_FRAMES - 1);
    const resolved = resolvePromoChapter(f);
    const { chapter, localFrame } = resolved;
    const isSequential = state.lastFrame >= 0 && f === state.lastFrame + 1;

    if (chapter.id !== state.activeChapterId || f < state.lastFrame) {
      beginChapter(chapter.id, { isSequential });
      if (!isSequential && localFrame > 0) {
        for (let simLf = 0; simLf < localFrame; simLf += 1) {
          await executeChapterFrame(chapter.id, simLf);
        }
      }
    }

    await executeChapterFrame(chapter.id, localFrame);
    state.lastFrame = f;

    if (captureMode) {
      await nextFrame(getWin());
    }
    return resolved;
  }

  async function executeChapterFrame(chapterId, lf) {
    switch (chapterId) {
      case "intro":
        return runIntro(lf);
      case "pin":
        return runPin(lf);
      case "style":
        return runStyle(lf);
      case "ruler-group":
        return runRulerGroup(lf);
      case "repro":
        return runRepro(lf);
      case "audit":
        return runAudit(lf);
      case "draw":
        return runDraw(lf);
      case "spec-sim":
        return runSpecSim(lf);
      case "dock-handoff":
        return runDockHandoff(lf);
      case "outro":
        return runOutro(lf);
      default:
        return undefined;
    }
  }

  function resetAll() {
    state.lastFrame = -1;
    state.activeChapterId = null;
    state.fired.clear();
    state.mem = Object.create(null);
    resetOverlayTransient({ resetDock: true, resetSim: true, resetPins: true });
    scrollYTo(0);
    emitCursor(640, 420, { visible: false, pressed: false, tiltDeg: 0 });
  }

  return {
    chapters: PROMO_CHAPTERS,
    totalFrames: PROMO_TOTAL_FRAMES,
    stepFrame,
    resetAll,
  };
}
