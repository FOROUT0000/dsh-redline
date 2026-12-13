// SPDX-License-Identifier: MIT
// CaptionRail: Dedicated, collision-free top rail outside the browser window.
// Renders minimal beat pill (01-05) + concise headline with slide (8px -> 0) and blur-to-sharp (4px -> 0),
// plus at most one subtle focal metric badge per beat.

import { resolveCaptionState } from "./timeline.js";

export function createCaptionRail({
  railEl,
  pillNumEl,
  pillKickerEl,
  headlineEl,
  metricEl,
  metricTextEl,
  progressTrackEl,
  progressFillEl,
}) {
  function render(frame) {
    const cap = resolveCaptionState(frame);

    if (!cap.visible) {
      railEl.style.opacity = "0";
      railEl.style.transform = "translate3d(0, 8px, 0)";
      railEl.style.filter = "blur(4px)";
      if (metricEl) metricEl.style.opacity = "0";
      if (progressTrackEl) progressTrackEl.style.opacity = "0";
      return cap;
    }

    railEl.style.opacity = String(cap.opacity);
    railEl.style.transform = `translate3d(0, ${cap.translateY}px, 0)`;
    railEl.style.filter = cap.blurPx > 0.05 ? `blur(${cap.blurPx}px)` : "none";

    pillNumEl.textContent = cap.pill;
    pillKickerEl.textContent = cap.kicker;
    headlineEl.textContent = cap.headline;

    if (progressTrackEl) {
      progressTrackEl.style.opacity = String(cap.opacity);
    }
    if (progressFillEl) {
      progressFillEl.style.transform = `scaleX(${cap.progress.toFixed(4)})`;
    }

    if (metricEl && metricTextEl) {
      if (cap.badge && cap.badge.opacity > 0.01) {
        metricEl.dataset.accent = cap.badge.accent;
        metricTextEl.textContent = cap.badge.label;
        metricEl.style.opacity = String(cap.badge.opacity);
        metricEl.style.transform = `translate3d(0, ${cap.badge.translateY}px, 0)`;
      } else {
        metricEl.style.opacity = "0";
      }
    }

    return cap;
  }

  return { render };
}
