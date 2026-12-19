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

    const target = pin.selector ? locate(pin.selector) : null;
    let editingComment = false;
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

    function renderContent() {
      if (!card) return;
      const latest = store.getState().pins.find((p) => p.id === pinId);
      if (!latest) {
        close();
        return;
      }

      syncChrome(latest);

      const prevScrollTop = body.scrollTop;
      clear(body);

      const liveTarget = latest.selector ? locate(latest.selector) : target;

      // Clickable DOM Ancestor Breadcrumb Trail (outermost -> target)
      if (liveTarget) {
        const parents = ancestorTrail(liveTarget, 3).reverse();
        const trail = [...parents, { element: liveTarget, label: quickLabel(liveTarget), selector: latest.selector || "" }];
        if (trail.length) {
          const crumbWrap = el("div", { class: "rl-breadcrumbs" });
          trail.forEach((step, idx) => {
            if (idx > 0) crumbWrap.appendChild(el("span", { class: "rl-crumb-sep", text: "›" }));
            const isLeaf = idx === trail.length - 1;
            crumbWrap.appendChild(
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
          body.appendChild(crumbWrap);
        }
      }

      // Direct Component & Source-File Mapping card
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

      if ((pinSource && hasSourceInfo(pinSource)) || hasPropsSnap) {
        const fw = pinSource?.framework || propsSnap?.framework || "dom";
        const compName = pinSource?.component || propsSnap?.component || "";
        const fwLabel = frameworkDisplayName(fw, pinSource?.rsc);
        const stackText =
          Array.isArray(pinSource?.stack) && pinSource.stack.length > 1
            ? pinSource.stack.join(" ‹ ")
            : "";
        body.appendChild(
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
      }

      // Comment display or inline editor
      if (editingComment) {
        const ta = el("textarea", { class: "rl-textarea", rows: "3" });
        ta.value = latest.comment || "";
        const editBox = el("div", { class: "rl-textarea-shell" }, [ta]);
        const row = el("div", { style: { display: "flex", justifyContent: "flex-end", gap: "6px" } }, [
          el("button", {
            class: "rl-btn is-ghost is-sm",
            type: "button",
            text: t("cancel", "Cancel"),
            onClick: () => {
              editingComment = false;
              renderContent();
            },
          }),
          el("button", {
            class: "rl-btn is-primary is-sm",
            type: "button",
            text: t("save", "Save"),
            onClick: () => {
              actions.updatePinComment(latest.id, ta.value.trim());
              editingComment = false;
              renderContent();
            },
          }),
        ]);
        body.appendChild(editBox);
        body.appendChild(row);
      } else {
        const noteCard = el("div", { class: "rl-diag-card" }, [
          el("div", { class: "rl-diag-head" }, [
            el("span", { text: t("note", "Feedback Note") }),
            el("button", {
              class: "rl-icon-btn",
              type: "button",
              title: t("editNote", "Edit comment"),
              onClick: () => {
                editingComment = true;
                renderContent();
              },
            }, [svgIcon("edit", 14)]),
          ]),
          el("div", {
            style: { fontSize: "12.5px", color: "var(--rl-text)", whiteSpace: "pre-wrap" },
            text: latest.comment || t("noComment", "(No note attached)"),
          }),
        ]);
        body.appendChild(noteCard);
      }

      // Attached / captured screenshot thumbnail
      const imgSrc = latest.thumb || latest.attachment || latest.screenshot;
      if (imgSrc) {
        body.appendChild(
          el("div", { class: "rl-attach-preview" }, [
            el("img", { src: imgSrc, alt: t("capturedPinContextAlt", "Captured pin context") }),
          ])
        );
      }

      // Attached Reference Alignment metadata
      if (latest.reference) {
        body.appendChild(
          el("div", { class: "rl-ref-pin-strip" }, [
            el("div", { class: "rl-ref-pin-strip-head" }, [
              el("span", { class: "rl-ref-pin-strip-title" }, [
                svgIcon("layers", 12),
                el("span", { text: t("refContextLabel", "Figma / Reference Alignment") }),
              ]),
            ]),
            el("div", {
              class: "rl-ref-pin-strip-meta rl-mono",
              text: formatReferenceDeltaSummary(latest.reference),
            }),
          ])
        );
      }

      // Captured Interactive / WCAG Simulated State metadata
      const simSummary = formatSimStateSummary(latest.simState);
      if (simSummary) {
        body.appendChild(
          el("div", { class: "rl-sim-pin-strip" }, [
            el("div", { class: "rl-sim-pin-strip-head" }, [
              svgIcon("viewport", 12),
              el("span", { text: t("simPinContextLabel", "Simulated State") }),
            ]),
            el("div", {
              class: "rl-sim-pin-strip-meta rl-mono",
              text: simSummary,
            }),
          ])
        );
      }

      // Micro-Repro Bug Trace / Clip Card (lazy-loaded on demand)
      if (latest.repro && typeof actions.mountReproCard === "function") {
        const reproSlot = el("div", { class: "rl-repro-slot" });
        body.appendChild(reproSlot);
        actions.mountReproCard(reproSlot, latest.repro, {
          t,
          compact: false,
          onCopy: () => actions.toast(t("reproCopied", "Micro-repro timeline copied")),
          onRerecord: () => {
            close();
            actions.startReproRecording({ pinId: latest.id, anchorTarget: liveTarget || null });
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
      }

      // CSS Diff Table + Copy CSS / Copy Selector
      const patchCss = buildCssPatch(latest);
      if (Array.isArray(latest.changes) && latest.changes.length) {
        const table = el("div", { class: "rl-diff-table" });
        for (const ch of latest.changes) {
          table.appendChild(
            el("div", { class: "rl-diff-row" }, [
              el("span", { class: "rl-diff-prop", text: ch.prop }),
              el("span", { class: "rl-diff-vals" }, [
                ch.before ? el("span", { class: "rl-diff-before", text: ch.before }) : null,
                el("span", { class: "rl-diff-after", text: ch.after }),
              ]),
            ])
          );
        }
        body.appendChild(table);
      }

      // Copy & Visual Diff utility row
      const matchedBaseline = typeof actions.findBaselineForPin === "function" ? actions.findBaselineForPin(latest) : null;
      const copyRow = el("div", { style: { display: "flex", gap: "6px", flexWrap: "wrap", flexShrink: "0" } }, [
        matchedBaseline
          ? el("button", {
              class: "rl-btn is-primary is-sm",
              type: "button",
              onClick: () => {
                close();
                actions.openVisualDiff(matchedBaseline.id);
              },
            }, [svgIcon("compare", 13), el("span", { text: t("diffCompareBeforeAfter", "Compare Before / After") })])
          : null,
        copyableSource
          ? el("button", {
              class: "rl-btn is-sm",
              type: "button",
              title: copyableSource,
              onClick: async () => {
                await copyText(copyableSource);
                actions.toast(t("copiedSource", "Source location copied"));
              },
            }, [svgIcon("copy", 13), el("span", { text: t("copySource", "Copy source") })])
          : null,
        el("button", {
          class: "rl-btn is-sm",
          type: "button",
          onClick: async () => {
            await copyText(latest.selector || "");
            actions.toast(t("copiedSelector", "Selector copied"));
          },
        }, [svgIcon("copy", 13), el("span", { text: t("copySelector", "Copy selector") })]),
        patchCss
          ? el("button", {
              class: "rl-btn is-sm",
              type: "button",
              onClick: async () => {
                await copyText(patchCss);
                actions.toast(t("copiedCss", "CSS patch copied"));
              },
            }, [svgIcon("copy", 13), el("span", { text: t("copyCss", "Copy CSS") })])
          : null,
        liveTarget
          ? el("button", {
              class: "rl-btn is-sm",
              type: "button",
              onClick: () => {
                close();
                actions.openStyleWorkbench(liveTarget);
              },
            }, [svgIcon("sliders", 13), el("span", { text: t("tweakStyle", "Tweak CSS") })])
          : null,
        el("button", {
          class: "rl-btn is-sm",
          type: "button",
          onClick: () => {
            close();
            actions.startReproRecording({ pinId: latest.id, anchorTarget: liveTarget || null });
          },
        }, [
          svgIcon("record", 13),
          el("span", {
            text: latest.repro ? t("reproRerecord", "Record again") : t("reproAttachBtn", "Record Repro"),
          }),
        ]),
      ]);
      body.appendChild(copyRow);

      // Image Telemetry if target is <img>
      if (target && target.tagName === "IMG") {
        const r = target.getBoundingClientRect();
        const nat = { w: target.naturalWidth || 0, h: target.naturalHeight || 0 };
        const ren = { w: roundPx(r.width), h: roundPx(r.height) };
        const fmt = imageFormatHint(target.currentSrc || target.src || "");
        const scaleNote = imageScaleNote(nat, ren);
        const scaleStr = scaleNote
          ? ` · ${t(scaleNote.kind === "upscaled" ? "imgScaleUpscaled" : "imgScaleDownscaled", scaleNote.kind)} ${scaleNote.percent}%`
          : "";
        body.appendChild(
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

      // Inline A11y Diagnostics with Preview -> Apply / Discard
      if (target) {
        const findings = auditElement(target).filter((r) => r.status !== "pass");
        if (findings.length) {
          for (const f of findings.slice(0, 2)) {
            const titleMap = {
              contrast: t("auditCheckContrast", "Low text contrast"),
              alt: t("auditCheckAlt", "Missing image alt"),
              name: t("auditCheckName", "Missing accessible name"),
              targetSize: t("auditCheckTargetSize", "Undersized touch target"),
              overflow: t("auditCheckOverflow", "Horizontal overflow"),
              textClipping: t("auditCheckClipping", "Text clipped (WCAG 1.4.4 / 1.4.12)"),
            };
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
                        renderContent();
                      },
                    })
                  );
                },
              });
              fixRow.appendChild(previewBtn);
              diagCard.appendChild(fixRow);
            }
            body.appendChild(diagCard);
          }
        }
      }

      body.scrollTop = prevScrollTop;
    }

    renderContentFn = renderContent;
    root.appendChild(card);
    renderContent();
    cleanupDrag = makeDraggable(card, head);

    const hasRepro = Boolean(pin.repro);
    const anchorRect = target
      ? target.getBoundingClientRect()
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
