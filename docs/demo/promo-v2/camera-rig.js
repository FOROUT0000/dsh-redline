// SPDX-License-Identifier: MIT
// CameraRig: 2D/2.5D virtual camera controller + subtle close-up spotlight dimmer.

import { STAGE_GEOMETRY, resolveCameraState } from "./timeline.js";

export function createCameraRig({ rigEl, spotlightEl }) {
  function render(frame, { showStage = true } = {}) {
    const cam = resolveCameraState(frame);

    if (!showStage) {
      if (spotlightEl) spotlightEl.style.opacity = "0";
      return cam;
    }

    const totalScale = STAGE_GEOMETRY.baseScale * cam.scale;
    // Apply 2.5D perspective tilt + smooth translation/scale anchored cleanly at viewport center
    rigEl.style.transform =
      `perspective(1500px) ` +
      `translate3d(${cam.tx}px, ${cam.ty}px, 0) ` +
      `rotateX(${cam.rotateX}deg) rotateY(${cam.rotateY}deg) ` +
      `scale(${totalScale.toFixed(5)})`;

    if (spotlightEl) {
      if (cam.spotlightDim > 0.005) {
        spotlightEl.style.opacity = "1";
        spotlightEl.style.background =
          `radial-gradient(ellipse 46% 48% at ${cam.spotXPct}% ${cam.spotYPct}%, ` +
          `rgba(0, 0, 0, 0) 0%, rgba(0, 0, 0, 0) 54%, ` +
          `rgba(0, 0, 0, ${cam.spotlightDim.toFixed(3)}) 100%)`;
      } else {
        spotlightEl.style.opacity = "0";
      }
    }

    return cam;
  }

  return { render };
}
