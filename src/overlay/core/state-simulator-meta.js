export const INTERACTIVE_STATES = Object.freeze([
  "hover",
  "focus",
  "focus-visible",
  "active",
  "disabled",
]);

export const ZOOM_PRESETS = Object.freeze([1, 1.5, 2]);
export const COLOR_SCHEMES = Object.freeze(["auto", "light", "dark"]);

export const DEFAULT_ENV_SIM = Object.freeze({
  colorScheme: "auto",
  zoom: 1,
  textSpacing: false,
  reducedMotion: false,
});

export function normalizeEnvSim(raw) {
  const src = raw && typeof raw === "object" ? raw : {};
  const colorScheme = COLOR_SCHEMES.includes(src.colorScheme) ? src.colorScheme : "auto";
  const rawZoom = Number(src.zoom);
  const zoom = ZOOM_PRESETS.includes(rawZoom)
    ? rawZoom
    : Number.isFinite(rawZoom) && rawZoom >= 1 && rawZoom <= 2.5
      ? Math.round(rawZoom * 100) / 100
      : 1;
  return {
    colorScheme,
    zoom,
    textSpacing: Boolean(src.textSpacing),
    reducedMotion: Boolean(src.reducedMotion),
  };
}

export function isEnvSimActive(env) {
  const e = normalizeEnvSim(env);
  return e.colorScheme !== "auto" || e.zoom !== 1 || e.textSpacing || e.reducedMotion;
}

export function normalizeForcedStates(list) {
  if (!Array.isArray(list)) return [];
  const out = [];
  for (const item of list) {
    const clean = String(item || "").trim().toLowerCase().replace(/^:/, "");
    if (INTERACTIVE_STATES.includes(clean) && !out.includes(clean)) {
      out.push(clean);
    }
  }
  return out;
}

export function buildPinSimState({ forcedStates = [], envSim = null, reflow = null } = {}) {
  const states = normalizeForcedStates(forcedStates);
  const env = normalizeEnvSim(envSim);
  const envActive = isEnvSimActive(env);
  if (!states.length && !envActive) return null;

  const out = {};
  if (states.length) out.forcedStates = states;
  if (env.colorScheme !== "auto") out.colorScheme = env.colorScheme;
  if (env.zoom !== 1) out.zoom = env.zoom;
  if (env.textSpacing) out.textSpacing = true;
  if (env.reducedMotion) out.reducedMotion = true;
  if (reflow && (reflow.clippedCount > 0 || reflow.horizontalOverflowPx > 0)) {
    out.reflow = {
      clippedCount: Number(reflow.clippedCount) || 0,
      horizontalOverflowPx: Number(reflow.horizontalOverflowPx) || 0,
    };
  }
  return out;
}

export function serializeSimStateForTransport(simState) {
  if (!simState || typeof simState !== "object") return null;
  const states = normalizeForcedStates(simState.forcedStates || []);
  const colorScheme = simState.colorScheme === "dark" || simState.colorScheme === "light" ? simState.colorScheme : null;
  const zoomNum = Number(simState.zoom);
  const zoom = Number.isFinite(zoomNum) && zoomNum > 1 && zoomNum <= 3 ? Math.round(zoomNum * 100) / 100 : null;
  const textSpacing = Boolean(simState.textSpacing);
  const reducedMotion = Boolean(simState.reducedMotion);

  if (!states.length && !colorScheme && !zoom && !textSpacing && !reducedMotion) return null;

  const out = {};
  if (states.length) out.forcedStates = states;
  if (colorScheme) out.colorScheme = colorScheme;
  if (zoom) out.zoom = zoom;
  if (textSpacing) out.textSpacing = true;
  if (reducedMotion) out.reducedMotion = true;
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
  if (s.forcedStates?.length) {
    parts.push(s.forcedStates.map((st) => `:${st}`).join(" "));
  }
  if (s.colorScheme) {
    parts.push(s.colorScheme === "dark" ? "Dark" : "Light");
  }
  if (s.zoom) {
    parts.push(`Zoom ${Math.round(s.zoom * 100)}%`);
  }
  if (s.textSpacing) {
    parts.push("WCAG 1.4.12 Spacing");
  }
  if (s.reducedMotion) {
    parts.push("Reduced Motion");
  }
  return parts.join(" · ");
}
