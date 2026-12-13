// SPDX-License-Identifier: MIT
// Real-time WebAudio synthesizer for interactive playback in promo.html.
// Shares exact frame-locked SOUND_CUES with the offline PCM master renderer.

import { SOUND_CUES } from "./timeline.js";

export function createSoundEngine() {
  let ctx = null;
  let muted = true; // Browser autoplay policies require user gesture to unmute cleanly
  let lastTriggeredFrame = -1;
  const cueMap = new Map();

  for (const cue of SOUND_CUES) {
    if (!cueMap.has(cue.frame)) cueMap.set(cue.frame, []);
    cueMap.get(cue.frame).push(cue);
  }

  function ensureContext() {
    if (typeof window === "undefined") return null;
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return null;
    if (!ctx) ctx = new AudioCtx();
    if (ctx.state === "suspended") {
      void ctx.resume().catch(() => {});
    }
    return ctx;
  }

  function playClick(gain = 0.7) {
    const ac = ensureContext();
    if (!ac) return;
    const now = ac.currentTime;

    const osc = ac.createOscillator();
    const g = ac.createGain();
    osc.type = "triangle";
    osc.frequency.setValueAtTime(1450, now);
    osc.frequency.exponentialRampToValueAtTime(220, now + 0.028);

    g.gain.setValueAtTime(0.0001, now);
    g.gain.linearRampToValueAtTime(0.14 * gain, now + 0.003);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.036);

    osc.connect(g);
    g.connect(ac.destination);
    osc.start(now);
    osc.stop(now + 0.042);
  }

  function playScrubTick(gain = 0.5) {
    const ac = ensureContext();
    if (!ac) return;
    const now = ac.currentTime;

    const osc = ac.createOscillator();
    const g = ac.createGain();
    osc.type = "sine";
    osc.frequency.setValueAtTime(980, now);
    osc.frequency.exponentialRampToValueAtTime(420, now + 0.016);

    g.gain.setValueAtTime(0.0001, now);
    g.gain.linearRampToValueAtTime(0.08 * gain, now + 0.002);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.02);

    osc.connect(g);
    g.connect(ac.destination);
    osc.start(now);
    osc.stop(now + 0.024);
  }

  function playWhoosh(gain = 0.55) {
    const ac = ensureContext();
    if (!ac) return;
    const now = ac.currentTime;
    const dur = 0.28;
    const len = Math.floor(ac.sampleRate * dur);
    const buf = ac.createBuffer(1, len, ac.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i += 1) {
      data[i] = (Math.random() * 2 - 1) * 0.6;
    }

    const src = ac.createBufferSource();
    src.buffer = buf;

    const filter = ac.createBiquadFilter();
    filter.type = "bandpass";
    filter.Q.setValueAtTime(1.4, now);
    filter.frequency.setValueAtTime(320, now);
    filter.frequency.exponentialRampToValueAtTime(1450, now + dur * 0.45);
    filter.frequency.exponentialRampToValueAtTime(280, now + dur);

    const g = ac.createGain();
    g.gain.setValueAtTime(0.0001, now);
    g.gain.linearRampToValueAtTime(0.11 * gain, now + 0.07);
    g.gain.exponentialRampToValueAtTime(0.0001, now + dur);

    src.connect(filter);
    filter.connect(g);
    g.connect(ac.destination);
    src.start(now);
    src.stop(now + dur + 0.02);
  }

  function playChime(gain = 0.8, isClimax = false) {
    const ac = ensureContext();
    if (!ac) return;
    const now = ac.currentTime;
    const freqs = isClimax ? [523.25, 659.25, 783.99, 1046.5] : [587.33, 880];

    freqs.forEach((freq, idx) => {
      const osc = ac.createOscillator();
      const g = ac.createGain();
      const start = now + idx * 0.042;
      osc.type = "sine";
      osc.frequency.setValueAtTime(freq, start);

      g.gain.setValueAtTime(0.0001, start);
      g.gain.linearRampToValueAtTime(0.09 * gain, start + 0.012);
      g.gain.exponentialRampToValueAtTime(0.0001, start + (isClimax ? 0.62 : 0.36));

      osc.connect(g);
      g.connect(ac.destination);
      osc.start(start);
      osc.stop(start + (isClimax ? 0.66 : 0.4));
    });
  }

  function triggerFrame(frame, { playing = false } = {}) {
    if (muted || !playing) return;
    if (frame === lastTriggeredFrame) return;
    lastTriggeredFrame = frame;

    const cues = cueMap.get(frame);
    if (!cues) return;

    for (const cue of cues) {
      if (cue.type === "click") playClick(cue.gain);
      else if (cue.type === "scrubTick") playScrubTick(cue.gain);
      else if (cue.type === "whoosh") playWhoosh(cue.gain);
      else if (cue.type === "chime") playChime(cue.gain, false);
      else if (cue.type === "sendChime") playChime(cue.gain, true);
    }
  }

  function setMuted(nextMuted) {
    muted = Boolean(nextMuted);
    if (!muted) ensureContext();
    return muted;
  }

  function isMuted() {
    return muted;
  }

  return {
    triggerFrame,
    setMuted,
    isMuted,
  };
}
