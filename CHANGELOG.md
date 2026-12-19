# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [1.17.0] - 2026-12-19

### Added

- **The Animation Inspector finds and freezes what is moving on the page.** A new "Animation Inspector & Slow-Mo" tool lists every CSS transition, CSS animation and Web Animations API track on the page. It freezes an animation mid-frame, steps one frame at a time, scrubs the timeline, changes the playback rate, arms a catch for the next animation that starts, freezes a frame and picks the element under it, and pins that frame with its computed opacity and transform attached. ([`40e885f`](https://github.com/klaus-2/dsh-redline/commit/40e885f), [`3f576ba`](https://github.com/klaus-2/dsh-redline/commit/3f576ba))

- **The audit reports where the design system is being ignored.** A new "Design System Token Drift" mode reads the page's root design tokens and groups the elements that hardcode a color, spacing, radius, font family or font size outside the token scale, flags values that are near-duplicates of a token, previews the replacement live, and turns the selected findings into a refactoring plan the agent can apply. ([`b644c26`](https://github.com/klaus-2/dsh-redline/commit/b644c26))

- **Component props and state travel with the pin.** In React and Vue development builds, the handoff now carries a compact, secret-redacted summary of the component's current props and state, so the agent edits the branch that is actually rendered. The new "Sanitized component props & state" switch in Settings, under Agent Handoff Quality, turns it off. ([`842c8be`](https://github.com/klaus-2/dsh-redline/commit/842c8be))

- **A recorded interaction can be replayed on the spot.** The repro recorder keeps a replay buffer that repeats the interaction immediately instead of only producing a recording, and the reproduction can be exported as a Playwright test. ([`c9a2cd8`](https://github.com/klaus-2/dsh-redline/commit/c9a2cd8))

- **The style workbench understands utility-first CSS.** When the inspected element uses a utility framework, the workbench proposes class changes instead of raw CSS declarations and reports the breakpoint the change applies to. ([`8fa7e63`](https://github.com/klaus-2/dsh-redline/commit/8fa7e63), [`7c63328`](https://github.com/klaus-2/dsh-redline/commit/7c63328))

- **The reference overlay shows where the two images differ.** The comparison view gains a heatmap blend mode, a pixel match score, the share of the reference that is already aligned and a re-scan that recalibrates after a resize. ([`c0c1fc4`](https://github.com/klaus-2/dsh-redline/commit/c0c1fc4))

- **Requests that fail silently are now caught.** GraphQL, RPC, tRPC and `/api/` calls that return an error inside a successful HTTP response are inspected, and the failing detail is attached to the repro trace with sensitive values redacted. ([`b34837c`](https://github.com/klaus-2/dsh-redline/commit/b34837c))

### Changed

- **The overlay asks the host for work instead of polling for it.** The bridge no longer wakes the host on a fixed interval: it signals only when there is queued work and the host drains the queue in one call, so the page stays quiet while nothing is happening. ([`644a7cd`](https://github.com/klaus-2/dsh-redline/commit/644a7cd))

- **The script injected into the page is smaller.** The client script is minified at build time and the non-English settings panels load as separate chunks, so the bundle injected into every page went from 235 KB to 176 KB before compression. ([`f403486`](https://github.com/klaus-2/dsh-redline/commit/f403486), [`bb1b4bd`](https://github.com/klaus-2/dsh-redline/commit/bb1b4bd))

- **The overlay ships as more, smaller pieces.** The bundle is split into 25 chunks instead of 15, with the shared helpers and the Animation Inspector loaded only when they are needed. ([`2bfb6dc`](https://github.com/klaus-2/dsh-redline/commit/2bfb6dc), [`bb1b4bd`](https://github.com/klaus-2/dsh-redline/commit/bb1b4bd))

- **The audit and pin panels update in place instead of rebuilding themselves.** The drawers keep their DOM, their scroll position and the focus when a finding is resolved, a pin is added or the language changes, so the panel under your cursor no longer jumps. The overlay bundle is rebuilt from source for this release, so these optimizations are part of the installed build. ([`2677919`](https://github.com/klaus-2/dsh-redline/commit/2677919))

- **The audit list keeps up with the fixes you apply.** Resolving a finding removes it from the list and updates the batch counters right away, without a full rescan. ([`7f3e891`](https://github.com/klaus-2/dsh-redline/commit/7f3e891))

- **Webviews that appear later are still picked up.** A mutation observer watches the host page for new webview elements and injects the overlay as soon as they are created, instead of waiting for the next periodic scan. ([`b34b44d`](https://github.com/klaus-2/dsh-redline/commit/b34b44d))

- **Discarding the pending card tells the page exactly which pins are gone.** Clearing the annotations returns the IDs of the removed pins and broadcasts them to the page, so a dismissed card can no longer bring back annotations that were already thrown away. ([`8e037b6`](https://github.com/klaus-2/dsh-redline/commit/8e037b6), [`f4e47ce`](https://github.com/klaus-2/dsh-redline/commit/f4e47ce))

- **Pins are processed in parallel and the same image is stored once.** Up to six pins are handled at the same time and an image shared by pins that are submitted together is written to disk a single time. ([`bb9b004`](https://github.com/klaus-2/dsh-redline/commit/bb9b004))

### Fixed

- **Screenshots on a high-DPI display keep the right scale.** The native frame capture now estimates the device scale from the frame itself, rejects blank uniform-color frames that never showed the page, and uses the same estimate when checking for duplicate screenshots. ([`0d14ed1`](https://github.com/klaus-2/dsh-redline/commit/0d14ed1))

- **Rescanning the page no longer rebuilds the audit panel.** The drawer is updated in place before a scan runs, so the element you had focused keeps the focus and the panel keeps its scroll position. ([`15e8678`](https://github.com/klaus-2/dsh-redline/commit/15e8678))

## [1.16.0] - 2026-12-16

### Added

- **Captures are now encoded as WebP.** Screenshots, crops and repro keyframes are written as WebP at the quality level already configured in the Redline settings, which produces smaller files than the JPEG it replaces, and the plugin falls back to JPEG on browsers that cannot encode WebP. Attached images now reach the agent with a `.webp` extension. ([`12a2b1c`](https://github.com/klaus-2/dsh-redline/commit/12a2b1c))

### Changed

- **The overlay downloads and parses noticeably less.** The overlay is minified at build time and served pre-compressed with Brotli or Gzip, negotiated automatically by the browser, so the core script dropped from about 666 KB to 463 KB raw and travels as roughly 112 KB when Brotli is used. ([`41e01ef`](https://github.com/klaus-2/dsh-redline/commit/41e01ef))

- **The pin ledger opens without waiting for the rest of the tools.** The pin ledger and the pin inspector moved out of the core bundle into a chunk that is warmed in the background as soon as the overlay boots, so opening the list of pins no longer competes with the heavier audit, draw and style tools for the same connection. ([`41e01ef`](https://github.com/klaus-2/dsh-redline/commit/41e01ef))

- **The same screenshot is no longer uploaded twice.** When one image is attached to several pins, or a pin is submitted again, the plugin sends the image once and the host reuses the copy it already stored, so the later submission no longer carries the full image payload. ([`d673bbe`](https://github.com/klaus-2/dsh-redline/commit/d673bbe))

- **Taking several screenshots in a row no longer reconnects to the browser.** Chrome DevTools sessions are pooled for 20 seconds and the target list is cached, so a burst of captures skips the repeated target queries and WebSocket handshakes and returns sooner. ([`c02a889`](https://github.com/klaus-2/dsh-redline/commit/c02a889))

- **The micro-repro recorder no longer stalls the page while recording.** Keyframes are grabbed straight from the tab's video track, downscaled to 360 px on the longest edge and encoded at a lower quality, and each capture waits for an idle moment instead of blocking the page, so the interaction being recorded stays responsive. ([`cba1700`](https://github.com/klaus-2/dsh-redline/commit/cba1700))

- **The style inspector and the design tokens it lists open faster.** The page's stylesheets are indexed once per document instead of being walked again on every interaction, which makes the token list, the hover, focus and active rules and the variables delivered to the agent available sooner without changing the values they report. ([`7191021`](https://github.com/klaus-2/dsh-redline/commit/7191021))

- **Baseline diffs keep their captures and open faster.** Baselines are stored as binary blobs with cached object URLs instead of long data URLs, and the storage upgrade adds the new indexes while leaving previously captured baselines in place. ([`d87c302`](https://github.com/klaus-2/dsh-redline/commit/d87c302))

- **Console errors and network failures are collected once in the repro trace.** The passive error monitor and the micro-repro recorder now share a single telemetry pass over the console and the network instead of each attaching its own listeners, so the same error is no longer reported twice in a recording. ([`f276dfa`](https://github.com/klaus-2/dsh-redline/commit/f276dfa))

## [1.15.1] - 2026-12-15

### Fixed

- **The composer no longer stalls while Redline is active.** The 28ms webview bridge pump previously called the synchronous `webview.getURL()` IPC for every mounted webview on every tick, which could block the UI thread while macOS handled keyboard input. Each guest URL is now cached in a `WeakMap` and refreshed only on webview lifecycle and navigation events, reusing `event.url` on main-frame navigations, caching the `src` fallback before `dom-ready`, and merging the duplicate webview scan into a single DOM query. Thanks to @MaGonglei for the fix. ([`f228147`](https://github.com/klaus-2/dsh-redline/commit/f228147), [`7bb7bcc`](https://github.com/klaus-2/dsh-redline/commit/7bb7bcc), [#15](https://github.com/klaus-2/dsh-redline/pull/15))

## [1.15.0] - 2026-12-13

### Added

- **The style inspector becomes a workbench.** It reads the page's design tokens and offers `var(--token)` replacements for colors, spacing, radii, shadows and font sizes; a contrast card shows WCAG AA and AAA badges for the selected text and applies an accessible fix; and a Flex/Grid studio displays the real column, row and gap geometry with px labels. ([`2edee0f`](https://github.com/klaus-2/dsh-redline/commit/2edee0f))

- **The accessibility audit checks focus, headings and image layout and can scan two viewports at once.** The scanner now flags positive `tabindex` order, buttons with no visible `:focus-visible` styling, skipped or duplicated headings, and images missing width and height; a `390 + 1440` scan groups findings by mobile, desktop or both, and live progress plus a responsive cancel button keep the drawer usable while a large page is analyzed. ([`00e336e`](https://github.com/klaus-2/dsh-redline/commit/00e336e), [`8be5dfa`](https://github.com/klaus-2/dsh-redline/commit/8be5dfa))

- **Drawing snaps to the page and supports redaction and step notes.** Points magnetically snap to the centers, corners and edges of visible DOM elements, with Alt to bypass and a toolbar toggle to disable; a redaction tool blurs, mosaics or blacks out any element or box before the screenshot is captured; and numbered step arrows link to an editable notes list that reaches the agent as a numbered sequence with a redaction count. ([`e8e001e`](https://github.com/klaus-2/dsh-redline/commit/e8e001e), [`945e6b7`](https://github.com/klaus-2/dsh-redline/commit/945e6b7))

- **Screenshots are captured by the browser itself when possible.** The overlay asks the harness to capture the webview or use CDP, falls back to the screen capture stream and only then to html2canvas, so element crops and drawings come from the actual rendered page instead of an approximation. ([`9817424`](https://github.com/klaus-2/dsh-redline/commit/9817424), [`da121bd`](https://github.com/klaus-2/dsh-redline/commit/da121bd))

- **Agent handoff quality is configurable.** Three new switches in the Redline settings panel control smart context budgeting, automatic capture of console and network errors from the 10 seconds before a click, and grouping of pins by component; together they keep smaller contexts, attach the evidence behind a defect and cluster component-level feedback by default. ([`c288551`](https://github.com/klaus-2/dsh-redline/commit/c288551))

- **The demo tour ships as a 1080p60 film.** The showcase video and compressed GIF cover the full annotation-to-agent handoff at 1920×1080 and 60 fps, with a direct download available from the demo page. ([`231ee41`](https://github.com/klaus-2/dsh-redline/commit/231ee41), [`25ead13`](https://github.com/klaus-2/dsh-redline/commit/25ead13), [`c63c8e4`](https://github.com/klaus-2/dsh-redline/commit/c63c8e4))

### Changed

- **The overlay starts with a much smaller script and loads features on demand.** Heavy tools and non-English locales are split into chunks, the main bundle is about a third smaller, audit, draw and other modes load on first use, and idle pre-warming plus hover prefetch make those first opens faster. ([`a79c389`](https://github.com/klaus-2/dsh-redline/commit/a79c389), [`bd5f45f`](https://github.com/klaus-2/dsh-redline/commit/bd5f45f))

- **Large drawing sessions and busy pages stay smooth.** The Draw Studio renders committed marks on a cached offscreen layer and repaints only the dirty active layer, pointer input uses coalesced events, and pins, reticles and audit scans now cache geometry, batch DOM reads before writes and yield to the browser in time slices, so scrolling and dragging keep the overlay responsive. ([`ab98fb2`](https://github.com/klaus-2/dsh-redline/commit/ab98fb2), [`009c14a`](https://github.com/klaus-2/dsh-redline/commit/009c14a), [`8be5dfa`](https://github.com/klaus-2/dsh-redline/commit/8be5dfa))

- **Annotations travel to the session you are looking at.** Pins created before a chat session exists are adopted by the first session that opens the pending card, submissions include the currently viewed session, and changed pin status or comment text updates the card instead of waiting for the count to change. ([`98c1d12`](https://github.com/klaus-2/dsh-redline/commit/98c1d12))

- **Served plugin assets return 304 when unchanged.** Overlay, bridge, chunk and vendor files carry strong ETags and honor `If-None-Match`, so repeated requests are cheap, and the standalone dev server refreshes changed files without a restart. ([`2855d0f`](https://github.com/klaus-2/dsh-redline/commit/2855d0f))

### Fixed

- **Comment and adjustment reviews send focused images.** Comment, adjust and group submissions now attach the tight per-target crop instead of a full viewport screenshot, while draw mode still sends the full sketch; after-shot and pasted reference crops also attach correctly. ([`86014ff`](https://github.com/klaus-2/dsh-redline/commit/86014ff), [`f8700fd`](https://github.com/klaus-2/dsh-redline/commit/f8700fd))

- **Captures no longer hang the pending card.** Capture calls are bounded with timeouts and fall back to the next available engine, pin metadata syncs before the screenshot finishes so the card appears immediately, and a failed feature load returns the overlay to idle instead of trapping a dead mode. ([`da121bd`](https://github.com/klaus-2/dsh-redline/commit/da121bd), [`de3a790`](https://github.com/klaus-2/dsh-redline/commit/de3a790))

- **Re-injected pages no longer duplicate the overlay or break lazy tools.** A boot guard prevents a second dock and pin layer, the chunk loader re-resolves the current runtime so sequential re-injections keep working, and a failed chunk inside a batch no longer blocks the rest of the batch. ([`de3a790`](https://github.com/klaus-2/dsh-redline/commit/de3a790), [`98c1d12`](https://github.com/klaus-2/dsh-redline/commit/98c1d12))

## [1.14.0] - 2026-12-11

### Added

- **A state simulator previews pages under WCAG conditions.** The viewport button opens a States & WCAG Simulator panel with color scheme, zoom (1.4.4), text spacing (1.4.12) and reduced motion toggles, live reflow and clipping diagnostics, and viewport presets from 320px to 2560px with custom widths up to 4000px. ([`0177354`](https://github.com/klaus-2/dsh-redline/commit/0177354))

- **A Figma reference overlay compares a design against the live page.** Load a reference image, align it to a DOM element or by width, adjust onion-skin opacity and a split slider, lock the overlay to the page scroll, and capture the comparison as a pin with the measured pixel deltas. ([`e5c34bb`](https://github.com/klaus-2/dsh-redline/commit/e5c34bb))

- **A before/after visual diff tracks a captured baseline.** The compare tool captures a baseline screenshot of the page, watches for a patch or reload, highlights the changed pixels, computes the difference percentage, and attaches the diff to the pin ledger entry. ([`39d5da0`](https://github.com/klaus-2/dsh-redline/commit/39d5da0))

- **A micro-repro recorder captures a bug with its trace.** The Repro button records 3 to 8 seconds of interactions, console errors and network failures, can clip the browser tab video, and attaches the full trace to the comment so the agent receives what actually happened instead of a description. ([`5137dae`](https://github.com/klaus-2/dsh-redline/commit/5137dae))

- **The overlay now maps React, Vue, Svelte, Astro and custom elements to their source files.** A comment on a component carries the file, line and column, the component name and its owner stack, resolved from React 18 fibers, React 19 RSC stacks, Vue parent components, Svelte metadata or the devtools attributes, and printed in the context delivered to the agent. ([`0db2c46`](https://github.com/klaus-2/dsh-redline/commit/0db2c46))

- **Multi-element grouping captures one annotation for several targets.** Group mode selects multiple elements on the page and submits a single comment that reaches the agent with each element's selector, source map and captured metadata in one structured block. ([`014938b`](https://github.com/klaus-2/dsh-redline/commit/014938b))

- **The toolbar keeps every tool reachable on a narrow screen.** A four tier responsive engine (full, compact desktop, tablet, mobile) hides keyboard hints and labels, switches to icon only buttons, moves secondary tools into a More menu on phones, and keeps the bar and its mode ribbon inside the visible viewport from 240px split panes to 2560px desktops. ([`014938b`](https://github.com/klaus-2/dsh-redline/commit/014938b), [`b43fadc`](https://github.com/klaus-2/dsh-redline/commit/b43fadc))

### Fixed

- **The toolbar and its mode ribbon no longer overflow narrow viewports.** The width chain from the wrapper through the inner container to the mode ribbon now clamps to the visible pane instead of the toolbar's own content, the drag tether no longer extends the document width while hidden, and the ultra-compact mobile layout wraps instead of cutting buttons off at the right edge. ([`60306de`](https://github.com/klaus-2/dsh-redline/commit/60306de))

- **Magnetic dock dragging stays smooth under pointer pressure.** The frame scheduler, pointer capture and compositor-friendly transforms keep the dock, ghost and tether tracking the pointer on high refresh displays, with reduced motion honored throughout. ([`5f9d62c`](https://github.com/klaus-2/dsh-redline/commit/5f9d62c), [`eee608c`](https://github.com/klaus-2/dsh-redline/commit/eee608c))

## [1.13.3] - 2026-12-10

### Fixed

- **Reloading the plugin no longer leaks its loopback server.** The server is registered with `ctx.effect` and closed when the plugin context is disposed, so upgrading or hot-reloading leaves only one Redline instance instead of one listener per reload. Previously each reload kept the old port alive and pages could keep writing annotations into a stale instance. ([`2f657f5`](https://github.com/klaus-2/dsh-redline/commit/2f657f5), [#12](https://github.com/klaus-2/dsh-redline/pull/12))
- **The host no longer disables Redline after a restart.** Runtime status files are now written to `~/.dsh/redline/` instead of the installed package, whose contents the host fingerprints for approval. ([`6f10ea7`](https://github.com/klaus-2/dsh-redline/commit/6f10ea7), [#13](https://github.com/klaus-2/dsh-redline/issues/13))

## [1.13.2] - 2026-12-10

### Fixed

- **Both docks now follow the pointer without sticking or jittering.** Dragging the main toolbar or the Draw Studio bar no longer triggers full-page layout and repaint work on every frame. The bars use a solid surface during the drag and return to glass on release, and an obsolete transition listener can no longer interrupt a new drag. The dock tilt remains consistent from 60 Hz to 300 Hz, and reduced motion is preserved. ([`05ec9ae`](https://github.com/klaus-2/dsh-redline/commit/05ec9ae))

## [1.13.1] - 2026-12-09

### Fixed

- **The overlay no longer burns CPU on high-refresh-rate displays.** Its animation loops ran once per display frame, so a 300 Hz monitor did five times the work of a 60 Hz one; dragging, hover, pins, the drawing canvas and accessibility audit scans are now capped at 60 fps and the product tour at 30 fps, with a trailing frame so the last pointer or scroll position is never dropped. In 300 Hz measurements, frame updates drop by 90% for the tour and 80% for hover, pins and drawing. Thanks to @ylzy-0123 for the report. ([`5a8f3a8`](https://github.com/klaus-2/dsh-redline/commit/5a8f3a8), [#9](https://github.com/klaus-2/dsh-redline/issues/9))

- **The magnetic dock tilt feels the same on every display.** The tilt is now scaled by the time between frames instead of the frame count, so it behaves identically from 60 Hz to 300 Hz. ([`5a8f3a8`](https://github.com/klaus-2/dsh-redline/commit/5a8f3a8), [#9](https://github.com/klaus-2/dsh-redline/issues/9))

- **An idle or hidden overlay stops doing work.** Mouse-move and scroll updates are skipped while the overlay is hidden, minimized or has no pins, the product tour pauses while the tab is in the background, and pending animation frames are cancelled when the overlay is torn down; a hidden overlay now does no frame work at all. ([`5a8f3a8`](https://github.com/klaus-2/dsh-redline/commit/5a8f3a8), [#9](https://github.com/klaus-2/dsh-redline/issues/9))

## [1.13.0] - 2026-12-04

_This release rebuilds the overlay from the ground up. The old toolbar keys keep working, pins and settings survive the update, and no setup step is required._

### Added

- **The overlay gets a vector drawing studio.** Draw mode now runs on a dedicated canvas toolbar with a brush, an eraser, on-canvas text, lines, arrows, rectangles, ellipses and numbered step markers, with undo, redo, a clear button and a send button; the toolbar docks to the left, top, right or above the main dock, and the setting persists. ([`7544ff0`](https://github.com/klaus-2/dsh-redline/commit/7544ff0))

- **The interface speaks eight languages.** German, Spanish, French and Japanese join English, Portuguese, Chinese and Russian across the overlay, the settings panel, the chat card and the release notes dialog, and the language picker lists all of them. ([`7544ff0`](https://github.com/klaus-2/dsh-redline/commit/7544ff0))

- **A page accessibility audit ships in the overlay.** The audit tool scans the hovered element's subtree for contrast, accessible name, image alt, role, target size and horizontal overflow findings, shows them in a drawer, and can apply a suggested contrast or alt-text fix live and pin it as a comment in one click. ([`7544ff0`](https://github.com/klaus-2/dsh-redline/commit/7544ff0))

- **A pin ledger lists every annotation.** The ledger drawer shows all pins with their number, target, comment and status, offers all, open and resolved filters, and jumps to, resolves or deletes a pin from its row. ([`7544ff0`](https://github.com/klaus-2/dsh-redline/commit/7544ff0))

- **The style inspector scrubs values and inspects the box model.** Adjust properties by dragging their value, search the property list, and read the element's typography, visual surface and layout flow sections; grouped multi-element edits confirm through one composer chip. ([`7544ff0`](https://github.com/klaus-2/dsh-redline/commit/7544ff0))

- **Viewport presets get custom widths.** The preview picker accepts any width between 200 and 4000 px, keeps saved widths in the host settings, and the theme cycle button walks dark, light and high contrast. ([`7544ff0`](https://github.com/klaus-2/dsh-redline/commit/7544ff0))

- **A tour introduces the tools on first run.** Four short steps show comment, style, draw and the agent handoff, replay from the settings panel, and localized demos. ([`7544ff0`](https://github.com/klaus-2/dsh-redline/commit/7544ff0))

- **A dev server serves the plugin locally.** `npm run dev` starts the host on a port with the proxy routes the plugin manager expects, easing local testing without the Harness. ([`7544ff0`](https://github.com/klaus-2/dsh-redline/commit/7544ff0))

### Changed

- **The brand mark and the interface colors move to the Redline palette.** The toolbar, cards, buttons and demo pages use the new red primary and the redrawn icon; the demo gallery gains chat card and settings previews. ([`7544ff0`](https://github.com/klaus-2/dsh-redline/commit/7544ff0))

- **The chat card shows the page title and keeps the pending count live.** Cards attach in every capture mode, so a comment made inside the responsive preview or during a capture still reaches the composer. ([`7544ff0`](https://github.com/klaus-2/dsh-redline/commit/7544ff0))

### Fixed

- **Deleting a pin removes it from the chat card, and removing it from the card removes it from the page.** A pin deleted on the page used to keep waiting on the composer card, and a submission after the last deletion could fork a second pending card; a page deletion now sends an explicit cleared signal and the overlay drops pins the card no longer reports. ([`7544ff0`](https://github.com/klaus-2/dsh-redline/commit/7544ff0))

- **Pin numbering restarts after a delivery.** The counter grew for the whole page lifetime, so after a delivery emptied the page the next pin still carried the last number; the number now comes from the pending pins and falls back to 1 once they clear. ([`7544ff0`](https://github.com/klaus-2/dsh-redline/commit/7544ff0))

- **The sketch canvas clears after a successful send and the sketch pin never lands on the page.** A sent sketch used to leave its strokes and a marker pin behind; the canvas now clears only when the annotation and the strokes reach the host, a failed send keeps the strokes and reports the error, and the send button cannot fire twice while a send is running. ([`7544ff0`](https://github.com/klaus-2/dsh-redline/commit/7544ff0))

- **Cross-tab changes to language, theme and toolbar settings reach every open page.** A settings change in one tab applies to the others through the client without waiting for a reload. ([`7544ff0`](https://github.com/klaus-2/dsh-redline/commit/7544ff0))

## [1.12.0] - 2026-12-03

### Added

- **The divider handle now moves the main toolbar, as its tooltip always promised.** Dragging it docks the toolbar in any of six positions (top or bottom, left, center or right) with a live preview while the pointer moves, a plain click steps through the same positions, and a double-click returns it to bottom center. The position is kept for that page and survives a reload. Thanks to @ali952727 for the report. ([`faa855b`](https://github.com/klaus-2/dsh-redline/commit/faa855b), [#7](https://github.com/klaus-2/dsh-redline/issues/7))

- **The main toolbar can get out of the way.** A hide button on the toolbar collapses it into a small grip that a click restores, and dragging the grip restores the toolbar and docks it where you drop it. The settings panel gains a "Toolbar position" choice and a "Hide the main toolbar" switch, which apply to every page that has not made its own choice. Thanks to @ali952727 for the report. ([`faa855b`](https://github.com/klaus-2/dsh-redline/commit/faa855b), [#7](https://github.com/klaus-2/dsh-redline/issues/7))

### Fixed

- **The toolbar tooltips follow the selected language.** The divider, status and show/hide pins tooltips were hardcoded Portuguese, so they read the same in every language; the main toolbar's tooltips are now translated in English, Portuguese, Chinese and Russian. ([`faa855b`](https://github.com/klaus-2/dsh-redline/commit/faa855b), [#7](https://github.com/klaus-2/dsh-redline/issues/7))

- **A toolbar choice made on a page is not undone by the host's settings refresh.** The overlay re-reads the host settings every 2.5 seconds, and that answer carries the default position and visibility; a page that docked or hid the toolbar itself keeps its own choice, and only a page that never chose follows the settings panel. ([`faa855b`](https://github.com/klaus-2/dsh-redline/commit/faa855b), [#7](https://github.com/klaus-2/dsh-redline/issues/7))

## [1.11.0] - 2026-11-29

### Added

- **Deleting a pin offers an Undo.** The deletion toast now carries an Undo action for six seconds that restores the pin with its comment and attachment at the original position and re syncs the host snapshot. ([`ec27601`](https://github.com/klaus-2/dsh-redline/commit/ec27601))

- **A comment can target a `::before` or `::after` pseudo element.** When the pinned element renders visible generated content, the composer offers an element and pseudo target row; the crop stays on the source element, `pin.selector` remains DOM valid, and the context sent to the agent prints the selector with the pseudo suffix. ([`ca6ae60`](https://github.com/klaus-2/dsh-redline/commit/ca6ae60))

- **Every pin records the window context at capture time.** The real frame size and the scroll position ride along with each pin, inside or outside the responsive preview, and the agent context prints a `Window:` line per pin and per group member. ([`f90e986`](https://github.com/klaus-2/dsh-redline/commit/f90e986))

- **Pasting CSS into the inspector fills the recognized adjustments.** A declaration list pasted into the adjust panel comment box applies the properties the inspector knows, expanding `margin`, `padding` and `border` shorthands, and reports the applied and ignored counts; nothing that the manual fields would reject is applied. ([`7baaade`](https://github.com/klaus-2/dsh-redline/commit/7baaade))

- **The inspector color control gains a page eyedropper.** The native `EyeDropper` API is used when available, and a capture based picker that samples any pixel of a full page screenshot serves as the fallback; the picked color applies straight to the property being edited. ([`20704a2`](https://github.com/klaus-2/dsh-redline/commit/20704a2))

- **The ruler brings Tencil's measuring to the overlay.** A toolbar toggle (or `R`) turns on the ruler: holding Alt shows the red Figma style distance guides from the hovered element to its parent, from the comment's element to the hovered one, or from an element picked with an Alt click, with dashed extensions and the measured pixels on the line. The spacing measured with Alt rides along with the comment and can be dropped from the composer chip, and hovering with the ruler on shades the element's margin, padding and flex gap devtools style with the Tailwind utility that sets each value. Ported from Tencil (Apache 2.0, see THIRD-PARTY-NOTICES.md) and replacing the old Alt distance meter. ([`7c1f26a`](https://github.com/klaus-2/dsh-redline/commit/7c1f26a))

- **Holding Shift snaps line and arrow drags to 45 degree steps.** The dragged endpoint locks to the nearest 45 degree direction without losing its length, and the current angle is painted near the endpoint during the drag. ([`594ccd9`](https://github.com/klaus-2/dsh-redline/commit/594ccd9))

## [1.10.1] - 2026-11-25

### Changed

- **The Russian locale reads with one voice.** The two element-click hints use the imperative like the other hints, the drawing colours use parentheses instead of a colon, and `tplEmpty`, `dockPreviewWeight` and `timeoutDesc` lose an ASCII hyphen standing in for a dash and a clipped infinitive. Thanks to @sc5976 for the review and the fix. ([`d498ac1`](https://github.com/klaus-2/dsh-redline/commit/d498ac1), [#6](https://github.com/klaus-2/dsh-redline/pull/6))

- **Two comments name the non-Latin case again.** The `hotkeyMatches` and `shortcutKey` comments say that the physical key wins when no modifier is held and the character is not Latin, which is the branch they implement. ([`d498ac1`](https://github.com/klaus-2/dsh-redline/commit/d498ac1), [#6](https://github.com/klaus-2/dsh-redline/pull/6))

## [1.10.0] - 2026-11-25

### Added

- **The interface is available in Russian.** The overlay, the settings panel, the chat card, the updates dialog, the plugin metadata and the release notes have Russian text, and the language picker offers **Русский**. The host keeps `lang: "ru"` across reloads. Thanks to @sc5976 for the contribution. ([`79b95d3`](https://github.com/klaus-2/dsh-redline/commit/79b95d3), [#5](https://github.com/klaus-2/dsh-redline/pull/5))

- **A Russian README joins the others.** `README.ru.md` sits beside the English, Portuguese and Chinese READMEs, and each README links the rest. ([`79b95d3`](https://github.com/klaus-2/dsh-redline/commit/79b95d3), [#5](https://github.com/klaus-2/dsh-redline/pull/5))

### Fixed

- **Shortcuts work on a non-Latin keyboard layout.** The overlay matched a plain shortcut on the character the key produces, so on a Cyrillic layout the C key produced `с` and comment mode never opened. A plain press whose character is not a Latin letter or digit is now matched by its physical key, and the settings panel records such a press as the Latin key, so a shortcut can also be set from a Cyrillic layout. Latin characters keep their character match, so on a Dvorak layout the physical C key does not fire `c`. ([`79b95d3`](https://github.com/klaus-2/dsh-redline/commit/79b95d3), [`0f8034b`](https://github.com/klaus-2/dsh-redline/commit/0f8034b), [#5](https://github.com/klaus-2/dsh-redline/pull/5))

## [1.9.0] - 2026-11-24

### Added

- **A "What's new" dialog opens once after an update.** When the updated copy first runs, a dialog lists the release notes shipped in the package, in the panel language, and links the release page. While the settings banner is unanswered it also asks for a GitHub star, and an answer given in the dialog or in the banner counts for both. The update row can reopen the notes of the running version. ([`7c99680`](https://github.com/klaus-2/dsh-redline/commit/7c99680))

### Changed

- **Updates install through the Harness plugin manager.** The update row asks the Harness for the latest GitHub release and offers it only once npm serves that version. **Update now** installs that exact version through the plugin manager and the row says when a restart is needed. A copy that was not installed from npm gets a manual-update message instead of an install button. ([`7c99680`](https://github.com/klaus-2/dsh-redline/commit/7c99680))

- **The settings panel no longer waits on the network.** Reading the settings used to check npm for a newer version on every request; the update lookup now has its own route, so the panel loads its settings without it. ([`7c99680`](https://github.com/klaus-2/dsh-redline/commit/7c99680))

### Removed

- **The pnpm held-back warning is gone.** The update row no longer warns when pnpm installs an older version because of `minimumReleaseAge`. A manual `pnpm add` can still hit that limit; `--config.minimumReleaseAge=0` bypasses it. ([`7c99680`](https://github.com/klaus-2/dsh-redline/commit/7c99680))

## [1.8.0] - 2026-11-24

### Added

- **Pin popovers on images show the image details.** Popovers on an `img` target list the source URL, the detected format and the natural versus rendered size, and warn when the file is served larger or smaller than displayed (beyond a 5% tolerance) or when the `alt` attribute is missing. ([`795604b`](https://github.com/klaus-2/dsh-redline/commit/795604b))

- **The responsive preview accepts custom widths.** The preview menu takes a typed width from 200 to 4000 px and keeps up to three saved widths in the host settings. The page writes them through the bridge with a strict one-field whitelist, so no other setting is reachable from a page. ([`a4bb40d`](https://github.com/klaus-2/dsh-redline/commit/a4bb40d))

- **The page audit flags horizontal overflow.** The audit scans up to 3000 elements and reports each outermost element wider than the viewport with its overflow in px, skipping the children of a flagged element. Clicking a finding locates and highlights it on the page. ([`bd69914`](https://github.com/klaus-2/dsh-redline/commit/bd69914))

- **Comments can be dictated by voice.** A microphone button in the composer transcribes speech through the Web Speech API in the overlay language, with live interim text. Browsers without support show no button, and a denied microphone is reported instead of failing silently. ([`5ee7318`](https://github.com/klaus-2/dsh-redline/commit/5ee7318))

- **A guided intro tour introduces the toolbar.** On first use, skippable bubbles walk through the comment, adjust and draw modes and the pending counter. Finishing or skipping is remembered in the settings, and the settings panel can replay the tour on the next injected page. ([`e7a3efe`](https://github.com/klaus-2/dsh-redline/commit/e7a3efe))

- **The hide-pins shortcut is configurable.** The settings panel captures the hide-pins key like the other mode shortcuts, and a key the browser or the app reserves for itself is reported instead of silently dropped. ([`98529d4`](https://github.com/klaus-2/dsh-redline/commit/98529d4))

- **The tour bubble can be dragged anywhere on the page.** The bubble moves with the same drag behavior as the panels, including the drag threshold and viewport clamping. Its buttons stay clickable, and moving to the next step re-anchors the bubble. ([`4064c71`](https://github.com/klaus-2/dsh-redline/commit/4064c71))

- **The settings panel shows a one-time GitHub star banner.** A banner under the header asks for a star on GitHub and opens the repository from its call-to-action button. The answer is remembered in the plugin settings: starring shows a short thank-you and the banner does not return, and the dismiss button hides it for good. The banner's animations ship as a stylesheet inside the panel, so they render wherever the Harness mounts it. ([`92de15a`](https://github.com/klaus-2/dsh-redline/commit/92de15a)) ([`03403f1`](https://github.com/klaus-2/dsh-redline/commit/03403f1)) ([`e6bd55b`](https://github.com/klaus-2/dsh-redline/commit/e6bd55b))

### Changed

- **Inspector number fields can display px or rem.** A unit chip on every numeric field switches the displayed value through the root font size while the applied result stays the same; the choice resets when the adjust panel resets. ([`2b52363`](https://github.com/klaus-2/dsh-redline/commit/2b52363))

- **An idle overlay stops touching the page.** With the overlay hidden and no draft, panel, mode or queued pin, the page MutationObserver, the pin IntersectionObserver and the status poll are suspended; any interaction resumes them. ([`f9c7b57`](https://github.com/klaus-2/dsh-redline/commit/f9c7b57))

- **Captures use less memory after a pin resolves.** Full-size shots are kept only until the pin resolves and are then released down to thumbnails, and the group-capture canvas is dropped when its reuse window expires. ([`1dd22f7`](https://github.com/klaus-2/dsh-redline/commit/1dd22f7))

- **Pasted images decode off the main thread.** Decoding and resizing run in an OffscreenCanvas worker, falling back to the main thread on pages that forbid blob workers. ([`736d2f0`](https://github.com/klaus-2/dsh-redline/commit/736d2f0))

- **Inspector sections build on first expand.** Closed sections defer their controls until opened, and the property filter builds deferred sections before matching. ([`9496c10`](https://github.com/klaus-2/dsh-redline/commit/9496c10))

- **Popover reflows stay out of the page layout.** Popovers contain their layout and paint, and the pin layer renders on its own compositing layer. ([`688eb79`](https://github.com/klaus-2/dsh-redline/commit/688eb79))

### Fixed

- **The intro tour bubble is readable and stays inside the viewport.** The bubble carries its own padding and border, shows the step as dots instead of a squeezed counter, measures its height before placing itself (flipping below the anchor when there is no room above) and appears only once positioned. When the step anchor is hidden, as with the pending counter when nothing is pending, the bubble centres above the toolbar instead of flying to the corner. ([`b1d82b7`](https://github.com/klaus-2/dsh-redline/commit/b1d82b7)) ([`4b55cc8`](https://github.com/klaus-2/dsh-redline/commit/4b55cc8))

- **The adjust panel no longer prints `[object Object]` next to the state chips.** A misplaced closing parenthesis passed the states row's filter options to a chip as a child instead of to the row; the options now reach the row and the states row is filterable again. ([`17e5729`](https://github.com/klaus-2/dsh-redline/commit/17e5729))

- **The updates row no longer shows an `[object Object]` tooltip on hover.** The shared row helper put its description straight into the `title` attribute, and the updates row passes a rendered status block as its description; the helper now sets a tooltip only for plain-text descriptions. ([`48ae364`](https://github.com/klaus-2/dsh-redline/commit/48ae364))

## [1.7.0] - 2026-11-21

### Added

- **A property filter in the inspector.** The adjust panel gains a filter box that narrows the visible rows as you type, matching localized labels and property names case- and accent-insensitively; groups with matches stay open and previous open states are restored when the filter clears. ([`916c688`](https://github.com/klaus-2/dsh-redline/commit/916c688))
- **Edge markers for off-screen pins.** Pins outside the viewport get a compact chip on the nearest edge with a direction arrow, the pin number or the cluster count when neighbouring markers merge into one lane; clicking a chip scrolls the page to the pin and pulses its marker. ([`46475c3`](https://github.com/klaus-2/dsh-redline/commit/46475c3))
- **Capture quality presets.** A settings row picks light, standard or high crops (max edge and JPEG quality pairs, standard unchanged from before) applied to every capture including the before/after pair; the card preview now shows the chosen preset with the estimated weight of the context images. ([`b292b96`](https://github.com/klaus-2/dsh-redline/commit/b292b96))
- **A capture timeout with cancel and a simplified fallback.** Every capture races a configurable timeout (0 waits forever): on timeout the render retries once without images, videos and embeds, and a second timeout reports failure. A persistent toast with a Cancel button (and Esc) aborts the render, and cancelling mid before/after still guarantees the element ends with its committed changes applied. ([`bf20bb1`](https://github.com/klaus-2/dsh-redline/commit/bf20bb1))
- **Identical captures are reused between pins.** Group picking renders the page once per unchanged scroll and viewport and crops every member from that canvas, and the server deduplicates identical shot data URLs into one attachment file that the context references once. ([`459dad1`](https://github.com/klaus-2/dsh-redline/commit/459dad1))
- **The page audit runs in batches with progress.** The audit panel streams chunked results with a progress bar, a cancel button and a configurable element limit (50 to 2000) instead of one synchronous loop; closing the panel or cancelling keeps the partial results with a note. ([`7e587b5`](https://github.com/klaus-2/dsh-redline/commit/7e587b5))
- **A position setting for the drawing dock.** Settings gains a drawing-dock row choosing between the original vertical dock on the left edge (the new default, restoring the pre-v1.5 layout), a vertical dock on the right edge, the horizontal top-center bar, and a horizontal bar at the bottom sitting above the main dock; the choice applies live and persists. ([`cc50c5c`](https://github.com/klaus-2/dsh-redline/commit/cc50c5c)) ([`f86193a`](https://github.com/klaus-2/dsh-redline/commit/f86193a))
- **A context budget warning in the card preview.** The preview shows the context size against the 61440-character budget and lists every pin that the budget would drop, each with a remove button that deletes it from the pending snapshot; the overlay reaps the removal on its next reconcile. ([`b339f5b`](https://github.com/klaus-2/dsh-redline/commit/b339f5b))

### Changed

- **Scroll work is cheaper.** The picker highlight is scheduled once per frame instead of per mousemove event, and pin repositioning is rAF-throttled with an IntersectionObserver so pins far outside the viewport skip the per-event locate and rect work until they approach the screen. ([`c865fa2`](https://github.com/klaus-2/dsh-redline/commit/c865fa2)) ([`46475c3`](https://github.com/klaus-2/dsh-redline/commit/46475c3))

### Fixed

- **Drawing captures no longer composite the drawing canvas twice.** The drawing overlay was drawn onto the capture twice in a duplicated block, doubling its opacity in sent screenshots. ([`bf20bb1`](https://github.com/klaus-2/dsh-redline/commit/bf20bb1))
- **The plugin boots on the current Harness client runtime.** The Harness moved plugin clients to a module-system boot graph; the client now registers through `window.__ModuleLoader__.load` with its package name, loads eagerly via `dsh.client.immediately`, and declares the services (`slots`, `uiConversation`) its settings card and chat node consume. ([`ff50a7e`](https://github.com/klaus-2/dsh-redline/commit/ff50a7e)) ([`0da5f2e`](https://github.com/klaus-2/dsh-redline/commit/0da5f2e)) ([`709accd`](https://github.com/klaus-2/dsh-redline/commit/709accd))
- **Copies of the plugin under a different package name (dev clones) run in isolation.** The plugin identity now comes from its `package.json` name: the secret route, state directories, attachments directory and the attachments serving route follow it, so a dev clone no longer collides with the installed plugin; the annotation `source.kind` stays a stable `dsh-redline` so the chat card and the agent keep matching snapshots. ([`ff50a7e`](https://github.com/klaus-2/dsh-redline/commit/ff50a7e)) ([`0da5f2e`](https://github.com/klaus-2/dsh-redline/commit/0da5f2e)) ([`c2d1206`](https://github.com/klaus-2/dsh-redline/commit/c2d1206)) ([`a90be67`](https://github.com/klaus-2/dsh-redline/commit/a90be67))
- **A plugin reload no longer leaves a second server bound.** Re-applying the plugin closes the previous server before starting the new one, and each bind is confirmed with a boot-id health self-check so a silently duplicated Windows bind is detected and the port advances. ([`ff50a7e`](https://github.com/klaus-2/dsh-redline/commit/ff50a7e))

## [1.6.0] - 2026-11-19

### Added

- **Ctrl/Cmd+Enter saves the comment of an open pin.** The pin popover's comment box confirms with Ctrl+Enter (Cmd+Enter on macOS), running the same save routine as the popover's submit button — the comment is stored, the pin re-enters the queue and the pending snapshot is reposted. Plain Enter keeps inserting a newline, and the comment composer still sends on plain Enter. ([`5e9b6b9`](https://github.com/klaus-2/dsh-redline/commit/5e9b6b9))
- **An eraser tool and keyboard undo for the drawing canvas.** The draw bar gains an eraser between shapes and text: clicking or dragging with it deletes the topmost drawing under the cursor, one undo snapshot per removed item and nothing recorded when the cursor hits empty space. While the canvas is open and focus is not in an input, Ctrl+Z undoes the last drawing mutation and Ctrl+Shift+Z or Ctrl+Y redoes it; the inspector panel keeps its own undo when both are open. ([`779b212`](https://github.com/klaus-2/dsh-redline/commit/779b212))
- **An ancestor trail in the pin popover re-anchors pins with one click.** When the pin's target resolves, the popover lists its ancestors up to and including `<body>` (deepest first, capped at 12 entries) as clickable chips. Clicking a chip re-anchors the pin to that container with the same mutation set as dragging the marker — new selector, cleared stale flag, snapshot rect and offsets at the container's center — then persists and re-renders the panel without posting a snapshot, matching marker drags. Unresolved targets and `canvas:drawing` pseudo-targets show no trail. ([`0a835ac`](https://github.com/klaus-2/dsh-redline/commit/0a835ac))
- **A toggleable layout grid in the design-tool convention.** A toolbar button between the viewport and the eye toggles full-height column bands at 10% opacity with 1px hairline column edges (32 px margins, 24 px gutters, session-only). Clicking the active button again opens a settings panel with columns, gutter (medianiz) and margin steppers plus a fill/outline toggle; outline mode keeps only the hairlines. The grid re-flows on resize, outside pointerdown and Esc close only the settings, and toggling the button off removes the layer, the settings and the resize listener. ([`6efa691`](https://github.com/klaus-2/dsh-redline/commit/6efa691)) redesigned to the reference in ([`b63daa9`](https://github.com/klaus-2/dsh-redline/commit/b63daa9))
- **An Alt-key distance meter between elements.** Holding Alt with the adjust panel or an open pin as the reference draws dashed connectors with px labels for the horizontal and vertical gaps between the nearest facing edges of the reference and whatever is under the cursor, outlining both elements. The mousemove work is rAF-throttled and skips overlay-internal events; releasing Alt, Escape or closing a panel clears everything, and with nothing open a hint explains the feature once per activation. The meter arms even when the focus is inside a panel field. ([`a38ad67`](https://github.com/klaus-2/dsh-redline/commit/a38ad67))
- **Forced pseudo-class states in the inspector.** A States section at the top of the adjust panel adds :hover, :focus and :active toggle chips that preview those states on the page target through emulation: the target gets a marker class and one stylesheet is written with every matching rule whose last selector compound carries the pseudo, rewritten to the marker class. :focus is emulated (never a real focus()), ancestor-pseudo rules and :focus-within are skipped, the marker class may slightly raise specificity, and everything is preview-only — nothing is recorded into pin changes. Closing, confirming or switching targets strips the classes and removes the stylesheet. ([`2c0d448`](https://github.com/klaus-2/dsh-redline/commit/2c0d448))

### Fixed

- **The Alt meter works while the focus is in a panel field.** The Alt branch moved before the global typing guard, so holding Alt arms the meter even when the focus is inside the inspector's comment box or any other input. ([`9b1896e`](https://github.com/klaus-2/dsh-redline/commit/9b1896e))
- **Popovers and menus survive real clicks under the shadow DOM.** The grid settings and the template popup dismissed on every click because document-level targets retarget to the overlay host; they now resolve the event through `composedPath()`, so − / + steppers, template insertion and outside-click dismissal all work with a mouse. ([`b5395e5`](https://github.com/klaus-2/dsh-redline/commit/b5395e5))
- **Draw-bar icons render as icons.** The shapes, color and width chevrons and the send button fell through the icon-markup gate and painted raw SVG source as text, in blobs that intercepted clicks on neighboring tools including the eraser. ([`b5395e5`](https://github.com/klaus-2/dsh-redline/commit/b5395e5)) ([`b2b5d4a`](https://github.com/klaus-2/dsh-redline/commit/b2b5d4a))
- **Smaller interaction fixes.** The ancestor trail chips carry their styled pill look; the States section leads the inspector body instead of clipping at the bottom; the toolbar stacks above dragged panels; pin markers pass clicks through to the canvas while drawing; the toolbar labels and the pending count never wrap. ([`61f2b43`](https://github.com/klaus-2/dsh-redline/commit/61f2b43))

### Changed

- **Interface copy reads cleaner.** The overlay's toasts, hints and tooltips no longer use em dashes; the drawing hint is now "Draw over the page. Esc exits." and the stale-pin warning says "Target not found. The pin is stale. Drag the marker to re-anchor." in all three languages. ([`99b6b98`](https://github.com/klaus-2/dsh-redline/commit/99b6b98))
## [1.5.0] - 2026-11-17

### Added

- **Focus mode dims the page and keeps the selected element interactive.** The pin popover's Focus action puts a spotlight on the target and dims the rest of the page while the element and the page stay interactive. The layer follows scroll and resize, and Esc, closing the bubble, resolving or deleting the pin, closing the panels or hiding the overlay exits it. ([`9d7d8c3`](https://github.com/klaus-2/dsh-redline/commit/9d7d8c3))
- **A dismissible toast confirms copy and resolve/delete actions in the page.** Copying CSS or the selector and resolving or deleting annotations confirm with a toast that stacks in the page overlay, carries its own ✕ and auto-dismisses. The chat card shows a separate inline notice for report export and bulk results, and the draw-sent and saved confirmations use the same stack with their durations. ([`9d7d8c3`](https://github.com/klaus-2/dsh-redline/commit/9d7d8c3))
- **Quick accessibility fixes offer the applicable action on a detected problem.** A failing text-contrast audit proposes a colour that reaches 4.5:1 against the resolved background and a failing image-alt audit proposes alt text. The proposal previews live, Apply records it on the pin so it reaches the agent context and the JSON report, and Discard restores the original. Accessible name, role and target size stay report-only. ([`9d7d8c3`](https://github.com/klaus-2/dsh-redline/commit/9d7d8c3))
- **A page accessibility audit groups the whole page's problems by check type.** A toolbar button scans the page and lists findings grouped by contrast, accessible name, image alt, role and target size, with per-group counts, the element label, the selector and the measured value. Clicking a row scrolls to the element and highlights it; failing contrast and image-alt rows expose the quick fix. The sweep stops at 400 candidates and the panel states how many elements were scanned. ([`9d7d8c3`](https://github.com/klaus-2/dsh-redline/commit/9d7d8c3))
- **Comment templates insert a reusable sentence with one click.** Five built-in templates insert at the caret in the comment composer and in the pin-edit composer. ([`9d7d8c3`](https://github.com/klaus-2/dsh-redline/commit/9d7d8c3))
- **The template list is editable in Settings.** A Comment templates section adds, edits, removes and restores the built-in messages. Custom text is validated and stored by the host, and the composer dropdown picks it up after a restart. ([`bca62bc`](https://github.com/klaus-2/dsh-redline/commit/bca62bc))
- **Duplicate a pin to reuse its comment and adjustments on another element.** The next picked element gets a new pin with its own selector and the comment copied verbatim, with adjustments re-based onto the new target's computed values. The source pin is untouched and the new element is not restyled. ([`9d7d8c3`](https://github.com/klaus-2/dsh-redline/commit/9d7d8c3))
- **The pin bubble warns when a selector matches more than one element.** The warning names the match count and the selector; it changes no behaviour. ([`9d7d8c3`](https://github.com/klaus-2/dsh-redline/commit/9d7d8c3))
- **A preview shows the exact context, images and comments sent to the agent.** The dock renders each section of the pending snapshot as a collapsible block plus the cropped screenshot of every pin. The text is the exact string the delivery attaches, and the secret-gated route stays in the host dock. ([`9d7d8c3`](https://github.com/klaus-2/dsh-redline/commit/9d7d8c3))
- **Select several pins in the card and resolve or delete them at once.** The card gains per-row checkboxes, a selection count and a bulk bar that resolves or deletes the selection through one route. ([`9d7d8c3`](https://github.com/klaus-2/dsh-redline/commit/9d7d8c3))

### Changed

- **The card and the page overlay agree about resolved pins.** The overlay's Resolve reports to the host immediately, the host returns the ids it resolved, and the overlay keeps those pins marked resolved instead of re-sending them. Every mutation of the pending snapshot rebuilds the context and sections the agent receives, so preview and delivery never carry a stale block. ([`9d7d8c3`](https://github.com/klaus-2/dsh-redline/commit/9d7d8c3))
- **The composer templates and drawing toolbar take less space.** Templates collapse into one dropdown and the drawing tools sit in a horizontal bar at the top of the page instead of a tall column at the left edge. ([`58ff666`](https://github.com/klaus-2/dsh-redline/commit/58ff666))
- **The page audit button is now an icon with a tooltip.** ([`481a793`](https://github.com/klaus-2/dsh-redline/commit/481a793))

## [1.4.0] - 2026-11-15

_The theme, hotkey and settings entries below take effect after the dsh restarts
with the updated plugin: the host serves the overlay and the settings panel._

### Added

- **The pin popover shows the target's dimensions.** The line beside the selector reads the element's width and height in pixels live, and falls back to the size captured when the pin was placed once the element is gone. ([`2a316b7`](https://github.com/klaus-2/dsh-redline/commit/2a316b7)) ([`9d7d8c3`](https://github.com/klaus-2/dsh-redline/commit/9d7d8c3))
- **A Copy selector button joins the pin popover actions.** It writes the pin's CSS selector to the clipboard and confirms with a toast; a denied clipboard shows the failure toast instead of failing silently. ([`69c0b3c`](https://github.com/klaus-2/dsh-redline/commit/69c0b3c)) ([`9d7d8c3`](https://github.com/klaus-2/dsh-redline/commit/9d7d8c3))
- **The `H` hotkey shows or hides all pins.** Markers, the pin popover and the comment composer disappear for a clean look at the page, and the toolbar stays as the restore affordance. The key is the new `keys.hidePins` setting (default `h`), re-armed on every settings poll, and the visibility does not persist across reloads. ([`08e96bd`](https://github.com/klaus-2/dsh-redline/commit/08e96bd)) ([`9d7d8c3`](https://github.com/klaus-2/dsh-redline/commit/9d7d8c3))
- **The overlay gains light and high-contrast themes, persisted across sessions.** The settings panel offers the Theme select (Dark, Light, High contrast) and the choice applies on every settings poll without a reload; dark stays the default. The high-contrast theme keeps the dark palette with stronger borders, outlines on interactive elements and brighter text. ([`14bc5b0`](https://github.com/klaus-2/dsh-redline/commit/14bc5b0)) ([`9d7d8c3`](https://github.com/klaus-2/dsh-redline/commit/9d7d8c3))
- **Inspector adjustments are undoable and redoable.** While the adjust panel is open, every property and text edit steps back with Ctrl+Z (or the panel buttons) and forward with Ctrl+Shift+Z or Ctrl+Y; the stacks clear on confirm, cancel or close, a manual row reset clears the redo tail, and committed pin changes keep their per-property reset. ([`9476f31`](https://github.com/klaus-2/dsh-redline/commit/9476f31), [`66e71f7`](https://github.com/klaus-2/dsh-redline/commit/66e71f7), [`cc5de88`](https://github.com/klaus-2/dsh-redline/commit/cc5de88)) ([`9d7d8c3`](https://github.com/klaus-2/dsh-redline/commit/9d7d8c3))
- **Clicking a pin in the chat card scrolls the page to its element.** The guest scrolls smoothly, the existing highlight box marks the target for about two seconds, and a pin whose element is gone does nothing instead of erroring. ([`c62c714`](https://github.com/klaus-2/dsh-redline/commit/c62c714)) ([`9d7d8c3`](https://github.com/klaus-2/dsh-redline/commit/9d7d8c3))
- **Images can be pasted into the comment composer.** A clipboard image is downscaled to at most 1600px (JPEG), shown as a removable preview chip, saved like the other crops, rendered under the pin in the chat card, and surfaced to the agent as a "User-provided image" context line. One image per comment, and anything above 4 MB after downscale is refused with a toast. Pasting plain text keeps the normal text input. ([`5a54113`](https://github.com/klaus-2/dsh-redline/commit/5a54113)) ([`9d7d8c3`](https://github.com/klaus-2/dsh-redline/commit/9d7d8c3))

### Fixed

- **The pending-annotations details panel paints its background again.** It depended on a design-system variable the conversation subtree does not resolve, which left the open panel fully transparent over the chat; it now uses the same background as the dock capsule, and the settings selects follow suit. ([`116d722`](https://github.com/klaus-2/dsh-redline/commit/116d722)) ([`9d7d8c3`](https://github.com/klaus-2/dsh-redline/commit/9d7d8c3))
- **Inspecting an `svg` element no longer inflates the inspector header.** The header chip labels the element by tag name, and the `svg` label was being parsed as icon markup, creating an empty default-sized svg inside the chip; strings are now parsed as icons only when they come from the icon table verbatim. ([`ba37097`](https://github.com/klaus-2/dsh-redline/commit/ba37097)) ([`9d7d8c3`](https://github.com/klaus-2/dsh-redline/commit/9d7d8c3))
- **Popovers paint above the pin markers again.** The pin layer out-ranked the adjust panel and the pin popover, so markers floated over the panel wherever the page had pins near it. ([`5bd954e`](https://github.com/klaus-2/dsh-redline/commit/5bd954e)) ([`9d7d8c3`](https://github.com/klaus-2/dsh-redline/commit/9d7d8c3))
- **The inspector footer's Cancel button keeps readable text in the dark theme.** The label used the surface token as its color on the surface background, leaving the text nearly invisible. ([`9ef16c6`](https://github.com/klaus-2/dsh-redline/commit/9ef16c6)) ([`9d7d8c3`](https://github.com/klaus-2/dsh-redline/commit/9d7d8c3))
- **Token suggestions wrap onto their own line below the color control.** The suggestions shared the line with the control at their full content width and pushed the color swatch and hex field off the panel edge. ([`d7536e9`](https://github.com/klaus-2/dsh-redline/commit/d7536e9)) ([`9d7d8c3`](https://github.com/klaus-2/dsh-redline/commit/9d7d8c3))

## [1.3.1] - 2026-11-15

### Changed

- **Package metadata rebuilt for plugin-directory search.** The npm description now leads with the product terms ("visual feedback & design review for DeepSeek Harness") instead of the old element-level phrasing; keywords expand from 8 to 20 covering the queries plugin directories actually match on (element picker, CSS inspector, screenshot, coding agent, vibe coding). The README opening paragraph now names the product category up front, in all three languages. ([`9d7d8c3`](https://github.com/klaus-2/dsh-redline/commit/9d7d8c3))

## [1.3.0] - 2026-11-15

This release moves the annotation card into the conversation. The chat renders
it in the turn of the message the annotations belong to, the row that repeated
the same annotations next to that message is gone, and the annotations reach
the conversation the composer is showing.

_The new card placement shows up after the dsh restarts with the updated
plugin: the chat renders the card from the client half of the plugin._

### Added

- **The annotation card is rendered by the chat itself.** The card appears in the turn of the message the annotations belong to, with the comment, the target and the crop of every marked element, and the plugin no longer draws a card above the composer by patching the chat DOM. The row the chat added on its own, repeating the same annotations next to the message, is gone. ([`de9af5f`](https://github.com/klaus-2/dsh-redline/commit/de9af5f)) ([`9d7d8c3`](https://github.com/klaus-2/dsh-redline/commit/9d7d8c3))

### Fixed

- **The card sits above the message it belongs to.** It used to render below the user bubble, inside the "Análise concluída" block of the turn. ([`afa24af`](https://github.com/klaus-2/dsh-redline/commit/afa24af)) ([`9d7d8c3`](https://github.com/klaus-2/dsh-redline/commit/9d7d8c3))

- **The annotations reach the conversation the composer is showing.** The pending card used to target the last session the turn tail happened to report, and a fresh chat never renders one, so the annotations went to the global pending path instead of the open conversation. ([`63435dd`](https://github.com/klaus-2/dsh-redline/commit/63435dd)) ([`9d7d8c3`](https://github.com/klaus-2/dsh-redline/commit/9d7d8c3))

- **The crops wait for the host to identify itself.** The card asked for the images before the host confirmed its identity and threw the first answer away, so a crop could stay missing. The card waits for the identification now and shows the image when the host answers. ([`4434bf4`](https://github.com/klaus-2/dsh-redline/commit/4434bf4)) ([`9d7d8c3`](https://github.com/klaus-2/dsh-redline/commit/9d7d8c3))

- **A long section text reaches the card whole.** A section can be longer than the limit the client applied, so the disclosure was cut without a word; the bound belongs to the host's context budget. ([`3d17860`](https://github.com/klaus-2/dsh-redline/commit/3d17860)) ([`9d7d8c3`](https://github.com/klaus-2/dsh-redline/commit/9d7d8c3))

- **The in-app update only goes through the host plugin manager.** The plugin's own install route could land a copy while the profile kept the dependency the manager refuses, and every later update stayed stuck on the old version. The route is gone: the panel asks the host's plugin manager and, when there is none or it refuses the bundle, it says to update from npm by hand. ([`7385972`](https://github.com/klaus-2/dsh-redline/commit/7385972)) ([`9d7d8c3`](https://github.com/klaus-2/dsh-redline/commit/9d7d8c3))

## [1.2.3] - 2026-11-14

### Added

- **Drawn lines and arrows can be curved and reshaped after they are placed.** Selecting a line or arrow shows handles at its ends and a midpoint handle that bends the stroke, and the midpoint stays on the curve while it is dragged. Rectangles, ellipses, text and step markers show handles to move or resize them, and a new shape is selected as soon as it is drawn so it can be adjusted immediately. ([`c6560d5`](https://github.com/klaus-2/dsh-redline/commit/c6560d5)) ([`9d7d8c3`](https://github.com/klaus-2/dsh-redline/commit/9d7d8c3))

### Fixed

- **Viewport width presets reset the zoom to 100%.** Picking 375 px, 768 px or 1280 px after a zoom step no longer keeps the previous zoom, so the page renders at the chosen width without an unexpected scale. ([`c6560d5`](https://github.com/klaus-2/dsh-redline/commit/c6560d5)) ([`9d7d8c3`](https://github.com/klaus-2/dsh-redline/commit/9d7d8c3))
- **The viewport menu stays on screen and closes when the viewport changes.** The menu is clamped inside the window, repositions on resize and scroll, and closes when a viewport option is applied, so it does not remain open off screen at larger zoom levels. ([`c6560d5`](https://github.com/klaus-2/dsh-redline/commit/c6560d5)) ([`9d7d8c3`](https://github.com/klaus-2/dsh-redline/commit/9d7d8c3))
- **Viewport presets and zoom apply to pages opened outside the harness browser panel.** The overlay applies the width and zoom to the page body, so the preview changes on proxied pages when the host cannot resize the guest frame. ([`c6560d5`](https://github.com/klaus-2/dsh-redline/commit/c6560d5)) ([`9d7d8c3`](https://github.com/klaus-2/dsh-redline/commit/9d7d8c3))

## [1.2.2] - 2026-11-14

_The overlay comes back after a reload in the harness browser panel, and the pages served through the local preview render again._

### Added

- **Client operations carry high-resolution timestamps.** The client stamps every lifecycle event with `HH:mm:ss.SSS` and reports the elapsed time of each injection split between fetching the sources and running the bundle in the guest. The lines stay in the console and in `window.__LR_LOGS__`, and the host keeps a rolling buffer of them that `GET /.lr/status` returns under `trace`, so a slow start can be measured from outside the app. ([`9d7d8c3`](https://github.com/klaus-2/dsh-redline/commit/9d7d8c3))

### Fixed

- **The overlay survives page reloads and F5 in the harness browser.** A reload rebuilds the guest document while the `<webview>` element stays the same, so the client kept marking that element as already injected and never attached the overlay again. The client now resets its injection state on `did-start-loading`, `dom-ready`, `did-navigate` and `did-navigate-in-page`, arms its fallback timers for every document instead of only for the first one, and checks in the guest that the overlay actually landed before it calls the injection done. ([`9d7d8c3`](https://github.com/klaus-2/dsh-redline/commit/9d7d8c3))

- **Proxied pages render with their styles, scripts and images.** A page opened through `/p/<target>` has every subresource rewritten to `/.lr/proxy/<target>`, and the auth gate refused all of them because it accepted only the instance secret, which a browser never holds. The page's own `lr_session` cookie was read after that gate, so a real browser received a 200 HTML document and 401 for everything it references and showed a white screen. The gate now accepts an established session for the proxy prefix. A request with no cookie or a forged one is still refused, and every route outside the proxy still requires the secret. ([#1](https://github.com/klaus-2/dsh-redline/issues/1)) ([`9d7d8c3`](https://github.com/klaus-2/dsh-redline/commit/9d7d8c3))

- **A guest that cannot show the overlay stops working on it.** A failing injection was retried without end, which filled the host log with diagnostics and rewrote the status file twice a second for as long as the page stayed open. The client now counts the attempts it spends inside the guest, pauses once that budget is gone, and resumes on the next document, so a page that cannot carry the overlay costs a bounded amount of work. ([`9d7d8c3`](https://github.com/klaus-2/dsh-redline/commit/9d7d8c3))

- **The suite fetches a proxied subresource the way a browser does.** The proxy checks attached the instance secret to every request, so they stayed green while every real browser was red. The proxy section now also fetches a stylesheet and an image with only the page cookie, and asserts that no credential, a forged cookie, and a cookie presented to a route outside the proxy are all still refused. ([#1](https://github.com/klaus-2/dsh-redline/issues/1)) ([`9d7d8c3`](https://github.com/klaus-2/dsh-redline/commit/9d7d8c3))

## [1.2.1] - 2026-11-13

_The overlay and the bridge come back in the harness browser panel after the dsh restarts with the updated plugin._

### Fixed

- **The overlay appears again in the harness browser panel.** Since the dsh 0.2.2-rc.3 the browser panel creates its guest with the lease token in the `src` attribute and navigates it with `loadURL()`, so the attribute keeps saying `about:blank#<lease>` for the whole life of the guest. The client read the page's url from that attribute and refused to inject the overlay into every guest the panel renders. It now reads the guest's own url and falls back to the attribute for the carriers that do not expose one, so the overlay, the bridge and the pins come back in the panel while a guest that has not navigated yet still waits for its page. ([`9d7d8c3`](https://github.com/klaus-2/dsh-redline/commit/9d7d8c3))
- **The final live test now covers the client half.** The regression above shipped because the served-path checks never exercised the client that injects into webviews. The final test runs the real client against a stub webview shaped like the harness guest, so a client that cannot inject into the panel fails the release instead of shipping. ([`9d7d8c3`](https://github.com/klaus-2/dsh-redline/commit/9d7d8c3))

### Changed

- **The group mode reads like the rest of the overlay.** Picked elements keep the solid accent outline instead of a washed dashed rectangle, and each pick shows its order in a small badge so a multi-select is legible; the badge moves inside the element when there is no room above it. ([`9d7d8c3`](https://github.com/klaus-2/dsh-redline/commit/9d7d8c3))
- **The preview-width control is a button with a menu instead of a select.** The button shows the active preset (or "Largura total") and turns accent while a preset is applied; the menu lists the fixed presets and the zoom steps, marks the active one, and follows the dropdown language the draw tools already use. ([`9d7d8c3`](https://github.com/klaus-2/dsh-redline/commit/9d7d8c3))

## [1.2.0] - 2026-11-13

This release expands the review toolkit: the inspector suggests the site's
design tokens, adjusted pins produce an applicable CSS patch and capture the
before and after of the change, one comment covers a group of elements, the
page previews at fixed widths, the pin popover audits accessibility, and the
pending annotations export as a report.

_The new toolbar controls and popover sections appear after the dsh restarts
with the updated plugin: the host serves the overlay the installed version
carries._

### Added

- **The style inspector suggests the site's own design tokens.** When a color, spacing, typography or radius field holds a value that matches a CSS custom property defined on the page, the inspector offers chips with the matching `var(--token)` names, and choosing one records the token reference instead of the literal value, so the fix keeps following the design system. ([`2ec6c4f`](https://github.com/klaus-2/dsh-redline/commit/2ec6c4f)) ([`9d7d8c3`](https://github.com/klaus-2/dsh-redline/commit/9d7d8c3))

- **Adjusted pins produce a CSS patch the agent can apply directly.** The recorded changes build a `selector { property: value; }` block: the pin popover copies it to the clipboard, and the context the agent receives renders the same block under "Requested CSS", keeping token references as written instead of resolved values. ([`07f9340`](https://github.com/klaus-2/dsh-redline/commit/07f9340)) ([`9d7d8c3`](https://github.com/klaus-2/dsh-redline/commit/9d7d8c3))

- **Pins whose element disappears are marked stale instead of drifting silently.** A page that re-renders under a pinned marker used to leave the marker floating at its old position with no sign the target was gone. The overlay re-resolves each pin's selector when the page mutates, repositions the markers that still resolve, dims the ones that no longer do and warns in the popover, and dragging a stale marker re-anchors it to the element under the drop point. ([`9b58eeb`](https://github.com/klaus-2/dsh-redline/commit/9b58eeb)) ([`9d7d8c3`](https://github.com/klaus-2/dsh-redline/commit/9d7d8c3))

- **The pending annotations export as a Markdown or JSON report.** Two buttons in the pending card download every annotation the host holds, each with its target, selector, comment, recorded adjustments and screenshot paths, so the feedback moves into issues and chats outside the harness. The report covers pending annotations only; delivered ones are gone from the snapshot. ([`d9e0c4f`](https://github.com/klaus-2/dsh-redline/commit/d9e0c4f)) ([`9d7d8c3`](https://github.com/klaus-2/dsh-redline/commit/9d7d8c3))

- **One comment covers a group of elements.** Picking several elements in group mode files them as one annotation with a single comment, and the agent context renders the group as one numbered section listing every member's own selector and screenshot, so repeating the same request across five buttons stops costing five separate pins. Groups live on one page; navigating away clears them with the rest of the page's annotations. ([`c51715e`](https://github.com/klaus-2/dsh-redline/commit/c51715e)) ([`9d7d8c3`](https://github.com/klaus-2/dsh-redline/commit/9d7d8c3))

- **The page previews at fixed widths, and pins record the width they captured.** A toolbar picker constrains the page to 375, 768 or 1280 pixels and centers it, pins created under a preset record that width, and the agent context names it, so layout problems that only appear in one width band survive into the review. Pages using `100vw` units or fixed-position navigation do not honor the constraint. ([`3726a81`](https://github.com/klaus-2/dsh-redline/commit/3726a81)) ([`9d7d8c3`](https://github.com/klaus-2/dsh-redline/commit/9d7d8c3))

- **The pin popover audits the element for five common accessibility problems.** Opening a pin checks text contrast against the effective background, the accessible name, `alt` on images, an explicit or implicit role and the 24-pixel minimum target size, and each row reports pass, fail, warn, unknown or not applicable, so the reviewer gets an objective second read without leaving the overlay. ([`ff4e680`](https://github.com/klaus-2/dsh-redline/commit/ff4e680)) ([`9d7d8c3`](https://github.com/klaus-2/dsh-redline/commit/9d7d8c3))

- **Adjusted pins capture the before and after of the change.** Confirming adjustments saves two crops of the marked region, one with the original styles and one with the live adjustments applied, and the agent context lists both image paths, so the agent sees the exact visual effect the reviewer asked for instead of inferring it from property pairs. ([`f7172ff`](https://github.com/klaus-2/dsh-redline/commit/f7172ff)) ([`9d7d8c3`](https://github.com/klaus-2/dsh-redline/commit/9d7d8c3))

## [1.1.0] - 2026-11-12

This release hardens everything the plugin shares with the pages it reviews and
files annotations more carefully. Review storage is now private to each site,
and annotations saved before this release are not carried over: pins and panel
positions are discarded the first time each site loads after updating.

### Added

- **Each site's annotations stay private to that site.** Pins and panel positions used to live in Web Storage keys shared by every page the plugin served, so a reviewed site could read or overwrite the annotations left on another one. The keys are now derived from the page's origin and path, the overlay purges keys that belong to other pages when it loads, and the host derives the same keys from the target it serves, so the overlay and the host can never disagree about where a page's annotations live. Pins and panel positions saved before this release are discarded on the first visit to each site after updating; drawings are kept in the host store and survive. ([`bd4b392`](https://github.com/klaus-2/dsh-redline/commit/bd4b392)) ([`9d7d8c3`](https://github.com/klaus-2/dsh-redline/commit/9d7d8c3))

### Changed

- **The context that reaches the agent is bounded once.** A snapshot with many pins could hand the agent more text than the session budget. The delivery now fits the annotations into one budget, drops whole comments that no longer fit and names how many were dropped instead of trimming silently. ([`fc0412d`](https://github.com/klaus-2/dsh-redline/commit/fc0412d)) ([`9d7d8c3`](https://github.com/klaus-2/dsh-redline/commit/9d7d8c3))
- **The setup docs and the translated readmes match the shipped plugin.** The setup steps, the security notes and the Português (Brasil) and 简体中文 readmes had drifted from the current behavior. All three languages carry the same sections now, and a package check fails the suite when the sections drift again. ([`85731cb`](https://github.com/klaus-2/dsh-redline/commit/85731cb)) ([`9d7d8c3`](https://github.com/klaus-2/dsh-redline/commit/9d7d8c3))

### Fixed

- **Unquoted attributes and srcset candidates are rewritten too.** The HTML rewriter only handled quoted attribute values, so pages built with `href=/search?q=1` kept unproxied links and a srcset candidate whose URL contains a comma was split at the wrong place. The rewriter covers quoted and unquoted values with the WHATWG tokenizer's `=` handling now, ends srcset candidates at the comma that follows the URL, and an unterminated quote no longer eats the markup that follows it. ([`56de6c2`](https://github.com/klaus-2/dsh-redline/commit/56de6c2)) ([`9d7d8c3`](https://github.com/klaus-2/dsh-redline/commit/9d7d8c3))
- **Pins stay where they were placed when the page is scrolled.** Saved pins were positioned with page coordinates that shifted with the scroll position, so a restored marker could land away from its element. Markers now anchor in viewport coordinates and land exactly where the pin was placed. ([`be8239e`](https://github.com/klaus-2/dsh-redline/commit/be8239e)) ([`9d7d8c3`](https://github.com/klaus-2/dsh-redline/commit/9d7d8c3))
- **A pin leaves the page only when the host no longer holds it.** The overlay removed every queued pin as soon as any delivery happened after they were created, so an unrelated message wiped annotations that were never sent. Queued pins are removed by id now, only when the host reports that id delivered, and stay on the page otherwise. ([`fdb979e`](https://github.com/klaus-2/dsh-redline/commit/fdb979e)) ([`9d7d8c3`](https://github.com/klaus-2/dsh-redline/commit/9d7d8c3))
- **The comment text survives the page moving the draft.** Repositioning the page rebuilt the draft popover from scratch and cleared the text being typed. The draft now moves without being rebuilt. ([`c223cf4`](https://github.com/klaus-2/dsh-redline/commit/c223cf4)) ([`9d7d8c3`](https://github.com/klaus-2/dsh-redline/commit/9d7d8c3))
- **Annotations are filed under the session that was active when they arrived.** The session was read after the screenshot was saved, so a snapshot submitted while the user switched chats could attach to the wrong conversation. The session is captured before the first await now. ([`8eed93f`](https://github.com/klaus-2/dsh-redline/commit/8eed93f)) ([`9d7d8c3`](https://github.com/klaus-2/dsh-redline/commit/9d7d8c3))
- **The plugin keeps its state in the profile that installed it.** The host derived the profile directory from a fixed desktop path, so a web-profile install shared state with the desktop profile, including the instance secret. The directory is now derived from where the package is installed, with an environment override for tests. ([`54c426b`](https://github.com/klaus-2/dsh-redline/commit/54c426b)) ([`9d7d8c3`](https://github.com/klaus-2/dsh-redline/commit/9d7d8c3))
- **Every overlay and card string follows the language setting.** The remaining hardcoded Portuguese strings in the card (element labels, the crop label, the attachment notice) resolved through the locale tables now, and the overlay, panel and card tables are checked against the translation files so a missing key fails the suite. ([`1107073`](https://github.com/klaus-2/dsh-redline/commit/1107073)) ([`9d7d8c3`](https://github.com/klaus-2/dsh-redline/commit/9d7d8c3))
- **Proxying on the session-relative route stays on the reviewed site.** A request path that resolved outside the site being reviewed, through dot segments or backslashes, was proxied to that other target. The branch refuses anything whose resolved origin differs from the session's site now. ([`7107323`](https://github.com/klaus-2/dsh-redline/commit/7107323)) ([`9d7d8c3`](https://github.com/klaus-2/dsh-redline/commit/9d7d8c3))
- **A page cannot name where its screenshot crops are written.** The submission accepted a page-supplied screenshot path and deleted the file it named. The host derives the path itself now, ignores what the page sent, and deletes only the file it wrote. ([`70088a1`](https://github.com/klaus-2/dsh-redline/commit/70088a1)) ([`9d7d8c3`](https://github.com/klaus-2/dsh-redline/commit/9d7d8c3))
- **The card identifies the host before it sends anything.** The card scanned loopback ports and trusted whatever answered them. The host is verified by name and port before authentication now, and an unidentified host fails closed instead of being trusted. ([`4a68929`](https://github.com/klaus-2/dsh-redline/commit/4a68929)) ([`9d7d8c3`](https://github.com/klaus-2/dsh-redline/commit/9d7d8c3))
- **License notices survive the comment stripper.** The shipped-source stripper dropped legal notices from public files. It keeps them now and strips only its declared targets, and the package suite parses every shipped script so silent corruption fails the suite. ([`4332172`](https://github.com/klaus-2/dsh-redline/commit/4332172)) ([`9d7d8c3`](https://github.com/klaus-2/dsh-redline/commit/9d7d8c3))

## [1.0.25] - 2026-11-10

### Changed

- **The update check asks the npm registry only.** The row also asked GitHub for the release notes, which no longer had a reader, and that API answers 403 once an unauthenticated caller spends its sixty requests an hour. The release page button still carries the notes. ([`a481542`](https://github.com/klaus-2/dsh-redline/commit/a481542)) ([`9d7d8c3`](https://github.com/klaus-2/dsh-redline/commit/9d7d8c3))

### Fixed

- **The update row no longer claims an update worked when it did not.** A release the panel could not name as a version was refused silently, so clicking "Update now" did nothing at all. A host that refuses or cancels the update named nothing as installed either, and the row now says what the host said instead of reporting a version that never landed. A settings change that failed to reach the host no longer leaves the "Saved" banner on screen over a value that was never written. ([`a481542`](https://github.com/klaus-2/dsh-redline/commit/a481542)) ([`9d7d8c3`](https://github.com/klaus-2/dsh-redline/commit/9d7d8c3))
- **The update now goes through the host's own update API.** Installing a tarball URL as the dependency left the profile with a dependency the host refuses to update, which locked the plugin out of its own update path. The host's update API replaces the installed copy and keeps the dependency saved under its own name. A profile that still holds the old tarball dependency is repaired by the update itself, which installs the version with pnpm and rewrites the dependency as a registry spec. ([`a481542`](https://github.com/klaus-2/dsh-redline/commit/a481542)) ([`9d7d8c3`](https://github.com/klaus-2/dsh-redline/commit/9d7d8c3))
- **A settings change made over an unreadable panel is refused.** When the service could not be read, the panel showed the default settings as if they were the ones in use, and saving a change wrote those defaults over the real settings. The panel now refuses the save and says the settings could not be read. ([`a481542`](https://github.com/klaus-2/dsh-redline/commit/a481542)) ([`9d7d8c3`](https://github.com/klaus-2/dsh-redline/commit/9d7d8c3))
- **The update check no longer says "no releases published" when it never ran.** A refused or unreachable update check left the row reading as if the registry had been asked and had nothing to offer. The row now reports the failed check, and the same applies to a settings read the host refused. ([`a481542`](https://github.com/klaus-2/dsh-redline/commit/a481542)) ([`9d7d8c3`](https://github.com/klaus-2/dsh-redline/commit/9d7d8c3))
- **The version that landed is the version the row names.** An install that landed a version other than the one that was asked for was reported as a failure, so a successful install looked like a broken one. The route names the version that is on disk, and the row keeps saying which one was asked for when pnpm holds a release back. ([`a481542`](https://github.com/klaus-2/dsh-redline/commit/a481542)) ([`9d7d8c3`](https://github.com/klaus-2/dsh-redline/commit/9d7d8c3))
- **An install that stops making progress says so.** An install that ran past its bound was reported with a line of pnpm output that read like a network problem. The row now says the install was stopped, and a second install asked for while the first one runs is refused instead of writing the same profile at the same time. ([`a481542`](https://github.com/klaus-2/dsh-redline/commit/a481542)) ([`9d7d8c3`](https://github.com/klaus-2/dsh-redline/commit/9d7d8c3))

## [1.0.24] - 2026-11-09

### Fixed

- **The proxied page no longer receives review text.** The inline config no longer broadcasts the saved drawings, and an inline guard that runs before `window.__LR__` is defined removes the legacy `lr-drawings` and `lr-drawings:*` keys and the off-page pin and panel keys from both `sessionStorage` and `localStorage`. The bridge relay purges the legacy drawing keys again when it loads, so a page script that re-creates them after the guard does not keep them for the next page. Drawings now live only in memory in the overlay; the only repository of saved drawings is the host store behind the instance secret. ([`7afc873`](https://github.com/klaus-2/dsh-redline/commit/7afc873)) ([`9d7d8c3`](https://github.com/klaus-2/dsh-redline/commit/9d7d8c3))
- **Panel positions are tab-scoped now.** The saved position of a panel followed every tab of the same site through a key shared across tabs; positions live in `sessionStorage` per tab now and survive that tab's reloads. ([`7afc873`](https://github.com/klaus-2/dsh-redline/commit/7afc873)) ([`9d7d8c3`](https://github.com/klaus-2/dsh-redline/commit/9d7d8c3))

## [1.0.23] - 2026-11-08

### Changed

- **The bridge is rate limited.** Pages that a browser served from this origin can annotate, and third-party content proxied on this origin could hammer that channel. The bridge keeps a per-origin token bucket (60 tokens, 10/s) and answers `429` when a page bursts past it. ([`d212d2d`](https://github.com/klaus-2/dsh-redline/commit/d212d2d)) ([`9d7d8c3`](https://github.com/klaus-2/dsh-redline/commit/9d7d8c3))
- **`annotations.submit` from the bridge caps the pins at 40.** The pending snapshot stays small and cheap to render no matter what a page sends. The bridge is an annotation channel; pages with third-party content delivered through the proxy can annotate, and the context labels everything as untrusted page evidence. ([`d212d2d`](https://github.com/klaus-2/dsh-redline/commit/d212d2d)) ([`9d7d8c3`](https://github.com/klaus-2/dsh-redline/commit/9d7d8c3))

### Fixed

- **The OPTIONS preflight answers under the gate's authority.** It used to echo a CORS grant to any origin that asked; now it answers `204` with the CORS echo only when the request carries the secret or comes from the app origin, and every other preflight gets a bare `401` with no CORS headers. ([`d212d2d`](https://github.com/klaus-2/dsh-redline/commit/d212d2d)) ([`9d7d8c3`](https://github.com/klaus-2/dsh-redline/commit/9d7d8c3))
- **The bridge drain drops messages beyond the batch of 20 per tick no more.** A queue larger than the batch used to lose the excess; the drain now takes at most 20 messages per tick and leaves the rest queued, so the next 200 ms tick picks them up and every `send()` promise resolves. ([`d212d2d`](https://github.com/klaus-2/dsh-redline/commit/d212d2d)) ([`9d7d8c3`](https://github.com/klaus-2/dsh-redline/commit/9d7d8c3))

## [1.0.22] - 2026-11-08

### Fixed

- **The instance secret never reaches the page any more.** The plugin used to hand the secret to every page it injected the overlay into, so any script on that page could read it and call the private API: the review data, the screenshots, the settings and the control routes. The secret now stays in the host, and the page talks to it through a limited message bridge. The bridge carries four messages and no more: submit the annotations, save the drawings, read the narrow state the overlay draws (language, delivery, pending ids, settings) and report a diagnostic. Every other route still answers `401` to the page, the bridge never hands the session id back, and the state the page reads is a projection, not the raw status: the agent ticker (tool arguments, agent text) stays in the host. The overlay itself no longer calls the private API at all: it has no secret, no header and no secret in a URL, only the bridge. The server also answers only for its own host names, so a name that resolves to 127.0.0.1 (DNS rebinding) cannot reach it. The page authenticates to the bridge with the `Origin` header, which a browser sets and a script cannot forge; that origin also carries pages the plugin proxies from third-party sites, so the bridge stays an annotation channel and never a data channel. ([`2d0f883`](https://github.com/klaus-2/dsh-redline/commit/2d0f883)) ([`9d7d8c3`](https://github.com/klaus-2/dsh-redline/commit/9d7d8c3))
- **The overlay loads again in a page the host serves.** `/.lr/overlay.js` and `/.lr/bridge.js` are static assets with no review data in them, so they are served the way the vendored html2canvas already was: a `<script>` tag cannot carry a header, and the secret requirement kept the overlay from loading at all. ([`2d0f883`](https://github.com/klaus-2/dsh-redline/commit/2d0f883)) ([`9d7d8c3`](https://github.com/klaus-2/dsh-redline/commit/9d7d8c3))
- **The page keeps its own settings.** The client used to overwrite the page config when it injected the overlay, which dropped the language and the hotkeys. The config is merged now, and the settings reach the overlay in both modes. ([`2d0f883`](https://github.com/klaus-2/dsh-redline/commit/2d0f883)) ([`9d7d8c3`](https://github.com/klaus-2/dsh-redline/commit/9d7d8c3))
- **A page cannot wipe the pending annotations.** Submitting an empty annotation set through the bridge left the snapshot alone; the user discards it from the card. ([`2d0f883`](https://github.com/klaus-2/dsh-redline/commit/2d0f883)) ([`9d7d8c3`](https://github.com/klaus-2/dsh-redline/commit/9d7d8c3))
- **The comments say where they come from.** A comment is now described as the text the Redline overlay captured on the page, and the guidance asks the agent to apply it together with the user's own request, never in place of it. ([`2d0f883`](https://github.com/klaus-2/dsh-redline/commit/2d0f883)) ([`9d7d8c3`](https://github.com/klaus-2/dsh-redline/commit/9d7d8c3))

## [1.0.21] - 2026-11-08

### Added

- **The comment, pin, and adjust popovers can be moved anywhere on the screen.** Grabbing a panel's header bar drags it wherever you want, the position survives a reload and a resize, and a double-click on the header puts the panel back where it first appeared. ([`d959d61`](https://github.com/klaus-2/dsh-redline/commit/d959d61)) ([`9d7d8c3`](https://github.com/klaus-2/dsh-redline/commit/9d7d8c3))

## [1.0.20] - 2026-11-08

### Fixed

- **The update row survives the plugin being reloaded.** Installing a new version takes the plugin's host half down for a moment, and the row then said the service was unreachable and showed a version number it had invented. It now remembers the version it installed, asks for the restart instead of showing an error, and never shows a version it does not know. ([`6da07c8`](https://github.com/klaus-2/dsh-redline/commit/6da07c8)) ([`9d7d8c3`](https://github.com/klaus-2/dsh-redline/commit/9d7d8c3))

## [1.0.19] - 2026-11-08

### Fixed

- **The update check no longer fails when GitHub's hourly quota runs out.** The row asked GitHub for the latest release, and that API answers 403 once an unauthenticated caller spends its sixty requests an hour, so the row could say the check had failed even with a release waiting. The version now comes from the registry, which says what can actually be installed and has no such quota; the release notes are read from GitHub on a best effort basis, and a blocked notes request no longer breaks the check. ([`dc695b3`](https://github.com/klaus-2/dsh-redline/commit/dc695b3)) ([`9d7d8c3`](https://github.com/klaus-2/dsh-redline/commit/9d7d8c3))

## [1.0.18] - 2026-11-08

### Fixed

- **The update row keeps the release page link.** It only appeared while an update was waiting, so a plugin that was already up to date had no way to reach the notes of the version it was running. ([`80b4969`](https://github.com/klaus-2/dsh-redline/commit/80b4969)) ([`9d7d8c3`](https://github.com/klaus-2/dsh-redline/commit/9d7d8c3))

## [1.0.17] - 2026-11-08

### Fixed

- **The update goes through the host, so a broken package never reaches your profile.** The plugin used to install the new version with its own `pnpm` call, which meant the host never checked the package it had just installed. A release missing a file the host reads (the bundle patch) was installed anyway and broke the dsh on the next start. The update goes through the host's plugin manager now, the same way the host's own plugins do, and falls back to the plugin's own route only where there is no managed profile. ([`3ed7b8d`](https://github.com/klaus-2/dsh-redline/commit/3ed7b8d)) ([`9d7d8c3`](https://github.com/klaus-2/dsh-redline/commit/9d7d8c3))
- **The update row only offers a release the registry already has.** A release can reach GitHub before it reaches npm; offering it then failed the install for a reason that had nothing to do with your profile. ([`3ed7b8d`](https://github.com/klaus-2/dsh-redline/commit/3ed7b8d)) ([`9d7d8c3`](https://github.com/klaus-2/dsh-redline/commit/9d7d8c3))
- **The update row names the failure instead of the install's progress.** The message it showed was the first line of the install log, pnpm's own progress, so a refused install looked like a network problem. It now shows the line the host refused on. ([`3ed7b8d`](https://github.com/klaus-2/dsh-redline/commit/3ed7b8d)) ([`9d7d8c3`](https://github.com/klaus-2/dsh-redline/commit/9d7d8c3))

### Removed

- **The "Release notes" link in the update row.** It opened a panel that only appeared while an update was waiting, so it looked broken, and the release page button next to it already carries the notes. ([`ed161b2`](https://github.com/klaus-2/dsh-redline/commit/ed161b2)) ([`9d7d8c3`](https://github.com/klaus-2/dsh-redline/commit/9d7d8c3))

## [1.0.16] - 2026-11-08

### Fixed

- **Update now works on profiles that enforce a package age policy.** The in-app update runs `pnpm add` in the user's profile, and a profile with a minimum release age (or a lockfile entry for a package published in the last 24 hours) made that install fail with a supply-chain policy error. The update passes `minimumReleaseAge=0` and `minimumReleaseAgeStrict=false` for its own install now, so it updates the plugin it was asked to update and nothing else. ([`784957b`](https://github.com/klaus-2/dsh-redline/commit/784957b)) ([`9d7d8c3`](https://github.com/klaus-2/dsh-redline/commit/9d7d8c3))

## [1.0.15] - 2026-11-08

### Fixed

- **Screenshots work again.** The overlay loads the vendored html2canvas with a plain `<script src>`, which cannot carry the instance secret; since v1.0.14 that request was rejected and every screenshot failed to capture. The vendored library under `/.lr/vendor/` is a public MIT asset with no review data in it, so it is served without the secret again. Every other `/.lr/*` route keeps the instance-secret requirement and the restricted origins. ([`fc6a4b7`](https://github.com/klaus-2/dsh-redline/commit/fc6a4b7)) ([`9d7d8c3`](https://github.com/klaus-2/dsh-redline/commit/9d7d8c3))

## [1.0.14] - 2026-11-08

### Changed

- **The protected loopback contract shipped again with the full security notes.** The loopback server keeps the instance secret and the restricted origins; this release republishes it so the install notes describe the whole contract. ([`9e407ab`](https://github.com/klaus-2/dsh-redline/commit/9e407ab)) ([`9d7d8c3`](https://github.com/klaus-2/dsh-redline/commit/9d7d8c3))

## [1.0.13] - 2026-11-07

### Fixed

- **The loopback server no longer serves review data and screenshots to anyone who can reach 127.0.0.1.** The host creates a random 32-byte instance secret on first boot and keeps it in the profile (`~/.dsh/profiles/<profile>/dsh-redline/instance.secret`, mode 0600). Every `/.lr/*` route except the public health probe requires it now, as a header, a `Bearer` token, or a `key` query parameter for image loads. Requests without it get `401` and no CORS headers, so a page on any other site can neither read the review data nor drive the control routes. No more `access-control-allow-origin: *`: a response echoes the caller's origin only when the request carries the valid secret, and unauthenticated answers carry no CORS headers at all. The secret travels over the authenticated Harness connection: the client reads it from `GET /api/dsh-redline.secret`, the same authenticated channel the dsh uses for plugin routes, and hands it to the overlay it injects into the harness browser. The secret file itself stays inside the profile and is not served. ([`202a8ce`](https://github.com/klaus-2/dsh-redline/commit/202a8ce)) ([`9d7d8c3`](https://github.com/klaus-2/dsh-redline/commit/9d7d8c3))
- **The in-app update survives a reboot.** The update installed with the `pnpm` found on `PATH`; the harness ships its own runtime pnpm, so the install did not survive the next restart. The update goes through the runtime pnpm the harness itself uses now. ([`6f398ea`](https://github.com/klaus-2/dsh-redline/commit/6f398ea)) ([`9d7d8c3`](https://github.com/klaus-2/dsh-redline/commit/9d7d8c3))

## [1.0.12] - 2026-11-07

### Fixed

- **The updates row no longer overflows the settings panel.** A long release note pushed the row past the panel width. The row wraps now, and the release notes open inside the same panel instead of under the row. ([`c06f788`](https://github.com/klaus-2/dsh-redline/commit/c06f788)) ([`9d7d8c3`](https://github.com/klaus-2/dsh-redline/commit/9d7d8c3))

## [1.0.11] - 2026-11-07

### Fixed

- **The plugin manager shows the name and the description.** The plugin did not declare the locale service, so the metadata carried by `locale/<lang>.json` never reached the manager and the entry showed up blank. ([`ceec973`](https://github.com/klaus-2/dsh-redline/commit/ceec973)) ([`9d7d8c3`](https://github.com/klaus-2/dsh-redline/commit/9d7d8c3))

## [1.0.10] - 2026-11-07

### Fixed

- **A profile install resolves the locale files and the manifest.** The package only exported its main entry, so `dsh-redline/locale/<lang>.json` and `dsh-redline/package.json` could not be read from an installed copy. Both subpaths are exported now. ([`9e96ee3`](https://github.com/klaus-2/dsh-redline/commit/9e96ee3)) ([`9d7d8c3`](https://github.com/klaus-2/dsh-redline/commit/9d7d8c3))

## [1.0.9] - 2026-11-07

### Fixed

- **The inspector rows and the pending counter follow the language.** They looked up their translation by passing the Portuguese label as the key, so they fell back to the untranslated text. They resolve through the `prop.*` and pending keys now, which every language carries. ([`6603e2f`](https://github.com/klaus-2/dsh-redline/commit/6603e2f)) ([`9d7d8c3`](https://github.com/klaus-2/dsh-redline/commit/9d7d8c3))

## [1.0.8] - 2026-11-07

### Fixed

- **The draft comment placeholder follows the language setting.** It was hardcoded in English while the rest of the overlay translated. ([`55f98ef`](https://github.com/klaus-2/dsh-redline/commit/55f98ef)) ([`9d7d8c3`](https://github.com/klaus-2/dsh-redline/commit/9d7d8c3))

## [1.0.7] - 2026-11-07

### Added

- **In-app updates, Composer Plus style.** When a newer release exists, the Updates row offers Update now: the host fetches the release files from the version tag, stages and verifies them, swaps them into the plugin directory and reports installed, with a restart of the dsh to load it. Local development copies (a `.git` in the plugin directory) are refused with a git-pull note. ([`633aec1`](https://github.com/klaus-2/dsh-redline/commit/633aec1)) ([`9d7d8c3`](https://github.com/klaus-2/dsh-redline/commit/9d7d8c3))

### Fixed

- **Settings actually load from disk now.** The host used `readFileSync` without importing it, so every boot silently fell back to defaults and the language, hotkeys and screenshot padding reset on each restart. ([`633aec1`](https://github.com/klaus-2/dsh-redline/commit/633aec1)) ([`9d7d8c3`](https://github.com/klaus-2/dsh-redline/commit/9d7d8c3))

## [1.0.6] - 2026-11-07

### Fixed

- **The adjust inspector and the draw dock follow the language setting.** Property labels (text color, background, font, weight, line height, letter spacing and the rest) were hardcoded in Portuguese and looked up by their own text; they resolve through the locale keys now, the dock tooltips re-render on a language change, and the counter, restored-pins and delivered toasts are locale-driven. ([`b7f7eac`](https://github.com/klaus-2/dsh-redline/commit/b7f7eac)) ([`9d7d8c3`](https://github.com/klaus-2/dsh-redline/commit/9d7d8c3))

## [1.0.5] - 2026-11-07

### Added

- **Changing the language in the settings now applies to the live overlay.** The overlay resolved its language once per page load and kept it until the page reloaded; the status poll carries the configured language now and the toolbar labels, titles, hotkey chips and pending counter re-render when it changes. The pending counter, restored-pins toast and delivered toast are locale-driven instead of hardcoded Portuguese. ([`8f7c84d`](https://github.com/klaus-2/dsh-redline/commit/8f7c84d)) ([`9d7d8c3`](https://github.com/klaus-2/dsh-redline/commit/9d7d8c3))

## [1.0.4] - 2026-11-07

### Fixed

- **Internal server errors no longer masquerade as CORS failures.** The catch-all error response omitted the `Access-Control-Allow-Origin` header, so a failing route surfaced in the app console as a blocked cross-origin request instead of the real 500. Error responses carry the CORS header now and the underlying error is logged to the host console. ([`1d42baa`](https://github.com/klaus-2/dsh-redline/commit/1d42baa)) ([`9d7d8c3`](https://github.com/klaus-2/dsh-redline/commit/9d7d8c3))

## [1.0.3] - 2026-11-07

### Fixed

- **The overlay resets after the annotations are delivered.** Sent pins stayed on the page as dimmed markers with their popovers; the delivery event now clears the queued pins, the draft popover and the highlight, so the overlay starts clean for the next review. ([`f901e33`](https://github.com/klaus-2/dsh-redline/commit/f901e33)) ([`9d7d8c3`](https://github.com/klaus-2/dsh-redline/commit/9d7d8c3))
- **The delete button closes the pin popover.** It removed the pin but left the comment panel open on screen. ([`f901e33`](https://github.com/klaus-2/dsh-redline/commit/f901e33)) ([`9d7d8c3`](https://github.com/klaus-2/dsh-redline/commit/9d7d8c3))

## [1.0.2] - 2026-11-07

### Fixed

- **The card's send button delivers with an empty composer, with or without composer-plus.** The send path only carried the annotations when the composer draft was non-empty; with an empty draft it fell back to a conversation call that, outside composer-plus, queued the message instead of starting the turn, leaving the pins pending. The prompt is written into the composer through the native value setter plus an input event and submitted through the shell now, with the conversation call kept only as a reported fallback. ([`2399a15`](https://github.com/klaus-2/dsh-redline/commit/2399a15)) ([`9d7d8c3`](https://github.com/klaus-2/dsh-redline/commit/9d7d8c3))

## [1.0.1] - 2026-11-07

### Added

- **The plugin manager shows Redline with its icon and description.** The list reads `meta.title` and `meta.description` from the plugin locales and an `icon` path from the package manifest; the npm tarball ships the icon file. ([`cbea413`](https://github.com/klaus-2/dsh-redline/commit/cbea413)) ([`9d7d8c3`](https://github.com/klaus-2/dsh-redline/commit/9d7d8c3))

## [1.0.0] - 2026-11-06

First public release.

### Added

- **Point at any element on the page and comment on it.** Hover highlight on any page rendered by the harness browser; the pin captures the selector, role, text and a cropped screenshot of exactly the marked region, with an adjustable context padding. Per-pin comments edit in place and support resolve, reopen and delete. The overlay design system is derived from [tencil](https://tencil.dev/) (Apache-2.0, modified; see [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md)). ([`e9702aa`](https://github.com/klaus-2/dsh-redline/commit/e9702aa)) ([`9d7d8c3`](https://github.com/klaus-2/dsh-redline/commit/9d7d8c3))
- **Adjust styles live with rollback.** The inspector covers colors, typography, size, spacing, borders, constraints, shadow and transform, with drag-to-scrub numbers, presets, linked box-model and radius edits and a per-row reset; every tweak records as `before → after` and Esc rolls it back. ([`e9702aa`](https://github.com/klaus-2/dsh-redline/commit/e9702aa)) ([`9d7d8c3`](https://github.com/klaus-2/dsh-redline/commit/9d7d8c3))
- **Annotations reach the agent as structured context.** Confirming collects the pins into a card above the composer; sending attaches the snapshot to the next message of the viewed session, rendered natively in the chat, with reconciliation between the card and the page overlay. ([`e9702aa`](https://github.com/klaus-2/dsh-redline/commit/e9702aa)) ([`9d7d8c3`](https://github.com/klaus-2/dsh-redline/commit/9d7d8c3))
- **A free annotation canvas sketches over the whole page.** Brush, lines, arrows, rectangles, ellipses, numbered step markers, text typed directly on the canvas, five colors, three stroke widths, undo and redo, and a selection mode that moves or deletes any drawing. One click sends the full page to the chat with every drawing composited into the screenshot. ([`1ae66f9`](https://github.com/klaus-2/dsh-redline/commit/1ae66f9)) ([`9d7d8c3`](https://github.com/klaus-2/dsh-redline/commit/9d7d8c3))
- **Review modes are exclusive.** Comment, adjust and draw never run at the same time; entering one leaves the others, and deselecting a tool returns to the canvas selection. ([`aacdd1d`](https://github.com/klaus-2/dsh-redline/commit/aacdd1d)) ([`9d7d8c3`](https://github.com/klaus-2/dsh-redline/commit/9d7d8c3))
- **Works out of the box.** The overlay ships in English, Português (Brasil) and 简体中文, html2canvas is vendored so installs need no build step, and a settings page inside the harness settings covers language, hotkeys, screenshot padding and the update check. ([`5fdc41f`](https://github.com/klaus-2/dsh-redline/commit/5fdc41f)) ([`9d7d8c3`](https://github.com/klaus-2/dsh-redline/commit/9d7d8c3))
