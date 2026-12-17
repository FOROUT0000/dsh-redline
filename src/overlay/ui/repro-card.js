import { el, clear, svgIcon, copyText } from "./dom-builder.js";
import {
  formatReproOffset,
  formatReproMarkdown,
  summarizeRepro,
  generatePlaywrightReproTest,
} from "../core/repro-recorder.js";

function isIssueEvent(ev) {
  if (!ev) return false;
  if (ev.kind === "error") return true;
  if (ev.kind === "console" && (ev.level === "error" || ev.level === "warn")) return true;
  if (ev.kind === "network" && ev.failed) return true;
  if (ev.kind === "perf") return true;
  return false;
}

function isActionEvent(ev) {
  if (!ev) return false;
  return (
    ev.kind === "click" ||
    ev.kind === "dblclick" ||
    ev.kind === "hover" ||
    ev.kind === "scroll" ||
    ev.kind === "input" ||
    ev.kind === "key" ||
    ev.kind === "mutation"
  );
}

function badgeMetaForEvent(ev) {
  if (ev.kind === "network") {
    if (ev.errorKind === "graphql") {
      return { text: "GQL 200", tone: "is-net-fail" };
    }
    if (ev.errorKind === "rpc") {
      return { text: "RPC 200", tone: "is-net-fail" };
    }
    const code = ev.status ? String(ev.status) : "ERR";
    return {
      text: `NET ${code}`,
      tone: ev.failed ? "is-net-fail" : "is-net",
    };
  }
  if (ev.kind === "perf") {
    if (ev.metric === "CLS") {
      return { text: "CLS", tone: Number(ev.value) >= 0.1 ? "is-error" : "is-warn" };
    }
    if (ev.metric === "INP") {
      return { text: "INP", tone: "is-error" };
    }
    return { text: "JANK", tone: Number(ev.durationMs) >= 200 ? "is-error" : "is-warn" };
  }
  if (ev.kind === "error" || (ev.kind === "console" && ev.level === "error")) {
    return { text: "ERR", tone: "is-error" };
  }
  if (ev.kind === "console" && ev.level === "warn") {
    return { text: "WARN", tone: "is-warn" };
  }
  if (ev.kind === "click" || ev.kind === "dblclick") {
    return { text: ev.kind === "dblclick" ? "DBL" : "CLICK", tone: "is-action" };
  }
  if (ev.kind === "hover") return { text: "HOVER", tone: "is-subtle" };
  if (ev.kind === "scroll") return { text: "SCROLL", tone: "is-subtle" };
  if (ev.kind === "mutation") return { text: "DOM", tone: "is-dom" };
  if (ev.kind === "input") return { text: "INPUT", tone: "is-action" };
  if (ev.kind === "key") return { text: "KEY", tone: "is-subtle" };
  return { text: String(ev.kind || "EV").toUpperCase().slice(0, 6), tone: "is-subtle" };
}

function eventBodyText(ev) {
  if (ev.kind === "network") {
    const dur = Number.isFinite(ev.durationMs) ? ` · ${Math.round(ev.durationMs)}ms` : "";
    const detail = ev.detail ? ` — ${ev.detail}` : "";
    return `${ev.method || "GET"} ${ev.url || ""}${dur}${detail}`;
  }
  if (ev.kind === "perf") {
    const metricVal =
      ev.metric === "CLS"
        ? `CLS ${Number(ev.value || 0).toFixed(3)}`
        : `${Math.round(Number(ev.durationMs) || 0)}ms`;
    const target = ev.label || ev.selector || "";
    const detail = ev.detail && !ev.detail.includes(metricVal) ? ` · ${ev.detail}` : "";
    return `${metricVal}${detail}${target ? ` · ${target}` : ""}`;
  }
  if (ev.kind === "console" || ev.kind === "error") {
    return ev.detail || "Runtime error";
  }
  if (ev.kind === "scroll") {
    return ev.detail || `y=${Math.round(ev.scrollY || 0)}`;
  }
  if (ev.kind === "mutation") {
    const target = ev.label || ev.selector || "";
    return target ? `${ev.detail || "state changed"} · ${target}` : ev.detail || "state changed";
  }
  const target = ev.label || ev.selector || "";
  const extra = ev.detail ? ` · ${ev.detail}` : "";
  return `${target}${extra}`.trim() || ev.kind;
}

function formatBytes(bytes) {
  const n = Number(bytes) || 0;
  if (n <= 0) return "";
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(0)} KB`;
  return `${(n / (1024 * 1024)).toFixed(2)} MB`;
}

export function buildReproCard(repro, {
  t,
  compact = false,
  onCopy,
  onRemove,
  onRerecord,
  onHighlightSelector,
  onClearHighlight,
} = {}) {
  if (!repro || typeof repro !== "object") return null;
  const tr = typeof t === "function" ? t : (_k, fb) => fb || _k;
  const events = Array.isArray(repro.events) ? repro.events : [];
  const summary = repro.summary || summarizeRepro(events, repro.durationMs || 0);
  const durSec = ((repro.durationMs || summary.durationMs || 0) / 1000).toFixed(1);
  const clipSrc = repro.clip?.blobUrl || repro.clip?.dataUrl || repro.clip?.url || "";
  const keyframes = Array.isArray(repro.keyframes) ? repro.keyframes.filter((k) => k && k.thumbUrl) : [];

  const issueCount = events.filter(isIssueEvent).length;
  const actionCount = events.filter(isActionEvent).length;
  let activeFilter = issueCount > 0 && compact ? "issues" : "all";
  let selectedFrameIdx = keyframes.length > 0 ? keyframes.length - 1 : -1;
  let pwExpanded = false;

  const getPlaywrightCode = () =>
    typeof repro.playwrightTest === "string" && repro.playwrightTest.trim()
      ? repro.playwrightTest.trim()
      : generatePlaywrightReproTest(repro);

  const card = el("div", { class: `rl-repro-card${compact ? " is-compact" : ""}` });

  const modeBadgeText = repro.retroactive
    ? !compact && keyframes.length > 0
      ? tr("reproModeInstantFrames", "Instant Replay · Frames")
      : tr("reproModeInstant", "Instant Replay")
    : clipSrc
      ? tr("reproModeClip", "Clip + Trace")
      : keyframes.length > 0
        ? tr("reproModeFrames", "Frames + Trace")
        : tr("reproModeTrace", "Trace");

  const pwSlot = el("div", { class: "rl-repro-pw-slot" });
  const pwToggleBtn = el(
    "button",
    {
      class: "rl-repro-pw-btn",
      type: "button",
      title: tr("reproPlaywrightToggle", "Preview & copy Playwright E2E test"),
      "aria-expanded": "false",
      onClick: () => {
        pwExpanded = !pwExpanded;
        pwToggleBtn.classList.toggle("is-active", pwExpanded);
        pwToggleBtn.setAttribute("aria-expanded", String(pwExpanded));
        renderPlaywrightBox();
      },
    },
    [svgIcon("code", 12), el("span", { text: compact ? "E2E" : "Playwright" })]
  );

  function renderPlaywrightBox() {
    clear(pwSlot);
    if (!pwExpanded) return;
    const code = getPlaywrightCode();
    if (!code) return;
    const copyBtn = el(
      "button",
      {
        class: "rl-btn is-sm",
        type: "button",
        onClick: async () => {
          await copyText(code);
          copyBtn.textContent = tr("copied", "Copied");
          setTimeout(() => {
            if (copyBtn.isConnected) copyBtn.textContent = tr("reproCopyPlaywright", "Copy .spec.ts");
          }, 1400);
          if (typeof onCopy === "function") onCopy(code);
        },
        text: tr("reproCopyPlaywright", "Copy .spec.ts"),
      }
    );
    pwSlot.appendChild(
      el("div", { class: "rl-repro-pw-box" }, [
        el("div", { class: "rl-repro-pw-head" }, [
          el("span", { class: "rl-repro-pw-title", text: "Playwright E2E (.spec.ts)" }),
          copyBtn,
        ]),
        el("pre", { class: "rl-repro-pw-code rl-mono", text: code }),
      ])
    );
  }

  const headerActions = el("div", { class: "rl-repro-head-actions" }, [
    pwToggleBtn,
    el(
      "button",
      {
        class: "rl-icon-btn",
        type: "button",
        title: tr("reproCopyTrace", "Copy repro timeline"),
        "aria-label": tr("reproCopyTrace", "Copy repro timeline"),
        onClick: async () => {
          const md = formatReproMarkdown(repro);
          await copyText(md);
          if (typeof onCopy === "function") onCopy(md);
        },
      },
      [svgIcon("copy", 13)]
    ),
    typeof onRerecord === "function"
      ? el(
          "button",
          {
            class: "rl-icon-btn",
            type: "button",
            title: tr("reproRerecord", "Record again"),
            "aria-label": tr("reproRerecord", "Record again"),
            onClick: () => onRerecord(),
          },
          [svgIcon("refresh", 13)]
        )
      : null,
    typeof onRemove === "function"
      ? el(
          "button",
          {
            class: "rl-icon-btn is-danger",
            type: "button",
            title: tr("reproRemove", "Remove micro-repro"),
            "aria-label": tr("reproRemove", "Remove micro-repro"),
            onClick: () => onRemove(),
          },
          [svgIcon("close", 13)]
        )
      : null,
  ]);

  const head = el("div", { class: "rl-repro-head" }, [
    el("div", { class: "rl-repro-title-row" }, [
      el("span", { class: `rl-repro-badge${repro.retroactive ? " is-replay" : ""}` }, [
        svgIcon(repro.retroactive ? "replay" : clipSrc ? "video" : "activity", 12),
        el("span", { text: `${durSec}s` }),
      ]),
      el("span", { class: "rl-repro-mode", text: modeBadgeText }),
    ]),
    headerActions,
  ]);
  card.appendChild(head);

  const perfSummaryParts = [];
  if (summary.totalCls > 0) perfSummaryParts.push(`CLS ${Number(summary.totalCls).toFixed(2)}`);
  if (summary.maxJankMs > 0) perfSummaryParts.push(`${Math.round(summary.maxJankMs)}ms jank`);

  // Metric counters strip
  const stats = el("div", { class: "rl-repro-stats" }, [
    el("span", {
      class: "rl-repro-stat",
      text: tr("reproStatActions", "{n} actions", { n: summary.interactions || 0 }),
    }),
    summary.mutations > 0
      ? el("span", {
          class: "rl-repro-stat",
          text: tr("reproStatDom", "{n} DOM", { n: summary.mutations }),
        })
      : null,
    el("span", {
      class: `rl-repro-stat${summary.consoleErrors > 0 ? " is-danger" : ""}`,
      text: tr("reproStatErrors", "{n} err", { n: summary.consoleErrors || 0 }),
    }),
    el("span", {
      class: `rl-repro-stat${summary.failedRequests > 0 ? " is-danger" : ""}`,
      text: summary.graphqlErrors > 0
        ? tr("reproStatNetGql", "{n} net ({g} GQL)", { n: summary.failedRequests || 0, g: summary.graphqlErrors })
        : tr("reproStatNet", "{n} 4xx/5xx", { n: summary.failedRequests || 0 }),
    }),
    summary.perfIssues > 0
      ? el("span", {
          class: `rl-repro-stat${summary.totalCls >= 0.1 || summary.maxJankMs >= 200 ? " is-danger" : " is-warn"}`,
          text: perfSummaryParts.join(" · ") || `${summary.perfIssues} perf`,
        })
      : null,
  ]);
  card.appendChild(stats);
  card.appendChild(pwSlot);

  // Tab Video Clip Player OR Interactive Keyframe Filmstrip
  if (clipSrc) {
    const sizeText = formatBytes(repro.clip?.sizeBytes);
    const videoEl = el("video", {
      class: "rl-repro-video",
      src: clipSrc,
      controls: true,
      playsinline: true,
      muted: true,
      preload: "metadata",
    });
    card.appendChild(
      el("div", { class: "rl-repro-media" }, [
        videoEl,
        sizeText
          ? el("div", { class: "rl-repro-media-meta", text: `WebM · ${durSec}s · ${sizeText}` })
          : null,
      ])
    );
  } else if (keyframes.length > 0) {
    const filmWrap = el("div", { class: "rl-repro-filmstrip-wrap" });
    const stageSlot = el("div", { class: "rl-repro-frame-stage" });
    const stripRow = el("div", { class: "rl-repro-filmstrip" });

    function renderFilmstrip() {
      clear(stageSlot);
      clear(stripRow);
      const activeFrame = keyframes[selectedFrameIdx] || keyframes[0];
      if (activeFrame) {
        stageSlot.appendChild(
          el("div", { class: "rl-repro-stage-inner" }, [
            el("img", {
              src: activeFrame.thumbUrl,
              alt: activeFrame.label || tr("reproKeyframeAlt", "Captured repro keyframe"),
            }),
            el("span", {
              class: "rl-repro-stage-tag",
              text: `${formatReproOffset(activeFrame.tMs)}${activeFrame.label ? ` · ${activeFrame.label}` : ""}`,
            }),
          ])
        );
      }
      if (keyframes.length > 1) {
        keyframes.forEach((kf, idx) => {
          stripRow.appendChild(
            el(
              "button",
              {
                class: `rl-repro-thumb${idx === selectedFrameIdx ? " is-active" : ""}`,
                type: "button",
                title: `${formatReproOffset(kf.tMs)} ${kf.label || ""}`.trim(),
                onClick: () => {
                  selectedFrameIdx = idx;
                  renderFilmstrip();
                },
              },
              [
                el("img", { src: kf.thumbUrl, alt: formatReproOffset(kf.tMs) }),
                el("span", { class: "rl-repro-thumb-ts", text: formatReproOffset(kf.tMs) }),
              ]
            )
          );
        });
      }
    }

    renderFilmstrip();
    filmWrap.appendChild(stageSlot);
    if (keyframes.length > 1) filmWrap.appendChild(stripRow);
    card.appendChild(filmWrap);
  }

  // Detected Race Conditions / Bug Anomalies
  if (Array.isArray(summary.anomalies) && summary.anomalies.length > 0) {
    const anomWrap = el("div", { class: "rl-repro-anomalies" }, [
      el("div", {
        class: "rl-repro-anomalies-title",
        text: tr("reproSignalsTitle", "Detected signals"),
      }),
      ...summary.anomalies.slice(0, 3).map((msg) =>
        el("div", { class: "rl-repro-anomaly-item", text: msg })
      ),
    ]);
    card.appendChild(anomWrap);
  }

  // Filterable Chronological Timeline
  const timelineWrap = el("div", { class: "rl-repro-timeline-wrap" });
  const filterRow = el("div", { class: "rl-repro-filters", role: "tablist" });
  const listEl = el("div", { class: "rl-repro-list" });

  function renderTimeline() {
    clear(filterRow);
    clear(listEl);

    const tabs = [
      { id: "all", label: `${tr("all", "All")} (${events.length})` },
      { id: "issues", label: `${tr("reproFilterIssues", "Errors & Net")} (${issueCount})` },
      { id: "actions", label: `${tr("reproFilterActions", "Actions")} (${actionCount})` },
    ];
    for (const tab of tabs) {
      filterRow.appendChild(
        el("button", {
          class: `rl-repro-filter${activeFilter === tab.id ? " is-active" : ""}`,
          type: "button",
          role: "tab",
          "aria-selected": String(activeFilter === tab.id),
          text: tab.label,
          onClick: () => {
            activeFilter = tab.id;
            renderTimeline();
          },
        })
      );
    }

    const filtered =
      activeFilter === "issues"
        ? events.filter(isIssueEvent)
        : activeFilter === "actions"
          ? events.filter(isActionEvent)
          : events;

    if (!filtered.length) {
      listEl.appendChild(
        el("div", {
          class: "rl-repro-empty",
          text: tr("reproTimelineEmpty", "No events in this filter."),
        })
      );
      return;
    }

    for (const ev of filtered.slice(0, 40)) {
      const badge = badgeMetaForEvent(ev);
      const bodyTxt = eventBodyText(ev);
      const row = el(
        "div",
        {
          class: `rl-repro-ev ${badge.tone}`,
          title: ev.selector ? `${bodyTxt} (${ev.selector})` : bodyTxt,
          onMouseenter: () => {
            if (ev.selector && typeof onHighlightSelector === "function") {
              onHighlightSelector(ev.selector);
            }
          },
          onMouseleave: () => {
            if (typeof onClearHighlight === "function") onClearHighlight();
          },
        },
        [
          el("span", { class: "rl-repro-ts", text: formatReproOffset(ev.tMs) }),
          el("span", { class: `rl-repro-kind ${badge.tone}`, text: badge.text }),
          el("span", { class: "rl-repro-msg", text: bodyTxt }),
        ]
      );
      listEl.appendChild(row);
    }
  }

  renderTimeline();
  timelineWrap.appendChild(filterRow);
  timelineWrap.appendChild(listEl);
  card.appendChild(timelineWrap);

  return card;
}
