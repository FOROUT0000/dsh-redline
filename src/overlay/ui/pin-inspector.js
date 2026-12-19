import { el, clear, svgIcon, makeDraggable, copyText } from "./dom-builder.js";
import { locate, ancestorTrail, quickLabel, cssPath } from "../core/dom.js";
import { inspectElementSource, frameworkDisplayName, hasSourceInfo } from "../core/component-source.js";
import { formatSnapshotEntries } from "../core/component-props.js";
import { placePopover, roundPx } from "../core/geometry.js";
import { buildCssPatch } from "../core/css-patch.js";
import { auditElement, imageFormatHint, imageScaleNote } from "../core/color-a11y.js";
import { formatReferenceDeltaSummary } from "../core/reference-overlay-meta.js";
import { formatSimStateSummary } from "../core/state-simulator-meta.js";

export function createPinInspector(root, { store, t, actions }) {
  let card = null;
  let activePinId = null;
  let renderContentFn = null;
  let cleanupDrag = null;
  let previewRevert = null;

  function revertPreview() {
    if (previewRevert) {
      previewRevert();
      previewRevert = null;
    }
  }

  function close() {
    revertPreview();
    if (cleanupDrag) {
      cleanupDrag();
      cleanupDrag = null;
    }
    if (card) {
      card.remove();
      card = null;
    }
    activePinId = null;
    renderContentFn = null;
  }

  function open(pinId) {
    if (card && card.isConnected && activePinId === pinId && renderContentFn) {
      renderContentFn();
      return;
    }
    close();
    const state = store.getState();
    const pin = state.pins.find((p) => p.id === pinId);
    if (!pin) return;

    const initialTarget = pin.selector ? locate(pin.selector) : null;
    let editingComment = false;
    let currentPin = pin;
    let currentLiveTarget = initialTarget;
    let currentCopyableSource = "";
    let currentPatchCss = "";
    let currentMatchedBaseline = null;

    let lastCrumbsKey = null;
    let lastSourceKey = null;
    let lastReproKey = null;
    let lastDiffKey = null;
    let lastImgKey = null;
    let lastA11yKey = null;

    activePinId = pinId;

    card = el("section", {
      class: "rl-card",
      role: "dialog",
      "aria-label": t("pinNumberLabel", "Pin #{n}", { n: pin.index || "" }),
    });

    const titleEl = el("div", { class: "rl-pop-title" });
    const subEl = el("div", { class: "rl-pop-sub" });
    const spotlightBtn = el("button", {
      class: "rl-icon-btn",
      type: "button",
      title: t("spotlight", "Toggle Focus Spotlight"),
      onClick: () => {
        const latest = store.getState().pins.find((p) => p.id === pinId);
        if (!latest) return;
        actions.toggleSpotlight(latest.id);
        syncChrome(latest);
      },
    }, [svgIcon("focus", 15)]);

    const duplicateBtn = el("button", {
      class: "rl-icon-btn",
      type: "button",
      title: t("duplicate", "Duplicate pin"),
      onClick: () => {
        const latest = store.getState().pins.find((p) => p.id === pinId);
        if (latest) actions.duplicatePin(latest.id);
      },
    }, [svgIcon("duplicate", 14)]);

    const closeBtn = el("button", {
      class: "rl-icon-btn",
      type: "button",
      title: t("close", "Close"),
      onClick: () => {
        close();
        store.setState({ selectedPinId: null, spotlightPinId: null });
      },
    }, [svgIcon("close", 15)]);

    const head = el("div", { class: "rl-pop-head" }, [
      el("div", { class: "rl-pop-title-wrap" }, [titleEl, subEl]),
      el("div", { class: "rl-pop-actions" }, [spotlightBtn, duplicateBtn, closeBtn]),
    ]);

    const body = el("div", { class: "rl-pop-body" });

    // Persistent body section slots (updated granularly in-place — zero clear(body))
    const crumbsSlot = el("div", { class: "rl-breadcrumbs", style: { display: "none" } });
    const sourceSlot = el("div", { style: { display: "none" } });

    // Persistent Comment Note view + inline editor (draft-safe across refreshes)
    const noteTextEl = el("div", {
      style: { fontSize: "12.5px", color: "var(--rl-text)", whiteSpace: "pre-wrap" },
    });
    const noteViewCard = el("div", { class: "rl-diag-card" }, [
      el("div", { class: "rl-diag-head" }, [
        el("span", { text: t("note", "Feedback Note") }),
        el("button", {
          class: "rl-icon-btn",
          type: "button",
          title: t("editNote", "Edit comment"),
          onClick: () => {
            editingComment = true;
            noteTextarea.value = currentPin?.comment || "";
            syncNoteSection(currentPin, true);
            noteTextarea.focus();
          },
        }, [svgIcon("edit", 14)]),
      ]),
      noteTextEl,
    ]);
    const noteTextarea = el("textarea", { class: "rl-textarea", rows: "3" });
    const noteEditWrap = el("div", { style: { display: "none", flexDirection: "column", gap: "8px" } }, [
      el("div", { class: "rl-textarea-shell" }, [noteTextarea]),
      el("div", { style: { display: "flex", justifyContent: "flex-end", gap: "6px" } }, [
        el("button", {
          class: "rl-btn is-ghost is-sm",
          type: "button",
          text: t("cancel", "Cancel"),
          onClick: () => {
            editingComment = false;
            syncNoteSection(currentPin, true);
          },
        }),
        el("button", {
          class: "rl-btn is-primary is-sm",
          type: "button",
          text: t("save", "Save"),
          onClick: () => {
            const nextVal = noteTextarea.value.trim();
            editingComment = false;
            actions.updatePinComment(currentPin.id, nextVal);
            const updated = store.getState().pins.find((p) => p.id === pinId) || { ...currentPin, comment: nextVal };
            currentPin = updated;
            syncNoteSection(updated, true);
          },
        }),
      ]),
    ]);

    // Persistent Thumbnail preview
    const thumbImg = el("img", { alt: t("capturedPinContextAlt", "Captured pin context") });
    const thumbSlot = el("div", { class: "rl-attach-preview", style: { display: "none" } }, [thumbImg]);

    // Persistent Reference Alignment strip
    const refMetaEl = el("div", { class: "rl-ref-pin-strip-meta rl-mono" });
    const refSlot = el("div", { class: "rl-ref-pin-strip", style: { display: "none" } }, [
      el("div", { class: "rl-ref-pin-strip-head" }, [
        el("span", { class: "rl-ref-pin-strip-title" }, [
          svgIcon("layers", 12),
          el("span", { text: t("refContextLabel", "Figma / Reference Alignment") }),
        ]),
      ]),
      refMetaEl,
    ]);

    // Persistent Simulated State strip
    const simMetaEl = el("div", { class: "rl-sim-pin-strip-meta rl-mono" });
    const simSlot = el("div", { class: "rl-sim-pin-strip", style: { display: "none" } }, [
      el("div", { class: "rl-sim-pin-strip-head" }, [
        svgIcon("viewport", 12),
        el("span", { text: t("simPinContextLabel", "Simulated State") }),
      ]),
      simMetaEl,
    ]);

    // Persistent Micro-Repro slot
    const reproSlot = el("div", { class: "rl-repro-slot", style: { display: "none" } });

    // Persistent CSS Diff table
    const diffSlot = el("div", { class: "rl-diff-table", style: { display: "none" } });

    // Persistent Copy & Visual Diff utility row
    const compareBtn = el(
      "button",
      {
        class: "rl-btn is-primary is-sm",
        type: "button",
        style: { display: "none" },
        onClick: () => {
          if (!currentMatchedBaseline) return;
          const baseId = currentMatchedBaseline.id;
          close();
          actions.openVisualDiff(baseId);
        },
      },
      [svgIcon("compare", 13), el("span", { text: t("diffCompareBeforeAfter", "Compare Before / After") })]
    );
    const copySourceBtn = el(
      "button",
      {
        class: "rl-btn is-sm",
        type: "button",
        style: { display: "none" },
        onClick: async () => {
          if (!currentCopyableSource) return;
          await copyText(currentCopyableSource);
          actions.toast(t("copiedSource", "Source location copied"));
        },
      },
      [svgIcon("copy", 13), el("span", { text: t("copySource", "Copy source") })]
    );
    const copySelectorBtn = el(
      "button",
      {
        class: "rl-btn is-sm",
        type: "button",
        onClick: async () => {
          await copyText(currentPin?.selector || "");
          actions.toast(t("copiedSelector", "Selector copied"));
        },
      },
      [svgIcon("copy", 13), el("span", { text: t("copySelector", "Copy selector") })]
    );
    const copyCssBtn = el(
      "button",
      {
        class: "rl-btn is-sm",
        type: "button",
        style: { display: "none" },
        onClick: async () => {
          if (!currentPatchCss) return;
          await copyText(currentPatchCss);
          actions.toast(t("copiedCss", "CSS patch copied"));
        },
      },
      [svgIcon("copy", 13), el("span", { text: t("copyCss", "Copy CSS") })]
    );
    const tweakBtn = el(
      "button",
      {
        class: "rl-btn is-sm",
        type: "button",
        style: { display: "none" },
        onClick: () => {
          const tgt = currentLiveTarget;
          if (!tgt) return;
          close();
          actions.openStyleWorkbench(tgt);
        },
      },
      [svgIcon("sliders", 13), el("span", { text: t("tweakStyle", "Tweak CSS") })]
    );
    const recordReproText = el("span", { text: t("reproAttachBtn", "Record Repro") });
    const recordReproBtn = el(
      "button",
      {
        class: "rl-btn is-sm",
        type: "button",
        onClick: () => {
          const id = currentPin.id;
          const tgt = currentLiveTarget || null;
          close();
          actions.startReproRecording({ pinId: id, anchorTarget: tgt });
        },
      },
      [svgIcon("record", 13), recordReproText]
    );

    const copyRow = el("div", { style: { display: "flex", gap: "6px", flexWrap: "wrap", flexShrink: "0" } }, [
      compareBtn,
      copySourceBtn,
      copySelectorBtn,
      copyCssBtn,
      tweakBtn,
      recordReproBtn,
    ]);

    // Persistent Image Telemetry & Inline A11y Diagnostics slots
    const imgTelemetrySlot = el("div", { style: { display: "none" } });
    const a11ySlot = el("div", { style: { display: "none", flexDirection: "column", gap: "8px" } });

    body.append(
      crumbsSlot,
      sourceSlot,
      noteViewCard,
      noteEditWrap,
      thumbSlot,
      refSlot,
      simSlot,
      reproSlot,
      diffSlot,
      copyRow,
      imgTelemetrySlot,
      a11ySlot
    );

    const resolveBtnText = el("span");
    const resolveBtn = el("button", {
      class: "rl-btn is-sm is-primary",
      type: "button",
      onClick: () => {
        const latest = store.getState().pins.find((p) => p.id === pinId);
        if (!latest) return;
        actions.toggleResolvePin(latest.id);
        const updated = store.getState().pins.find((p) => p.id === pinId);
        if (updated) syncChrome(updated);
      },
    }, [svgIcon("check", 13), resolveBtnText]);

    const deleteBtn = el("button", {
      class: "rl-btn is-ghost is-sm",
      type: "button",
      style: { color: "var(--rl-danger)" },
      onClick: () => {
        close();
        actions.deletePin(pinId);
      },
    }, [svgIcon("trash", 13), el("span", { text: t("delete", "Delete") })]);

    const foot = el("div", { class: "rl-pop-foot" }, [resolveBtn, deleteBtn]);

    card.appendChild(head);
    card.appendChild(body);
    card.appendChild(foot);

    function syncChrome(latest) {
      const kindLabel = t(
        latest.kind === "style" ? "pinKindStyle" : latest.kind === "group" ? "pinKindGroup" : "pinKindComment",
        latest.kind || "comment"
      );
      card.setAttribute("aria-label", t("pinNumberLabel", "Pin #{n}", { n: latest.index || "" }));
      titleEl.textContent = `#${latest.index || 1} · ${latest.label || latest.selector || t("pinWord", "Pin")}`;
      subEl.textContent = `${kindLabel}${latest.pseudo || ""}${latest.resolved ? ` · ${t("resolvedStatus", "Resolved")}` : ""}`;
      spotlightBtn.classList.toggle("is-active", store.getState().spotlightPinId === latest.id);
      resolveBtn.className = `rl-btn is-sm${latest.resolved ? "" : " is-primary"}`;
      resolveBtnText.textContent = latest.resolved ? t("reopen", "Reopen") : t("resolve", "Resolve");
      card.classList.toggle("is-wide", Boolean(latest.repro));
    }

    function syncNoteSection(latest, forceToggle = false) {
      if (editingComment) {
        noteViewCard.style.display = "none";
        noteEditWrap.style.display = "flex";
        return;
      }
      if (forceToggle || noteViewCard.style.display === "none") {
        noteViewCard.style.display = "";
        noteEditWrap.style.display = "none";
      }
      noteTextEl.textContent = latest.comment || t("noComment", "(No note attached)");
    }

    function renderContent() {
      if (!card) return;
      const latest = store.getState().pins.find((p) => p.id === pinId);
      if (!latest) {
        close();
        return;
      }

      currentPin = latest;
      syncChrome(latest);

      const liveTarget = latest.selector ? locate(latest.selector) : initialTarget;
      currentLiveTarget = liveTarget;

      // 1. Clickable DOM Ancestor Breadcrumb Trail (rebuilds only when target trail changes)
      if (liveTarget) {
        const parents = ancestorTrail(liveTarget, 3).reverse();
        const trail = [...parents, { element: liveTarget, label: quickLabel(liveTarget), selector: latest.selector || "" }];
        const crumbsKey = trail.map((s) => `${s.selector}:${s.label}`).join("|");
        if (crumbsKey !== lastCrumbsKey) {
          lastCrumbsKey = crumbsKey;
          clear(crumbsSlot);
          if (trail.length) {
            crumbsSlot.style.display = "";
            trail.forEach((step, idx) => {
              if (idx > 0) crumbsSlot.appendChild(el("span", { class: "rl-crumb-sep", text: "›" }));
              const isLeaf = idx === trail.length - 1;
              crumbsSlot.appendChild(
                el("button", {
                  class: `rl-crumb${isLeaf ? " is-leaf" : ""}`,
                  type: "button",
                  text: step.label,
                  title: step.selector,
                  onMouseenter: () => actions.highlightElement(step.element),
                  onMouseleave: () => actions.clearHighlight(),
                  onClick: () => {
                    const nextSource = inspectElementSource(step.element, { fresh: true });
                    const nextSelector = step.selector || cssPath(step.element);
                    actions.reanchorPin(latest.id, {
                      tag: step.element?.tagName ? step.element.tagName.toLowerCase() : latest.tag || "",
                      selector: nextSelector,
                      selectors: [nextSelector],
                      label: quickLabel(step.element),
                      component: nextSource?.component || null,
                      source: nextSource,
                      target: step.element,
                    });
                    actions.pulseElement(step.element);
                    renderContent();
                  },
                })
              );
            });
          } else {
            crumbsSlot.style.display = "none";
          }
        }
      } else if (lastCrumbsKey !== "") {
        lastCrumbsKey = "";
        clear(crumbsSlot);
        crumbsSlot.style.display = "none";
      }

      // 2. Direct Component & Source-File Mapping card
      const propsSnap = latest.componentSnapshot || null;
      const propsLine = propsSnap ? formatSnapshotEntries(propsSnap.props) : "";
      const stateLine = propsSnap ? formatSnapshotEntries(propsSnap.state) : "";
      const hasPropsSnap = Boolean(propsLine || stateLine);
      const pinSource = hasSourceInfo(latest.source)
        ? latest.source
        : liveTarget
          ? inspectElementSource(liveTarget)
          : latest.component || propsSnap?.component
            ? { framework: propsSnap?.framework || "dom", component: latest.component || propsSnap?.component, file: "", location: "", shortLocation: "", testId: "", stack: [] }
            : null;
      const copyableSource = pinSource?.location || (pinSource?.component ? `<${pinSource.component}>` : "");
      currentCopyableSource = copyableSource;

      const showSource = Boolean((pinSource && hasSourceInfo(pinSource)) || hasPropsSnap);
      const fw = pinSource?.framework || propsSnap?.framework || "dom";
      const compName = pinSource?.component || propsSnap?.component || "";
      const fwLabel = frameworkDisplayName(fw, pinSource?.rsc);
      const stackText =
        Array.isArray(pinSource?.stack) && pinSource.stack.length > 1
          ? pinSource.stack.join(" ‹ ")
          : "";
      const sourceKey = showSource
        ? JSON.stringify([fw, fwLabel, compName, copyableSource, pinSource?.location, pinSource?.testIdAttr, pinSource?.testId, stackText, propsLine, stateLine, propsSnap?.redactedCount || 0])
        : "";
      if (sourceKey !== lastSourceKey) {
        lastSourceKey = sourceKey;
        clear(sourceSlot);
        if (showSource) {
          sourceSlot.style.display = "";
          sourceSlot.appendChild(
            el("div", { class: "rl-source-card" }, [
              el("div", { class: "rl-source-head" }, [
                el("div", { class: "rl-source-ident" }, [
                  fwLabel ? el("span", { class: `rl-source-fw is-${fw}`, text: fwLabel }) : null,
                  compName
                    ? el("span", { class: "rl-source-comp", text: `<${compName}>` })
                    : el("span", { class: "rl-source-comp", text: t("sourceLocation", "Source location") }),
                ]),
                copyableSource
                  ? el("button", {
                      class: "rl-icon-btn",
                      type: "button",
                      title: `${t("copySource", "Copy source")} (${copyableSource})`,
                      onClick: async () => {
                        await copyText(copyableSource);
                        actions.toast(t("copiedSource", "Source location copied"));
                      },
                    }, [svgIcon("copy", 13)])
                  : null,
              ]),
              pinSource?.location
                ? el("div", { class: "rl-source-loc", title: pinSource.location, text: pinSource.location })
                : null,
              pinSource?.testId
                ? el("div", {
                    class: "rl-source-meta",
                    text: `${pinSource.testIdAttr || "data-testid"}="${pinSource.testId}"`,
                  })
                : null,
              stackText
                ? el("div", {
                    class: "rl-source-stack",
                    title: t("componentStack", "Component stack"),
                    text: stackText,
                  })
                : null,
              hasPropsSnap
                ? el("div", { class: "rl-source-props" }, [
                    propsLine
                      ? el("div", { class: "rl-props-line", title: propsLine }, [
                          el("span", { class: "rl-props-k", text: `${t("propsSnapProps", "props")}: ` }),
                          el("span", { text: propsLine }),
                        ])
                      : null,
                    stateLine
                      ? el("div", { class: "rl-props-line", title: stateLine }, [
                          el("span", { class: "rl-props-k", text: `${t("propsSnapState", "state")}: ` }),
                          el("span", { text: stateLine }),
                        ])
                      : null,
                    propsSnap.redactedCount > 0
                      ? el("div", {
                          class: "rl-props-redact-note",
                          text: t("propsSnapRedacted", "{n} redacted", { n: propsSnap.redactedCount }),
                        })
                      : null,
                  ])
                : null,
            ])
          );
        } else {
          sourceSlot.style.display = "none";
        }
      }

      // 3. Comment note (preserves live textarea draft when editingComment is true!)
      syncNoteSection(latest);

      // 4. Attached / captured screenshot thumbnail
      const imgSrc = latest.thumb || latest.attachment || latest.screenshot || "";
      if (imgSrc) {
        if (thumbImg.getAttribute("src") !== imgSrc) thumbImg.setAttribute("src", imgSrc);
        thumbSlot.style.display = "";
      } else {
        thumbSlot.style.display = "none";
      }

      // 5. Attached Reference Alignment metadata
      if (latest.reference) {
        refMetaEl.textContent = formatReferenceDeltaSummary(latest.reference);
        refSlot.style.display = "";
      } else {
        refSlot.style.display = "none";
      }

      // 6. Captured Interactive / WCAG Simulated State metadata
      const simSummary = formatSimStateSummary(latest.simState);
      if (simSummary) {
        simMetaEl.textContent = simSummary;
        simSlot.style.display = "";
      } else {
        simSlot.style.display = "none";
      }

      // 7. Micro-Repro Bug Trace / Clip Card (mounted once per repro identity)
      const hasRepro = Boolean(latest.repro && typeof actions.mountReproCard === "function");
      const reproKey = hasRepro
        ? JSON.stringify([
            latest.repro.id || latest.repro.capturedAt || "",
            latest.repro.durationMs || 0,
            latest.repro.summary || null,
            Boolean(latest.repro.clip),
            latest.repro.events?.length || 0,
          ])
        : "";
      if (reproKey !== lastReproKey) {
        lastReproKey = reproKey;
        clear(reproSlot);
        if (hasRepro) {
          reproSlot.style.display = "";
          actions.mountReproCard(reproSlot, latest.repro, {
            t,
            compact: false,
            onCopy: () => actions.toast(t("reproCopied", "Micro-repro timeline copied")),
            onRerecord: () => {
              close();
              actions.startReproRecording({ pinId: latest.id, anchorTarget: currentLiveTarget || null });
            },
            onRemove: () => {
              actions.removePinRepro(latest.id);
              renderContent();
            },
            onHighlightSelector: (sel) => {
              const node = locate(sel);
              if (node) actions.highlightElement(node);
            },
            onClearHighlight: () => actions.clearHighlight(),
          });
        } else {
          reproSlot.style.display = "none";
        }
      }

      // 8. CSS Diff Table
      const patchCss = buildCssPatch(latest);
      currentPatchCss = patchCss || "";
      const hasChanges = Array.isArray(latest.changes) && latest.changes.length > 0;
      const diffKey = hasChanges ? JSON.stringify(latest.changes) : "";
      if (diffKey !== lastDiffKey) {
        lastDiffKey = diffKey;
        clear(diffSlot);
        if (hasChanges) {
          diffSlot.style.display = "";
          for (const ch of latest.changes) {
            diffSlot.appendChild(
              el("div", { class: "rl-diff-row" }, [
                el("span", { class: "rl-diff-prop", text: ch.prop }),
                el("span", { class: "rl-diff-vals" }, [
                  ch.before ? el("span", { class: "rl-diff-before", text: ch.before }) : null,
                  el("span", { class: "rl-diff-after", text: ch.after }),
                ]),
              ])
            );
          }
        } else {
          diffSlot.style.display = "none";
        }
      }

      // 9. Utility action buttons (patched in-place!)
      currentMatchedBaseline = typeof actions.findBaselineForPin === "function" ? actions.findBaselineForPin(latest) : null;
      compareBtn.style.display = currentMatchedBaseline ? "" : "none";
      copySourceBtn.style.display = copyableSource ? "" : "none";
      if (copyableSource) copySourceBtn.title = copyableSource;
      copyCssBtn.style.display = patchCss ? "" : "none";
      tweakBtn.style.display = liveTarget ? "" : "none";
      recordReproText.textContent = latest.repro ? t("reproRerecord", "Record again") : t("reproAttachBtn", "Record Repro");

      // 10. Image Telemetry if target is <img>
      const imgTarget = liveTarget || initialTarget;
      if (imgTarget && imgTarget.tagName === "IMG") {
        const r = imgTarget.getBoundingClientRect();
        const nat = { w: imgTarget.naturalWidth || 0, h: imgTarget.naturalHeight || 0 };
        const ren = { w: roundPx(r.width), h: roundPx(r.height) };
        const fmt = imageFormatHint(imgTarget.currentSrc || imgTarget.src || "");
        const scaleNote = imageScaleNote(nat, ren);
        const scaleStr = scaleNote
          ? ` · ${t(scaleNote.kind === "upscaled" ? "imgScaleUpscaled" : "imgScaleDownscaled", scaleNote.kind)} ${scaleNote.percent}%`
          : "";
        const imgKey = `${nat.w}x${nat.h}|${ren.w}x${ren.h}|${fmt}|${scaleStr}`;
        if (imgKey !== lastImgKey) {
          lastImgKey = imgKey;
          clear(imgTelemetrySlot);
          imgTelemetrySlot.style.display = "";
          imgTelemetrySlot.appendChild(
            el("div", { class: "rl-diag-card" }, [
              el("div", { class: "rl-diag-head" }, [
                el("span", { text: t("imgDetails", "Image details") }),
                el("span", { class: "rl-mono", style: { fontSize: "11px", color: "var(--rl-sky)" }, text: fmt || "IMG" }),
              ]),
              el("div", {
                class: "rl-diag-meta",
                text: t("imgTelemetryLine", "Natural {nw}×{nh} · Rendered {rw}×{rh}{scale}", {
                  nw: nat.w,
                  nh: nat.h,
                  rw: ren.w,
                  rh: ren.h,
                  scale: scaleStr,
                }),
              }),
            ])
          );
        }
      } else if (lastImgKey !== "") {
        lastImgKey = "";
        clear(imgTelemetrySlot);
        imgTelemetrySlot.style.display = "none";
      }

      // 11. Inline A11y Diagnostics (skip rebuilding while user is mid-preview!)
      const target = liveTarget || initialTarget;
      if (!previewRevert) {
        const findings = target ? auditElement(target).filter((r) => r.status !== "pass").slice(0, 2) : [];
        const a11yKey = findings
          .map((f) => `${f.check}|${f.value}|${f.fix ? `${f.fix.prop}:${f.fix.before}->${f.fix.after}` : ""}`)
          .join("\0");
        if (a11yKey !== lastA11yKey) {
          lastA11yKey = a11yKey;
          clear(a11ySlot);
          if (findings.length) {
            a11ySlot.style.display = "flex";
            const titleMap = {
              contrast: t("auditCheckContrast", "Low text contrast"),
              alt: t("auditCheckAlt", "Missing image alt"),
              name: t("auditCheckName", "Missing accessible name"),
              targetSize: t("auditCheckTargetSize", "Undersized touch target"),
              overflow: t("auditCheckOverflow", "Horizontal overflow"),
              textClipping: t("auditCheckClipping", "Text clipped (WCAG 1.4.4 / 1.4.12)"),
            };
            for (const f of findings) {
              const detail = f.fix
                ? `${f.fix.prop}: ${f.fix.before} → ${f.fix.after}`
                : t("auditMeasured", "Measured {val}", { val: f.value });
              const diagCard = el("div", { class: "rl-diag-card" }, [
                el("div", { class: "rl-diag-head" }, [
                  el("span", { style: { color: "var(--rl-amber)" }, text: titleMap[f.check] || f.check }),
                  el("span", { class: "rl-mono", style: { fontSize: "11px" }, text: f.value || "" }),
                ]),
                el("div", { class: "rl-diag-meta", text: detail }),
              ]);

              if (f.fix) {
                const fixRow = el("div", { style: { display: "flex", gap: "6px" } });
                const previewBtn = el("button", {
                  class: "rl-btn is-sm",
                  type: "button",
                  text: t("previewFix", "Preview fix"),
                  onClick: () => {
                    revertPreview();
                    const undoFn = actions.previewAuditFix(target, f);
                    previewRevert = undoFn;
                    clear(fixRow);
                    fixRow.appendChild(
                      el("button", {
                        class: "rl-btn is-primary is-sm",
                        type: "button",
                        text: t("applyFix", "Apply & Pin"),
                        onClick: async () => {
                          revertPreview();
                          await actions.commitAuditFix(target, f);
                          lastA11yKey = null;
                          renderContent();
                        },
                      })
                    );
                    fixRow.appendChild(
                      el("button", {
                        class: "rl-btn is-ghost is-sm",
                        type: "button",
                        text: t("discard", "Discard"),
                        onClick: () => {
                          revertPreview();
                          lastA11yKey = null;
                          renderContent();
                        },
                      })
                    );
                  },
                });
                fixRow.appendChild(previewBtn);
                diagCard.appendChild(fixRow);
              }
              a11ySlot.appendChild(diagCard);
            }
          } else {
            a11ySlot.style.display = "none";
          }
        }
      }
    }

    renderContentFn = renderContent;
    root.appendChild(card);
    renderContent();
    cleanupDrag = makeDraggable(card, head);

    const hasRepro = Boolean(pin.repro);
    const anchorRect = initialTarget
      ? initialTarget.getBoundingClientRect()
      : { left: 120, top: 120, right: 160, bottom: 160, width: 40, height: 40 };
    const cardW = hasRepro ? 396 : 356;
    const cardH = Math.min(hasRepro ? 560 : 480, Math.max(320, window.innerHeight - 118));
    const pos = placePopover(
      anchorRect,
      { width: cardW, height: cardH },
      { width: window.innerWidth, height: Math.max(340, window.innerHeight - 98) }
    );
    card.style.maxHeight = `${Math.round(cardH)}px`;
    card.style.left = `${Math.round(pos.left)}px`;
    card.style.top = `${Math.round(Math.max(12, Math.min(pos.top, window.innerHeight - 96 - cardH)))}px`;
  }

  return {
    open,
    close,
    refresh: () => {
      const id = store.getState().selectedPinId;
      if (!card || !card.isConnected || !id) return;
      if (id === activePinId && renderContentFn) {
        renderContentFn();
      } else {
        open(id);
      }
    },
    isOpen: () => Boolean(card),
  };
}
