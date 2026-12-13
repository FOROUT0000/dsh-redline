// SPDX-License-Identifier: MIT
// High-velocity 24.0s (1440f @ 60fps) real-UI choreographer driving the live dsh-redline
// Shadow DOM overlay inside /?promoMode=1&lang=en with snappy motion-design pacing & zero cropping.

import {
  PROMO_TOTAL_FRAMES,
  EASING,
  clamp,
  interpolate,
  sampleCursorArc,
  resolveBeat,
} from "./timeline.js";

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
  onClickRipple,
}) {
  const state = {
    activeBeatId: null,
    lastFrame: -1,
    cursor: { x: 640, y: 360, visible: false, pressed: false, tiltDeg: 0 },
    fired: new Set(),
    mem: Object.create(null),
  };

  const getWin = () => iframe?.contentWindow || null;
  const getDoc = () => iframe?.contentDocument || null;
  const getShadow = () => getDoc()?.getElementById("dsh-redline-host")?.shadowRoot || null;
  const getOverlay = () => getWin()?.__LR_OVERLAY__ || null;

  function emitCursor(x, y, opts = {}) {
    state.cursor.x = x;
    state.cursor.y = y;
    if (typeof opts.visible === "boolean") state.cursor.visible = opts.visible;
    if (typeof opts.pressed === "boolean") state.cursor.pressed = opts.pressed;
    if (typeof opts.tiltDeg === "number") state.cursor.tiltDeg = opts.tiltDeg;
    if (onCursor) onCursor({ ...state.cursor });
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
    for (const btn of sr.querySelectorAll("button")) {
      if (predicate(btn)) return btn;
    }
    return null;
  }

  function findDockBtnByTitle(substr) {
    const sr = getShadow();
    if (!sr) return null;
    const lower = substr.toLowerCase();
    for (const btn of sr.querySelectorAll(".rl-dock button")) {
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
    const sample = sampleCursorArc(rawT, p0, p1, opts.bend ?? 0.14);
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
    if (drawer) {
      drawer.classList.remove("is-open", "is-sweeping", "is-sent");
    }
  }

  function clearToastsQuietly() {
    const sr = getShadow();
    if (!sr) return;
    for (const toast of sr.querySelectorAll(".rl-toast")) toast.remove();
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
    const win = getWin();
    if (!ov) return;
    try {
      if (win) {
        dispatchPointer(win, "pointerup", state.cursor.x || 640, state.cursor.y || 360, { buttons: 0 });
        dispatchKey("keyup", "Alt", { altKey: false });
      }
      const st = ov.store?.getState?.() || {};
      if (st.reproRecording) ov.actions?.cancelReproRecording?.();
      if (sr) {
        const clearDraw = sr.querySelector(
          '.rl-icon-btn.is-danger[title*="Clear"], .rl-icon-btn.is-danger[aria-label*="Clear"]'
        );
        if (clearDraw) clearDraw.click();
      }
      ov.actions?.exitMode?.();
      if (ov.store?.getState?.()?.rulerOn) ov.actions?.toggleRuler?.();
      if (ov.store?.getState?.()?.ledgerOpen) ov.actions?.toggleLedger?.();
      if (ov.store?.getState?.()?.viewportMenuOpen) ov.actions?.toggleEnvMenu?.();
      if (ov.store?.getState?.()?.moreMenuOpen) ov.store?.setState?.({ moreMenuOpen: false });
      if (resetSim && isSimActiveNow(ov.store?.getState?.())) {
        ov.actions?.resetAllSimulations?.();
      }
      closeReferenceCompletely();
      closeHandoffDrawer();
      if (sr) {
        for (const b of sr.querySelectorAll(".rl-card .rl-btn.is-ghost")) b.click();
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
        if (qa) {
          qa.removeAttribute("style");
          qa.classList.remove("is-promo-fixed");
        }
        const bc = doc.getElementById("billing-card");
        if (bc) bc.removeAttribute("style");
      }
      clearToastsQuietly();
    } catch {
      // resilient promo reset
    }
  }

  function seedHeroHandoffPins() {
    const ov = getOverlay();
    const win = getWin();
    if (!ov?.store?.setState) return;
    const curated = [
      {
        id: "promo-pin-1",
        number: 1,
        kind: "pin",
        selector: "#hero-cta-btn",
        tag: "button",
        label: "Upgrade Workspace",
        comment: "Raise hover contrast & tighten focus outline",
        source: { component: "UpgradeButton", location: "src/components/UpgradeButton.tsx:42" },
        component: { name: "UpgradeButton", file: "src/components/UpgradeButton.tsx", line: 42 },
        relX: 0.5,
        relY: 0.5,
        pageX: 210,
        pageY: 560,
        status: "open",
      },
      {
        id: "promo-pin-2",
        number: 2,
        kind: "style",
        selector: "#billing-card",
        tag: "article",
        label: "PlanCard",
        comment: "Adjust card top spacing + verify 46px grid rhythm",
        source: { component: "PlanCard", location: "src/components/PlanCard.tsx:24" },
        component: { name: "PlanCard", file: "src/components/PlanCard.tsx", line: 24 },
        changes: [{ prop: "padding-top", before: "24px", after: "40px" }],
        relX: 0.88,
        relY: 0.14,
        pageX: 520,
        pageY: 360,
        status: "open",
      },
      {
        id: "promo-pin-3",
        number: 3,
        kind: "repro+a11y",
        selector: "#repro-checkout-btn, #qa-contrast-target",
        tag: "button",
        label: "Checkout Trace + A11y Fix",
        comment: "HTTP 422 trace · Contrast 1.9:1 → 4.54:1 AA ✓",
        source: { component: "CheckoutForm", location: "src/components/CheckoutForm.tsx:88" },
        repro: {
          durationMs: 2400,
          errors: [{ message: "Checkout failed (422 COUPON_INVALID)" }],
          network: [{ status: 422, url: "/api/demo/checkout" }],
        },
        changes: [{ prop: "color", before: "#b8bcc4 (1.9:1)", after: "#71767f (4.54:1 AA)" }],
        relX: 0.5,
        relY: 0.5,
        pageX: 220,
        pageY: 980,
        status: "open",
      },
    ];
    ov.store.setState({ annotations: curated });
    win?.__LR_BRIDGE__?.send?.("annotations.submit", { annotations: curated });
  }

  function beginBeat(beatId) {
    state.activeBeatId = beatId;
    state.fired.clear();
    state.mem = Object.create(null);

    const isAct1 = beatId.startsWith("act1-");
    resetOverlayTransient({
      resetDock: beatId !== "beat-05-handoff" && beatId !== "act4-outro",
      resetSim: true,
      resetPins: isAct1 || beatId === "beat-01-source",
    });

    if (isAct1) {
      scrollYTo(targetScrollTopFor("#workspace", 78));
    }

    if (beatId === "beat-05-handoff") {
      seedHeroHandoffPins();
    }
  }

  // --- Act 1 (0..167): Stage prep behind snappy kinetic typography ---
  async function runAct1(beatId, lf) {
    once(`act1:${beatId}`, () => {
      scrollYTo(targetScrollTopFor("#workspace", 78));
      emitCursor(640, 420, { visible: false, pressed: false, tiltDeg: 0 });
    });
    if (beatId === "act1-reveal" && lf >= 4) {
      const t = interpolate(lf, [4, 11], [0, 1], EASING.studioOut);
      moveArc(t, { x: 820, y: 520 }, { x: 640, y: 590 }, { bend: 0.1, hover: false });
    }
  }

  // --- Beat 01 (168..359, lf 0..191 = 3.2s): SOURCE MAP ---
  // Full-frame 1.00x-1.06x: Snappy click Comment (C) -> drop Pin #1 on Upgrade Workspace ->
  // <UpgradeButton> src/components/UpgradeButton.tsx:42 + live note typing -> Send Pin!
  async function runBeat01Source(lf) {
    const doc = getDoc();
    const sr = getShadow();
    if (!doc || !sr) return;

    once("b1:init", () => {
      scrollYTo(targetScrollTopFor("#workspace", 78));
      state.mem.startPt = { x: state.cursor.x || 640, y: state.cursor.y || 590 };
      const cBtn = findDockBtnByTitle("Comment");
      state.mem.cBtnPt = centerOf(cBtn, { x: 328, y: 678 });
    });

    const ctaBtn = doc.getElementById("hero-cta-btn");

    // 0..14: Snap to dock Comment (C) & click
    if (lf <= 14) {
      moveArc(lf / 14, state.mem.startPt, state.mem.cBtnPt, { bend: -0.14 });
      if (lf === 14) {
        once("b1:clickC", () => {
          const cBtn = findDockBtnByTitle("Comment");
          clickElement(cBtn);
          state.mem.afterC = centerOf(cBtn, state.mem.cBtnPt);
        });
      }
      return;
    }

    // 15..34: Flick cleanly to Upgrade Workspace (#hero-cta-btn) & drop Pin #1 at lf 34 (frame 202)
    if (lf <= 34) {
      const pCta = centerOf(ctaBtn, { x: 175, y: 515 });
      moveArc((lf - 14) / 20, state.mem.afterC || state.mem.cBtnPt, pCta, { bend: -0.15 });
      if (lf === 34) {
        once("b1:clickCta", () => {
          clickElement(ctaBtn, { point: pCta });
          state.mem.pCta = pCta;
        });
      }
      return;
    }

    // 35..134: Fast kinetic typing while full UpgradeButton.tsx:42 + card remain 100% uncropped!
    if (lf <= 134) {
      const ta = sr.querySelector(".rl-card textarea.rl-textarea");
      const text = "Raise hover contrast on UpgradeButton CTA";
      setInputText(ta, text, (lf - 42) / 68);
      const rest = state.mem.pCta || { x: 175, y: 515 };
      emitCursor(rest.x + 88, rest.y + 18, { visible: true, pressed: false, tiltDeg: 0 });
      if (lf === 134) {
        const confirmBtn = sr.querySelector(".rl-card .rl-btn.is-primary");
        state.mem.confirmPt = centerOf(confirmBtn, { x: 540, y: 490 });
        state.mem.preConfirmPt = { x: rest.x + 88, y: rest.y + 18 };
      }
      return;
    }

    // 135..152: Snap to Send Pin and click at lf 152 (frame 320)
    if (lf <= 152) {
      const confirmBtn = sr.querySelector(".rl-card .rl-btn.is-primary");
      const targetPt = centerOf(confirmBtn, state.mem.confirmPt || { x: 540, y: 490 });
      moveArc((lf - 134) / 18, state.mem.preConfirmPt || { x: 263, y: 533 }, targetPt, { bend: 0.12 });
      if (lf === 152) {
        once("b1:confirm", () => {
          clickElement(confirmBtn, { point: targetPt });
          state.mem.afterConfirm = targetPt;
        });
      }
      return;
    }

    emitCursor(state.cursor.x, state.cursor.y, { visible: true, pressed: false, tiltDeg: 0 });
  }

  // --- Beat 02 (360..575, lf 0..215 = 3.6s): LIVE CSS & RULER ---
  // Part A (lf 0..108): Full-frame PlanCard + Style Workbench, rapid scrub padding-top: 24px -> 40px!
  // Part B (lf 109..215): Full-frame 1.12x Optical Ruler measuring exact 46px gap between full metric tiles!
  async function runBeat02CssRuler(lf) {
    const doc = getDoc();
    const sr = getShadow();
    const win = getWin();
    if (!doc || !sr || !win) return;

    once("b2:init", () => {
      scrollYTo(targetScrollTopFor("#workspace", 78));
      state.mem.startPt = { x: state.cursor.x || 540, y: state.cursor.y || 490 };
      const vBtn = findDockBtnByTitle("Style Workbench");
      state.mem.vBtnPt = centerOf(vBtn, { x: 420, y: 678 });
    });

    const billing = doc.getElementById("billing-card");

    // 0..14: Click Style Workbench (V)
    if (lf <= 14) {
      moveArc(lf / 14, state.mem.startPt, state.mem.vBtnPt, { bend: 0.12 });
      if (lf === 14) {
        once("b2:clickV", () => {
          const vBtn = findDockBtnByTitle("Style Workbench");
          clickElement(vBtn);
          state.mem.afterV = centerOf(vBtn, state.mem.vBtnPt);
        });
      }
      return;
    }

    // 15..30: Click PlanCard (#billing-card) padding corner -> open Style Workbench directly on #billing-card
    if (lf <= 30) {
      const pCard = pointInRect(billing, 0.04, 0.05, { x: 88, y: 204 });
      moveArc((lf - 14) / 16, state.mem.afterV || state.mem.vBtnPt, pCard, { bend: -0.14 });
      if (lf === 30) {
        once("b2:clickCard", () => {
          emitCursor(pCard.x, pCard.y, { visible: true, pressed: true, tiltDeg: 0 });
          emitRipple(pCard.x, pCard.y);
          const ov = getOverlay();
          if (ov?.actions?.openStyleWorkbench && billing) {
            ov.actions.openStyleWorkbench(billing);
          } else {
            clickElement(billing, { point: pCard });
          }
          state.mem.pCard = pCard;
        });
      }
      return;
    }

    // 31..44: Click Layout tab, scroll workbench to Box Model & grab padding-top (24px)
    if (lf <= 44) {
      once("b2:clickLayout", () => {
        const layoutTab = findShadowBtn(
          (b) => b.classList.contains("rl-tab-btn") && b.textContent.trim() === "Layout"
        );
        if (layoutTab) layoutTab.click();
        const bodyEl = sr.querySelector(".rl-card.is-workbench .rl-wb-body, .rl-card.is-workbench .rl-pop-body");
        if (bodyEl) bodyEl.scrollTop = 140;
      });
      const padInput = sr.querySelector(".rl-bm-pad-frame .rl-bm-input");
      const padPt = centerOf(padInput, { x: 1055, y: 410 });
      moveArc((lf - 30) / 14, state.mem.pCard || { x: 88, y: 204 }, padPt, { bend: 0.1 });
      if (lf === 44) {
        once("b2:startScrub", () => {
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

    // 45..94: Crisp ratcheting live scrub padding-top: 24px -> 40px (both full PlanCard & full Workbench visible!)
    if (lf <= 94) {
      const t = EASING.studioInOut((lf - 44) / 50);
      const base = state.mem.padStart || { x: 1055, y: 410 };
      const curX = base.x + t * 32;
      const curY = base.y;
      emitCursor(curX, curY, { visible: true, pressed: true, tiltDeg: 4 });
      dispatchPointer(win, "pointermove", curX, curY, { buttons: 1 });
      if (lf === 94) {
        once("b2:endScrub", () => {
          dispatchPointer(win, "pointerup", curX, curY, { buttons: 0 });
          const padInput = state.mem.padInput || sr.querySelector(".rl-bm-pad-frame .rl-bm-input");
          if (padInput && padInput.value !== "40") {
            padInput.value = "40";
            padInput.dispatchEvent(new win.Event("input", { bubbles: true, composed: true }));
            padInput.dispatchEvent(new win.Event("change", { bubbles: true, composed: true }));
          }
          state.mem.afterScrub = { x: curX, y: curY };
        });
      }
      return;
    }

    // 95..108: Click Confirm & Pin
    if (lf <= 108) {
      const confirmBtn = sr.querySelector(".rl-card.is-workbench .rl-btn.is-primary");
      const cPt = centerOf(confirmBtn, { x: 1185, y: 585 });
      moveArc((lf - 94) / 14, state.mem.afterScrub || { x: 1087, y: 410 }, cPt, { bend: 0.1 });
      if (lf === 108) {
        once("b2:confirmStyle", () => {
          clickElement(confirmBtn);
          clearToastsQuietly();
          state.mem.afterConfirmStyle = cPt;
          state.mem.scrollBeforeRuler = win.scrollY;
          state.mem.scrollTargetRuler = targetScrollTopFor("#box-model", 180);
        });
      }
      return;
    }

    // 109..126: Whip-scroll to Box Model Rhythm Strip (#metrics-strip 46px gap) & activate Optical Ruler (R)
    if (lf <= 126) {
      const t = EASING.studioInOut((lf - 108) / 18);
      const y0 = state.mem.scrollBeforeRuler ?? win.scrollY;
      const y1 = state.mem.scrollTargetRuler ?? targetScrollTopFor("#box-model", 180);
      scrollYTo(y0 + (y1 - y0) * t);
      const rBtn = findDockBtnByTitle("Ruler");
      const rPt = centerOf(rBtn, { x: 750, y: 678 });
      moveArc((lf - 108) / 18, state.mem.afterConfirmStyle || { x: 1185, y: 585 }, rPt, { bend: -0.1 });
      if (lf === 126) {
        once("b2:clickRuler", () => {
          clickElement(rBtn);
          state.mem.afterRuler = rPt;
        });
      }
      return;
    }

    const tile1 = doc.getElementById("metric-tile-1");
    const tile2 = doc.getElementById("metric-tile-2");

    // 127..144: Lock div#metric-tile-1 as Alt-measure reference & press Alt!
    if (lf <= 144) {
      const p1 = pointInRect(tile1, 0.96, 0.14, { x: 405, y: 310 });
      moveArc((lf - 126) / 18, state.mem.afterRuler || { x: 750, y: 678 }, p1, { bend: 0.14, target: tile1 });
      if (lf === 144) {
        state.mem.pTile1 = p1;
        once("b2:altDown", () => {
          const ov = getOverlay();
          ov?.store?.setState?.({ mode: "comment" });
          clickElement(tile1, { point: p1 });
          const cancelBtn = sr.querySelector(".rl-card .rl-btn.is-ghost");
          if (cancelBtn) cancelBtn.click();
          ov?.store?.setState?.({ mode: "idle", rulerOn: true });
          clearToastsQuietly();
          hoverPoint(p1.x, p1.y, { target: tile1 });
          dispatchKey("keydown", "Alt", { altKey: true });
        });
      }
      return;
    }

    // 145..162: Glide cleanly to div#metric-tile-2 -> live crimson Optical Ruler displays exact "46px" gap uncropped!
    if (lf <= 162) {
      const p2 = pointInRect(tile2, 0.04, 0.14, { x: 486, y: 310 });
      moveArc((lf - 144) / 18, state.mem.pTile1 || { x: 405, y: 310 }, p2, {
        bend: -0.04,
        altKey: true,
        target: tile2,
      });
      if (lf === 162) state.mem.pTile2 = p2;
      return;
    }

    // 163..215: Hold crisp uncropped 46px Optical Ruler measurement!
    const holdPt = state.mem.pTile2 || pointInRect(tile2, 0.04, 0.14, { x: 486, y: 310 });
    emitCursor(holdPt.x, holdPt.y, { visible: true, pressed: false, tiltDeg: 0 });
    hoverPoint(holdPt.x, holdPt.y, { altKey: true, target: tile2 });

    if (lf === 212) {
      once("b2:altUp", () => {
        dispatchKey("keyup", "Alt", { altKey: false });
      });
    }
  }

  // --- Beat 03 (576..791, lf 0..215 = 3.6s): REPRO & A11Y ---
  // Part A (lf 0..106): Full-frame HTTP 422 live Micro-Repro card + frame strip (zero clipping!).
  // Part B (lf 107..215): Full-frame Low-Contrast Caption (1.9:1) + WCAG Audit drawer -> click Fix & Pin -> 4.54:1 AA ✓!
  async function runBeat03ReproA11y(lf) {
    const doc = getDoc();
    const sr = getShadow();
    const win = getWin();
    const ov = getOverlay();
    if (!doc || !sr || !win) return;

    once("b3:init", () => {
      scrollYTo(targetScrollTopFor("#repro-lab", 120));
      state.mem.startPt = { x: state.cursor.x || 486, y: state.cursor.y || 310 };
      ov?.actions?.setReproDuration?.(8000);
    });

    const checkoutBtn = doc.getElementById("repro-checkout-btn");

    // 0..14: Click Repro (B)
    if (lf <= 14) {
      const recBtn = sr.querySelector(".rl-dock .rl-rec-btn");
      const recPt = centerOf(recBtn, { x: 640, y: 678 });
      moveArc(lf / 14, state.mem.startPt, recPt, { bend: 0.14 });
      if (lf === 14) {
        once("b3:startRec", () => {
          clickElement(recBtn);
          state.mem.afterRec = recPt;
        });
      }
      return;
    }

    // 15..30: Click Apply Coupon & Pay -> triggers real HTTP 422!
    if (lf <= 30) {
      const chPt = centerOf(checkoutBtn, { x: 165, y: 345 });
      moveArc((lf - 14) / 16, state.mem.afterRec || { x: 640, y: 678 }, chPt, { bend: -0.15 });
      if (lf === 30) {
        const triggered = once("b3:clickCheckout", () => {
          clickElement(checkoutBtn, { point: chPt });
          state.mem.afterCheckout = chPt;
        });
        if (triggered && captureMode) {
          await sleep(220);
        }
      }
      return;
    }

    // 31..46: Stop recording
    if (lf <= 46) {
      const stopBtn = sr.querySelector(".rl-repro-hud .rl-ribbon-action.is-primary");
      const sPt = centerOf(stopBtn, { x: 755, y: 618 });
      moveArc((lf - 30) / 16, state.mem.afterCheckout || { x: 165, y: 345 }, sPt, { bend: 0.14 });
      if (lf === 46) {
        const stopped = once("b3:stopRec", () => {
          if (stopBtn) clickElement(stopBtn);
          else if (ov?.store?.getState?.()?.reproRecording) ov.actions?.stopReproRecording?.();
          state.mem.afterStop = sPt;
        });
        if (stopped && captureMode) {
          await sleep(180);
        }
      }
      return;
    }

    // 47..58: Attach trace to #repro-checkout-btn -> opens full uncropped HTTP 422 card + frame strip!
    if (lf <= 58) {
      const chPt = centerOf(checkoutBtn, { x: 165, y: 345 });
      moveArc((lf - 46) / 12, state.mem.afterStop || { x: 755, y: 618 }, chPt, { bend: -0.12 });
      if (lf === 58) {
        once("b3:attachTarget", () => {
          clickElement(checkoutBtn, { point: chPt });
          clearToastsQuietly();
          state.mem.attachPt = chPt;
        });
      }
      return;
    }

    // 59..106: Crisp 0.8s hold on full HTTP 422 trace + frame strip card
    if (lf <= 106) {
      const rest = state.mem.attachPt || { x: 165, y: 345 };
      emitCursor(rest.x + 88, rest.y + 18, { visible: true, pressed: false, tiltDeg: 0 });
      if (lf === 106) {
        once("b3:closeRepro", () => {
          for (const b of sr.querySelectorAll(".rl-card .rl-btn.is-ghost")) b.click();
          ov?.actions?.exitMode?.();
          clearToastsQuietly();
          state.mem.scrollBeforeA11y = win.scrollY;
          state.mem.scrollTargetA11y = targetScrollTopFor("#a11y-lab", 96);
          state.mem.preA11yPt = { x: rest.x + 88, y: rest.y + 18 };
        });
      }
      return;
    }

    // Keep any late-resolving Repro card dismissed during the A11y showcase
    if (lf >= 107) {
      if (ov?.store?.getState?.()?.reproRecording) ov.actions?.cancelReproRecording?.();
      for (const b of sr.querySelectorAll(".rl-card .rl-btn.is-ghost")) b.click();
      clearToastsQuietly();
    }

    // 107..126: Whip-scroll to #a11y-lab & open A11y Audit (A)
    if (lf <= 126) {
      const t = EASING.studioInOut((lf - 106) / 20);
      const y0 = state.mem.scrollBeforeA11y ?? win.scrollY;
      const y1 = state.mem.scrollTargetA11y ?? targetScrollTopFor("#a11y-lab", 96);
      scrollYTo(y0 + (y1 - y0) * t);
      const aBtn = findDockBtnByTitle("Audit");
      const aPt = centerOf(aBtn, { x: 785, y: 678 });
      moveArc((lf - 106) / 20, state.mem.preA11yPt || { x: 250, y: 360 }, aPt, { bend: -0.12 });
      if (lf === 126) {
        const triggered = once("b3:clickAudit", () => {
          clickElement(aBtn);
          state.mem.afterAudit = aPt;
        });
        if (triggered && captureMode) {
          for (let i = 0; i < 12; i += 1) {
            if (sr.querySelector(".rl-drawer button")) break;
            await sleep(35);
          }
        }
      }
      return;
    }

    // Filter immediately to Contrast tab
    once("b3:selectContrastTab", () => {
      const contrastTab = findShadowBtn(
        (b) => b.closest(".rl-drawer") && (b.textContent || "").trim().toLowerCase().startsWith("contrast")
      );
      if (contrastTab) contrastTab.click();
    });

    function findContrastFixTarget() {
      const items = sr.querySelectorAll(".rl-drawer .rl-list-item");
      for (const item of items) {
        const selText = (item.querySelector(".rl-list-selector")?.textContent || item.textContent || "").toLowerCase();
        if (selText.includes("qa-contrast-target")) {
          const btn = item.querySelector(".rl-btn.is-primary");
          if (btn) return { item, btn };
        }
      }
      for (let i = items.length - 1; i >= 0; i -= 1) {
        const btn = items[i].querySelector(".rl-btn.is-primary");
        if (btn) return { item: items[i], btn };
      }
      return { item: null, btn: null };
    }

    // 127..150: Flick to Fix & Pin button for #qa-contrast-target (1.9:1) & click at lf 150 (frame 726)
    if (lf <= 150) {
      const { item: qaCard, btn: fixBtn } = findContrastFixTarget();
      if (qaCard && typeof qaCard.scrollIntoView === "function") {
        qaCard.scrollIntoView({ block: "nearest" });
      }
      const fPt = centerOf(fixBtn, { x: 1160, y: 300 });
      moveArc((lf - 126) / 24, state.mem.afterAudit || { x: 785, y: 678 }, fPt, { bend: 0.14 });
      if (lf === 150) {
        const didFix = once("b3:clickFix", () => {
          if (fixBtn) clickElement(fixBtn, { point: fPt });
          const qaEl = doc.getElementById("qa-contrast-target");
          if (qaEl) qaEl.classList.add("is-promo-fixed");
          state.mem.afterFix = fPt;
        });
        if (didFix && captureMode) {
          await sleep(140);
        }
      }
      return;
    }

    // 151..215: Glide smoothly over the visibly crisp dark #qa-contrast-target (4.54:1 AA ✓) — FULL card + FULL drawer uncropped!
    if (lf <= 174) {
      const qaTarget = doc.getElementById("qa-contrast-target");
      const qPt = pointInRect(qaTarget, 0.85, 0.5, { x: 420, y: 270 });
      moveArc((lf - 150) / 24, state.mem.afterFix || { x: 1160, y: 300 }, qPt, { bend: -0.1 });
      if (lf === 174) state.mem.afterShowFix = qPt;
      return;
    }

    const rest = state.mem.afterShowFix || { x: 420, y: 270 };
    emitCursor(rest.x, rest.y, { visible: true, pressed: false, tiltDeg: 0 });
  }

  // --- Beat 04 (792..1007, lf 0..215 = 3.6s): MARKUP, FIGMA & DARK ---
  // Part A (lf 0..78): Rapid crimson callout arrow + pixel-mosaic redaction over API key (full-frame 1.06x).
  // Part B (lf 79..152): Full-frame figma-billing-spec.svg split-wipe (ZERO right-edge Reference Panel crop!).
  // Part C (lf 153..215): Instant Dark Mode + 200% Reflow showcase (Caption Rail safely outside navbar!).
  async function runBeat04MarkupSpec(lf) {
    const doc = getDoc();
    const sr = getShadow();
    const win = getWin();
    if (!doc || !sr || !win) return;

    once("b4:init", () => {
      scrollYTo(targetScrollTopFor("#workspace", 78));
      state.mem.startPt = { x: state.cursor.x || 420, y: state.cursor.y || 270 };
    });

    // 0..12: Click Draw Studio (D)
    if (lf <= 12) {
      const dBtn = findDockBtnByTitle("Draw Studio");
      const dPt = centerOf(dBtn, { x: 510, y: 678 });
      moveArc(lf / 12, state.mem.startPt, dPt, { bend: 0.12 });
      if (lf === 12) {
        once("b4:clickD", () => {
          clickElement(dBtn);
          state.mem.afterD = dPt;
        });
      }
      return;
    }

    const canvas = sr.querySelector("canvas.rl-draw-canvas");
    const ctaBtn = doc.getElementById("hero-cta-btn");
    const apiToken = doc.getElementById("demo-api-token");
    const ctaPt = centerOf(ctaBtn, { x: 175, y: 540 });
    const arrowStart = { x: ctaPt.x + 215, y: ctaPt.y - 96 };
    const arrowEnd = { x: ctaPt.x + 88, y: ctaPt.y - 8 };

    // 13..24: Pick Step Arrow & position start
    if (lf <= 24) {
      once("b4:pickArrowTool", () => {
        const stepArrowBtn = sr.querySelector('[data-draw-tool="stepArrow"]');
        if (stepArrowBtn) stepArrowBtn.click();
      });
      moveArc((lf - 12) / 12, state.mem.afterD || { x: 510, y: 678 }, arrowStart, { bend: -0.14, hover: false });
      if (lf === 24) {
        once("b4:arrowDown", () => {
          emitCursor(arrowStart.x, arrowStart.y, { visible: true, pressed: true, tiltDeg: 0 });
          emitRipple(arrowStart.x, arrowStart.y);
          dispatchPointer(canvas, "pointerdown", arrowStart.x, arrowStart.y, { buttons: 1 });
        });
      }
      return;
    }

    // 25..40: Draw crisp crimson callout arrow
    if (lf <= 40) {
      const sample = moveArc((lf - 24) / 16, arrowStart, arrowEnd, { bend: 0, pressed: true, hover: false });
      dispatchPointer(win, "pointermove", sample.x, sample.y, { buttons: 1 });
      if (lf === 40) {
        once("b4:arrowUp", () => {
          dispatchPointer(win, "pointerup", arrowEnd.x, arrowEnd.y, { buttons: 0 });
          state.mem.afterArrow = arrowEnd;
        });
      }
      return;
    }

    // 41..48: Switch to Mosaic Redact tool & move to API key
    const tokR = apiToken?.getBoundingClientRect?.() || { left: 150, top: 472, width: 156, height: 24 };
    const redStart = { x: tokR.left - 8, y: tokR.top - 5 };
    const redEnd = { x: tokR.left + tokR.width + 8, y: tokR.top + tokR.height + 5 };

    if (lf <= 48) {
      once("b4:pickRedactTool", () => {
        const redactBtn = sr.querySelector('[data-draw-tool="redact"]');
        if (redactBtn) redactBtn.click();
      });
      moveArc((lf - 40) / 8, state.mem.afterArrow || arrowEnd, redStart, { bend: -0.12, hover: false });
      if (lf === 48) {
        once("b4:redactDown", () => {
          emitCursor(redStart.x, redStart.y, { visible: true, pressed: true, tiltDeg: 0 });
          emitRipple(redStart.x, redStart.y);
          dispatchPointer(canvas, "pointerdown", redStart.x, redStart.y, { buttons: 1 });
        });
      }
      return;
    }

    // 49..62: Rapid mosaic redaction over exposed API key
    if (lf <= 62) {
      const sample = moveArc((lf - 48) / 14, redStart, redEnd, { bend: 0, pressed: true, hover: false });
      dispatchPointer(win, "pointermove", sample.x, sample.y, { buttons: 1 });
      if (lf === 62) {
        once("b4:redactUp", () => {
          dispatchPointer(win, "pointerup", redEnd.x, redEnd.y, { buttons: 0 });
          state.mem.afterRedact = redEnd;
        });
      }
      return;
    }

    // 63..78: Clean hold showing completed arrow + pixel mosaic redaction, then clear & exit Draw Studio
    if (lf <= 78) {
      emitCursor(redEnd.x + 26, redEnd.y + 14, { visible: true, pressed: false, tiltDeg: 0 });
      if (lf === 78) {
        once("b4:finishDraw", () => {
          const clearBtn = sr.querySelector(
            '.rl-icon-btn.is-danger[title*="Clear"], .rl-icon-btn.is-danger[aria-label*="Clear"]'
          );
          if (clearBtn) clearBtn.click();
          const ov = getOverlay();
          ov?.actions?.exitMode?.();
          clearToastsQuietly();
        });
      }
      return;
    }

    // 79..96: Launch figma-billing-spec.svg overlay & enable Split Wipe
    if (lf <= 96) {
      const launchBtn = doc.getElementById("launch-reference-spec");
      const lPt = centerOf(launchBtn, { x: 890, y: 128 });
      moveArc((lf - 78) / 18, state.mem.afterRedact || redEnd, lPt, { bend: 0.14 });
      if (lf === 96) {
        const triggered = once("b4:launchFigma", () => {
          clickElement(launchBtn);
          state.mem.afterLaunchFigma = lPt;
        });
        if (triggered && captureMode) {
          for (let i = 0; i < 14; i += 1) {
            if (sr.querySelector(".rl-ref-split-btn")) break;
            await sleep(30);
          }
        }
      }
      return;
    }

    if (lf >= 97 && lf < 153) {
      once("b4:enableSplit", () => {
        const splitBtn = sr.querySelector(".rl-ref-split-btn");
        if (splitBtn && !splitBtn.classList.contains("is-active")) {
          splitBtn.click();
        }
      });
    }

    const splitLine = doc.querySelector(".dsh-ref-split-line");
    const chromeBox = doc.getElementById("dsh-redline-reference-chrome")?.getBoundingClientRect?.() || {
      left: 48,
      top: 170,
      width: 640,
      height: 414,
    };

    // 97..108: Grab split-wipe divider knob
    if (lf <= 108) {
      const kPt = centerOf(splitLine, {
        x: chromeBox.left + chromeBox.width * 0.5,
        y: chromeBox.top + chromeBox.height * 0.5,
      });
      moveArc((lf - 96) / 12, state.mem.afterLaunchFigma || { x: 890, y: 128 }, kPt, { bend: -0.1 });
      if (lf === 108) {
        once("b4:grabSplit", () => {
          state.mem.splitY = kPt.y;
          emitCursor(kPt.x, kPt.y, { visible: true, pressed: true, tiltDeg: 0 });
          emitRipple(kPt.x, kPt.y);
          if (splitLine) dispatchPointer(splitLine, "pointerdown", kPt.x, kPt.y, { buttons: 1 });
        });
      }
      return;
    }

    // 109..152: Fast dynamic Figma split-wipe sweep across full uncropped card & Reference Panel!
    if (lf <= 152) {
      const y = state.mem.splitY || chromeBox.top + chromeBox.height * 0.5;
      const pct = interpolate(lf, [108, 124, 138, 152], [0.5, 0.88, 0.22, 0.56], EASING.studioInOut);
      const x = chromeBox.left + chromeBox.width * pct;
      const tilt = lf < 124 ? 5 : lf < 138 ? -5 : 4;
      emitCursor(x, y, { visible: true, pressed: true, tiltDeg: tilt });
      dispatchPointer(win, "pointermove", x, y, { buttons: 1 });
      if (lf === 152) {
        once("b4:releaseSplit", () => {
          dispatchPointer(win, "pointerup", x, y, { buttons: 0 });
          state.mem.afterWipe = { x, y };
        });
      }
      return;
    }

    // 153..164: Close Figma overlay & open States & WCAG simulator (S)
    if (lf <= 164) {
      once("b4:closeRef", () => {
        closeReferenceCompletely();
        clearToastsQuietly();
      });
      const simBtn = findDockBtnByTitle("States & WCAG");
      const sPt = centerOf(simBtn, { x: 960, y: 678 });
      moveArc((lf - 152) / 12, state.mem.afterWipe || { x: 420, y: 360 }, sPt, { bend: 0.14 });
      if (lf === 164) {
        once("b4:openSim", () => {
          clickElement(simBtn);
          state.mem.afterSim = sPt;
        });
      }
      return;
    }

    // 165..178: Click Dark Mode + 200% Reflow!
    if (lf <= 178) {
      const darkBtn = findShadowBtn(
        (b) => b.classList.contains("rl-env-seg-btn") && b.textContent.trim() === "Dark"
      );
      const dPt = centerOf(darkBtn, { x: 1045, y: 405 });
      moveArc((lf - 164) / 14, state.mem.afterSim || { x: 960, y: 678 }, dPt, { bend: -0.1 });
      if (lf === 178) {
        once("b4:clickDarkAnd200", () => {
          if (darkBtn) clickElement(darkBtn);
          const z200Btn = findShadowBtn(
            (b) => b.classList.contains("rl-env-seg-btn") && b.textContent.trim() === "200%"
          );
          if (z200Btn) z200Btn.click();
          state.mem.afterDark = dPt;
        });
      }
      return;
    }

    // 179..215: Crisp Dark Mode + 200% Reflow hold (100% uncropped, Caption Rail cleanly outside navbar!)
    const rest = state.mem.afterDark || { x: 1045, y: 405 };
    emitCursor(rest.x, rest.y, { visible: true, pressed: false, tiltDeg: 0 });
  }

  // --- Act 3 Climax / Beat 05 (1008..1235, lf 0..227 = 3.8s): AGENT HANDOFF ---
  // lf 0..38: Rapid magnetic dock snap to top edge.
  // lf 39..227: Full-frame 1.08x focus on HUGE uncropped Agent Handoff Stream drawer ->
  // syntax-highlight light sweep -> click Send to Agent -> Handoff Copied · Patch Applied ✓!
  async function runBeat05Handoff(lf) {
    const doc = getDoc();
    const sr = getShadow();
    const win = getWin();
    if (!doc || !sr || !win) return;

    once("b5:init", () => {
      scrollYTo(0);
      state.mem.startPt = { x: state.cursor.x || 1045, y: state.cursor.y || 405 };
    });

    // 0..12: Snap to magnetic dock grip
    if (lf <= 12) {
      const grip = sr.querySelector(".rl-dock .rl-grip");
      const gPt = centerOf(grip, { x: 205, y: 678 });
      moveArc(lf / 12, state.mem.startPt, gPt, { bend: 0.12 });
      if (lf === 12) {
        once("b5:grabDock", () => {
          state.mem.gripStart = gPt;
          emitCursor(gPt.x, gPt.y, { visible: true, pressed: true, tiltDeg: 0 });
          emitRipple(gPt.x, gPt.y);
          if (grip) dispatchPointer(grip, "pointerdown", gPt.x, gPt.y, { buttons: 1 });
        });
      }
      return;
    }

    // 13..36: Snap magnetic dock cleanly to top-center anchor
    const topTarget = { x: 520, y: 42 };
    if (lf <= 36) {
      const sample = moveArc((lf - 12) / 24, state.mem.gripStart || { x: 205, y: 678 }, topTarget, {
        bend: -0.16,
        pressed: true,
        hover: false,
      });
      dispatchPointer(win, "pointermove", sample.x, sample.y, { buttons: 1 });
      if (lf === 36) {
        once("b5:dropDock", () => {
          dispatchPointer(win, "pointerup", topTarget.x, topTarget.y, { buttons: 0 });
          state.mem.afterDrop = topTarget;
        });
      }
      return;
    }

    // 37..52: Flick to Agent Handoff toggle & open full-height Agent Handoff Stream at lf 52 (frame 1060)
    if (lf <= 52) {
      const handoffBtn = doc.getElementById("handoff-toggle");
      const hPt = centerOf(handoffBtn, { x: 1135, y: 30 });
      moveArc((lf - 36) / 16, state.mem.afterDrop || topTarget, hPt, { bend: 0.1 });
      if (lf === 52) {
        once("b5:openHandoff", () => {
          clickElement(handoffBtn);
          const drawer = doc.getElementById("handoff-drawer");
          if (drawer) drawer.classList.add("is-open", "is-sweeping");
          state.mem.afterOpen = hPt;
        });
      }
      return;
    }

    // 53..156: 1.7s crisp showcase with smooth specular light sweep across structured payload
    const drawer = doc.getElementById("handoff-drawer");
    if (drawer) {
      const sweepPct = interpolate(lf, [66, 146], [-40, 140], EASING.studioInOut);
      drawer.style.setProperty("--handoff-sweep-y", `${sweepPct.toFixed(1)}%`);
    }

    if (lf <= 156) {
      const rest = state.mem.afterOpen || { x: 1135, y: 30 };
      const drift = interpolate(lf, [52, 86], [0, 1], EASING.studioOut);
      emitCursor(rest.x - drift * 36, rest.y + drift * 28, { visible: true, pressed: false, tiltDeg: 0 });
      if (lf === 156) {
        state.mem.preSendPt = { x: rest.x - 36, y: rest.y + 28 };
      }
      return;
    }

    // 157..174: Snap to Send to Agent & click at lf 174 (frame 1182)
    if (lf <= 174) {
      const sendBtn = doc.getElementById("handoff-send-btn");
      const sPt = centerOf(sendBtn, { x: 1160, y: 635 });
      moveArc((lf - 156) / 18, state.mem.preSendPt || { x: 1099, y: 58 }, sPt, { bend: -0.12 });
      if (lf === 174) {
        once("b5:clickSend", () => {
          clickElement(sendBtn, { point: sPt });
          state.mem.afterSend = sPt;
        });
      }
      return;
    }

    // 175..227: Punchy emerald confirmation hold "Handoff Copied · Patch Applied ✓"!
    const rest = state.mem.afterSend || { x: 1160, y: 635 };
    emitCursor(rest.x + 10, rest.y + 8, { visible: true, pressed: false, tiltDeg: 0 });
  }

  async function runAct4Outro() {
    emitCursor(state.cursor.x, state.cursor.y, { visible: false, pressed: false, tiltDeg: 0 });
  }

  async function executeBeatFrame(beatId, lf) {
    if (beatId.startsWith("act1-")) return runAct1(beatId, lf);
    switch (beatId) {
      case "beat-01-source":
        return runBeat01Source(lf);
      case "beat-02-css-ruler":
        return runBeat02CssRuler(lf);
      case "beat-03-repro-a11y":
        return runBeat03ReproA11y(lf);
      case "beat-04-markup-spec":
        return runBeat04MarkupSpec(lf);
      case "beat-05-handoff":
        return runBeat05Handoff(lf);
      case "act4-outro":
        return runAct4Outro(lf);
      default:
        return undefined;
    }
  }

  async function stepFrame(frame) {
    const f = clamp(Math.round(Number(frame) || 0), 0, PROMO_TOTAL_FRAMES - 1);
    const resolved = resolveBeat(f);
    const { beat, localFrame } = resolved;
    const isSequential = state.lastFrame >= 0 && f === state.lastFrame + 1;

    if (beat.id !== state.activeBeatId || f < state.lastFrame) {
      beginBeat(beat.id);
      if (!isSequential && localFrame > 0) {
        for (let simLf = 0; simLf < localFrame; simLf += 1) {
          await executeBeatFrame(beat.id, simLf);
        }
      }
    } else if (f > state.lastFrame + 1) {
      const startSimLf = Math.max(0, state.lastFrame - beat.from + 1);
      for (let simLf = startSimLf; simLf < localFrame; simLf += 1) {
        await executeBeatFrame(beat.id, simLf);
      }
    }

    await executeBeatFrame(beat.id, localFrame);
    state.lastFrame = f;

    if (captureMode) {
      await nextFrame(getWin());
    }
    return resolved;
  }

  function resetAll() {
    state.lastFrame = -1;
    state.activeBeatId = null;
    state.fired.clear();
    state.mem = Object.create(null);
    resetOverlayTransient({ resetDock: true, resetSim: true, resetPins: true });
    scrollYTo(targetScrollTopFor("#workspace", 78));
    emitCursor(640, 360, { visible: false, pressed: false, tiltDeg: 0 });
  }

  return {
    stepFrame,
    resetAll,
  };
}
