import { ICONS } from "./icons.js";

const SVG_NS = "http://www.w3.org/2000/svg";

export function el(tag, attrs = {}, children = []) {
  const node = document.createElement(tag);
  if (attrs && typeof attrs === "object") {
    for (const [k, v] of Object.entries(attrs)) {
      if (v == null || v === false) continue;
      if (k === "class" || k === "className") {
        node.className = String(v);
      } else if (k === "text") {
        node.textContent = String(v);
      } else if (k === "style" && typeof v === "object") {
        Object.assign(node.style, v);
      } else if (k === "dataset" && typeof v === "object") {
        for (const [dk, dv] of Object.entries(v)) {
          if (dv != null) node.dataset[dk] = String(dv);
        }
      } else if (k.startsWith("on") && typeof v === "function") {
        node.addEventListener(k.slice(2).toLowerCase(), v);
      } else if (v === true) {
        node.setAttribute(k, "");
      } else {
        node.setAttribute(k, String(v));
      }
    }
  }
  const list = Array.isArray(children) ? children : [children];
  for (const child of list) {
    if (child == null || child === false) continue;
    if (typeof child === "string" || typeof child === "number") {
      node.appendChild(document.createTextNode(String(child)));
    } else {
      node.appendChild(child);
    }
  }
  return node;
}

export function clear(node) {
  if (!node) return;
  while (node.firstChild) node.removeChild(node.firstChild);
}

export function svgIcon(name, size = 16) {
  const svg = document.createElementNS(SVG_NS, "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("width", String(size));
  svg.setAttribute("height", String(size));
  svg.setAttribute("fill", "none");
  svg.setAttribute("stroke", "currentColor");
  svg.setAttribute("stroke-width", "1.8");
  svg.setAttribute("stroke-linecap", "round");
  svg.setAttribute("stroke-linejoin", "round");
  svg.setAttribute("aria-hidden", "true");
  svg.innerHTML = ICONS[name] || ICONS.spark;
  return svg;
}

export function makeDraggable(card, handle, onMoved) {
  if (!card || !handle) return () => {};
  let dragging = false;
  let startX = 0;
  let startY = 0;
  let origLeft = 0;
  let origTop = 0;

  function onDown(ev) {
    if (ev.button !== 0) return;
    if (ev.target.closest("button, input, textarea, select")) return;
    dragging = true;
    const rect = card.getBoundingClientRect();
    startX = ev.clientX;
    startY = ev.clientY;
    origLeft = rect.left;
    origTop = rect.top;
    card.style.right = "auto";
    card.style.bottom = "auto";
    card.style.left = `${origLeft}px`;
    card.style.top = `${origTop}px`;
    window.addEventListener("pointermove", onMove, true);
    window.addEventListener("pointerup", onUp, true);
    ev.preventDefault();
  }

  function onMove(ev) {
    if (!dragging) return;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const w = card.offsetWidth || 320;
    const h = card.offsetHeight || 200;
    const nextLeft = Math.max(8, Math.min(vw - w - 8, origLeft + (ev.clientX - startX)));
    const nextTop = Math.max(8, Math.min(vh - Math.min(h, 80) - 8, origTop + (ev.clientY - startY)));
    card.style.left = `${Math.round(nextLeft)}px`;
    card.style.top = `${Math.round(nextTop)}px`;
    if (onMoved) onMoved(nextLeft, nextTop);
  }

  function onUp() {
    if (!dragging) return;
    dragging = false;
    window.removeEventListener("pointermove", onMove, true);
    window.removeEventListener("pointerup", onUp, true);
  }

  handle.addEventListener("pointerdown", onDown);
  return () => {
    handle.removeEventListener("pointerdown", onDown);
    window.removeEventListener("pointermove", onMove, true);
    window.removeEventListener("pointerup", onUp, true);
  };
}

export function installScrub(labelEl, getVal, setVal, step = 1, onCommit) {
  if (!labelEl) return;
  labelEl.addEventListener("pointerdown", (ev) => {
    if (ev.button !== 0) return;
    const startX = ev.clientX;
    const startVal = Number(getVal()) || 0;
    const stepVal = typeof step === "function" ? Number(step()) || 1 : step;
    let changed = false;
    ev.preventDefault();
    const onMove = (mEv) => {
      const mult = mEv.shiftKey ? 10 : mEv.altKey ? 0.1 : 1;
      const dx = Math.round((mEv.clientX - startX) / 2);
      const next = Math.round((startVal + dx * stepVal * mult) * 100) / 100;
      changed = true;
      setVal(next);
    };
    const onUp = () => {
      window.removeEventListener("pointermove", onMove, true);
      window.removeEventListener("pointerup", onUp, true);
      if (changed && typeof onCommit === "function") onCommit();
    };
    window.addEventListener("pointermove", onMove, true);
    window.addEventListener("pointerup", onUp, true);
  });
}

export function installInputScrub(inputEl, { getVal, setVal, onCommit, step = 1, min = -Infinity, max = Infinity }) {
  if (!inputEl) return;
  const DRAG_THRESHOLD = 3;
  const resolveStep = () => (typeof step === "function" ? Number(step()) || 1 : step);

  inputEl.addEventListener("pointerdown", (ev) => {
    if (ev.button !== 0) return;
    // If already focused for typing, let normal text selection work unless dragged from edge
    const wasFocused = document.activeElement === inputEl || (inputEl.getRootNode && inputEl.getRootNode().activeElement === inputEl);
    if (wasFocused) return;

    const startX = ev.clientX;
    const startVal = Number(getVal()) || 0;
    const stepVal = resolveStep();
    let scrubbing = false;
    let prevCursor = "";

    ev.preventDefault();

    const onMove = (mEv) => {
      const rawDx = mEv.clientX - startX;
      if (!scrubbing && Math.abs(rawDx) < DRAG_THRESHOLD) return;
      if (!scrubbing) {
        scrubbing = true;
        inputEl.classList.add("is-scrubbing");
        prevCursor = document.body.style.cursor;
        document.body.style.cursor = "ew-resize";
      }
      const mult = mEv.shiftKey ? 10 : mEv.altKey ? 0.1 : 1;
      const dx = Math.round(rawDx / 2);
      const rawNext = Math.round((startVal + dx * stepVal * mult) * 100) / 100;
      const clamped = Math.max(min, Math.min(max, rawNext));
      setVal(clamped);
    };

    const onUp = () => {
      window.removeEventListener("pointermove", onMove, true);
      window.removeEventListener("pointerup", onUp, true);
      if (scrubbing) {
        inputEl.classList.remove("is-scrubbing");
        document.body.style.cursor = prevCursor;
        if (typeof onCommit === "function") onCommit();
      } else {
        inputEl.focus();
        if (typeof inputEl.select === "function") inputEl.select();
      }
    };

    window.addEventListener("pointermove", onMove, true);
    window.addEventListener("pointerup", onUp, true);
  });

  inputEl.addEventListener("keydown", (ev) => {
    if (ev.key !== "ArrowUp" && ev.key !== "ArrowDown") return;
    ev.preventDefault();
    const dir = ev.key === "ArrowUp" ? 1 : -1;
    const mult = ev.shiftKey ? 10 : ev.altKey ? 0.1 : 1;
    const cur = Number(getVal()) || 0;
    const rawNext = Math.round((cur + dir * resolveStep() * mult) * 100) / 100;
    const clamped = Math.max(min, Math.min(max, rawNext));
    setVal(clamped);
    if (typeof onCommit === "function") onCommit();
  });
}

export async function copyText(text) {
  const str = String(text || "");
  if (!str) return false;
  try {
    if (navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
      await navigator.clipboard.writeText(str);
      return true;
    }
  } catch {
    // Fallback below
  }
  try {
    const ta = document.createElement("textarea");
    ta.value = str;
    ta.style.position = "fixed";
    ta.style.opacity = "0";
    document.body.appendChild(ta);
    ta.select();
    document.execCommand("copy");
    ta.remove();
    return true;
  } catch {
    return false;
  }
}
