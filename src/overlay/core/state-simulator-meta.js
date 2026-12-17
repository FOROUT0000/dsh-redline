export const INTERACTIVE_STATES = Object.freeze(["hover", "focus", "focus-visible", "active", "disabled"]);
export const ZOOM_PRESETS = Object.freeze([1, 1.5, 2]);
export const COLOR_SCHEMES = Object.freeze(["auto", "light", "dark"]);
export const VISION_MODES = Object.freeze(["none", "protanopia", "deuteranopia", "tritanopia", "achromatopsia", "blur"]);
export const VISION_LABELS = Object.freeze({
  none: "Off",
  protanopia: "Protanopia",
  deuteranopia: "Deuteranopia",
  tritanopia: "Tritanopia",
  achromatopsia: "Achromatopsia",
  blur: "Low Vision Blur",
});
export const DEFAULT_ENV_SIM = Object.freeze({ colorScheme: "auto", zoom: 1, textSpacing: false, reducedMotion: false, vision: "none" });

const normVision = (v) => {
  const s = typeof v === "string" ? v.trim().toLowerCase() : "none";
  return VISION_MODES.includes(s) ? s : "none";
};

export function normalizeEnvSim(raw) {
  const src = raw && typeof raw === "object" ? raw : {};
  const colorScheme = COLOR_SCHEMES.includes(src.colorScheme) ? src.colorScheme : "auto";
  const z = Number(src.zoom);
  const zoom = ZOOM_PRESETS.includes(z) ? z : Number.isFinite(z) && z >= 1 && z <= 2.5 ? Math.round(z * 100) / 100 : 1;
  return { colorScheme, zoom, textSpacing: Boolean(src.textSpacing), reducedMotion: Boolean(src.reducedMotion), vision: normVision(src.vision) };
}

export function isEnvSimActive(env) {
  const e = normalizeEnvSim(env);
  return e.colorScheme !== "auto" || e.zoom !== 1 || e.textSpacing || e.reducedMotion || e.vision !== "none";
}

export function normalizeForcedStates(list) {
  if (!Array.isArray(list)) return [];
  const out = [];
  for (const item of list) {
    const clean = String(item || "").trim().toLowerCase().replace(/^:/, "");
    if (INTERACTIVE_STATES.includes(clean) && !out.includes(clean)) out.push(clean);
  }
  return out;
}

export function buildPinSimState({ forcedStates = [], envSim = null, reflow = null } = {}) {
  const states = normalizeForcedStates(forcedStates);
  const env = normalizeEnvSim(envSim);
  if (!states.length && !isEnvSimActive(env)) return null;
  const out = {};
  if (states.length) out.forcedStates = states;
  if (env.colorScheme !== "auto") out.colorScheme = env.colorScheme;
  if (env.zoom !== 1) out.zoom = env.zoom;
  if (env.textSpacing) out.textSpacing = true;
  if (env.reducedMotion) out.reducedMotion = true;
  if (env.vision !== "none") out.vision = env.vision;
  if (reflow && (reflow.clippedCount > 0 || reflow.horizontalOverflowPx > 0)) {
    out.reflow = { clippedCount: Number(reflow.clippedCount) || 0, horizontalOverflowPx: Number(reflow.horizontalOverflowPx) || 0 };
  }
  return out;
}

export function serializeSimStateForTransport(simState) {
  if (!simState || typeof simState !== "object") return null;
  const states = normalizeForcedStates(simState.forcedStates || []);
  const colorScheme = simState.colorScheme === "dark" || simState.colorScheme === "light" ? simState.colorScheme : null;
  const zn = Number(simState.zoom);
  const zoom = Number.isFinite(zn) && zn > 1 && zn <= 3 ? Math.round(zn * 100) / 100 : null;
  const textSpacing = Boolean(simState.textSpacing);
  const reducedMotion = Boolean(simState.reducedMotion);
  const v = normVision(simState.vision);
  const vision = v !== "none" ? v : null;
  if (!states.length && !colorScheme && !zoom && !textSpacing && !reducedMotion && !vision) return null;
  const out = {};
  if (states.length) out.forcedStates = states;
  if (colorScheme) out.colorScheme = colorScheme;
  if (zoom) out.zoom = zoom;
  if (textSpacing) out.textSpacing = true;
  if (reducedMotion) out.reducedMotion = true;
  if (vision) out.vision = vision;
  if (simState.reflow && typeof simState.reflow === "object") {
    const cc = Number(simState.reflow.clippedCount) || 0;
    const ox = Number(simState.reflow.horizontalOverflowPx) || 0;
    if (cc > 0 || ox > 0) out.reflow = { clippedCount: cc, horizontalOverflowPx: ox };
  }
  return out;
}

export function formatSimStateSummary(simState) {
  const s = serializeSimStateForTransport(simState);
  if (!s) return "";
  const parts = [];
  if (s.forcedStates?.length) parts.push(s.forcedStates.map((st) => `:${st}`).join(" "));
  if (s.colorScheme) parts.push(s.colorScheme === "dark" ? "Dark" : "Light");
  if (s.zoom) parts.push(`Zoom ${Math.round(s.zoom * 100)}%`);
  if (s.textSpacing) parts.push("WCAG 1.4.12 Spacing");
  if (s.reducedMotion) parts.push("Reduced Motion");
  if (s.vision) parts.push(VISION_LABELS[s.vision] || s.vision);
  return parts.join(" · ");
}
