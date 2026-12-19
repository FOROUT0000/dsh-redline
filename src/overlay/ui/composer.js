import { el, clear, svgIcon, makeDraggable } from "./dom-builder.js";
import { quickLabel, cssPath, detectPseudos } from "../core/dom.js";
import { inspectElementSource, frameworkDisplayName, formatSourceSummary } from "../core/component-source.js";
import { placePopover, boxModelOf, roundPx } from "../core/geometry.js";
import { decodePastedImage } from "../core/capture.js";
import { dictateLocale } from "../core/i18n.js";
import { releaseReproMedia } from "../core/repro-meta.js";
import { formatReferenceDeltaSummary } from "../core/reference-overlay-meta.js";
import { formatSimStateSummary } from "../core/state-simulator-meta.js";
import { formatAnimationFrameSummary } from "../core/animation-meta.js";

const MAX_CHARS = 300;

const QUICK_TEMPLATE_DEFS = [
  { id: "spacing", labelKey: "tmplSpacingLabel", fallbackLabel: "Tighten spacing", textKey: "tmplSpacingText", fallbackText: "Tighten padding and alignment here to match surrounding rhythm." },
  { id: "contrast", labelKey: "tmplContrastLabel", fallbackLabel: "Fix contrast", textKey: "tmplContrastText", fallbackText: "Increase text contrast to pass WCAG AA (4.5:1+)." },
  { id: "copy", labelKey: "tmplCopyLabel", fallbackLabel: "Refine copy", textKey: "tmplCopyText", fallbackText: "Shorten and clarify this copy for quicker scannability." },
  { id: "responsive", labelKey: "tmplMobileLabel", fallbackLabel: "Mobile wrap", textKey: "tmplMobileText", fallbackText: "Check mobile wrapping and prevent horizontal overflow." },
];

const fmtPropEntries = (list) => (Array.isArray(list) ? list.map((e) => `${e.key}=${e.value}`).join(", ") : "");

export function createComposer(root, { t, lang, getSimState, getAnimationFrame, getCapturePropsDefault, getSmartContextBudget, getComponentProps, loadComponentProps, mountReproCard, onSubmit, onCancel, onRecordRepro, onInstantReplay, onCopyTrace, onHighlightSelector, onClearHighlight }) {
  let card = null;
  let activeAnchor = null;
  let activeGroupElements = [];
  let activeInput = null;
  let cleanupDrag = null;
  let recognition = null;
  let dictating = false;

  function close() {
    stopDictation();
    if (cleanupDrag) {
      cleanupDrag();
      cleanupDrag = null;
    }
    if (card) {
      card.remove();
      card = null;
    }
    activeAnchor = null;
    activeGroupElements = [];
    activeInput = null;
  }

  function stopDictation() {
    if (recognition) {
      try {
        recognition.stop();
      } catch {
        // Ignore stop errors
      }
      recognition = null;
    }
    dictating = false;
  }

  function sameGroupSelection(nextGroup) {
    if (nextGroup.length !== activeGroupElements.length) return false;
    for (let i = 0; i < nextGroup.length; i += 1) {
      if (nextGroup[i] !== activeGroupElements[i]) return false;
    }
    return true;
  }

  function open({ target, groupElements = [], clickPoint, repro = null, reference = null, animationFrame = null, draftComment = "", preserveBaseline = false }) {
    const isGroup = groupElements.length >= 2;
    const anchorEl = isGroup ? groupElements[0] : target;
    if (!anchorEl) {
      close();
      return;
    }
    const isSameSelection = isGroup
      ? sameGroupSelection(groupElements)
      : activeGroupElements.length === 0 && activeAnchor === anchorEl;
    if (!repro && !reference && !animationFrame && !draftComment && card && card.isConnected && isSameSelection) {
      activeInput?.focus();
      return;
    }
    close();
    activeAnchor = anchorEl;
    activeGroupElements = isGroup ? groupElements.slice() : [];
    const rawInitRect = anchorEl.getBoundingClientRect();
    const initialRect = rawInitRect && rawInitRect.width > 0 && rawInitRect.height > 0
      ? { left: rawInitRect.left, top: rawInitRect.top, width: rawInitRect.width, height: rawInitRect.height, right: rawInitRect.right, bottom: rawInitRect.bottom }
      : null;

    const label = isGroup
      ? t("groupedElementsCount", "{n} elements grouped", { n: groupElements.length })
      : quickLabel(anchorEl);
    const source = isGroup ? null : inspectElementSource(anchorEl, { fresh: true });
    const comp = source?.component || null;
    const sourceSummary = formatSourceSummary(source);
    const pseudos = isGroup ? { before: false, after: false } : detectPseudos(anchorEl);
    const bm = boxModelOf(anchorEl);
    const fmtBox = (b) => b ? `${roundPx(b.top)}/${roundPx(b.right)}/${roundPx(b.bottom)}/${roundPx(b.left)}px` : "0px";
    const spacingText = bm ? `M ${fmtBox(bm.margin)} · P ${fmtBox(bm.padding)}` : "M 0px · P 0px";

    let selectedPseudo = "";
    let includeSpacing = false;
    let attachment = null;
    let attachedRepro = repro || null;
    let attachedReference = reference || null;
    let attachedSimState = typeof getSimState === "function" ? getSimState() : null;
    let attachedAnimFrame =
      animationFrame || (typeof getAnimationFrame === "function" ? getAnimationFrame(anchorEl) : null);
    const smartBudgetOn = typeof getSmartContextBudget !== "function" || getSmartContextBudget();
    const defaultIncludeProps = typeof getCapturePropsDefault !== "function" || getCapturePropsDefault();
    let detectedPropsSnap =
      !isGroup && typeof getComponentProps === "function"
        ? getComponentProps(anchorEl, { smartContextBudget: smartBudgetOn })
        : null;
    let includePropsSnap = Boolean(detectedPropsSnap && defaultIncludeProps);
    let userToggledProps = false;

    card = el("section", { class: "rl-card", role: "dialog", "aria-label": t("composerTitle", "New Redline Note") });

    const head = el("div", { class: "rl-pop-head" }, [
      el("div", { class: "rl-pop-title-wrap" }, [
        el("div", {
          class: "rl-pop-title",
          text: isGroup
            ? t("groupNoteTitle", "Group Feedback")
            : attachedAnimFrame
              ? t("motionPinContextLabel", "Frozen Animation Frame")
              : t("commentTitle", "Redline Note"),
        }),
        el("div", {
          class: "rl-pop-sub",
          title: source?.location || label,
          text: sourceSummary ? `${label} · ${sourceSummary}` : label,
        }),
      ]),
      el("div", { class: "rl-pop-actions" }, [
        el("button", {
          class: "rl-icon-btn",
          type: "button",
          title: t("close", "Close"),
          onClick: () => {
            close();
            if (onCancel) onCancel();
          },
        }, [svgIcon("close", 15)]),
      ]),
    ]);

    const body = el("div", { class: "rl-pop-body" });

    // Direct Source Mapping strip when component / file:line / testId is detected
    if (source && (source.location || source.component || source.testId)) {
      const fwText = frameworkDisplayName(source.framework, source.rsc);
      body.appendChild(
        el("div", { class: "rl-source-strip" }, [
          el("div", { class: "rl-source-ident" }, [
            fwText ? el("span", { class: `rl-source-fw is-${source.framework}`, text: fwText }) : null,
            source.component ? el("span", { class: "rl-source-comp", text: `<${source.component}>` }) : null,
          ]),
          source.location
            ? el("div", { class: "rl-source-loc", title: source.location, text: source.location })
            : source.testId
              ? el("div", { class: "rl-source-meta", text: `${source.testIdAttr}="${source.testId}"` })
              : null,
        ])
      );
    }

    const propsSlot = el("div");
    if (!isGroup) body.appendChild(propsSlot);
    let propsStripRefs = null;

    function renderPropsStrip() {
      if (!detectedPropsSnap) {
        if (propsStripRefs) {
          clear(propsSlot);
          propsStripRefs = null;
        }
        return;
      }
      const propsSummary = fmtPropEntries(detectedPropsSnap.props);
      const stateSummary = fmtPropEntries(detectedPropsSnap.state);
      if (!propsSummary && !stateSummary) {
        if (propsStripRefs) {
          clear(propsSlot);
          propsStripRefs = null;
        }
        return;
      }
      if (!propsStripRefs) {
        const redactBadge = el("span", {
          class: "rl-props-redact-badge",
          style: { display: "none" },
        });
        const toggleBtn = el("button", {
          class: "rl-props-toggle",
          type: "button",
          "data-rl-action": "toggle-props-snap",
          title: t("propsSnapToggleTip", "Include sanitized component props & state in handoff"),
          onClick: () => {
            userToggledProps = true;
            includePropsSnap = !includePropsSnap;
            renderPropsStrip();
          },
        });
        const propsValEl = el("span");
        const propsLineEl = el("div", { class: "rl-props-line", style: { display: "none" } }, [
          el("span", { class: "rl-props-k", text: `${t("propsSnapProps", "props")}: ` }),
          propsValEl,
        ]);
        const stateValEl = el("span");
        const stateLineEl = el("div", { class: "rl-props-line", style: { display: "none" } }, [
          el("span", { class: "rl-props-k", text: `${t("propsSnapState", "state")}: ` }),
          stateValEl,
        ]);
        const stripEl = el("div", { class: "rl-props-strip" }, [
          el("div", { class: "rl-props-head" }, [
            el("div", { class: "rl-props-ident" }, [
              el("span", { class: "rl-props-title", text: t("propsSnapTitle", "Props / State") }),
              redactBadge,
            ]),
            toggleBtn,
          ]),
          propsLineEl,
          stateLineEl,
        ]);
        propsSlot.appendChild(stripEl);
        propsStripRefs = { stripEl, redactBadge, toggleBtn, propsLineEl, propsValEl, stateLineEl, stateValEl };
      }

      propsStripRefs.stripEl.classList.toggle("is-excluded", !includePropsSnap);
      if (detectedPropsSnap.redactedCount > 0) {
        propsStripRefs.redactBadge.textContent = t("propsSnapRedacted", "{n} redacted", { n: detectedPropsSnap.redactedCount });
        propsStripRefs.redactBadge.style.display = "";
      } else {
        propsStripRefs.redactBadge.style.display = "none";
      }
      propsStripRefs.toggleBtn.classList.toggle("is-on", includePropsSnap);
      propsStripRefs.toggleBtn.setAttribute("aria-pressed", includePropsSnap ? "true" : "false");
      propsStripRefs.toggleBtn.textContent = includePropsSnap ? t("propsSnapOn", "Attached") : t("propsSnapOff", "Excluded");

      if (propsSummary) {
        propsStripRefs.propsLineEl.title = propsSummary;
        propsStripRefs.propsValEl.textContent = propsSummary;
        propsStripRefs.propsLineEl.style.display = "";
      } else {
        propsStripRefs.propsLineEl.style.display = "none";
      }
      if (stateSummary) {
        propsStripRefs.stateLineEl.title = stateSummary;
        propsStripRefs.stateValEl.textContent = stateSummary;
        propsStripRefs.stateLineEl.style.display = "";
      } else {
        propsStripRefs.stateLineEl.style.display = "none";
      }
    }

    if (!isGroup && !detectedPropsSnap && typeof loadComponentProps === "function") {
      const activeCard = card;
      void Promise.resolve(loadComponentProps(anchorEl, { smartContextBudget: smartBudgetOn }))
        .then((snap) => {
          if (!snap || card !== activeCard) return;
          detectedPropsSnap = snap;
          if (!userToggledProps) includePropsSnap = defaultIncludeProps;
          renderPropsStrip();
        })
        .catch(() => {});
    }

    // Scope row: pseudo toggle + spacing context toggle
    const scopeRow = el("div", { class: "rl-scope-row" });
    if (!isGroup && (pseudos.before || pseudos.after)) {
      const seg = el("div", { class: "rl-seg-sm" });
      const opts = [
        { val: "", label: t("pseudoElement", "Element") },
        ...(pseudos.before ? [{ val: "::before", label: "::before" }] : []),
        ...(pseudos.after ? [{ val: "::after", label: "::after" }] : []),
      ];
      const btns = [];
      for (const opt of opts) {
        const b = el("button", {
          class: `rl-seg-btn${opt.val === "" ? " is-active" : ""}`,
          type: "button",
          text: opt.label,
          onClick: () => {
            selectedPseudo = opt.val;
            btns.forEach((x) => x.classList.toggle("is-active", x === b));
          },
        });
        btns.push(b);
        seg.appendChild(b);
      }
      scopeRow.appendChild(seg);
    }

    const spacingBtn = el("button", {
      class: "rl-btn is-sm",
      type: "button",
      title: spacingText,
      text: `+ ${t("attachSpacing", "Box spacing")}`,
      onClick: () => {
        includeSpacing = !includeSpacing;
        spacingBtn.classList.toggle("is-primary", includeSpacing);
      },
    });
    scopeRow.appendChild(spacingBtn);

    if (typeof onRecordRepro === "function") {
      const reproBtn = el(
        "button",
        {
          class: `rl-btn is-sm${attachedRepro ? " is-primary" : ""}`,
          type: "button",
          title: t("toolReproTitle", "Record Bug Micro-Repro (3–8s + Trace)"),
          onClick: () => {
            const currentDraft = textarea.value;
            close();
            onRecordRepro({
              target: anchorEl,
              groupElements: isGroup ? [...groupElements] : [],
              clickPoint,
              draftComment: currentDraft,
            });
          },
        },
        [
          svgIcon("record", 12),
          el("span", {
            text: attachedRepro ? t("reproRerecord", "Record again") : t("reproAttachBtn", "Record Repro"),
          }),
        ]
      );
      scopeRow.appendChild(reproBtn);
    }

    if (typeof onInstantReplay === "function" && !attachedRepro) {
      const replayBtn = el(
        "button",
        {
          class: "rl-btn is-sm",
          type: "button",
          title: t("reproInstantReplayTitle", "Save the last 8s retroactively (Instant Replay)"),
          onClick: () => {
            const currentDraft = textarea.value;
            close();
            onInstantReplay({
              target: anchorEl,
              groupElements: isGroup ? [...groupElements] : [],
              clickPoint,
              draftComment: currentDraft,
            });
          },
        },
        [
          svgIcon("replay", 12),
          el("span", { text: t("reproSaveLast8s", "Save last 8s") }),
        ]
      );
      scopeRow.appendChild(replayBtn);
    }

    body.appendChild(scopeRow);

    // Quick intent templates
    const tmplRow = el("div", { class: "rl-templates" });
    for (const tmpl of QUICK_TEMPLATE_DEFS) {
      const tmplText = t(tmpl.textKey, tmpl.fallbackText);
      tmplRow.appendChild(
        el("button", {
          class: "rl-tmpl-btn",
          type: "button",
          text: t(tmpl.labelKey, tmpl.fallbackLabel),
          onClick: () => {
            textarea.value = textarea.value ? `${textarea.value.trim()} ${tmplText}` : tmplText;
            updateCharMeter();
            textarea.focus();
          },
        })
      );
    }
    body.appendChild(tmplRow);

    // Textarea + bottom 300-char hairline progress bar
    const textarea = el("textarea", {
      class: "rl-textarea",
      placeholder: t("composerPlaceholder", "Describe the change for your agent… (Ctrl/⌘+Enter to send, paste screenshot)"),
      rows: "3",
    });
    const charBar = el("div", { class: "rl-char-bar" });
    const charCount = el("span", { class: "rl-mono", style: { fontSize: "11px", color: "var(--rl-text-muted)" }, text: `0/${MAX_CHARS}` });

    const taShell = el("div", { class: "rl-textarea-shell" }, [
      textarea,
      el("div", { class: "rl-char-track" }, [charBar]),
    ]);
    body.appendChild(taShell);

    const attachSlot = el("div");
    body.appendChild(attachSlot);

    const refSlot = el("div");
    body.appendChild(refSlot);

    const simSlot = el("div");
    body.appendChild(simSlot);

    const animSlot = el("div");
    body.appendChild(animSlot);

    const reproSlot = el("div");
    body.appendChild(reproSlot);

    function renderAnimStrip() {
      clear(animSlot);
      const summary = formatAnimationFrameSummary(attachedAnimFrame);
      if (!summary) return;
      animSlot.appendChild(
        el("div", { class: "rl-anim-pin-strip" }, [
          el("div", { class: "rl-ref-pin-strip-head" }, [
            el("span", { class: "rl-ref-pin-strip-title" }, [
              svgIcon("motion", 12),
              el("span", { text: t("motionPinContextLabel", "Frozen Animation Frame") }),
            ]),
            el(
              "button",
              {
                class: "rl-icon-btn",
                type: "button",
                title: t("motionDetachFrame", "Detach animation frame"),
                "aria-label": t("motionDetachFrame", "Detach animation frame"),
                onClick: () => {
                  attachedAnimFrame = null;
                  renderAnimStrip();
                },
              },
              [svgIcon("close", 12)]
            ),
          ]),
          el("div", {
            class: "rl-sim-pin-strip-meta rl-mono",
            text: summary,
          }),
        ])
      );
    }

    function renderSimStrip() {
      clear(simSlot);
      const summary = formatSimStateSummary(attachedSimState);
      if (!summary) return;
      simSlot.appendChild(
        el("div", { class: "rl-sim-pin-strip" }, [
          el("div", { class: "rl-sim-pin-strip-head" }, [
            svgIcon("viewport", 12),
            el("span", { text: t("simPinContextLabel", "Simulated State") }),
          ]),
          el("div", {
            class: "rl-sim-pin-strip-meta rl-mono",
            text: summary,
          }),
        ])
      );
    }

    function renderReferenceStrip() {
      clear(refSlot);
      if (!attachedReference) return;
      refSlot.appendChild(
        el("div", { class: "rl-ref-pin-strip" }, [
          el("div", { class: "rl-ref-pin-strip-head" }, [
            el("span", { class: "rl-ref-pin-strip-title" }, [
              svgIcon("layers", 12),
              el("span", { text: t("refContextLabel", "Figma / Reference Alignment") }),
            ]),
            el(
              "button",
              {
                class: "rl-icon-btn",
                type: "button",
                title: t("refDetachContext", "Detach reference context"),
                "aria-label": t("refDetachContext", "Detach reference context"),
                onClick: () => {
                  attachedReference = null;
                  renderReferenceStrip();
                },
              },
              [svgIcon("close", 12)]
            ),
          ]),
          el("div", {
            class: "rl-ref-pin-strip-meta rl-mono",
            text: formatReferenceDeltaSummary(attachedReference),
          }),
        ])
      );
    }

    function renderRepro() {
      clear(reproSlot);
      if (!attachedRepro || typeof mountReproCard !== "function") return;
      mountReproCard(reproSlot, attachedRepro, {
        t,
        compact: true,
        onCopy: () => {
          if (typeof onCopyTrace === "function") onCopyTrace();
        },
        onRemove: () => {
          releaseReproMedia(attachedRepro);
          attachedRepro = null;
          renderRepro();
        },
        onRerecord:
          typeof onRecordRepro === "function"
            ? () => {
                const currentDraft = textarea.value;
                releaseReproMedia(attachedRepro);
                close();
                onRecordRepro({
                  target: anchorEl,
                  groupElements: isGroup ? [...groupElements] : [],
                  clickPoint,
                  draftComment: currentDraft,
                });
              }
            : null,
        onHighlightSelector,
        onClearHighlight,
      });
    }

    function renderAttachment() {
      clear(attachSlot);
      if (!attachment) return;
      attachSlot.appendChild(
        el("div", { class: "rl-attach-preview" }, [
          el("img", { src: attachment.thumbUrl || attachment.dataUrl, alt: t("pastedReferenceAlt", "Pasted reference") }),
          el("button", {
            class: "rl-attach-remove",
            type: "button",
            title: t("removeImage", "Remove image"),
            onClick: () => {
              attachment = null;
              renderAttachment();
            },
          }, [svgIcon("close", 13)]),
        ])
      );
    }

    function updateCharMeter() {
      const len = textarea.value.length;
      const pct = Math.min(100, Math.round((len / MAX_CHARS) * 100));
      charBar.style.width = `${pct}%`;
      charBar.classList.toggle("is-warn", len >= MAX_CHARS * 0.8 && len <= MAX_CHARS);
      charBar.classList.toggle("is-over", len > MAX_CHARS);
      charCount.textContent = `${len}/${MAX_CHARS}`;
      charCount.style.color = len > MAX_CHARS ? "var(--rl-danger)" : "var(--rl-text-muted)";
    }

    textarea.addEventListener("input", updateCharMeter);

    textarea.addEventListener("paste", async (ev) => {
      const items = ev.clipboardData?.items;
      if (!items) return;
      for (const item of Array.from(items)) {
        if (item.type && item.type.startsWith("image/")) {
          const blob = item.getAsFile();
          if (!blob) continue;
          ev.preventDefault();
          const decoded = await decodePastedImage(blob);
          if (decoded) {
            attachment = decoded;
            renderAttachment();
          }
          break;
        }
      }
    });

    textarea.addEventListener("keydown", (ev) => {
      if ((ev.metaKey || ev.ctrlKey) && ev.key === "Enter") {
        ev.preventDefault();
        submit();
      }
    });

    // Voice dictation button (if Web Speech API is available)
    const SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition;
    const micBtn = SpeechRec
      ? el("button", {
          class: "rl-icon-btn",
          type: "button",
          title: t("dictate", "Voice dictation"),
          onClick: () => {
            if (dictating) {
              stopDictation();
              micBtn.classList.remove("is-active");
              return;
            }
            try {
              recognition = new SpeechRec();
              recognition.lang = dictateLocale(lang ? lang() : "en");
              recognition.interimResults = false;
              recognition.onresult = (resEv) => {
                const text = resEv.results?.[0]?.[0]?.transcript || "";
                if (text) {
                  textarea.value = textarea.value ? `${textarea.value.trim()} ${text}` : text;
                  updateCharMeter();
                }
              };
              recognition.onend = () => {
                dictating = false;
                micBtn.classList.remove("is-active");
              };
              recognition.onerror = () => {
                dictating = false;
                micBtn.classList.remove("is-active");
              };
              dictating = true;
              micBtn.classList.add("is-active");
              recognition.start();
            } catch {
              dictating = false;
            }
          },
        }, [svgIcon("mic", 15)])
      : null;

    function submit() {
      let comment = textarea.value.trim();
      if (!comment && !attachment && !attachedRepro && !attachedReference && !attachedAnimFrame) {
        textarea.focus();
        return;
      }
      if (!comment && attachedRepro) {
        const s = attachedRepro.summary || {};
        const dur = ((attachedRepro.durationMs || 0) / 1000).toFixed(1);
        comment = t("reproAutoComment", "Bug micro-repro ({s}s · {act} actions, {err} errors, {net} 4xx/5xx)", {
          s: dur,
          act: s.interactions || 0,
          err: s.consoleErrors || 0,
          net: s.failedRequests || 0,
        });
      } else if (!comment && attachedAnimFrame) {
        comment = t("motionAutoComment", "Animation glitch at frozen frame: {summary}", {
          summary: formatAnimationFrameSummary(attachedAnimFrame),
        });
      } else if (!comment && attachedReference) {
        comment = t("refAutoComment", "Alignment divergence vs {name}: {summary}", {
          name: attachedReference.name,
          summary: formatReferenceDeltaSummary(attachedReference),
        });
      }
      const liveRect = anchorEl.getBoundingClientRect();
      const rect = liveRect && (liveRect.width > 0 || liveRect.height > 0) ? liveRect : (initialRect || liveRect);
      const relX =
        clickPoint && rect.width > 0
          ? Math.max(0.05, Math.min(0.96, (clickPoint.x - rect.left) / rect.width))
          : 0.92;
      const relY =
        clickPoint && rect.height > 0
          ? Math.max(0.05, Math.min(0.95, (clickPoint.y - rect.top) / rect.height))
          : 0.14;

      const payload = {
        kind: isGroup ? "group" : "comment",
        tag: anchorEl?.tagName ? anchorEl.tagName.toLowerCase() : "",
        target: anchorEl,
        groupElements: isGroup ? [...groupElements] : [],
        fallbackRect: initialRect,
        selector: cssPath(anchorEl),
        selectors: isGroup ? groupElements.map((n) => cssPath(n)) : [cssPath(anchorEl)],
        label,
        component: comp,
        source: isGroup ? inspectElementSource(anchorEl, { fresh: true }) : source,
        sources: isGroup ? groupElements.map((n) => inspectElementSource(n, { fresh: true })) : undefined,
        pseudo: selectedPseudo,
        comment: includeSpacing ? `${comment}\n[Box: ${spacingText}]` : comment,
        pastedShot: attachment ? attachment.dataUrl : null,
        pastedThumb: attachment ? attachment.thumbUrl : null,
        attachment: attachment ? attachment.dataUrl : null,
        thumb: attachment ? attachment.thumbUrl : null,
        repro: attachedRepro || null,
        reference: attachedReference || null,
        simState: attachedSimState || null,
        animationFrame: attachedAnimFrame || null,
        componentSnapshot: includePropsSnap ? detectedPropsSnap : null,
        preserveBaseline: Boolean(preserveBaseline),
        relX,
        relY,
        pageX: Math.round((clickPoint?.x ?? rect.right) + (window.scrollX || 0)),
        pageY: Math.round((clickPoint?.y ?? rect.top) + (window.scrollY || 0)),
      };

      close();
      if (onSubmit) onSubmit(payload);
    }

    const foot = el("div", { class: "rl-pop-foot" }, [
      el("div", { style: { display: "flex", alignItems: "center", gap: "8px" } }, [
        micBtn,
        charCount,
      ]),
      el("div", { style: { display: "flex", alignItems: "center", gap: "6px" } }, [
        el("button", {
          class: "rl-btn is-ghost is-sm",
          type: "button",
          text: t("cancel", "Cancel"),
          onClick: () => {
            close();
            if (onCancel) onCancel();
          },
        }),
        el("button", {
          class: "rl-btn is-primary is-sm",
          type: "button",
          onClick: submit,
        }, [svgIcon("send", 13), el("span", { text: t("sendPin", "Send Pin") })]),
      ]),
    ]);

    card.appendChild(head);
    card.appendChild(body);
    card.appendChild(foot);
    root.appendChild(card);

    if (draftComment) {
      textarea.value = draftComment;
      updateCharMeter();
    }
    renderPropsStrip();
    renderReferenceStrip();
    renderSimStrip();
    renderAnimStrip();
    renderRepro();

    const hasExtraStrip = Boolean(attachedReference || attachedSimState || attachedAnimFrame || detectedPropsSnap);
    const cardW = attachedRepro ? 396 : 356;
    const cardMaxH = Math.min(
      attachedRepro ? 536 : hasExtraStrip ? 476 : 380,
      Math.max(300, window.innerHeight - 118)
    );
    const pos = placePopover(
      anchorEl.getBoundingClientRect(),
      { width: cardW, height: cardMaxH },
      { width: window.innerWidth, height: Math.max(320, window.innerHeight - 98) }
    );
    if (attachedRepro) card.classList.add("is-wide");
    card.style.maxHeight = `${Math.round(cardMaxH)}px`;
    card.style.left = `${Math.round(pos.left)}px`;
    card.style.top = `${Math.round(Math.max(12, Math.min(pos.top, window.innerHeight - 96 - cardMaxH)))}px`;

    activeInput = textarea;
    cleanupDrag = makeDraggable(card, head);
    setTimeout(() => textarea.focus(), 20);
  }

  return {
    open,
    close,
    isOpen: () => Boolean(card),
  };
}
