<div align="center">

<img src="docs/assets/icon.svg" alt="dsh-redline" width="64" height="64" />

# dsh-redline

**Point at any element on the page. Your agent fixes the code.**

English · [Português (Brasil)](README.pt-BR.md) · [简体中文](README.zh-CN.md) · [Русский](README.ru.md)

[![npm](https://img.shields.io/npm/v/dsh-redline)](https://www.npmjs.com/package/dsh-redline)
[![downloads](https://img.shields.io/npm/dm/dsh-redline)](https://www.npmjs.com/package/dsh-redline)
[![license](https://img.shields.io/github/license/klaus-2/dsh-redline)](LICENSE)
[![release](https://img.shields.io/github/v/release/klaus-2/dsh-redline)](https://github.com/klaus-2/dsh-redline/releases)
[![discussions](https://img.shields.io/github/discussions/klaus-2/dsh-redline)](https://github.com/klaus-2/dsh-redline/discussions)

<br />

<a href="docs/assets/promo.mp4">
  <img src="docs/assets/demo.gif" alt="dsh-redline — Live Product Showcase" width="840" />
</a>

**Recorded live from the real `dsh-redline` Shadow DOM overlay**

[Watch Full 720p HD Promo Video (MP4)](docs/assets/promo.mp4) · [Interactive Live Reel (`docs/demo/promo.html`)](docs/demo/promo.html)

</div>

---

`dsh-redline` (**Redline Atelier**) is a zero-dependency visual feedback, live CSS workbench, bug micro-repro, and design-review overlay for [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness). Every pin, CSS scrub, A11y auto-fix, vector sketch, and HTTP error trace ships directly to your coding agent as structured, patch-ready context.

```bash
dsh plugin --profile web add dsh-redline
```

## Why Redline Atelier

Describing a UI issue in prose loses the exact pointer. *"The CTA button looks tight and throws an error on double-click"* forces your agent to guess which component, CSS rule, state, or request failed. Redline pins your review directly onto the live DOM node — bundling the CSS selector, React/Vue/Svelte source file & line, computed before/after CSS diffs, micro-repro trace, redacted screenshot, and Figma spec alignment into a single handoff payload your agent can apply on the first pass.

## Product Showcase — Chapter by Chapter

Every interaction in [`docs/assets/promo.mp4`](docs/assets/promo.mp4) and [`docs/assets/demo.gif`](docs/assets/demo.gif) runs directly against the live `dsh-redline` overlay — no static mockups, no faked panels:

| Timecode | Chapter | Real Live Interaction Demonstrated | Shortcut |
| --- | --- | --- | --- |
| `00:00 – 00:03` | **01 · Intro** | Title reveal into the live Redline Atelier workspace | — |
| `00:03 – 00:07` | **02 · Pin & Direct Source Map** | Hover `<PlanCard>` & `<UpgradeButton>` (`UpgradeButton.tsx:42`), drop a pin, type feedback, confirm | `C` |
| `00:07 – 00:12` | **03 · Style Workbench & Box-Model Scrub** | Open Style Studio on `<PlanCard>`, drag-scrub padding live with `Δ` diff counter, force `:hover`, commit | `V` |
| `00:12 – 00:16` | **04 · Optical Ruler & Multi-Element Group** | Inspect `<MetricTile>` (`MetricTile.svelte:28`), hold `Alt` to measure pixel gaps, group multiple targets | `R` · `G` |
| `00:16 – 00:20` | **05 · Micro-Repro Bug Recorder** | Record live clicks + real HTTP `422` / `503` race condition + console error, attach Trace Card straight to a pin | `B` |
| `00:20 – 00:24` | **06 · Live A11y & WCAG Audit** | Scan the live DOM, filter Contrast findings, click **Fix & Pin** to repair contrast live on the page | `A` |
| `00:24 – 00:29` | **07 · Vector Draw Studio & Redact** | Draw a numbered step arrow `(1)`, bend its 3-point bezier handle, blur live API secrets with Mosaic Redact | `D` |
| `00:29 – 00:34` | **08 · Figma Reference Wipe & WCAG Sim** | Split-wipe a Figma spec curtain live over DOM, then switch page Dark Mode & `150%` WCAG Reflow diagnostics | `O` · `S` |
| `00:34 – 00:37` | **09 · Magnetic 6-Slot Dock & Handoff** | Drag the dock smoothly into the frosted `Top Center` magnetic slot, open Pin Ledger & live Agent Handoff Markdown | `L` |
| `00:37 – 00:40` | **10 · Install** | Obsidian Studio closing card with one-command DeepSeek Harness install | — |

> You can also replay the interactive live motion reel locally anytime by running `npm run dev` and opening `http://localhost:3000/promo.html` (with play/pause, timeline scrubber, and instant 10-chapter jump buttons).

## What the Agent Receives

For each pin, Redline attaches one clean, token-budgeted structured block to your next agent turn:

- **Target & Direct Source Map** — HTML tag, ARIA role, accessible label, dimensions, resilient CSS selector, and live React / Vue / Svelte component name + `file:line`
- **Comment & Context** — your review note, template, or voice-dictated feedback
- **Requested Visual Changes** — exact `prop: before → after` live CSS diffs, token suggestions (`var(--token)`), and copyable CSS patch
- **Micro-Repro Trace** — 3–8s filmstrip frames, user click/hover timeline, captured console errors, and failed `4xx`/`5xx` network requests
- **Redacted Screenshots & Vector Callouts** — 2× cropped target captures, Before/After visual diff crops, and numbered sketch step notes with Mosaic/Solid secret redaction

## Key Features

### Spatial Inspection, Source Mapping & Pinning
- **Direct Framework Source Mapping**: Reads React Fiber (`_debugSource` / `_debugOwner`), Vue (`__vnode` / `data-v-inspector`), and Svelte (`__svelte_meta`) metadata right in the hover loupe and composer.
- **Optical Box-Model Ruler (`R`) & `Alt` Distance Meter**: Inspect margin, padding, and flex/grid gaps on hover; hold `Alt` to draw live crimson pixel-gap guides between any two elements.
- **Multi-Element Grouping (`G`)**: Bundle multiple elements into one unified engineering note.
- **Pin Inspector, Ledger (`L`) & Visual Diff**: Filter open/resolved pins, focus-spotlight elements, inspect Before/After visual diffs across reloads, copy CSS patches, or re-anchor stale pins.
- **Voice Dictation & Reference Images**: Dictate notes via Web Speech API or paste reference images directly into the composer.

### Style Workbench & Interactive Box-Model Studio (`V`)
- **Live Drag-to-Scrub Box Model**: Click to type or drag horizontally on Margin and Padding inputs to scrub pixels live, with link-all-sides toggles and `px`/`rem` conversion.
- **Design-Token Awareness**: Suggests matching page `var(--token)` CSS custom properties as you tune colors and spacing.
- **Pseudo-State Forcing**: Force `:hover`, `:focus`, `:focus-visible`, `:active`, and `:disabled` live while editing without losing focus.
- **Visual, Layout & Type/FX Tabs**: Color picker with eyedropper, border/radius, shadow builder, flex/grid controls, typography, and `Ctrl+Z` / `Ctrl+Shift+Z` undo history.

### Micro-Repro Bug Recorder (`B`)
- **3–8s Action + Error Capture**: Records clicks, hovers, DOM mutations, console errors, and failed `4xx`/`5xx` HTTP requests in a rolling buffer with keyframe filmstrip thumbnails.
- **One-Click Pin Attachment**: Click **Stop & Attach** and drop the full interactive trace card directly onto the offending UI element.

### Live A11y & WCAG Overflow Audit (`A`)
- **Whole-Page & Batch `390 + 1440` Audits**: Checks WCAG AA contrast, focus order, `:focus-visible`, heading hierarchy, missing `alt`/CLS dimensions, accessible names, touch targets, and mobile horizontal overflow.
- **1-Click Live Fix & Pin**: Repairs contrast or missing attributes immediately on the live DOM while dropping an attributed Redline pin for your agent.

### Vector Draw Studio & Privacy Redaction (`D`)
- **3-Point Adjustable Vectors & Numbered Step Arrows**: Draw freehand ink, lines, rectangles, ellipses, direct on-canvas text, and numbered step arrows (`1, 2, 3`) linked to structured Step Notes — drag any midpoint handle to curve arrows smoothly, with Smart DOM Snap and `Shift` 15° angle snapping.
- **Blur / Mosaic & Solid Redact**: Censor API keys, emails, tokens, or customer PII right on canvas before screenshots leave the browser.

### Figma Reference Overlay (`O`) & States / WCAG Simulator (`S`)
- **Onion-Skin, Difference Blend & Split Wipe Curtain**: Drop any Figma PNG/SVG mockup onto the page, snap it to an element, nudge with arrow keys (`1px` / `10px`), and drag the live Split Wipe curtain (`⇄`) to verify pixel accuracy.
- **States & WCAG 200% Reflow Simulator**: Toggle page `Light` / `Dark` color schemes (`prefers-color-scheme`), `100%` / `150%` / `200%` WCAG 1.4.4 zoom with live clipped-element & overflow diagnostics, WCAG 1.4.12 Text Spacing, `prefers-reduced-motion`, and responsive viewport widths (`390px`–`1440px`).

### Magnetic 6-Slot Docks, Themes & 8 Languages
- **Dual Magnetic 6-Slot Docks**: Drag the **Main Dock** or **Draw Studio Bar** with frosted landing-slot previews to snap magnetically to `top-left`, `top-center`, `top-right`, `bottom-left`, `bottom-center`, or `bottom-right` (double-click the grip to recenter).
- **3 Built-In Studio Themes**: **Obsidian Studio** (Dark), **Alabaster Paper** (Light), and **High Contrast AAA**.
- **8 Synchronized UI Languages**: English (`en`), Português (Brasil) (`pt-BR`), Español (`es`), Français (`fr`), Deutsch (`de`), 日本語 (`ja`), 简体中文 (`zh-CN`), and Русский (`ru`).

## Install

```bash
dsh plugin --profile web add dsh-redline
dsh web
```

For a private or local checkout:

```bash
dsh plugin --profile web add git+https://github.com/klaus-2/dsh-redline.git
dsh plugin --profile web add ./dsh-redline
```

## Keyboard Shortcuts

| Key | Action |
| --- | --- |
| `C` | **Comment Pin** — click any element to map source & drop a numbered pin |
| `V` | **Style Workbench** — inspect Box Model, design tokens, `:hover` states & edit CSS live |
| `D` | **Draw Studio** — open vector annotation canvas, 3-point arrows & Mosaic Redact |
| `B` | **Bug Micro-Repro** — record a 3–8s click, console & HTTP `4xx`/`5xx` trace |
| `G` | **Group Mode** — select multiple elements and annotate them together |
| `R` | **Optical Ruler** — toggle live Margin / Padding / Flex Gap overlay |
| `A` | **A11y & Overflow Audit** — scan page & apply 1-click live contrast/alt fixes |
| `O` | **Figma Reference Overlay** — mount onion-skin mockup, Diff blend & Split Wipe curtain |
| `S` | **States & WCAG Simulator** — switch Dark/Light mode, 200% Zoom reflow & Text Spacing |
| `L` | **Pin Ledger** — open the filterable drawer of all active & resolved pins |
| `H` | **Show / Hide Pins** — toggle pin markers while keeping the dock visible |
| `Alt` (hold) | **Distance Meter** — measure pixel gaps between hovered elements |
| `Esc` | Cancel current mode, close active drawer/popover, or exit Draw Studio |
| `Enter` / `Ctrl+Enter` | Save note in the composer or pin inspector |
| `Ctrl+Z` / `Ctrl+Shift+Z` | Undo / Redo inside Style Workbench or Draw Studio |

Mode shortcuts can be customized in **Plugin Settings** with modifier support and physical-key handling for non-Latin keyboard layouts.

## Configuration

Open **Redline Settings** in DeepSeek Harness (or `/settings.html` in the standalone playground) to configure:

- **Language & Appearance**: UI language (`Auto` + 8 languages) and theme (`Obsidian Studio`, `Alabaster Paper`, `High Contrast AAA`).
- **Docking**: Independent 6-slot magnetic positions for both the **Main Toolbar** and **Draw Studio Bar**, plus collapsed grip mode.
- **Shortcuts**: Custom keybindings with browser-reserved key protection and duplicate detection.
- **Capture, Repro & Audit**: Screenshot attachment, context padding, capture quality, smart context budget, auto-capture errors, component grouping, and A11y audit element limit (`50–2000`).
- **Comment Templates & Tour**: Manage custom one-click composer templates and replay the interactive Product Tour.

All settings persist in `~/.dsh/redline/settings.json` (or `localStorage` in the standalone demo) and sync live with the injected overlay.

## Security Notes

- The loopback server binds strictly to `127.0.0.1` (default port `47477`, scanning the next 20 ports if busy) and validates `Host` headers so remote origins cannot reach it.
- Private routes require a per-instance secret stored in `~/.dsh/profiles/<profile>/dsh-redline/instance.secret` (mode `0600`) that is never exposed to the page.
- The page overlay communicates solely through a restricted origin-checked message bridge (`/.lr/bridge`) for annotations, sketches, and minimal display state — never exposing cookies, agent telemetry, or host secrets.

## Architecture & Development

Zero third-party runtime dependencies — everything runs on plain Node.js (`>=20`).

```text
src/overlay/
├── index.js              # Overlay entry point, lazy chunk loader, bridge & actions
├── core/                 # Pure logic: store, i18n, dom, geometry, css-engine,
│                         # component-source, color-a11y, audit-engine, draw-engine,
│                         # draw-snap, repro-recorder, reference-overlay, state-simulator,
│                         # baseline-diff, handoff-context, hyperframes, unit tests
├── ui/                   # Modular Shadow-DOM UI: dock, magnetic-dock, reticle,
│                         # composer, style-inspector, draw-studio, audit-drawer,
│                         # reference-overlay, visual-diff, repro-card, pins, pin-ledger
└── styles/
    └── redline.css       # Shadow-DOM design system (Obsidian / Alabaster / AAA)
locale/                   # 8 synchronized locale bundles (en, pt-BR, es, fr, de, ja, zh-CN, ru)
lib/
├── index.js              # Loopback proxy, bridge & settings persistence
├── client.js             # DeepSeek Harness settings UI & chat card plugin
├── overlay.js            # Generated core IIFE bundle (built via build-overlay.mjs)
└── chunks/               # On-demand feature & locale chunks (style, draw, audit, repro, reference, diff)
docs/
├── assets/               # Real-UI 30 FPS promo.mp4 (1280×720) & demo.gif
└── demo/                 # Standalone playground (/), live 30 FPS Hyperframes reel (/promo.html)
                          # & settings preview (/settings.html)
```

### Commands

```bash
npm run build           # Compile src/overlay/* + redline.css + 8 locales → lib/overlay.js + chunks
npm run dev             # Run standalone demo, promo reel & settings server on http://localhost:3000
npm test                # Run unit tests & guest-injection verification
npm run lint            # Syntax-check server, host, client, bridge, and overlay bundle
npm run smoke           # End-to-end proxy, capture & annotation intake smoke test
npm run regression      # Full host, client, and package regression suite
```

> **Note:** `lib/overlay.js` and `lib/chunks/*` are generated by `build-overlay.mjs` — edit files under `src/overlay/` and `locale/` and run `npm run build` rather than editing generated bundles directly.

## Credits

### Contains code from

- **[tencil](https://tencil.dev/)** — legacy overlay design reference (`tencil-overlay.css`, Copyright 2026 Pixel Perfect Agency, Apache-2.0). Full notice: [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md).
- **[html2canvas](https://html2canvas.hertzen.com/)** — `vendor/html2canvas.min.js` (v1.4.1, Copyright 2022 Niklas von Hertzen, MIT) for zero-dependency screenshot crops. Full notice: [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md).

### Inspired by

- **[dsh-web-review](https://github.com/CanglongCl/dsh-web-review)** — the annotation delivery loop attaching feedback to the agent's next turn.
- **[dsh-annotate](https://github.com/BrambleXu/dsh-annotate)** — structured browser-context payloads and update-check patterns.

## License

[MIT](LICENSE)
