// SPDX-License-Identifier: MIT
// CursorSystem: Studio pointer cursor with curved Bezier motion, 0.92 tactile press,
// and expanding crimson ring ripple (scale: 0.4 -> 2.2, opacity: 0.75 -> 0).

import { EASING, clamp } from "./timeline.js";

const RIPPLE_DURATION_FRAMES = 28; // ~466ms @ 60fps

export function createCursorSystem({ cursorEl, rippleEl }) {
  let activeRipple = null;
  let lastCursor = { x: 640, y: 360, visible: false, pressed: false, tiltDeg: 0 };

  function updateCursor(cur) {
    lastCursor = { ...lastCursor, ...cur };
    if (!lastCursor.visible) {
      cursorEl.style.opacity = "0";
      return;
    }
    const pressScale = lastCursor.pressed ? 0.92 : 1;
    cursorEl.style.opacity = "1";
    cursorEl.style.transform =
      `translate3d(${lastCursor.x.toFixed(2)}px, ${lastCursor.y.toFixed(2)}px, 0) ` +
      `rotate(${lastCursor.tiltDeg.toFixed(2)}deg) scale(${pressScale})`;
  }

  function triggerRipple(x, y, frame) {
    activeRipple = { x, y, startFrame: frame };
  }

  function clearRipple() {
    activeRipple = null;
    rippleEl.style.opacity = "0";
  }

  function renderRipple(frame, { showStage = true } = {}) {
    if (!activeRipple || !showStage) {
      rippleEl.style.opacity = "0";
      return;
    }
    const age = frame - activeRipple.startFrame;
    if (age < 0 || age > RIPPLE_DURATION_FRAMES) {
      rippleEl.style.opacity = "0";
      if (age > RIPPLE_DURATION_FRAMES || age < 0) activeRipple = null;
      return;
    }
    const t = EASING.studioOut(clamp(age / RIPPLE_DURATION_FRAMES, 0, 1));
    const scale = 0.4 + t * 1.8; // 0.4 -> 2.2
    const opacity = 0.75 * (1 - t); // 0.75 -> 0
    rippleEl.style.opacity = opacity.toFixed(4);
    rippleEl.style.transform =
      `translate3d(${activeRipple.x.toFixed(2)}px, ${activeRipple.y.toFixed(2)}px, 0) ` +
      `scale(${scale.toFixed(4)})`;
  }

  return {
    updateCursor,
    triggerRipple,
    clearRipple,
    renderRipple,
  };
}
