// SPDX-License-Identifier: MIT
// StudioStage: 1920x1080 obsidian studio backdrop, slow-breathing crimson glow,
// 3D kinetic floating browser window (whip-settle impulses without cropping inner UI!),
// snappy Act 1 typography, and Act 4 End Card with CLI sheen & copy checkmark.

import {
  EASING,
  clamp,
  interpolate,
  spring,
  resolveBackdropState,
  resolveStageMotion,
  resolveBeat,
} from "./timeline.js";

export function createStudioStage(els) {
  const {
    ambientGlowEl,
    browserWindowEl,
    browserUrlEl,
    act1LayerEl,
    hookGroupEl,
    hookWordEls,
    promiseGroupEl,
    promiseMarkEl,
    promiseBrandEl,
    promiseLine1El,
    promiseLine2El,
    outroLayerEl,
    outroEmblemEl,
    outroHeadlineEl,
    outroCliEl,
    outroSheenEl,
    outroCopyIconEl,
    outroCheckIconEl,
    outroMetaEl,
    globalProgressFillEl,
    globalProgressTrackEl,
  } = els;

  function renderAct1(frame) {
    if (frame >= 164) {
      act1LayerEl.style.display = "none";
      return;
    }
    act1LayerEl.style.display = "flex";

    // Act 1A (0..83, 1.4s): Snappy 4-frame kinetic word slam "Stop describing UI bugs in prose."
    if (frame < 84) {
      hookGroupEl.style.display = "flex";
      const exitT = interpolate(frame, [74, 83], [0, 1], EASING.studioIn);
      hookGroupEl.style.opacity = String(clamp(1 - exitT, 0, 1).toFixed(4));
      hookGroupEl.style.transform = `translate3d(0, ${(-exitT * 24).toFixed(2)}px, 0) scale(${(1 - exitT * 0.04).toFixed(4)})`;
      hookGroupEl.style.filter = exitT > 0.02 ? `blur(${(exitT * 5).toFixed(2)}px)` : "none";

      hookWordEls.forEach((wordEl, idx) => {
        const s = spring({ frame, delay: 3 + idx * 4, stiffness: 270, damping: 23 });
        const op = clamp(s, 0, 1);
        const dy = (1 - op) * 24;
        const blur = (1 - op) * 6;
        wordEl.style.opacity = op.toFixed(4);
        wordEl.style.transform = `translate3d(0, ${dy.toFixed(2)}px, 0)`;
        wordEl.style.filter = blur > 0.05 ? `blur(${blur.toFixed(2)}px)` : "none";
      });
    } else {
      hookGroupEl.style.display = "none";
    }

    // Act 1B (84..155, 1.2s): Brand mark + "Point at any element. Your agent fixes the code."
    if (frame >= 84) {
      promiseGroupEl.style.display = "flex";
      const lf = frame - 84;
      const exitOut = interpolate(frame, [146, 158], [0, 1], EASING.studioIn);
      promiseGroupEl.style.opacity = String(clamp(1 - exitOut, 0, 1).toFixed(4));
      promiseGroupEl.style.transform = `scale(${(1 + exitOut * 0.06).toFixed(4)})`;
      promiseGroupEl.style.filter = exitOut > 0.02 ? `blur(${(exitOut * 6).toFixed(2)}px)` : "none";

      const sMark = spring({ frame: lf, delay: 1, stiffness: 260, damping: 22 });
      const sBrand = spring({ frame: lf, delay: 5, stiffness: 260, damping: 23 });
      const sLine1 = spring({ frame: lf, delay: 9, stiffness: 250, damping: 23 });
      const sLine2 = spring({ frame: lf, delay: 15, stiffness: 250, damping: 23 });

      promiseMarkEl.style.opacity = clamp(sMark, 0, 1).toFixed(4);
      promiseMarkEl.style.transform = `translate3d(0, ${((1 - sMark) * 16).toFixed(2)}px, 0) scale(${(0.8 + sMark * 0.2).toFixed(4)})`;

      promiseBrandEl.style.opacity = clamp(sBrand, 0, 1).toFixed(4);
      promiseBrandEl.style.transform = `translate3d(0, ${((1 - sBrand) * 14).toFixed(2)}px, 0)`;

      promiseLine1El.style.opacity = clamp(sLine1, 0, 1).toFixed(4);
      promiseLine1El.style.transform = `translate3d(0, ${((1 - sLine1) * 20).toFixed(2)}px, 0)`;
      promiseLine1El.style.filter = sLine1 < 0.98 ? `blur(${((1 - sLine1) * 4).toFixed(2)}px)` : "none";

      promiseLine2El.style.opacity = clamp(sLine2, 0, 1).toFixed(4);
      promiseLine2El.style.transform = `translate3d(0, ${((1 - sLine2) * 20).toFixed(2)}px, 0)`;
      promiseLine2El.style.filter = sLine2 < 0.98 ? `blur(${((1 - sLine2) * 4).toFixed(2)}px)` : "none";
    } else {
      promiseGroupEl.style.display = "none";
    }
  }

  function renderAct4(frame) {
    if (frame < 1236) {
      outroLayerEl.style.display = "none";
      return;
    }
    outroLayerEl.style.display = "flex";
    const lf = frame - 1236; // 0..203 (3.4s punchy hold)

    const bgFade = interpolate(lf, [0, 16], [0, 1], EASING.studioOut);
    outroLayerEl.style.opacity = clamp(bgFade, 0, 1).toFixed(4);

    const sEmblem = spring({ frame: lf, delay: 6, stiffness: 250, damping: 23 });
    const sHead = spring({ frame: lf, delay: 12, stiffness: 240, damping: 23 });
    const sCli = spring({ frame: lf, delay: 19, stiffness: 240, damping: 23 });
    const sMeta = spring({ frame: lf, delay: 28, stiffness: 240, damping: 24 });

    outroEmblemEl.style.opacity = clamp(sEmblem, 0, 1).toFixed(4);
    outroEmblemEl.style.transform = `translate3d(0, ${((1 - sEmblem) * 18).toFixed(2)}px, 0) scale(${(0.86 + sEmblem * 0.14).toFixed(4)})`;

    outroHeadlineEl.style.opacity = clamp(sHead, 0, 1).toFixed(4);
    outroHeadlineEl.style.transform = `translate3d(0, ${((1 - sHead) * 20).toFixed(2)}px, 0)`;
    outroHeadlineEl.style.filter = sHead < 0.98 ? `blur(${((1 - sHead) * 4).toFixed(2)}px)` : "none";

    outroCliEl.style.opacity = clamp(sCli, 0, 1).toFixed(4);
    outroCliEl.style.transform = `translate3d(0, ${((1 - sCli) * 16).toFixed(2)}px, 0) scale(${(0.94 + sCli * 0.06).toFixed(4)})`;

    // Fast specular sheen sweep across CLI pill (lf 52..100)
    const sheenX = interpolate(lf, [52, 100], [-120, 220], EASING.studioInOut);
    const sheenOp = lf >= 52 && lf <= 100 ? 1 : 0;
    outroSheenEl.style.opacity = String(sheenOp);
    outroSheenEl.style.transform = `translate3d(${sheenX.toFixed(1)}%, 0, 0) skewX(-22deg)`;

    // Copy-icon -> emerald checkmark animation at lf 108 (22.4s)
    const copied = lf >= 108;
    const checkSpring = copied ? spring({ frame: lf - 108, stiffness: 280, damping: 20 }) : 0;
    outroCopyIconEl.style.opacity = copied ? "0" : "1";
    outroCopyIconEl.style.transform = copied ? "scale(0.6)" : "scale(1)";
    outroCheckIconEl.style.opacity = copied ? clamp(checkSpring, 0, 1).toFixed(4) : "0";
    outroCheckIconEl.style.transform = copied
      ? `scale(${(0.65 + clamp(checkSpring, 0, 1) * 0.35).toFixed(4)})`
      : "scale(0.65)";
    outroCliEl.classList.toggle("is-copied", copied);

    outroMetaEl.style.opacity = clamp(sMeta, 0, 1).toFixed(4);
    outroMetaEl.style.transform = `translate3d(0, ${((1 - sMeta) * 12).toFixed(2)}px, 0)`;
  }

  function render(frame) {
    const backdrop = resolveBackdropState(frame);
    const stageMotion = resolveStageMotion(frame);
    const { beat } = resolveBeat(frame);

    ambientGlowEl.style.opacity = String(backdrop.glowOpacity);

    // Floating elevated browser window with 3D kinetic whip-settle motion on beat cuts!
    if (backdrop.stageOpacity > 0.004) {
      const combinedScale = backdrop.stageScale * stageMotion.scale;
      browserWindowEl.style.visibility = "visible";
      browserWindowEl.style.opacity = String(backdrop.stageOpacity);
      browserWindowEl.style.transform =
        `perspective(1800px) ` +
        `translate3d(${stageMotion.tx}px, ${stageMotion.ty}px, 0) ` +
        `rotateX(${stageMotion.rotateX}deg) rotateY(${stageMotion.rotateY}deg) ` +
        `scale(${combinedScale.toFixed(4)})`;
      browserWindowEl.style.borderColor =
        stageMotion.rimPulse > 0.05
          ? `rgba(225, 29, 72, ${(0.14 + stageMotion.rimPulse * 0.34).toFixed(3)})`
          : "rgba(255, 255, 255, 0.13)";
      browserWindowEl.style.clipPath =
        backdrop.stageClipInsetPct > 0.05
          ? `inset(${backdrop.stageClipInsetPct}% ${(backdrop.stageClipInsetPct * 0.6).toFixed(2)}% round 16px)`
          : "none";
      if (browserUrlEl && beat.urlPath) {
        browserUrlEl.textContent = beat.urlPath;
      }
    } else {
      browserWindowEl.style.visibility = "hidden";
      browserWindowEl.style.opacity = "0";
    }

    if (globalProgressTrackEl && globalProgressFillEl) {
      const showProg = frame >= 168 && frame < 1236;
      globalProgressTrackEl.style.opacity = showProg ? "1" : "0";
      if (showProg) {
        const pct = clamp((frame - 168) / (1236 - 168), 0, 1);
        globalProgressFillEl.style.transform = `scaleX(${pct.toFixed(4)})`;
      }
    }

    renderAct1(frame);
    renderAct4(frame);

    return { backdrop, stageMotion, beat };
  }

  return { render };
}
