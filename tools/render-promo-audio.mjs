// SPDX-License-Identifier: MIT
// Zero-dependency procedural 48kHz stereo PCM WAV soundtrack synthesizer for the dsh-redline
// 40.0s 1080p60 launch film. Synthesizes a modern minimal electronic pulse bed (-17 LUFS target,
// gently ducked on beats) layered with frame-accurate mechanical clicks, ratcheting scrub ticks,
// airy low-pass whooshes, and harmonic confirmation chimes driven directly by timeline.js SOUND_CUES.

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { PROMO_FPS, PROMO_TOTAL_FRAMES, SOUND_CUES } from "../docs/demo/promo-v2/timeline.js";

const SAMPLE_RATE = 48000;
const DURATION_SEC = PROMO_TOTAL_FRAMES / PROMO_FPS; // 40.0s exact
const TOTAL_SAMPLES = Math.round(SAMPLE_RATE * DURATION_SEC);

// Deterministic PRNG for clean repeatable airy noise textures
function createRng(seed = 1337) {
  let s = seed >>> 0;
  return () => {
    s = (1664525 * s + 1013904223) >>> 0;
    return (s / 0xffffffff) * 2 - 1;
  };
}

function addStereoSample(left, right, idx, valL, valR) {
  if (idx < 0 || idx >= TOTAL_SAMPLES) return;
  left[idx] += valL;
  right[idx] += valR;
}

// 1. Energetic minimal electronic / tech pulse bed (128 BPM, D minor / F major ambient harmony)
function renderPulseBed(left, right) {
  const bpm = 128;
  const beatDur = 60 / bpm;
  const stepDur = beatDur / 2; // 1/8th note
  const totalSteps = Math.floor(DURATION_SEC / stepDur);

  // Subtle warm chord pad progression (Dm9 -> Bbmaj7 -> Fmaj7 -> Cadd9)
  const chords = [
    [146.83, 220.0, 261.63, 329.63], // Dm7/9
    [116.54, 174.61, 220.0, 293.66], // Bbmaj7
    [174.61, 220.0, 261.63, 329.63], // Fmaj7
    [130.81, 196.0, 293.66, 329.63], // Cadd9
  ];

  const climaxStart = 16.8;
  const outroStart = 20.6;
  const fadeOutStart = Math.max(0, DURATION_SEC - 1.4);

  for (let i = 0; i < TOTAL_SAMPLES; i += 1) {
    const t = i / SAMPLE_RATE;

    // Crisp macro envelope aligned to 24.0s narrative beats
    let env = 1;
    if (t < 0.7) env = t / 0.7;
    else if (t > fadeOutStart) env = Math.max(0, (DURATION_SEC - t) / (DURATION_SEC - fadeOutStart));
    else if (t >= climaxStart && t <= outroStart) env = 1.14;
    else if (t > outroStart) env = 0.78;

    const chordIdx = Math.floor(t / (beatDur * 8)) % chords.length;
    const chord = chords[chordIdx];

    let padL = 0;
    let padR = 0;
    for (let k = 0; k < chord.length; k += 1) {
      const f = chord[k];
      const lfo = 0.85 + 0.15 * Math.sin(2 * Math.PI * 0.28 * t + k);
      padL += Math.sin(2 * Math.PI * (f * 0.9992) * t + k * 0.7) * lfo;
      padR += Math.sin(2 * Math.PI * (f * 1.0008) * t + k * 1.3) * lfo;
    }
    const padGain = 0.018 * env;
    left[i] += padL * padGain;
    right[i] += padR * padGain;

    const rootFreq = chord[0] * 0.5;
    const beatPhase = (t % beatDur) / beatDur;
    const pulse = Math.exp(-beatPhase * 5.2);
    const sub = Math.sin(2 * Math.PI * rootFreq * t) * (0.044 + 0.025 * pulse) * env;
    left[i] += sub;
    right[i] += sub;
  }

  // Crisp, muted 1/8th-note synth plucks driving energy through all 5 active product beats (2.6s - 20.5s)
  const arpNotes = [293.66, 329.63, 440.0, 392.0, 349.23, 440.0, 523.25, 440.0];
  for (let step = 0; step < totalSteps; step += 1) {
    const startSec = step * stepDur;
    if (startSec < 2.6 || startSec > outroStart - 0.15) continue;
    const freq = arpNotes[step % arpNotes.length];
    const accent = step % 4 === 0 ? 1.0 : step % 2 === 0 ? 0.65 : 0.4;
    const startIdx = Math.round(startSec * SAMPLE_RATE);
    const len = Math.round(0.16 * SAMPLE_RATE);
    const pan = step % 2 === 0 ? -0.22 : 0.22;

    for (let n = 0; n < len; n += 1) {
      const lt = n / SAMPLE_RATE;
      const env = Math.min(1, lt / 0.004) * Math.exp(-lt * 22);
      const sig = (Math.sin(2 * Math.PI * freq * lt) + 0.25 * Math.sin(2 * Math.PI * freq * 2 * lt)) * env * 0.026 * accent;
      addStereoSample(left, right, startIdx + n, sig * (1 - pan), sig * (1 + pan));
    }
  }
}

// 2. Crisp mechanical click (pin drops & button presses)
function renderClick(left, right, startSec, gain = 0.8) {
  const startIdx = Math.round(startSec * SAMPLE_RATE);
  const len = Math.round(0.045 * SAMPLE_RATE);
  let phase = 0;
  for (let n = 0; n < len; n += 1) {
    const lt = n / SAMPLE_RATE;
    const freq = 1550 * Math.pow(210 / 1550, Math.min(1, lt / 0.028));
    phase += (2 * Math.PI * freq) / SAMPLE_RATE;
    const env = Math.min(1, lt / 0.002) * Math.exp(-lt * 115);
    const body = Math.sin(phase) * env * 0.22 * gain;
    const snap = Math.sin(2 * Math.PI * 3200 * lt) * Math.exp(-lt * 340) * 0.1 * gain;
    const sig = body + snap;
    addStereoSample(left, right, startIdx + n, sig, sig);
  }
}

// 3. Subtle ratcheting tick during box-model padding scrub
function renderScrubTick(left, right, startSec, gain = 0.55) {
  const startIdx = Math.round(startSec * SAMPLE_RATE);
  const len = Math.round(0.024 * SAMPLE_RATE);
  let phase = 0;
  for (let n = 0; n < len; n += 1) {
    const lt = n / SAMPLE_RATE;
    const freq = 1080 * Math.pow(420 / 1080, Math.min(1, lt / 0.016));
    phase += (2 * Math.PI * freq) / SAMPLE_RATE;
    const env = Math.min(1, lt / 0.0015) * Math.exp(-lt * 190);
    const sig = Math.sin(phase) * env * 0.13 * gain;
    addStereoSample(left, right, startIdx + n, sig * 0.95, sig * 1.05);
  }
}

// 4. Airy low-pass whoosh on major camera zooms & Figma split-wipe
function renderWhoosh(left, right, startSec, gain = 0.55, rng) {
  const startIdx = Math.round(startSec * SAMPLE_RATE);
  const dur = 0.34;
  const len = Math.round(dur * SAMPLE_RATE);
  let lpL = 0;
  let lpR = 0;
  let hpL = 0;
  let hpR = 0;

  for (let n = 0; n < len; n += 1) {
    const lt = n / SAMPLE_RATE;
    const u = lt / dur;
    const env = Math.sin(Math.PI * u) * Math.pow(1 - u, 0.35);
    const cutoff = 260 + 1300 * Math.sin(Math.PI * Math.min(1, u * 1.15));
    const alpha = Math.min(0.45, (2 * Math.PI * cutoff) / SAMPLE_RATE);

    const wL = rng();
    const wR = rng();
    lpL += alpha * (wL - lpL);
    lpR += alpha * (wR - lpR);
    hpL += 0.04 * (lpL - hpL);
    hpR += 0.04 * (lpR - hpR);

    const sigL = (lpL - hpL) * env * 0.2 * gain;
    const sigR = (lpR - hpR) * env * 0.2 * gain;
    addStereoSample(left, right, startIdx + n, sigL, sigR);
  }
}

// 5. Clean harmonic confirmation chime (4.54:1 A11y fix & Agent Handoff Send)
function renderChime(left, right, startSec, gain = 0.85, isClimax = false) {
  const freqs = isClimax ? [523.25, 659.25, 783.99, 1046.5] : [587.33, 880.0];
  const decay = isClimax ? 3.2 : 5.2;
  const dur = isClimax ? 0.95 : 0.55;

  freqs.forEach((freq, idx) => {
    const noteStart = startSec + idx * 0.045;
    const startIdx = Math.round(noteStart * SAMPLE_RATE);
    const len = Math.round(dur * SAMPLE_RATE);
    const pan = (idx - (freqs.length - 1) * 0.5) * 0.16;

    for (let n = 0; n < len; n += 1) {
      const lt = n / SAMPLE_RATE;
      const env = Math.min(1, lt / 0.008) * Math.exp(-lt * decay);
      const tone =
        (Math.sin(2 * Math.PI * freq * lt) +
          0.22 * Math.sin(2 * Math.PI * freq * 2 * lt) * Math.exp(-lt * 6)) *
        env *
        0.11 *
        gain;
      addStereoSample(left, right, startIdx + n, tone * (1 - pan), tone * (1 + pan));
    }
  });
}

// Soft ducking around SFX hits & normalize to ~-17 LUFS equivalent RMS
function finalizeAndWriteWav(left, right, outputPath) {
  let sumSq = 0;
  for (let i = 0; i < TOTAL_SAMPLES; i += 1) {
    sumSq += left[i] * left[i] + right[i] * right[i];
  }
  const rms = Math.sqrt(sumSq / (2 * TOTAL_SAMPLES));
  // -17 dBFS RMS approximates -17 LUFS closely for smooth electronic music beds
  const targetRms = Math.pow(10, -17 / 20);
  const normGain = rms > 1e-6 ? Math.min(3.5, targetRms / rms) : 1;

  const dataByteLength = TOTAL_SAMPLES * 4; // 2 channels * 2 bytes
  const buf = Buffer.alloc(44 + dataByteLength);

  buf.write("RIFF", 0);
  buf.writeUInt32LE(36 + dataByteLength, 4);
  buf.write("WAVE", 8);
  buf.write("fmt ", 12);
  buf.writeUInt32LE(16, 16); // PCM chunk size
  buf.writeUInt16LE(1, 20); // PCM format
  buf.writeUInt16LE(2, 22); // Stereo
  buf.writeUInt32LE(SAMPLE_RATE, 24);
  buf.writeUInt32LE(SAMPLE_RATE * 4, 28); // Byte rate
  buf.writeUInt16LE(4, 32); // Block align
  buf.writeUInt16LE(16, 34); // Bits per sample
  buf.write("data", 36);
  buf.writeUInt32LE(dataByteLength, 40);

  let offset = 44;
  for (let i = 0; i < TOTAL_SAMPLES; i += 1) {
    // Gentle soft-clipping limiter so transients stay crisp and never distort
    const l = Math.tanh(left[i] * normGain);
    const r = Math.tanh(right[i] * normGain);
    buf.writeInt16LE(Math.max(-32767, Math.min(32767, Math.round(l * 32767))), offset);
    buf.writeInt16LE(Math.max(-32767, Math.min(32767, Math.round(r * 32767))), offset + 2);
    offset += 4;
  }

  fs.mkdirSync(path.dirname(outputPath), { recursive: true });
  fs.writeFileSync(outputPath, buf);
  return { outputPath, durationSec: DURATION_SEC, sampleRate: SAMPLE_RATE, bytes: buf.length };
}

export function renderPromoAudio(outputPath) {
  const left = new Float32Array(TOTAL_SAMPLES);
  const right = new Float32Array(TOTAL_SAMPLES);
  const rng = createRng(202604);

  renderPulseBed(left, right);

  for (const cue of SOUND_CUES) {
    const startSec = cue.frame / PROMO_FPS;
    if (cue.type === "click") renderClick(left, right, startSec, cue.gain);
    else if (cue.type === "scrubTick") renderScrubTick(left, right, startSec, cue.gain);
    else if (cue.type === "whoosh") renderWhoosh(left, right, startSec, cue.gain, rng);
    else if (cue.type === "chime") renderChime(left, right, startSec, cue.gain, false);
    else if (cue.type === "sendChime") renderChime(left, right, startSec, cue.gain, true);
  }

  return finalizeAndWriteWav(left, right, outputPath);
}

const isEntrypoint =
  process.argv[1] !== undefined &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isEntrypoint) {
  const outArg = process.argv[2] || path.join(path.dirname(fileURLToPath(import.meta.url)), "..", ".playwright-cli", "promo-audio.wav");
  const res = renderPromoAudio(outArg);
  console.log(`Rendered stereo soundtrack WAV: ${res.outputPath} (${res.durationSec}s @ ${res.sampleRate}Hz, ${(res.bytes / 1024 / 1024).toFixed(2)} MB)`);
}
