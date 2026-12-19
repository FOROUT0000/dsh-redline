// SPDX-License-Identifier: MIT
(() => {
  "use strict";
  const ID = "dsh-redline";
  const REPO_URL = "https://github.com/klaus-2/dsh-redline";
  const API_PORTS = [47477, 47478, 47479, 47480, 47481, 47482, 47483, 47484, 47485, 47486, 47487, 47488, 47489, 47490, 47491, 47492, 47493, 47494, 47495, 47496];
  const HEALTH_TIMEOUT_MS = 1000;
  const SECRET_TIMEOUT_MS = 5000;
  let API_BASE = "http://127.0.0.1:47477";
  let identifiedApiBase = "";
  let apiDiscovery = null;
  const SECRET_HEADER = "x-dsh-redline-secret";
  let INSTANCE_SECRET = "";

  const TRACE_BOOT_AT = Date.now();
  const TRACE_QUEUE = [];
  const TRACE_FLUSH_INTERVAL_MS = 200;
  const TRACE_FLUSH_RETRY_MS = 5000;
  let traceFlushBusy = false;
  let traceFlushBlockedUntil = 0;
  let lastTraceFlushAt = 0;

  function nowTs() {
    const d = new Date();
    return d.toTimeString().slice(0, 8) + "." + String(d.getMilliseconds()).padStart(3, "0");
  }

  async function flushTrace() {
    if (identifiedApiBase === "" || TRACE_QUEUE.length === 0 || traceFlushBusy) return;
    if (Date.now() < traceFlushBlockedUntil) return;
    traceFlushBusy = true;
    lastTraceFlushAt = Date.now();
    try {
      while (TRACE_QUEUE.length > 0) {
        const chunk = TRACE_QUEUE.splice(0, 8);
        const detail = chunk.map((e) => `[trace] ${e.at} +${e.ms}ms ${e.msg}`).join("\n");
        try {
          const response = await fetch(`${API_BASE}/.lr/client-ping`, {
            method: "POST",
            headers: authHeaders({ "content-type": "application/json" }),
            body: JSON.stringify({ kind: "trace", detail: detail.slice(0, 2400) })
          });
          if (!response.ok) throw new Error(`status ${response.status}`);
        } catch (error) {
          TRACE_QUEUE.unshift(...chunk);
          traceFlushBlockedUntil = Date.now() + TRACE_FLUSH_RETRY_MS;
          log(`trace: flush failed (${String(error?.message ?? error).slice(0, 80)}), ${TRACE_QUEUE.length} kept for the next attempt`);
          break;
        }
      }
    } finally {
      traceFlushBusy = false;
    }
  }

  function log(...args) {
    try {
      const ts = nowTs();
      const text = args.map((a) => {
        if (a === null) return "null";
        if (typeof a === "object") {
          try { return JSON.stringify(a); } catch { return String(a); }
        }
        return String(a);
      }).join(" ");
      console.info(`[live-review client ${ts}]`, ...args);
      if (typeof window !== "undefined") {
        const at = new Date().toISOString();
        const ms = Date.now() - TRACE_BOOT_AT;
        window.__LR_LOGS__ = window.__LR_LOGS__ || [];
        window.__LR_LOGS__.push({ at, ts, ms, msg: text });
        if (window.__LR_LOGS__.length > 150) window.__LR_LOGS__.shift();
        TRACE_QUEUE.push({ at, ms, msg: text });
        if (TRACE_QUEUE.length > 160) TRACE_QUEUE.shift();
        if (Date.now() - lastTraceFlushAt >= TRACE_FLUSH_INTERVAL_MS) void flushTrace();
      }
    } catch {}
  }

  const versionOf = (text) => { const m = /^(\d{1,6})\.(\d{1,6})\.(\d{1,6})$/.exec(String(text ?? "")); return m === null ? undefined : m.slice(1).map(Number); };
  const compareVersions = (a, b) => { for (let i = 0; i < 3; i++) if (a[i] !== b[i]) return a[i] - b[i]; return 0; };
  const UI_LANGUAGES = ["en", "pt", "es", "fr", "de", "ja", "zh", "ru"];
  const detectUiLang = (tag) => {
    const l = String(tag || "en").toLowerCase();
    if (l.startsWith("pt")) return "pt";
    if (l.startsWith("es")) return "es";
    if (l.startsWith("fr")) return "fr";
    if (l.startsWith("de")) return "de";
    if (l.startsWith("ja")) return "ja";
    if (l.startsWith("zh")) return "zh";
    if (l.startsWith("ru")) return "ru";
    return "en";
  };
  const normalizeDockSetting = (value, fallback) => {
    const slots = ["dock-bottom-left", "dock-bottom-center", "dock-bottom-right", "dock-top-left", "dock-top-center", "dock-top-right"];
    const legacy = { left: "dock-top-left", top: "dock-top-center", right: "dock-top-right", bottom: "dock-bottom-center" };
    if (typeof value !== "string") return fallback;
    if (slots.includes(value)) return value;
    if (slots.includes("dock-" + value)) return "dock-" + value;
    if (Object.prototype.hasOwnProperty.call(legacy, value)) return legacy[value];
    return fallback;
  };

  let UPDATE_NAME = ID;
  const updateRoute = () => `/api/${UPDATE_NAME}.update`;
  const updateInstalledKey = () => `${UPDATE_NAME}.update.installed`;
  const whatsNewKey = () => `${UPDATE_NAME}.update.whatsNew`;
  const seenKey = () => `${UPDATE_NAME}.update.seen`;
  let primitives;

  let storedPrefs = { known: false, lang: "auto", support: "" };
  let latestSettings = null;
  const prefListeners = new Set();
  const settingsBroadcasters = new Set();
  function syncPrefs(settings, opts = {}) {
    if (settings === null || typeof settings !== "object") return;
    latestSettings = { ...settings };
    storedPrefs = { known: true, lang: typeof settings.lang === "string" ? settings.lang : "auto", support: typeof settings.support === "string" ? settings.support : "" };
    for (const fn of [...prefListeners]) fn(latestSettings);
    if (opts.broadcast !== false) {
      for (const fn of [...settingsBroadcasters]) {
        try { void fn(latestSettings); } catch {}
      }
    }
  }
  async function readStoredPrefs() {
    try {
      await discoverName();
      if (identifiedApiBase === "") return;
      const r = await fetch(API_BASE + "/.lr/settings", { cache: "no-store", headers: authHeaders() });
      const j = await r.json();
      if (j?.ok === true) syncPrefs(j.settings, { broadcast: false });
    } catch {}
  }
  async function writeStoredPrefs(value) {
    try {
      await discoverName();
      if (identifiedApiBase === "") return;
      const r = await fetch(API_BASE + "/.lr/settings", { method: "POST", headers: authHeaders({ "content-type": "application/json" }), body: JSON.stringify({ support: value.support }) });
      const j = await r.json().catch(() => ({}));
      if (j?.ok === true) syncPrefs(j.settings);
    } catch {}
  }
  const prefsLang = () => {
    const chosen = storedPrefs.lang;
    if (UI_LANGUAGES.includes(chosen)) return chosen;
    return detectUiLang(typeof navigator !== "undefined" && navigator.language ? navigator.language : "en");
  };
  const NOTES_LANG = { en: "en", pt: "pt-BR", es: "es", fr: "fr", de: "de", ja: "ja", zh: "zh-CN", ru: "ru" };

  const UPDATE_DICTS = {
    en: {
      "update.title": "Updates",
      "update.checking": "Checking for updates…",
      "update.current": "You have the latest version.",
      "update.available": "Version {version} is available.",
      "update.installing": "Installing {version}…",
      "update.restart": "Version {version} is installed. Restart the harness to finish.",
      "update.manual": "Version {version} is available. This copy was not installed from npm; update it from Settings → Plugins.",
      "update.failed": "Update check failed: {error}",
      "update.version": "Version {version}",
      "update.check": "Check for updates",
      "update.install": "Update now",
      "update.notes": "Release notes",
      "update.whatsNew": "What's new",
      "whatsNew.title": "What's new in {version}",
      "whatsNew.close": "Close",
      "whatsNew.star": "Enjoying Redline? ",
      "whatsNew.starLink": "Star it on GitHub",
      "whatsNew.starDismiss": "Don't ask again",
      "support.star": "⭐",
      "support.thanks": "Thank you! Every star helps the project reach more people."
    },
    pt: {
      "update.title": "Atualizações",
      "update.checking": "Verificando atualizações…",
      "update.current": "Você já tem a versão mais recente.",
      "update.available": "A versão {version} está disponível.",
      "update.installing": "Instalando {version}…",
      "update.restart": "A versão {version} está instalada. Reinicie o harness para concluir.",
      "update.manual": "A versão {version} está disponível. Esta cópia não foi instalada pelo npm; atualize em Settings → Plugins.",
      "update.failed": "Falha ao verificar atualizações: {error}",
      "update.version": "Versão {version}",
      "update.check": "Verificar atualizações",
      "update.install": "Atualizar agora",
      "update.notes": "Notas da versão",
      "update.whatsNew": "Novidades",
      "whatsNew.title": "Novidades da versão {version}",
      "whatsNew.close": "Fechar",
      "whatsNew.star": "Gostando do Redline? ",
      "whatsNew.starLink": "Deixe uma estrela no GitHub",
      "whatsNew.starDismiss": "Não perguntar novamente",
      "support.star": "⭐",
      "support.thanks": "Obrigado! Cada estrela ajuda o projeto a chegar em mais pessoas."
    },
    es: {
      "update.title": "Actualizaciones",
      "update.checking": "Buscando actualizaciones…",
      "update.current": "Tienes la última versión.",
      "update.available": "La versión {version} está disponible.",
      "update.installing": "Instalando {version}…",
      "update.restart": "La versión {version} está instalada. Reinicia el harness para terminar.",
      "update.manual": "La versión {version} está disponible. Esta copia no se instaló desde npm; actualízala en Settings → Plugins.",
      "update.failed": "Error al buscar actualizaciones: {error}",
      "update.version": "Versión {version}",
      "update.check": "Buscar actualizaciones",
      "update.install": "Actualizar ahora",
      "update.notes": "Notas de la versión",
      "update.whatsNew": "Novedades",
      "whatsNew.title": "Novedades en {version}",
      "whatsNew.close": "Cerrar",
      "whatsNew.star": "¿Te gusta Redline? ",
      "whatsNew.starLink": "Dale una estrella en GitHub",
      "whatsNew.starDismiss": "No volver a preguntar",
      "support.star": "⭐",
      "support.thanks": "¡Gracias! Cada estrella ayuda a que el proyecto llegue a más personas."
    },
    fr: {
      "update.title": "Mises à jour",
      "update.checking": "Recherche de mises à jour…",
      "update.current": "Vous disposez de la dernière version.",
      "update.available": "La version {version} est disponible.",
      "update.installing": "Installation de {version}…",
      "update.restart": "La version {version} est installée. Redémarrez le harness pour terminer.",
      "update.manual": "La version {version} est disponible. Cette copie n'a pas été installée via npm ; mettez-la à jour dans Settings → Plugins.",
      "update.failed": "Échec de la vérification : {error}",
      "update.version": "Version {version}",
      "update.check": "Vérifier les mises à jour",
      "update.install": "Mettre à jour",
      "update.notes": "Notes de version",
      "update.whatsNew": "Nouveautés",
      "whatsNew.title": "Nouveautés de la version {version}",
      "whatsNew.close": "Fermer",
      "whatsNew.star": "Vous appréciez Redline ? ",
      "whatsNew.starLink": "Mettre une étoile sur GitHub",
      "whatsNew.starDismiss": "Ne plus demander",
      "support.star": "⭐",
      "support.thanks": "Merci ! Chaque étoile aide le projet à toucher plus de monde."
    },
    de: {
      "update.title": "Updates",
      "update.checking": "Suche nach Updates…",
      "update.current": "Sie nutzen die neueste Version.",
      "update.available": "Version {version} ist verfügbar.",
      "update.installing": "Installiere {version}…",
      "update.restart": "Version {version} wurde installiert. Starten Sie den Harness zum Abschluss neu.",
      "update.manual": "Version {version} ist verfügbar. Diese Kopie wurde nicht über npm installiert; aktualisieren Sie sie unter Settings → Plugins.",
      "update.failed": "Update-Prüfung fehlgeschlagen: {error}",
      "update.version": "Version {version}",
      "update.check": "Nach Updates suchen",
      "update.install": "Jetzt aktualisieren",
      "update.notes": "Versionshinweise",
      "update.whatsNew": "Neuigkeiten",
      "whatsNew.title": "Neu in {version}",
      "whatsNew.close": "Schließen",
      "whatsNew.star": "Gefällt Ihnen Redline? ",
      "whatsNew.starLink": "Auf GitHub mit Stern markieren",
      "whatsNew.starDismiss": "Nicht mehr fragen",
      "support.star": "⭐",
      "support.thanks": "Danke! Jeder Stern hilft dem Projekt, mehr Menschen zu erreichen."
    },
    ja: {
      "update.title": "アップデート",
      "update.checking": "アップデートを確認中…",
      "update.current": "最新バージョンです。",
      "update.available": "バージョン {version} が利用可能です。",
      "update.installing": "{version} をインストール中…",
      "update.restart": "バージョン {version} がインストールされました。完了するにはハーネスを再起動してください。",
      "update.manual": "バージョン {version} が利用可能です。このコピーは npm 以外からインストールされているため、Settings → Plugins から更新してください。",
      "update.failed": "アップデート確認に失敗しました: {error}",
      "update.version": "バージョン {version}",
      "update.check": "アップデートを確認",
      "update.install": "今すぐ更新",
      "update.notes": "リリースノート",
      "update.whatsNew": "新機能",
      "whatsNew.title": "{version} の新機能",
      "whatsNew.close": "閉じる",
      "whatsNew.star": "Redline を気に入りましたか？ ",
      "whatsNew.starLink": "GitHub でスターを付ける",
      "whatsNew.starDismiss": "今後は表示しない",
      "support.star": "⭐",
      "support.thanks": "ありがとうございます！スターがプロジェクトの広がりにつながります。"
    },
    zh: {
      "update.title": "更新",
      "update.checking": "正在检查更新…",
      "update.current": "您已是最新版本。",
      "update.available": "有新版本 {version} 可用。",
      "update.installing": "正在安装 {version}…",
      "update.restart": "{version} 已安装。重启 harness 以完成更新。",
      "update.manual": "有新版本 {version} 可用。此副本并非通过 npm 安装；请在设置 → 插件中更新。",
      "update.failed": "检查更新失败：{error}",
      "update.version": "版本 {version}",
      "update.check": "检查更新",
      "update.install": "立即更新",
      "update.notes": "版本说明",
      "update.whatsNew": "新功能",
      "whatsNew.title": "{version} 的新功能",
      "whatsNew.close": "关闭",
      "whatsNew.star": "喜欢 Redline 吗？ ",
      "whatsNew.starLink": "去 GitHub 点个 Star",
      "whatsNew.starDismiss": "不再询问",
      "support.star": "⭐",
      "support.thanks": "感谢支持！每一颗 Star 都能让项目帮到更多人。"
    },
    ru: {
      "update.title": "Обновления",
      "update.checking": "Проверяю обновления…",
      "update.current": "У вас последняя версия.",
      "update.available": "Доступна версия {version}.",
      "update.installing": "Ставлю {version}…",
      "update.restart": "Версия {version} установлена. Перезапустите harness.",
      "update.manual": "Доступна версия {version}. Эта копия установлена не из npm; обновите её через «Settings → Plugins».",
      "update.failed": "Проверка обновлений не удалась: {error}",
      "update.version": "Версия {version}",
      "update.check": "Проверить обновления",
      "update.install": "Обновить",
      "update.notes": "Заметки о релизе",
      "update.whatsNew": "Что нового",
      "whatsNew.title": "Что нового в {version}",
      "whatsNew.close": "Закрыть",
      "whatsNew.star": "Нравится Redline? ",
      "whatsNew.starLink": "Поставить звезду на GitHub",
      "whatsNew.starDismiss": "Больше не спрашивать",
      "support.star": "⭐",
      "support.thanks": "Спасибо! Каждая звезда помогает проекту."
    }
  };
  const makeUpdateT = (lang) => (key, vars) => {
    const text = (UPDATE_DICTS[lang] ?? UPDATE_DICTS.en)[key] ?? UPDATE_DICTS.en[key] ?? key;
    return vars === undefined ? text : text.replace(/\{(\w+)\}/g, (match, name) => (Object.hasOwn(vars, name) ? String(vars[name]) : match));
  };

  const RELEASE_TAG_URL = REPO_URL + "/releases/tag/v";
  const matchLanguage = (ids, active) => {
    const lower = String(active ?? "").toLowerCase();
    return ids.find((x) => x.toLowerCase() === lower) ?? ids.find((x) => x.toLowerCase() === lower.split("-")[0]);
  };
  const notesByLanguage = (value) => (value !== null && typeof value === "object" ? Object.fromEntries(Object.entries(value)
    .filter(([id, text]) => /^[a-z]{2,3}(?:-[A-Za-z0-9]{2,8})?$/.test(id) && typeof text === "string" && text.trim() !== "")) : {});
  const notesIn = (notes, active) => {
    const id = matchLanguage(Object.keys(notes), active) ?? (Object.hasOwn(notes, "en") ? "en" : Object.keys(notes)[0]);
    return { lang: id, text: notes[id] };
  };
  const isGitHubUrl = (value) => typeof value === "string" && /^https:\/\/github\.com(?:\/|$)/.test(value);
  let nameDiscovery = null;
  const discoverName = async () => { try { if (identifiedApiBase !== "") return; nameDiscovery ??= resolveApiBase(); await nameDiscovery; } catch {} };

  function createUpdater() {
    let state = { status: "idle" };
    let busy = false;
    const listeners = new Set();
    const set = (next) => { state = next; for (const fn of [...listeners]) fn(); return state; };
    const remembered = () => { try { return window.localStorage.getItem(updateInstalledKey()); } catch { return null; } };
    const updater = {
      manager: undefined,
      getSnapshot: () => state,
      subscribe: (fn) => { listeners.add(fn); return () => { listeners.delete(fn); }; },
      async check() {
        if (busy) return state;
        const before = state;
        busy = true;
        set({ ...state, status: "checking" });
        try {
          await discoverName();
          const response = await fetch(updateRoute(), { cache: "no-store" });
          const info = await response.json().catch(() => null);
          if ((!response.ok || info === null) && before.status === "restart") return set(before);
          if (!response.ok || info === null || info.ok === false) throw new Error(info?.error ?? `HTTP ${response.status}`);
          const installed = versionOf(info.installed);
          const current = versionOf(info.current);
          const installedNewer = installed !== undefined && current !== undefined && compareVersions(installed, current) > 0;
          const status = installedNewer ? "restart" : !info.newer ? "current" : remembered() === info.latest ? "restart" : info.managed ? "available" : "manual";
          return set({ status, info });
        } catch (error) {
          if (before.status === "restart") return set(before);
          return set({ status: "error", info: state.info, error: String(error?.message ?? error) });
        }
        finally { busy = false; }
      },
      async install() {
        const { info } = state;
        if (busy || state.status !== "available" || updater.manager === undefined) return state;
        if (versionOf(info?.latest) === undefined || info?.name !== UPDATE_NAME) return set({ status: "error", info, error: "malformed update info" });
        busy = true;
        set({ status: "installing", info });
        try {
          const install = async (spec) => {
            const reply = await updater.manager.installBundle(spec, { requestId: `${UPDATE_NAME}-update-${info.latest}-${Date.now()}` });
            if (!reply?.ok) throw new Error(reply?.error?.message ?? reply?.error?.diagnostic?.split("\n").find((line) => line.trim() !== "") ?? reply?.error?.code ?? "plugin manager did not answer");
            return reply.value;
          };
          let result = await install(`${info.name}@${info.latest}`);
          if (result.error?.code === "already-installed") result = await install(`https://registry.npmjs.org/${info.name}/-/${info.name}-${info.latest}.tgz`);
          const firstLine = () => result.error?.diagnostic?.split("\n").find((line) => line.trim() !== "") ?? result.error?.code ?? result.application;
          const live = result.application === "applied";
          if (!live && result.application !== "restart-required" && result.version !== info.latest) throw new Error(firstLine());
          try { window.localStorage.setItem(updateInstalledKey(), info.latest); } catch {}
          const notes = typeof info.notes === "string" && info.notes !== "" ? { notes: info.notes } : {};
          try { window.localStorage.setItem(whatsNewKey(), JSON.stringify({ version: info.latest, ...notes, url: info.url })); } catch {}
          return set(live ? { status: "current", info: { ...info, current: info.latest, newer: false } } : { status: "restart", info });
        } catch (error) { return set({ status: "error", info, error: String(error?.message ?? error) }); }
        finally { busy = false; }
      }
    };
    return updater;
  }

  function createWhatsNew() {
    let note = null;
    let running = null;
    let loaded = false;
    let refreshSeq = 0;
    const listeners = new Set();
    const emit = () => { for (const fn of [...listeners]) fn(); };
    const set = (next) => { note = next; emit(); };
    const starDue = () => storedPrefs.known && storedPrefs.support !== "dismissed" && storedPrefs.support !== "thanked";
    const ask = async () => {
      try {
        await discoverName();
        const response = await fetch(`${updateRoute()}?current=1`, { cache: "no-store" });
        const answer = response.ok ? await response.json() : undefined;
        const nums = versionOf(answer?.current);
        return nums === undefined ? undefined : { version: answer.current, nums, notes: notesByLanguage(answer?.notes) };
      } catch { return undefined; }
    };
    return {
      getSnapshot: () => note,
      getRunning: () => running,
      subscribe: (fn) => { listeners.add(fn); return () => { listeners.delete(fn); }; },
      close: () => set(null),
      stopStar(hide) {
        storedPrefs = { ...storedPrefs, support: hide ? "dismissed" : "thanked" };
        for (const fn of [...prefListeners]) fn();
        void writeStoredPrefs(storedPrefs);
        if (note !== null) set({ ...note, star: hide ? false : "thanked" });
      },
      refresh() {
        const seq = ++refreshSeq;
        ask().then((run) => { if (seq === refreshSeq) { running = run === undefined ? null : { version: run.version, notes: run.notes }; emit(); } });
      },
      show() { if (running !== null && Object.keys(running.notes).length > 0) set({ version: running.version, notes: running.notes, url: RELEASE_TAG_URL + running.version, star: starDue() }); },
      async load() {
        if (loaded) return;
        loaded = true;
        let raw = null;
        await discoverName();
        try { raw = window.localStorage.getItem(whatsNewKey()); if (raw !== null) window.localStorage.removeItem(whatsNewKey()); } catch { return; }
        const keep = () => { try { if (window.localStorage.getItem(whatsNewKey()) === null) window.localStorage.setItem(whatsNewKey(), raw); } catch {} };
        const run = await ask();
        running = run === undefined ? null : { version: run.version, notes: run.notes }; emit();
        let record;
        if (raw !== null) {
          let saved; try { saved = JSON.parse(raw); } catch { saved = undefined; }
          const version = versionOf(saved?.version);
          if (version !== undefined) {
            if (run === undefined) { keep(); return; }
            const order = compareVersions(run.nums, version);
            if (order < 0) { keep(); return; }
            if (order === 0) record = { version: saved.version, notes: { ...(typeof saved.notes === "string" && saved.notes.trim() !== "" ? { en: saved.notes } : {}), ...run.notes },
              url: isGitHubUrl(saved.url) ? saved.url : undefined };
          }
        }
        if (run === undefined) return;
        let seen; try { seen = versionOf(window.localStorage.getItem(seenKey())); } catch { return; }
        if (seen !== undefined && compareVersions(run.nums, seen) <= 0) return;
        try { window.localStorage.setItem(seenKey(), run.version); } catch {}
        const shown = record ?? (seen === undefined ? undefined : { version: run.version, notes: run.notes, url: RELEASE_TAG_URL + run.version });
        if (shown === undefined || Object.keys(shown.notes).length === 0) return;
        await readStoredPrefs();
        set({ ...shown, star: starDue() });
      }
    };
  }

  const UPDATE_STYLES = [
    ".lr-update { display: flex; align-items: center; gap: 14px; flex-wrap: wrap; padding: 14px 16px; border: 1px solid var(--rls-border, var(--dsw-alias-border-l1, rgba(255,255,255,0.1))); border-radius: 14px; background: var(--rls-bg-card, var(--dsw-alias-bg-layer-1, #14161b)); }",
    ".lr-update-title { font-family: var(--rls-font-display, system-ui, sans-serif); font-size: 13.5px; font-weight: 700; letter-spacing: -0.01em; color: var(--rls-text, var(--dsw-alias-label-primary, #f3f2ee)); }",
    ".lr-update-status { display: flex; flex: 1; min-width: 180px; flex-wrap: wrap; align-items: baseline; gap: 4px 10px; font-size: 12.5px; line-height: 18px; color: var(--rls-text-dim, var(--dsw-alias-label-secondary, #b2b6c2)); font-variant-numeric: tabular-nums; }",
    ".lr-update-ver { font-family: var(--rls-font-mono, ui-monospace, monospace); font-size: 11.5px; font-weight: 600; color: var(--rls-text, var(--dsw-alias-label-primary, #f3f2ee)); }",
    ".lr-update-link { color: var(--rls-ink, #e11d2e); font-weight: 600; text-decoration: underline; text-underline-offset: 3px; }",
    ".lr-update-open { padding: 0; font: inherit; font-weight: 500; color: var(--rls-text-dim, var(--dsw-alias-label-secondary, #b2b6c2)); background: none; border: none; text-decoration: underline; text-underline-offset: 3px; cursor: pointer; transition: color 140ms ease; }",
    ".lr-update-open:hover { color: var(--rls-text, var(--dsw-alias-label-primary, #f3f2ee)); }",
    ".lr-update-action { flex: none; height: 32px; padding: 0 14px; font-family: inherit; font-size: 12.5px; font-weight: 600; white-space: nowrap; color: var(--rls-text, var(--dsw-alias-label-primary, #f3f2ee)); background: var(--rls-bg-recessed, var(--dsw-alias-bg-layer-2, #1b1e25)); border: 1px solid var(--rls-border, var(--dsw-alias-border-l1, rgba(255,255,255,0.12))); border-radius: 9px; cursor: pointer; transition: border-color 150ms ease, background 150ms ease, transform 110ms ease; }",
    ".lr-update-action:hover { border-color: var(--rls-ink-border, rgba(225,29,46,0.5)); background: var(--rls-ink-soft, rgba(225,29,46,0.13)); }",
    ".lr-update-action:active { transform: scale(0.98); }",
    ".lr-update-action[data-install=\"true\"] { background: var(--rls-ink, #e11d2e); border-color: transparent; color: #ffffff; box-shadow: 0 4px 14px rgba(225,29,46,0.3); }",
    ".lr-update-action[data-install=\"true\"]:hover { background: var(--rls-ink-hover, #f02e3f); }",
    ".lr-update-action:disabled { opacity: 0.48; cursor: default; transform: none; }",
    ".lr-update-action:focus-visible, .lr-update-open:focus-visible, .lr-update-link:focus-visible { outline: 2px solid var(--rls-ink, #e11d2e); outline-offset: 2px; }",
    "@media (prefers-reduced-motion: reduce) { .lr-update-action, .lr-update-open { transition: none; } }"
  ].join("\n");

  function UpdateSettings({ updater, whatsNew, t }) {
    const h = React.createElement;
    const state = React.useSyncExternalStore(updater.subscribe, updater.getSnapshot);
    const running = React.useSyncExternalStore(whatsNew.subscribe, whatsNew.getRunning);
    React.useEffect(() => { if (updater.getSnapshot().status === "idle") updater.check(); }, []);
    React.useEffect(() => { whatsNew.refresh(); }, [whatsNew]);
    const { status, info } = state;
    const latest = status === "restart" && versionOf(info?.installed) !== undefined ? info.installed : info?.latest;
    const text = status === "checking" || status === "idle" ? t("update.checking")
      : status === "error" ? t("update.failed", { error: state.error })
      : t("update." + status, { version: latest });
    const canInstall = status === "available" && updater.manager !== undefined;
    return h("div", { key: "update", className: "lr-update" },
      h("div", { className: "lr-update-title" }, t("update.title")),
      h("div", { className: "lr-update-status", role: "status" },
        info?.current ? h("span", { className: "lr-update-ver" }, t("update.version", { version: info.current })) : null,
        text,
        info?.url && status !== "current" ? h("a", { className: "lr-update-link", href: info.url, target: "_blank", rel: "noopener noreferrer" }, t("update.notes")) : null,
        running !== null && primitives?.Modal !== undefined && Object.keys(running.notes).length > 0 ? h("button", { type: "button", className: "lr-update-open", onClick: () => whatsNew.show() }, t("update.whatsNew")) : null),
      h("button", {
        type: "button",
        className: "lr-update-action",
        "data-install": canInstall ? "true" : undefined,
        disabled: status === "checking" || status === "installing",
        onClick: () => (canInstall ? updater.install() : updater.check())
      }, canInstall ? t("update.install") : t("update.check")));
  }

  const STAR_PATH = "M12 2.6l2.9 5.9 6.5 0.9-4.7 4.6 1.1 6.5-5.8-3.1-5.8 3.1 1.1-6.5L2.6 9.4l6.5-0.9z";
  const makeStarIcon = (h, size) => h("svg", { width: size, height: size, viewBox: "0 0 24 24", fill: "#f59e0b", stroke: "#b45309", strokeWidth: 1.2, strokeLinejoin: "round", "aria-hidden": "true", style: { display: "block" } }, h("path", { d: STAR_PATH }));
  const makeBrandMark = (h, size = 20) => h("svg", { width: size, height: size, viewBox: "0 0 24 24", fill: "none", stroke: "#ffffff", strokeWidth: 2.2, strokeLinecap: "round", strokeLinejoin: "round", "aria-hidden": "true", style: { display: "block" } },
    h("path", { d: "M5 19L19 5M14 5h5v5M5 10V5h5M19 14v5h-5" }));

  const parseReleaseBlocks = (rawText) => {
    const rawLines = String(rawText ?? "").split(/\r?\n/);
    const hasMarkup = rawLines.some((line) => /^#{1,6}\s+/.test(line.trim()) || /^\s*[-*•]\s+/.test(line));
    if (!hasMarkup) {
      const cleaned = rawLines.map((line) => line.trim()).filter((line) => line !== "");
      if (cleaned.length <= 1) return cleaned.length === 1 ? [{ type: "para", text: cleaned[0] }] : [];
      return [{ type: "list", items: cleaned }];
    }
    const blocks = [];
    let currentList = null;
    const flushList = () => { if (currentList !== null) { blocks.push(currentList); currentList = null; } };
    for (const raw of rawLines) {
      const trimmed = raw.trim();
      if (trimmed === "") { flushList(); continue; }
      const heading = /^#{1,6}\s+(.+)$/.exec(trimmed);
      if (heading !== null) {
        flushList();
        blocks.push({ type: "heading", text: heading[1].trim() });
        continue;
      }
      const bullet = /^\s*[-*•]\s+(.+)$/.exec(raw);
      if (bullet !== null) {
        if (currentList === null) currentList = { type: "list", items: [] };
        currentList.items.push(bullet[1].trim());
        continue;
      }
      flushList();
      blocks.push({ type: "para", text: trimmed });
    }
    flushList();
    return blocks;
  };

  const renderReleaseInline = (h, text) => {
    const value = String(text ?? "");
    if (!/\*\*[^*\n]+\*\*|`[^`\n]+`/.test(value)) return value;
    const parts = [];
    const re = /\*\*([^*\n]+)\*\*|`([^`\n]+)`/g;
    let last = 0;
    let match;
    let idx = 0;
    while ((match = re.exec(value)) !== null) {
      if (match.index > last) parts.push(value.slice(last, match.index));
      if (match[1] !== undefined) parts.push(h("strong", { key: "b-" + idx++, className: "lr-wn-strong" }, match[1]));
      else if (match[2] !== undefined) parts.push(h("code", { key: "c-" + idx++, className: "lr-wn-code" }, match[2]));
      last = match.index + match[0].length;
    }
    if (last < value.length) parts.push(value.slice(last));
    return parts;
  };

  const WHATS_NEW_STYLES = [
    ".lr-wn.lr-wn { --lr-wn-ink: var(--brand-vermilion, #e11d2e); --lr-wn-ink-soft: rgba(225,29,46,0.13); --lr-wn-ink-border: rgba(225,29,46,0.44); --lr-wn-bg: var(--dsw-alias-bg-layer-1, #14161b); --lr-wn-recessed: var(--dsw-alias-bg-layer-2, #1b1e25); --lr-wn-border: var(--dsw-alias-border-l1, rgba(255,255,255,0.11)); --lr-wn-border-subtle: var(--dsw-alias-border-l2, rgba(255,255,255,0.07)); --lr-wn-text: var(--dsw-alias-label-primary, #f3f2ee); --lr-wn-text-dim: var(--dsw-alias-label-secondary, #b2b6c2); --lr-wn-text-muted: var(--dsw-alias-label-tertiary, #808796); --lr-wn-display: \"Bricolage Grotesque\", \"Plus Jakarta Sans\", \"DM Sans\", system-ui, sans-serif; --lr-wn-sans: \"DM Sans\", \"Segoe UI\", system-ui, -apple-system, sans-serif; --lr-wn-mono: \"JetBrains Mono\", ui-monospace, \"Cascadia Code\", monospace; width: min(560px, 100%); max-height: calc(100vh - 40px); font-family: var(--lr-wn-sans); animation: lr-wn-enter 190ms cubic-bezier(0.16, 1, 0.3, 1) both; }",
    ".lr-wn *, .lr-wn *::before, .lr-wn *::after { box-sizing: border-box; }",
    ".lr-wn-banner { position: relative; display: flex; align-items: center; justify-content: space-between; gap: 14px; padding: 13px 15px; margin-bottom: 16px; border-radius: 12px; border: 1px solid var(--lr-wn-border); background: radial-gradient(240px 110px at 0% 0%, rgba(225,29,46,0.12) 0%, transparent 74%), var(--lr-wn-recessed); overflow: hidden; }",
    ".lr-wn-banner::after { content: \"\"; position: absolute; inset: 0 0 0 auto; width: 124px; background-image: radial-gradient(circle, var(--lr-wn-border) 1px, transparent 1px); background-size: 10px 10px; opacity: 0.7; mask-image: linear-gradient(90deg, transparent, #000 72%); -webkit-mask-image: linear-gradient(90deg, transparent, #000 72%); pointer-events: none; }",
    ".lr-wn-brand-wrap { position: relative; z-index: 1; display: flex; align-items: center; gap: 12px; min-width: 0; }",
    ".lr-wn-emblem { width: 38px; height: 38px; border-radius: 10px; background: var(--lr-wn-ink); display: grid; place-items: center; flex: none; box-shadow: 0 6px 16px rgba(225,29,46,0.3); }",
    ".lr-wn-identity { min-width: 0; display: flex; flex-direction: column; gap: 2px; }",
    ".lr-wn-name { font-family: var(--lr-wn-display); font-size: 16px; font-weight: 700; letter-spacing: -0.02em; line-height: 1.2; color: var(--lr-wn-text); }",
    ".lr-wn-name span { color: var(--lr-wn-ink); }",
    ".lr-wn-meta { display: flex; align-items: center; flex-wrap: wrap; gap: 6px; font-size: 12px; line-height: 1.35; color: var(--lr-wn-text-dim); }",
    ".lr-wn-ver { font-family: var(--lr-wn-mono); font-size: 11.5px; font-weight: 600; color: var(--lr-wn-ink); font-variant-numeric: tabular-nums; }",
    ".lr-wn-sep { color: var(--lr-wn-text-muted); user-select: none; }",
    ".lr-whatsnew { max-height: min(46vh, 380px); overflow-y: auto; overscroll-behavior: contain; padding: 2px 4px 4px; border-radius: 8px; font-family: var(--lr-wn-sans); font-size: 13.5px; line-height: 22px; color: var(--lr-wn-text); overflow-wrap: anywhere; scrollbar-width: thin; scrollbar-color: var(--lr-wn-border) transparent; }",
    ".lr-whatsnew:focus { outline: none; }",
    ".lr-whatsnew:focus-visible { outline: 1px solid var(--lr-wn-border); outline-offset: 4px; }",
    ".lr-wn-heading { font-family: var(--lr-wn-display); font-size: 13.5px; font-weight: 700; letter-spacing: -0.015em; line-height: 1.35; color: var(--lr-wn-text); margin: 0 0 11px; padding-bottom: 8px; border-bottom: 1px solid var(--lr-wn-border-subtle); }",
    ".lr-wn-heading:not(:first-child) { margin-top: 18px; }",
    ".lr-whatsnew p { margin: 0; color: var(--lr-wn-text); }",
    ".lr-whatsnew p + p, .lr-whatsnew ul + p, .lr-whatsnew p + ul { margin-top: 10px; }",
    ".lr-whatsnew ul { display: flex; flex-direction: column; gap: 10px; margin: 0; padding: 0; list-style: none; }",
    ".lr-whatsnew li { position: relative; padding-left: 17px; color: var(--lr-wn-text); }",
    ".lr-whatsnew li::before { content: \"\"; position: absolute; left: 2px; top: 8px; width: 6px; height: 6px; border-radius: 2px; background: var(--lr-wn-ink); }",
    ".lr-wn-strong { font-weight: 600; color: var(--lr-wn-text); }",
    ".lr-wn-code { font-family: var(--lr-wn-mono); font-size: 12px; padding: 1px 5px; border-radius: 5px; background: var(--lr-wn-recessed); color: var(--lr-wn-text); }",
    ".lr-whatsnew-star { display: flex; flex-wrap: wrap; align-items: center; gap: 10px 12px; margin-top: 16px; padding: 11px 14px; border: 1px solid rgba(245,158,11,0.34); border-radius: 12px; background: linear-gradient(115deg, rgba(245,158,11,0.09) 0%, var(--lr-wn-recessed) 64%); font-size: 12.5px; line-height: 18px; color: var(--lr-wn-text-dim); }",
    ".lr-whatsnew-star-icon { display: inline-flex; align-items: center; justify-content: center; flex: none; }",
    ".lr-whatsnew-star-text { flex: 1 1 150px; min-width: 0; color: var(--lr-wn-text-dim); }",
    ".lr-whatsnew-star-actions { display: inline-flex; flex-wrap: wrap; align-items: center; gap: 6px 8px; margin-left: auto; }",
    ".lr-whatsnew-link { display: inline-flex; align-items: center; height: 30px; padding: 0 12px; font-size: 12px; font-weight: 600; white-space: nowrap; color: var(--lr-wn-text); text-decoration: none; background: rgba(245,158,11,0.16); border: 1px solid rgba(245,158,11,0.48); border-radius: 8px; transition: border-color 140ms ease, background 140ms ease, transform 110ms ease; }",
    ".lr-whatsnew-link:hover { border-color: rgba(245,158,11,0.82); background: rgba(245,158,11,0.24); }",
    ".lr-whatsnew-link:active { transform: scale(0.98); }",
    ".lr-whatsnew-dismiss { height: 30px; padding: 0 8px; font: inherit; font-size: 12px; font-weight: 500; color: var(--lr-wn-text-muted); background: transparent; border: none; border-radius: 7px; cursor: pointer; transition: color 130ms ease, background 130ms ease; }",
    ".lr-whatsnew-dismiss:hover { color: var(--lr-wn-text); background: color-mix(in srgb, var(--lr-wn-border) 38%, transparent); }",
    ".lr-whatsnew-star[data-state=\"thanked\"] .lr-whatsnew-star-icon { animation: lr-wn-pop 700ms cubic-bezier(0.34,1.56,0.64,1) both; }",
    ".lr-whatsnew-star[data-state=\"thanked\"] .lr-whatsnew-star-text { color: var(--lr-wn-text); font-weight: 500; }",
    ".lr-whatsnew-foot { display: flex; flex: 1; flex-wrap: wrap; align-items: center; justify-content: flex-end; gap: 10px 14px; min-width: 0; }",
    ".lr-whatsnew-notes { margin-right: auto; font-size: 12.5px; font-weight: 500; color: var(--lr-wn-text-dim); text-decoration: none; border-bottom: 1px solid var(--lr-wn-border); padding-bottom: 1px; transition: color 140ms ease, border-color 140ms ease; }",
    ".lr-whatsnew-notes::after { content: \"\\00a0\\2197\"; font-size: 11px; }",
    ".lr-whatsnew-notes:hover { color: var(--lr-wn-ink); border-color: var(--lr-wn-ink-border); }",
    ".lr-whatsnew-link:focus-visible, .lr-whatsnew-dismiss:focus-visible, .lr-whatsnew-notes:focus-visible { outline: 2px solid var(--lr-wn-ink); outline-offset: 2px; }",
    "@keyframes lr-wn-enter { from { opacity: 0; transform: translateY(8px) scale(0.985); } to { opacity: 1; transform: translateY(0) scale(1); } }",
    "@keyframes lr-wn-pop { 0% { transform: scale(0.4) rotate(-30deg); } 62% { transform: scale(1.36) rotate(10deg); } 100% { transform: scale(1) rotate(0deg); } }",
    "@media (max-width: 480px) { .lr-wn-banner { padding: 11px 12px; } .lr-whatsnew { max-height: min(44vh, 320px); } .lr-whatsnew-star-actions { margin-left: 0; width: 100%; justify-content: flex-start; } }",
    "@media (prefers-reduced-motion: reduce) { .lr-wn { animation: none; } .lr-whatsnew-link, .lr-whatsnew-dismiss, .lr-whatsnew-notes { transition: none; } .lr-whatsnew-star-icon { animation: none !important; } }"
  ].join("\n");

  const trapDialogFocus = () => {
    if (typeof document === "undefined") return undefined;
    const before = document.activeElement;
    const dialog = () => document.querySelector(".lr-wn");
    dialog()?.querySelector("[data-lr-autofocus]")?.focus();
    const onKey = (event) => {
      const root = dialog();
      if (event.key !== "Tab" || root === null) return;
      const items = [...root.querySelectorAll("a[href], button:not([disabled]), [tabindex=\"0\"]")];
      if (items.length === 0) return;
      const first = items[0];
      const last = items[items.length - 1];
      const at = document.activeElement;
      if (!root.contains(at)) { event.preventDefault(); first.focus(); }
      else if (event.shiftKey && at === first) { event.preventDefault(); last.focus(); }
      else if (!event.shiftKey && at === last) { event.preventDefault(); first.focus(); }
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      if (before?.isConnected) before.focus?.();
    };
  };

  const updater = createUpdater();
  const whatsNew = createWhatsNew();
  const subscribePrefs = (fn) => { prefListeners.add(fn); return () => { prefListeners.delete(fn); }; };
  const prefsSnapshot = () => storedPrefs;

  function WhatsNewDialog() {
    const h = React.createElement;
    const note = React.useSyncExternalStore(whatsNew.subscribe, whatsNew.getSnapshot);
    React.useSyncExternalStore(subscribePrefs, prefsSnapshot);
    const open = note !== null && primitives?.Modal !== undefined;
    React.useEffect(() => (open ? trapDialogFocus() : undefined), [open]);
    const lang = prefsLang();
    const t = makeUpdateT(lang);
    if (!open) return null;
    const shown = notesIn(note.notes, NOTES_LANG[lang]);
    const headingTitle = t("whatsNew.title", { version: note.version });
    const title = "Redline — " + headingTitle;
    const blocks = parseReleaseBlocks(shown.text);
    const thanked = note.star === "thanked";
    return h(primitives.Modal, {
      open: true,
      onClose: whatsNew.close,
      closeLabel: t("whatsNew.close"),
      title,
      className: "lr-wn",
      footer: h("div", { className: "lr-whatsnew-foot" },
        note.url === undefined ? null : h("a", { className: "lr-whatsnew-notes", href: note.url, target: "_blank", rel: "noopener noreferrer" }, t("update.notes")),
        h(primitives.Button, { variant: "primary", onClick: whatsNew.close }, t("whatsNew.close")))
    },
      h("style", null, WHATS_NEW_STYLES),
      h("div", { className: "lr-wn-banner" },
        h("div", { className: "lr-wn-brand-wrap" },
          h("div", { className: "lr-wn-emblem", "aria-hidden": "true" }, makeBrandMark(h, 19)),
          h("div", { className: "lr-wn-identity" },
            h("div", { className: "lr-wn-name" }, "dsh-", h("span", null, "redline")),
            h("div", { className: "lr-wn-meta" },
              h("span", { className: "lr-wn-ver" }, "v" + note.version),
              h("span", { className: "lr-wn-sep", "aria-hidden": "true" }, "·"),
              h("span", null, t("update.notes")))))),
      h("div", { className: "lr-whatsnew", lang: shown.lang, tabIndex: 0, role: "region", "aria-label": title, "data-lr-autofocus": "" },
        blocks.map((block, index) => {
          if (block.type === "heading") return h("div", { key: "h-" + index, className: "lr-wn-heading", role: "heading", "aria-level": 3 }, renderReleaseInline(h, block.text));
          if (block.type === "list") return h("ul", { key: "u-" + index }, block.items.map((item, i) => h("li", { key: i }, renderReleaseInline(h, item))));
          return h("p", { key: "p-" + index }, renderReleaseInline(h, block.text));
        })),
      note.star ? h("div", { className: "lr-whatsnew-star", "data-state": thanked ? "thanked" : "ask" },
        h("span", { className: "lr-whatsnew-star-icon", "aria-hidden": "true" }, makeStarIcon(h, 18)),
        thanked ? h("span", { className: "lr-whatsnew-star-text", role: "status" }, t("support.thanks")) : [
          h("span", { key: "text", className: "lr-whatsnew-star-text" }, t("whatsNew.star").trim()),
          h("span", { key: "actions", className: "lr-whatsnew-star-actions" },
            h("a", { className: "lr-whatsnew-link", href: REPO_URL, target: "_blank", rel: "noopener noreferrer", onClick: () => whatsNew.stopStar(false) }, t("whatsNew.starLink")),
            h("button", { type: "button", className: "lr-whatsnew-dismiss", onClick: () => whatsNew.stopStar(true) }, t("whatsNew.starDismiss")))
        ]) : null);
  }
  const HOTKEY_MODIFIER_LABELS = { ctrl: "Ctrl", alt: "Alt", shift: "Shift", meta: "Meta" };

  const shortcutKey = (event, modifiers) => {
    const produced = String(event.key ?? "").toLowerCase();
    if (modifiers.length === 0 && /^[a-z0-9]$/.test(produced)) return produced;
    const code = String(event.code ?? "");
    const letter = /^Key([A-Za-z])$/.exec(code);
    if (letter !== null) return letter[1].toLowerCase();
    const digit = /^(?:Digit|Numpad)(\d)$/.exec(code);
    if (digit !== null) return digit[1];
    return produced;
  };

  const formatHotkeyText = (text, fallback) => {
    const parts = String(text ?? "").split("+").map((part) => part.trim()).filter((part) => part !== "");
    if (parts.length === 0) return fallback.toUpperCase();
    const key = parts.at(-1);
    const modifiers = parts.slice(0, -1).map((part) => part.toLowerCase());
    return [...modifiers.map((name) => HOTKEY_MODIFIER_LABELS[name] ?? name), key.toUpperCase()].join("+");
  };

  async function resolveInstanceSecret(route) {
    if (INSTANCE_SECRET !== "") return INSTANCE_SECRET;
    try {
      log("resolveInstanceSecret: requesting " + route);
      const r = await fetch(route, { cache: "no-store", signal: AbortSignal.timeout(SECRET_TIMEOUT_MS) });
      const j = await r.json();
      if (j && j.ok && typeof j.secret === "string" && j.secret !== "") {
        INSTANCE_SECRET = j.secret;
        log("resolveInstanceSecret: secret acquired");
      } else {
        log("resolveInstanceSecret: route answered ok=" + j?.ok);
      }
    } catch (error) {
      log("resolveInstanceSecret: failed " + String(error?.message ?? error).slice(0, 80));
    }
    return INSTANCE_SECRET;
  }

  function authHeaders(extra) {
    if (identifiedApiBase === "" || identifiedApiBase !== API_BASE) throw new Error("the Redline host has not been identified");
    const headers = { ...(extra ?? {}) };
    if (INSTANCE_SECRET !== "") headers[SECRET_HEADER] = INSTANCE_SECRET;
    return headers;
  }
  let React = null;
  async function resolveApiBase() {
    if (identifiedApiBase !== "") return identifiedApiBase;
    if (apiDiscovery === null) {
      apiDiscovery = (async () => {
        log("api discovery: probing ports...");
        for (const port of API_PORTS) {
          try {
            const r = await fetch(`http://127.0.0.1:${port}/.lr/health`, { cache: "no-store", signal: AbortSignal.timeout(HEALTH_TIMEOUT_MS) });
            if (!r.ok) continue;
            const j = await r.json().catch(() => null);
            if (j === null || j.ok !== true || typeof j.name !== "string" || !j.name.startsWith("dsh-redline") || j.port !== port) continue;
            log(`api discovery: host ${j.name} found on :${port}, fetching secret...`);
            if (await resolveInstanceSecret(`/api/${j.name}.secret`) === "") {
              log(`api discovery: host on :${port} ok but secret is unavailable`);
              apiDiscovery = null;
              return null;
            }
            API_BASE = `http://127.0.0.1:${port}`;
            identifiedApiBase = API_BASE;
            UPDATE_NAME = j.name;
            log(`api discovery: identified base ${API_BASE}`);
            return API_BASE;
          } catch {}
        }
        log("api discovery: no host found in port range");
        apiDiscovery = null;
        return null;
      })();
    }
    return apiDiscovery;
  }

  function RedlineSettings() {
    const [state, setState] = React.useState({ loaded: false, settings: { lang: "auto", keys: { comment: "c", adjust: "v", draw: "d", hidePins: "h" }, screenshot: true, cropPad: 72, smartContextBudget: true, autoCaptureErrors: true, groupByComponent: true }, error: "", capture: null, captureKey: "", saved: 0, keyError: "", keyHint: "", supportPopped: false });

    const captureRef = React.useRef(undefined);
    const settingsRef = React.useRef(state.settings);

    const saveGenerationRef = React.useRef(0);

    const readFailedRef = React.useRef(false);
    const reload = React.useCallback(async () => {

      const generation = saveGenerationRef.current;
      try {
        await resolveApiBase();
        const r = await fetch(API_BASE + "/.lr/settings", { cache: "no-store", headers: authHeaders() });
        const j = await r.json();
        if (!r.ok && j.ok !== true) {
          readFailedRef.current = true;
          setState((prev) => ({ ...prev, error: "unreachable" }));
          return;
        }
        if (j.ok) {
          const answer = j.settings !== null && typeof j.settings === "object" ? j.settings : undefined;
          if (saveGenerationRef.current === generation && answer !== undefined) {
            settingsRef.current = answer;
            readFailedRef.current = false;
            syncPrefs(answer, { broadcast: false });
            setState((prev) => ({ ...prev, loaded: true, settings: answer }));
          } else {
            setState((prev) => ({ ...prev, loaded: true }));
          }        }
      } catch {

        readFailedRef.current = true;
        setState((prev) => ({ ...prev, error: "unreachable" }));
      }
    }, []);
    React.useEffect(() => { reload(); }, [reload]);
    const save = async (patch) => {

      const current = settingsRef.current;
      const previous = current;
      const merged = { ...current, ...patch, keys: { ...current.keys, ...(patch.keys ?? {}) } };

      settingsRef.current = merged;
      const generation = saveGenerationRef.current + 1;
      saveGenerationRef.current = generation;
      setState((prev) => ({ ...prev, settings: merged, keyError: "" }));

      if (readFailedRef.current) {
        settingsRef.current = previous;
        setState((prev) => ({ ...prev, settings: previous, saved: 0, keyError: "not-loaded" }));
        return;
      }
      try {
        const r = await fetch(API_BASE + "/.lr/settings", { method: "POST", headers: authHeaders({ "content-type": "application/json" }), body: JSON.stringify(merged) });
        const j = await r.json().catch(() => ({}));

        if (saveGenerationRef.current !== generation) return;

        if (j.ok === true && j.settings !== null && typeof j.settings === "object") {
          settingsRef.current = j.settings;
          readFailedRef.current = false;
          syncPrefs(j.settings);
          setState((prev) => ({ ...prev, settings: j.settings, saved: Date.now() }));
          return;
        }
        if (j.ok === false) {

          settingsRef.current = previous;
          setState((prev) => ({ ...prev, settings: previous, saved: 0, keyError: j.error === "duplicate-key" ? "duplicate-key" : String(j.error ?? "save failed") }));
          return;
        }
        settingsRef.current = previous;
        setState((prev) => ({ ...prev, settings: previous, saved: 0, keyError: "save failed" }));
      } catch (error) {
        settingsRef.current = previous;
        setState((prev) => ({ ...prev, settings: previous, saved: 0, keyError: String(error?.message ?? "save failed").slice(0, 160) }));
      }
    };
    React.useEffect(() => {
      if (state.supportPopped !== true) return;
      const timer = setTimeout(() => setState((prev) => ({ ...prev, supportPopped: false })), 6000);
      return () => clearTimeout(timer);
    }, [state.supportPopped]);
    React.useEffect(() => {
      const follow = (nextFull) => {
        if (!storedPrefs.known) return;
        const cur = settingsRef.current;
        const merged = nextFull && typeof nextFull === "object"
          ? { ...cur, ...nextFull, keys: { ...cur.keys, ...(nextFull.keys ?? {}) } }
          : { ...cur, support: storedPrefs.support };
        if (JSON.stringify(cur) === JSON.stringify(merged)) return;
        settingsRef.current = merged;
        setState((prev) => ({ ...prev, settings: merged }));
      };
      prefListeners.add(follow);
      return () => { prefListeners.delete(follow); };
    }, []);
    const lang = state.settings.lang !== "auto" && UI_LANGUAGES.includes(state.settings.lang) ? state.settings.lang : detectUiLang(navigator.language || "en");
    const L = {
      en: { title: "Point at elements on the page — the agent fixes the code", secInterface: "Appearance & Interface", secShortcuts: "Keyboard Shortcuts", secCapture: "Capture & A11y Audit", secHandoff: "Agent Handoff Quality", secTemplates: "Comment Templates", smartContextBudget: "Smart context budget", smartContextBudgetDesc: "Send only the minimal HTML subtree, relevant classes/tokens, and exact CSS diff instead of full computed styles", autoCaptureErrors: "Auto-capture console & network errors", autoCaptureErrorsDesc: "Attach runtime/console errors and failed API requests from the 10s prior to clicking each pin", groupByComponent: "Group pins by component / file", groupByComponentDesc: "Cluster multiple pins in the same component, source file, or UI area so the agent applies one coherent patch", captureComponentProps: "Sanitized component props & state", captureComponentPropsDesc: "In React/Vue dev builds, optionally attach a compact, secret-redacted summary of current props and state so the agent edits the right conditional branch", lang: "Language", langDesc: "Overlay and chat card language. Auto follows this app.", auto: "Auto (follow the app)", theme: "Theme", themeDesc: "How the overlay looks on the page", themeDark: "Dark", themeLight: "Light", themeContrast: "High contrast", hotkeys: "Shortcuts", hotkeyComment: "Comment mode key", hotkeyAdjust: "Adjust mode key", hotkeyDraw: "Draw mode key", hotkeyHidePins: "Hide pins key", capture: "Click here and press a key", duplicateKey: "That shortcut is already used by another mode. Pick a different one.", reservedKey: "\"{k}\" is reserved by the browser or the app and never reaches the page.", screenshot: "Screenshot", screenshotDesc: "Attach a cropped screenshot of the marked region with each pin", pad: "Context padding (px)", quality: "Capture quality", qualityDesc: "JPEG quality and maximum size of the crops", qualityLight: "Light", qualityStandard: "Standard", qualityHigh: "High", timeout: "Capture timeout (s)", timeoutDesc: "Seconds before a slow capture falls back to a simplified crop. 0 waits forever.", auditLimit: "Audit element limit", auditLimitDesc: "Maximum elements checked by the page audit (50 to 2000)", drawDock: "Drawing dock position", drawDockDesc: "Where the drawing toolbar docks", drawDockLeft: "Left (vertical)", drawDockTop: "Top (horizontal)", drawDockRight: "Right (vertical)", drawDockBottom: "Bottom (above the main dock)", mainToolbarDock: "Toolbar position", mainToolbarDockDesc: "Where the main toolbar docks", mainToolbarDockBottomLeft: "Bottom left", mainToolbarDockBottomCenter: "Bottom center", mainToolbarDockBottomRight: "Bottom right", mainToolbarDockTopLeft: "Top left", mainToolbarDockTopCenter: "Top center", mainToolbarDockTopRight: "Top right", mainToolbarHide: "Hide the main toolbar", mainToolbarHideDesc: "Collapse the toolbar into a small grip", links: "Project", repo: "GitHub repository", issues: "Report an issue", saveError: "The settings were not saved", notLoaded: "The settings could not be read from the service, so they were not changed", unreachable: "Redline service unreachable", savedNote: "Saved", tplTitle: "Comment templates", tplDesc: "One-click messages inserted into the comment composer. Changes apply on save.", tplAdd: "Add template", tplEdit: "Edit", tplRemove: "Remove", tplSave: "Save", tplCancel: "Cancel", tplEmpty: "No custom templates - the built-in ones are used.", tplReset: "Restore defaults", tplPlaceholder: "Template text", tourReplay: "Show the tour again", tourReplayDesc: "The intro tour returns on the next page the overlay injects.", supportTitle: "Star the project on GitHub", supportMessage: "If the overlay saves you time, a ⭐ on GitHub takes seconds and helps other people find it.", starAction: "Star on GitHub", supportThanks: "Thank you! Every star helps the project reach more people.", supportDismiss: "Dismiss" },
      pt: { title: "Aponte para elementos da página — o agente corrige o código", secInterface: "Aparência e Interface", secShortcuts: "Atalhos de Teclado", secCapture: "Captura e Auditoria A11y", secHandoff: "Qualidade do Handoff para o Agente", secTemplates: "Modelos de Comentário", smartContextBudget: "Orçamento de contexto inteligente", smartContextBudgetDesc: "Envia apenas a sub-árvore HTML mínima, classes/tokens relevantes e o diff CSS exato (em vez de estilos computados inteiros)", autoCaptureErrors: "Captura automática de erros de console e rede", autoCaptureErrorsDesc: "Anexa automaticamente aos pins erros de console/runtime e falhas de API ocorridos nos 10s anteriores ao clique", groupByComponent: "Agrupar pins por componente / arquivo", groupByComponentDesc: "Estrutura vários pins da mesma área ou componente juntos para o agente aplicar um único patch coerente", captureComponentProps: "Snapshot sanitizado de props e state", captureComponentPropsDesc: "Em builds dev React/Vue, anexa opcionalmente um resumo compacto (com segredos ocultados) das props e state atuais para editar o branch certo", lang: "Idioma", langDesc: "Idioma do overlay e do card no chat. Auto segue este aplicativo.", auto: "Automático (segue o app)", theme: "Tema", themeDesc: "Como o overlay fica na página", themeDark: "Escuro", themeLight: "Claro", themeContrast: "Alto contraste", hotkeys: "Atalhos", hotkeyComment: "Tecla do modo comentário", hotkeyAdjust: "Tecla do modo ajuste", hotkeyDraw: "Tecla do modo desenho", hotkeyHidePins: "Tecla de ocultar pins", capture: "Clique aqui e pressione uma tecla", duplicateKey: "Esse atalho já é usado por outro modo. Escolha outro.", reservedKey: "\"{k}\" é reservado pelo navegador ou pelo app e nunca chega à página.", screenshot: "Screenshot", screenshotDesc: "Anexa um recorte da região marcada a cada pin", pad: "Margem de contexto (px)", quality: "Qualidade da captura", qualityDesc: "Qualidade JPEG e tamanho máximo dos recortes", qualityLight: "Leve", qualityStandard: "Padrão", qualityHigh: "Alta", timeout: "Tempo limite da captura (s)", timeoutDesc: "Segundos antes de uma captura lenta tentar o recorte simplificado. 0 espera para sempre.", auditLimit: "Limite de elementos auditados", auditLimitDesc: "Máximo de elementos verificados pela auditoria da página (50 a 2000)", drawDock: "Posição da barra de desenho", drawDockDesc: "Onde a barra de desenho fica ancorada", drawDockLeft: "Esquerda (vertical)", drawDockTop: "Topo (horizontal)", drawDockRight: "Direita (vertical)", drawDockBottom: "Embaixo (acima da barra principal)", mainToolbarDock: "Posição da barra principal", mainToolbarDockDesc: "Onde a barra principal fica ancorada", mainToolbarDockBottomLeft: "Inferior esquerdo", mainToolbarDockBottomCenter: "Inferior central", mainToolbarDockBottomRight: "Inferior direito", mainToolbarDockTopLeft: "Superior esquerdo", mainToolbarDockTopCenter: "Superior central", mainToolbarDockTopRight: "Superior direito", mainToolbarHide: "Ocultar a barra principal", mainToolbarHideDesc: "Recolher a barra em uma alça pequena", links: "Projeto", repo: "Repositório no GitHub", issues: "Reportar um problema", saveError: "As configurações não foram salvas", notLoaded: "As configurações não puderam ser lidas do serviço, então não foram alteradas", unreachable: "Serviço do Redline inacessível", savedNote: "Salvo", tplTitle: "Modelos de comentário", tplDesc: "Mensagens inseridas com um clique no compositor. As alterações valem após salvar.", tplAdd: "Adicionar modelo", tplEdit: "Editar", tplRemove: "Remover", tplSave: "Salvar", tplCancel: "Cancelar", tplEmpty: "Nenhum modelo personalizado - os padrão são usados.", tplReset: "Restaurar padrão", tplPlaceholder: "Texto do modelo", tourReplay: "Ver o tour novamente", tourReplayDesc: "O tour volta na próxima página em que o overlay for injetado.", supportTitle: "Dar estrela ao projeto no GitHub", supportMessage: "Se o overlay te poupa tempo, uma ⭐ no GitHub leva segundos e ajuda outras pessoas a encontrá-lo.", starAction: "Dar uma estrela", supportThanks: "Obrigado! Cada estrela ajuda o projeto a chegar em mais pessoas.", supportDismiss: "Dispensar" },
      es: { title: "Señala elementos de la página — el agente corrige el código", secInterface: "Apariencia e Interfaz", secShortcuts: "Atajos de Teclado", secCapture: "Captura y Auditoría A11y", secHandoff: "Calidad de Entrega al Agente", secTemplates: "Plantillas de Comentario", smartContextBudget: "Presupuesto inteligente de contexto", smartContextBudgetDesc: "Envía solo el subárbol HTML mínimo, clases/tokens relevantes y el diff CSS exacto en lugar de estilos computados completos", autoCaptureErrors: "Captura automática de errores de consola y red", autoCaptureErrorsDesc: "Adjunta automáticamente errores de consola/ejecución y fallos de API de los 10s previos al clic", groupByComponent: "Agrupar pines por componente / archivo", groupByComponentDesc: "Agrupa varios pines del mismo componente, archivo o zona para aplicar un único parche coherente", captureComponentProps: "Snapshot sanitizado de props y state", captureComponentPropsDesc: "En builds dev React/Vue, adjunta opcionalmente un resumen compacto y sin secretos de props y estado para editar la rama correcta", lang: "Idioma", langDesc: "Idioma del overlay y la tarjeta del chat. Auto sigue a esta app.", auto: "Automático (seguir a la app)", theme: "Tema", themeDesc: "Cómo se ve el overlay en la página", themeDark: "Oscuro", themeLight: "Claro", themeContrast: "Alto contraste", hotkeys: "Atajos", hotkeyComment: "Tecla de modo comentario", hotkeyAdjust: "Tecla de modo estilos", hotkeyDraw: "Tecla de modo dibujo", hotkeyHidePins: "Tecla para ocultar pines", capture: "Haz clic aquí y pulsa una tecla", duplicateKey: "Ese atajo ya está asignado a otro modo. Elige otro.", reservedKey: "\"{k}\" está reservada por el navegador o la app y no llega a la página.", screenshot: "Captura de pantalla", screenshotDesc: "Adjunta un recorte de la región marcada en cada pin", pad: "Margen de contexto (px)", quality: "Calidad de captura", qualityDesc: "Calidad JPEG y tamaño máximo de los recortes", qualityLight: "Ligera", qualityStandard: "Estándar", qualityHigh: "Alta", timeout: "Tiempo límite de captura (s)", timeoutDesc: "Segundos antes de recurrir a un recorte simplificado. 0 espera indefinidamente.", auditLimit: "Límite de elementos auditados", auditLimitDesc: "Máximo de elementos comprobados por la auditoría de página (50 a 2000)", drawDock: "Posición de la barra de dibujo", drawDockDesc: "Dónde se acopla la barra de dibujo", drawDockLeft: "Izquierda", drawDockTop: "Arriba", drawDockRight: "Derecha", drawDockBottom: "Abajo", mainToolbarDock: "Posición de la barra principal", mainToolbarDockDesc: "Dónde se acopla la barra principal", mainToolbarDockBottomLeft: "Inferior izquierda", mainToolbarDockBottomCenter: "Inferior centro", mainToolbarDockBottomRight: "Inferior derecha", mainToolbarDockTopLeft: "Superior izquierda", mainToolbarDockTopCenter: "Superior centro", mainToolbarDockTopRight: "Superior derecha", mainToolbarHide: "Ocultar la barra principal", mainToolbarHideDesc: "Contraer la barra en un pequeño tirador", links: "Proyecto", repo: "Repositorio en GitHub", issues: "Reportar un problema", saveError: "No se guardaron los ajustes", notLoaded: "No se pudieron leer los ajustes del servicio, así que no se modificaron", unreachable: "Servicio de Redline inaccesible", savedNote: "Guardado", tplTitle: "Plantillas de comentario", tplDesc: "Mensajes de un clic en el compositor. Se aplican al guardar.", tplAdd: "Añadir plantilla", tplEdit: "Editar", tplRemove: "Eliminar", tplSave: "Guardar", tplCancel: "Cancelar", tplEmpty: "Sin plantillas personalizadas — se usan las predeterminadas.", tplReset: "Restaurar predeterminadas", tplPlaceholder: "Texto de la plantilla", tourReplay: "Mostrar el recorrido de nuevo", tourReplayDesc: "El recorrido volverá a aparecer en la próxima página inyectada.", supportTitle: "Da una estrella al proyecto en GitHub", supportMessage: "Si el overlay te ahorra tiempo, una ⭐ en GitHub toma segundos y ayuda a otros a encontrarlo.", starAction: "Dar estrella en GitHub", supportThanks: "¡Gracias! Cada estrella ayuda a que el proyecto llegue a más personas.", supportDismiss: "Descartar" },
      fr: { title: "Pointez des éléments sur la page — l'agent corrige le code", secInterface: "Apparence et Interface", secShortcuts: "Raccourcis Clavier", secCapture: "Capture et Audit A11y", secHandoff: "Qualité du Handoff Agent", secTemplates: "Modèles de Commentaire", smartContextBudget: "Budget de contexte intelligent", smartContextBudgetDesc: "Envoie uniquement le sous-arbre HTML minimal, les classes/tokens utiles et le diff CSS exact au lieu des styles calculés complets", autoCaptureErrors: "Capture auto des erreurs console & réseau", autoCaptureErrorsDesc: "Joint automatiquement les erreurs console/runtime et requêtes API échouées des 10s avant le clic", groupByComponent: "Regrouper les repères par composant / fichier", groupByComponentDesc: "Regroupe plusieurs repères d'un même composant ou fichier pour appliquer un seul patch cohérent", captureComponentProps: "Snapshot assaini des props & state", captureComponentPropsDesc: "En dev React/Vue, joint en option un résumé compact et expurgé des props et états actuels pour modifier la bonne branche", lang: "Langue", langDesc: "Langue de l'overlay et de la carte de discussion. Auto suit cette application.", auto: "Auto (suivre l'application)", theme: "Thème", themeDesc: "Apparence de l'overlay sur la page", themeDark: "Sombre", themeLight: "Clair", themeContrast: "Contraste élevé", hotkeys: "Raccourcis", hotkeyComment: "Touche mode commentaire", hotkeyAdjust: "Touche mode styles", hotkeyDraw: "Touche mode dessin", hotkeyHidePins: "Touche masquer les repères", capture: "Cliquez ici puis appuyez sur une touche", duplicateKey: "Ce raccourci est déjà utilisé par un autre mode. Choisissez-en un autre.", reservedKey: "« {k} » est réservée par le navigateur ou l'application et n'atteint pas la page.", screenshot: "Capture d'écran", screenshotDesc: "Joindre une capture recadrée de la zone marquée à chaque repère", pad: "Marge de contexte (px)", quality: "Qualité de capture", qualityDesc: "Qualité JPEG et taille maximale des recadrages", qualityLight: "Légère", qualityStandard: "Standard", qualityHigh: "Haute", timeout: "Délai de capture (s)", timeoutDesc: "Secondes avant qu'une capture lente bascule en mode simplifié. 0 attend indéfiniment.", auditLimit: "Limite d'éléments audités", auditLimitDesc: "Nombre maximal d'éléments vérifiés par l'audit (50 à 2000)", drawDock: "Position de la barre de dessin", drawDockDesc: "Où s'ancre la barre de dessin", drawDockLeft: "Gauche", drawDockTop: "Haut", drawDockRight: "Droite", drawDockBottom: "Bas", mainToolbarDock: "Position de la barre principale", mainToolbarDockDesc: "Où s'ancre la barre d'outils principale", mainToolbarDockBottomLeft: "En bas à gauche", mainToolbarDockBottomCenter: "En bas au centre", mainToolbarDockBottomRight: "En bas à droite", mainToolbarDockTopLeft: "En haut à gauche", mainToolbarDockTopCenter: "En haut au centre", mainToolbarDockTopRight: "En haut à droite", mainToolbarHide: "Masquer la barre principale", mainToolbarHideDesc: "Réduire la barre en une petite poignée", links: "Projet", repo: "Dépôt GitHub", issues: "Signaler un problème", saveError: "Les paramètres n'ont pas été enregistrés", notLoaded: "Impossible de lire les paramètres depuis le service, aucune modification effectuée", unreachable: "Service Redline inaccessible", savedNote: "Enregistré", tplTitle: "Modèles de commentaire", tplDesc: "Messages en un clic insérés dans l'éditeur. Appliqués à l'enregistrement.", tplAdd: "Ajouter un modèle", tplEdit: "Modifier", tplRemove: "Supprimer", tplSave: "Enregistrer", tplCancel: "Annuler", tplEmpty: "Aucun modèle personnalisé — les modèles par défaut sont utilisés.", tplReset: "Rétablir les défauts", tplPlaceholder: "Texte du modèle", tourReplay: "Revoir la visite guidée", tourReplayDesc: "La visite réapparaîtra sur la prochaine page injectée.", supportTitle: "Mettre une étoile sur GitHub", supportMessage: "Si l'overlay vous fait gagner du temps, une ⭐ sur GitHub prend quelques secondes et aide à le faire connaître.", starAction: "Étoiler sur GitHub", supportThanks: "Merci ! Chaque étoile aide le projet à toucher plus de monde.", supportDismiss: "Ignorer" },
      de: { title: "Zeigen Sie auf Elemente der Seite — der Agent behebt den Code", secInterface: "Erscheinungsbild & Oberfläche", secShortcuts: "Tastenkürzel", secCapture: "Aufnahme & A11y-Audit", secHandoff: "Agent-Handoff-Qualität", secTemplates: "Kommentarvorlagen", smartContextBudget: "Intelligentes Kontext-Budget", smartContextBudgetDesc: "Sendet nur den minimalen HTML-Teilbaum, relevante Klassen/Tokens und exakte CSS-Diffs statt kompletter berechneter Stile", autoCaptureErrors: "Konsolen- & Netzwerkfehler automatisch erfassen", autoCaptureErrorsDesc: "Hängt Laufzeit-/Konsolenfehler und fehlgeschlagene API-Anfragen der letzten 10s vor dem Klick an Pins an", groupByComponent: "Pins nach Komponente / Datei gruppieren", groupByComponentDesc: "Bündelt mehrere Pins derselben Komponente, Datei oder Region für einen zusammenhängenden Patch", captureComponentProps: "Bereinigter Props- & State-Snapshot", captureComponentPropsDesc: "Hängt in React/Vue-Dev-Builds optional eine kompakte, von Geheimnissen bereinigte Übersicht der Props/State an", lang: "Sprache", langDesc: "Sprache für Overlay und Chat-Karte. Auto folgt dieser App.", auto: "Auto (App-Sprache folgen)", theme: "Design", themeDesc: "Wie das Overlay auf der Seite aussieht", themeDark: "Dunkel", themeLight: "Hell", themeContrast: "Hoher Kontrast", hotkeys: "Tastenkürzel", hotkeyComment: "Taste für Kommentarmodus", hotkeyAdjust: "Taste für Stil-Modus", hotkeyDraw: "Taste für Zeichenmodus", hotkeyHidePins: "Taste zum Ausblenden der Pins", capture: "Hier klicken und eine Taste drücken", duplicateKey: "Dieses Kürzel wird bereits von einem anderen Modus genutzt. Bitte ein anderes wählen.", reservedKey: "„{k}“ ist vom Browser oder der App reserviert und erreicht die Seite nicht.", screenshot: "Screenshot", screenshotDesc: "Jedem Pin einen zugeschnittenen Screenshot des markierten Bereichs anhängen", pad: "Kontextabstand (px)", quality: "Aufnahmequalität", qualityDesc: "JPEG-Qualität und maximale Größe der Ausschnitte", qualityLight: "Leicht", qualityStandard: "Standard", qualityHigh: "Hoch", timeout: "Aufnahme-Timeout (s)", timeoutDesc: "Sekunden bis eine langsame Aufnahme auf einen vereinfachten Ausschnitt zurückfällt. 0 wartet unbegrenzt.", auditLimit: "Audit-Elementlimit", auditLimitDesc: "Maximale Anzahl geprüfter Elemente beim Seiten-Audit (50 bis 2000)", drawDock: "Position der Zeichenleiste", drawDockDesc: "Wo die Zeichen-Symbolleiste andockt", drawDockLeft: "Links", drawDockTop: "Oben", drawDockRight: "Rechts", drawDockBottom: "Unten", mainToolbarDock: "Position der Hauptleiste", mainToolbarDockDesc: "Wo die Haupt-Symbolleiste andockt", mainToolbarDockBottomLeft: "Unten links", mainToolbarDockBottomCenter: "Unten Mitte", mainToolbarDockBottomRight: "Unten rechts", mainToolbarDockTopLeft: "Oben links", mainToolbarDockTopCenter: "Oben Mitte", mainToolbarDockTopRight: "Oben rechts", mainToolbarHide: "Hauptleiste ausblenden", mainToolbarHideDesc: "Leiste zu einem kleinen Griff einklappen", links: "Projekt", repo: "GitHub-Repository", issues: "Problem melden", saveError: "Die Einstellungen wurden nicht gespeichert", notLoaded: "Einstellungen konnten nicht vom Dienst gelesen werden und blieben unverändert", unreachable: "Redline-Dienst nicht erreichbar", savedNote: "Gespeichert", tplTitle: "Kommentarvorlagen", tplDesc: "Ein-Klick-Texte für den Kommentar-Editor. Änderungen gelten nach dem Speichern.", tplAdd: "Vorlage hinzufügen", tplEdit: "Bearbeiten", tplRemove: "Entfernen", tplSave: "Speichern", tplCancel: "Abbrechen", tplEmpty: "Keine eigenen Vorlagen — Standardvorlagen werden verwendet.", tplReset: "Standard wiederherstellen", tplPlaceholder: "Vorlagentext", tourReplay: "Tour erneut anzeigen", tourReplayDesc: "Die Einführungstour erscheint auf der nächsten Seite wieder.", supportTitle: "Projekt auf GitHub mit Stern markieren", supportMessage: "Wenn das Overlay Zeit spart, dauert ein ⭐ auf GitHub nur Sekunden und hilft anderen, das Projekt zu finden.", starAction: "Stern auf GitHub", supportThanks: "Danke! Jeder Stern hilft dem Projekt, mehr Menschen zu erreichen.", supportDismiss: "Schließen" },
      ja: { title: "ページ上の要素を指し示すだけで、エージェントがコードを修正", secInterface: "外観とインターフェース", secShortcuts: "キーボードショートカット", secCapture: "キャプチャと A11y 監査", secHandoff: "エージェント受け渡し品質", secTemplates: "コメントテンプレート", smartContextBudget: "スマートコンテキスト予算", smartContextBudgetDesc: "計算済みスタイル全体ではなく、最小 HTML サブツリー・関連クラス/トークン・正確な CSS 差分のみを送信", autoCaptureErrors: "コンソール・ネットワークエラー自動収集", autoCaptureErrorsDesc: "クリック直前10秒間のコンソール/実行時エラーと API 失敗をピンに自動添付", groupByComponent: "コンポーネント / ファイル別にピンを集約", groupByComponentDesc: "同じコンポーネント・ファイル・領域の複数ピンをまとめ、一貫した単一パッチ適用を促進", captureComponentProps: "コンポーネント Props / State スナップショット", captureComponentPropsDesc: "React/Vue の開発ビルドで、機密情報をマスクした現在の props・state の要約を任意で添付し正しい条件分岐を特定", lang: "言語", langDesc: "オーバーレイとチャットカードの言語。自動はこのアプリに従います。", auto: "自動（アプリに従う）", theme: "テーマ", themeDesc: "ページ上のオーバーレイの外観", themeDark: "ダーク", themeLight: "ライト", themeContrast: "ハイコントラスト", hotkeys: "ショートカット", hotkeyComment: "コメントモードのキー", hotkeyAdjust: "スタイル調整のキー", hotkeyDraw: "描画モードのキー", hotkeyHidePins: "ピン非表示のキー", capture: "ここをクリックしてキーを押してください", duplicateKey: "そのショートカットは別のモードで使用中です。別のキーを選んでください。", reservedKey: "「{k}」はブラウザまたはアプリで予約されておりページに届きません。", screenshot: "スクリーンショット", screenshotDesc: "各ピンにマーク領域の切り抜きスクリーンショットを添付", pad: "周囲の余白 (px)", quality: "キャプチャ品質", qualityDesc: "切り抜き画像の JPEG 品質と最大サイズ", qualityLight: "軽量", qualityStandard: "標準", qualityHigh: "高画質", timeout: "キャプチャタイムアウト (秒)", timeoutDesc: "処理が遅い場合に簡易キャプチャへ切り替えるまでの秒数。0 は無制限に待機。", auditLimit: "監査要素の上限", auditLimitDesc: "ページ監査でチェックする最大要素数（50〜2000）", drawDock: "描画バーの位置", drawDockDesc: "描画ツールバーをドッキングする位置", drawDockLeft: "左", drawDockTop: "上", drawDockRight: "右", drawDockBottom: "下", mainToolbarDock: "メインツールバーの位置", mainToolbarDockDesc: "メインツールバーをドッキングする位置", mainToolbarDockBottomLeft: "左下", mainToolbarDockBottomCenter: "下中央", mainToolbarDockBottomRight: "右下", mainToolbarDockTopLeft: "左上", mainToolbarDockTopCenter: "上中央", mainToolbarDockTopRight: "右上", mainToolbarHide: "メインツールバーを隠す", mainToolbarHideDesc: "ツールバーを小さなグリップに折りたたむ", links: "プロジェクト", repo: "GitHub リポジトリ", issues: "問題を報告", saveError: "設定を保存できませんでした", notLoaded: "サービスから設定を読み込めなかったため変更されませんでした", unreachable: "Redline サービスに接続できません", savedNote: "保存しました", tplTitle: "コメントテンプレート", tplDesc: "ワンクリックでコメント欄に挿入できる定型文。保存時に反映されます。", tplAdd: "テンプレートを追加", tplEdit: "編集", tplRemove: "削除", tplSave: "保存", tplCancel: "キャンセル", tplEmpty: "カスタムテンプレートはありません（標準テンプレートを使用中）。", tplReset: "初期設定に戻す", tplPlaceholder: "テンプレート本文", tourReplay: "ツアーをもう一度表示", tourReplayDesc: "次にオーバーレイが注入されるページで案内ツアーが表示されます。", supportTitle: "GitHub でプロジェクトにスターを付ける", supportMessage: "オーバーレイが作業の時短に役立ったら、GitHub で ⭐ を押していただけると励みになります。", starAction: "GitHub でスター", supportThanks: "ありがとうございます！スターがプロジェクトの広がりにつながります。", supportDismiss: "閉じる" },
      zh: { title: "指向页面元素 — 智能体直接改代码", secInterface: "外观与界面", secShortcuts: "键盘快捷键", secCapture: "截图与无障碍审计", secHandoff: "智能体上下文交付质量", secTemplates: "评论模板", smartContextBudget: "智能上下文预算", smartContextBudgetDesc: "仅发送最小必要 HTML 子树、相关类/设计令牌及精确 CSS 差异，而非完整计算样式", autoCaptureErrors: "自动捕获控制台与网络错误", autoCaptureErrorsDesc: "自动为标注附加点击前 10 秒内发生的控制台/运行时错误与 API 失败请求", groupByComponent: "按组件 / 文件分组标注", groupByComponentDesc: "将同一组件、文件或界面区域的多个标注聚合，便于智能体一次性应用连贯补丁", captureComponentProps: "脱敏组件 Props / State 快照", captureComponentPropsDesc: "在 React/Vue 开发构建中可选附带紧凑且已脱敏的当前 props 与 state 摘要，避免改错条件分支", lang: "语言", langDesc: "浮层与聊天卡片语言。自动跟随本应用。", auto: "自动（跟随应用）", theme: "主题", themeDesc: "浮层在页面上的外观", themeDark: "深色", themeLight: "浅色", themeContrast: "高对比度", hotkeys: "快捷键", hotkeyComment: "评论模式键", hotkeyAdjust: "调整模式键", hotkeyDraw: "绘制模式键", hotkeyHidePins: "隐藏标注键", capture: "点击后按下按键", duplicateKey: "该快捷键已被其他模式使用。请选择另一个。", reservedKey: "“{k}”被浏览器或应用保留，无法到达页面。", screenshot: "截图", screenshotDesc: "为每个标注附加标记区域的裁剪截图", pad: "上下文边距（px）", quality: "截图质量", qualityDesc: "JPEG 质量与裁剪的最大尺寸", qualityLight: "轻量", qualityStandard: "标准", qualityHigh: "高", timeout: "截图超时（秒）", timeoutDesc: "慢截图回退到简化裁剪前的等待秒数。0 表示一直等待。", auditLimit: "审计元素上限", auditLimitDesc: "页面审计检查的最大元素数（50 到 2000）", drawDock: "绘图工具栏位置", drawDockDesc: "绘图工具栏停靠的位置", drawDockLeft: "左侧（垂直）", drawDockTop: "顶部（水平）", drawDockRight: "右侧（垂直）", drawDockBottom: "底部（主栏上方）", mainToolbarDock: "主工具栏位置", mainToolbarDockDesc: "主工具栏停靠的位置", mainToolbarDockBottomLeft: "左下", mainToolbarDockBottomCenter: "下中", mainToolbarDockBottomRight: "右下", mainToolbarDockTopLeft: "左上", mainToolbarDockTopCenter: "上中", mainToolbarDockTopRight: "右上", mainToolbarHide: "隐藏主工具栏", mainToolbarHideDesc: "将工具栏收起为一个小手柄", links: "项目", repo: "GitHub 仓库", issues: "报告问题", saveError: "设置未保存", notLoaded: "无法从服务读取设置，因此未作更改", unreachable: "Redline 服务不可达", savedNote: "已保存", tplTitle: "评论模板", tplDesc: "一键插入评论输入框的消息。保存后生效。", tplAdd: "添加模板", tplEdit: "编辑", tplRemove: "删除", tplSave: "保存", tplCancel: "取消", tplEmpty: "暂无自定义模板 - 使用内置模板。", tplReset: "恢复默认", tplPlaceholder: "模板文本", tourReplay: "再次显示引导", tourReplayDesc: "引导会在下一个注入浮层的页面重新出现。", supportTitle: "在 GitHub 上为项目加星", supportMessage: "如果这个浮层帮你省了时间，去 GitHub 点个 ⭐ 只需几秒，还能帮更多人发现它。", starAction: "GitHub 加星", supportThanks: "感谢支持！每一颗 Star 都能让项目帮到更多人。", supportDismiss: "关闭" },
      ru: { title: "Указывайте на элементы страницы — агент правит код", secInterface: "Внешний вид и интерфейс", secShortcuts: "Горячие клавиши", secCapture: "Захват и аудит A11y", secHandoff: "Качество передачи агенту", secTemplates: "Шаблоны комментариев", smartContextBudget: "Умный бюджет контекста", smartContextBudgetDesc: "Отправляет только минимальное HTML-поддерево, нужные классы/токены и точный CSS-diff вместо всех вычисленных стилей", autoCaptureErrors: "Автосбор ошибок консоли и сети", autoCaptureErrorsDesc: "Автоматически прикрепляет к меткам ошибки консоли/рантайма и сбои API за 10с до клика", groupByComponent: "Группировка меток по компоненту / файлу", groupByComponentDesc: "Объединяет несколько меток в одном компоненте, файле или области для единого согласованного патча", captureComponentProps: "Очищенный снимок Props и State", captureComponentPropsDesc: "В dev-сборках React/Vue опционально прикрепляет компактную сводку текущих props и state без секретов для правки нужной ветки", lang: "Язык", langDesc: "Язык оверлея и карточки в чате. «Авто» следует за приложением.", auto: "Авто (как в приложении)", theme: "Тема", themeDesc: "Как оверлей выглядит на странице", themeDark: "Тёмная", themeLight: "Светлая", themeContrast: "Высокий контраст", hotkeys: "Горячие клавиши", hotkeyComment: "Клавиша режима комментария", hotkeyAdjust: "Клавиша режима стилей", hotkeyDraw: "Клавиша режима рисования", hotkeyHidePins: "Клавиша скрытия меток", capture: "Кликните здесь и нажмите клавишу", duplicateKey: "Эта комбинация уже занята другим режимом. Выберите другую.", reservedKey: "Клавишу «{k}» перехватывает браузер или приложение, и до страницы она не доходит.", screenshot: "Скриншот", screenshotDesc: "Прикладывать обрезанный скриншот размеченной области к каждой метке", pad: "Отступ контекста (px)", quality: "Качество захвата", qualityDesc: "Качество JPEG и максимальный размер фрагментов", qualityLight: "Лёгкое", qualityStandard: "Обычное", qualityHigh: "Высокое", timeout: "Таймаут захвата (с)", timeoutDesc: "Сколько ждать медленную съёмку перед упрощённым фрагментом. При 0 ожидание не ограничено.", auditLimit: "Лимит элементов аудита", auditLimitDesc: "Сколько элементов проверяет аудит страницы (50–2000)", drawDock: "Позиция панели рисования", drawDockDesc: "Где закреплены инструменты рисования", drawDockLeft: "Слева (вертикально)", drawDockTop: "Сверху (горизонтально)", drawDockRight: "Справа (вертикально)", drawDockBottom: "Снизу (над основной панелью)", mainToolbarDock: "Позиция основной панели", mainToolbarDockDesc: "Где закреплена основная панель", mainToolbarDockBottomLeft: "Снизу слева", mainToolbarDockBottomCenter: "Снизу по центру", mainToolbarDockBottomRight: "Снизу справа", mainToolbarDockTopLeft: "Сверху слева", mainToolbarDockTopCenter: "Сверху по центру", mainToolbarDockTopRight: "Сверху справа", mainToolbarHide: "Скрыть основную панель", mainToolbarHideDesc: "Свернуть панель в небольшую ручку", links: "Проект", repo: "Репозиторий на GitHub", issues: "Сообщить о проблеме", saveError: "Настройки не сохранены", notLoaded: "Не удалось прочитать настройки из сервиса, поэтому ничего не изменено", unreachable: "Сервис Redline недоступен", savedNote: "Сохранено", tplTitle: "Шаблоны комментариев", tplDesc: "Готовые фразы для поля комментария. Изменения применяются при сохранении.", tplAdd: "Добавить шаблон", tplEdit: "Изменить", tplRemove: "Удалить", tplSave: "Сохранить", tplCancel: "Отмена", tplEmpty: "Своих шаблонов нет, поэтому используются встроенные.", tplReset: "Вернуть стандартные", tplPlaceholder: "Текст шаблона", tourReplay: "Показать тур заново", tourReplayDesc: "Тур вернётся на следующей странице, куда внедрится оверлей.", supportTitle: "Поставьте звезду проекту на GitHub", supportMessage: "Если оверлей экономит вам время, ⭐ на GitHub займёт секунды и поможет другим найти проект.", starAction: "Поставить звезду", supportThanks: "Спасибо! Каждая звезда помогает проекту.", supportDismiss: "Скрыть" }
    }[lang];
    const starIcon = (size) => makeStarIcon(React.createElement, size);
    const STAR_ICON = starIcon(14);
    const BRAND_MARK = makeBrandMark(React.createElement, 20);
    const HERO_PREVIEW_SVG = "data:image/svg+xml;utf8," + encodeURIComponent(
      '<svg xmlns="http://www.w3.org/2000/svg" width="128" height="60" viewBox="0 0 128 60">' +
      '<defs><pattern id="g" width="10" height="10" patternUnits="userSpaceOnUse"><circle cx="1.5" cy="1.5" r="0.8" fill="rgba(255,255,255,0.12)"/></pattern></defs>' +
      '<rect width="128" height="60" rx="10" fill="#101217"/>' +
      '<rect width="128" height="60" rx="10" fill="url(#g)"/>' +
      '<rect x="11" y="13" width="44" height="34" rx="6" fill="#1a1d26" stroke="rgba(255,255,255,0.12)"/>' +
      '<rect x="17" y="21" width="32" height="10" rx="4" fill="#e11d2e"><animate attributeName="fill" values="#e11d2e;#38bdf8;#e11d2e" dur="3.4s" repeatCount="indefinite"/></rect>' +
      '<rect x="14" y="18" width="38" height="16" rx="5" fill="none" stroke="#f59e0b" stroke-width="1.2" stroke-dasharray="3 2"><animate attributeName="opacity" values="0.2;1;1;0.2" dur="3.4s" repeatCount="indefinite"/></rect>' +
      '<circle cx="52" cy="18" r="6" fill="#e11d2e" stroke="#101217" stroke-width="1.5"/>' +
      '<text x="52" y="20.5" text-anchor="middle" fill="#ffffff" font-size="7.5" font-weight="700" font-family="monospace">1</text>' +
      '<path d="M63 30 Q 75 18, 86 24" fill="none" stroke="#e11d2e" stroke-width="1.6" stroke-linecap="round"/>' +
      '<rect x="86" y="14" width="32" height="32" rx="6" fill="#181b23" stroke="rgba(255,255,255,0.12)"/>' +
      '<rect x="92" y="21" width="20" height="4" rx="2" fill="rgba(243,242,238,0.65)"/>' +
      '<rect x="92" y="29" width="14" height="3" rx="1.5" fill="rgba(225,29,46,0.9)"/>' +
      '<rect x="92" y="36" width="18" height="3" rx="1.5" fill="rgba(52,211,153,0.8)"/>' +
      '</svg>'
    );
    const SELECT_CHEVRON = "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='12' height='12' viewBox='0 0 24 24' fill='none' stroke='%238c93a3' stroke-width='2.2' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M6 9l6 6 6-6'/%3E%3C/svg%3E\")";
    const SETTINGS_STYLES = [
      "[data-dsh-redline-settings] { --rls-ink: var(--brand-vermilion, #e11d2e); --rls-ink-hover: #f02e3f; --rls-ink-soft: rgba(225,29,46,0.13); --rls-ink-border: rgba(225,29,46,0.46); --rls-bg-card: var(--dsw-alias-bg-layer-1, #14161b); --rls-bg-recessed: var(--dsw-alias-bg-layer-2, #1b1e25); --rls-bg-control: var(--dsw-specific-tip, #1d2028); --rls-border: var(--dsw-alias-border-l1, rgba(255,255,255,0.11)); --rls-border-subtle: var(--dsw-alias-border-l2, rgba(255,255,255,0.06)); --rls-text: var(--dsw-alias-label-primary, #f3f2ee); --rls-text-dim: var(--dsw-alias-label-secondary, #b2b6c2); --rls-text-muted: var(--dsw-alias-label-tertiary, #808796); --rls-font-display: \"Bricolage Grotesque\", \"Plus Jakarta Sans\", \"DM Sans\", system-ui, sans-serif; --rls-font-sans: \"DM Sans\", \"Segoe UI\", system-ui, -apple-system, sans-serif; --rls-font-mono: \"JetBrains Mono\", ui-monospace, \"Cascadia Code\", monospace; display: flex; flex-direction: column; gap: 14px; font-family: var(--rls-font-sans); color: var(--rls-text); max-width: 780px; }",
      "[data-dsh-redline-settings] *, [data-dsh-redline-settings] *::before, [data-dsh-redline-settings] *::after { box-sizing: border-box; }",
      ".rls-hero { position: relative; display: flex; align-items: center; justify-content: space-between; gap: 16px; flex-wrap: wrap; padding: 16px 18px; border-radius: 14px; border: 1px solid var(--rls-border); background: radial-gradient(320px 140px at 0% 0%, rgba(225,29,46,0.12) 0%, transparent 72%), var(--rls-bg-card); overflow: hidden; }",
      ".rls-hero-brand { display: flex; align-items: center; gap: 13px; flex: 1 1 240px; min-width: 0; }",
      ".rls-emblem { width: 38px; height: 38px; border-radius: 10px; background: var(--rls-ink); display: grid; place-items: center; flex: none; box-shadow: 0 6px 18px rgba(225,29,46,0.3); }",
      ".rls-hero-copy { min-width: 0; display: flex; flex-direction: column; gap: 3px; }",
      ".rls-hero-name { font-family: var(--rls-font-display); font-size: 16px; font-weight: 700; letter-spacing: -0.02em; line-height: 1.2; color: var(--rls-text); }",
      ".rls-hero-name span { color: var(--rls-ink); }",
      ".rls-hero-sub { font-size: 12.5px; line-height: 1.45; color: var(--rls-text-dim); }",
      ".rls-hero-stage { flex: none; border-radius: 10px; border: 1px solid var(--rls-border); display: block; }",
      ".rls-card { border-radius: 14px; border: 1px solid var(--rls-border); background: var(--rls-bg-card); overflow: hidden; }",
      ".rls-card-head { display: flex; align-items: center; justify-content: space-between; gap: 10px; padding: 11px 16px; border-bottom: 1px solid var(--rls-border-subtle); background: color-mix(in srgb, var(--rls-bg-recessed) 55%, transparent); }",
      ".rls-card-title { display: flex; align-items: baseline; gap: 9px; font-family: var(--rls-font-display); font-size: 13px; font-weight: 700; letter-spacing: -0.01em; color: var(--rls-text); }",
      ".rls-card-num { font-family: var(--rls-font-mono); font-size: 11px; font-weight: 600; color: var(--rls-ink); font-variant-numeric: tabular-nums; }",
      ".rls-row { display: flex; align-items: center; justify-content: space-between; gap: 20px; padding: 13px 16px; border-bottom: 1px solid var(--rls-border-subtle); transition: background 140ms ease; }",
      ".rls-row:last-child { border-bottom: none; }",
      ".rls-row:hover { background: color-mix(in srgb, var(--rls-bg-recessed) 38%, transparent); }",
      ".rls-row-info { min-width: 0; flex: 1; }",
      ".rls-row-label { font-size: 13px; font-weight: 600; line-height: 1.35; color: var(--rls-text); }",
      ".rls-row-desc { font-size: 12px; line-height: 1.45; color: var(--rls-text-muted); margin-top: 2px; }",
      ".rls-row-ctrl { flex: none; display: flex; align-items: center; gap: 10px; flex-wrap: wrap; justify-content: flex-end; }",
      ".rls-select { height: 34px; width: 214px; max-width: 100%; padding: 0 30px 0 11px; border-radius: 9px; border: 1px solid var(--rls-border); background: var(--rls-bg-control) " + SELECT_CHEVRON + " no-repeat right 10px center; color: var(--rls-text); font-family: inherit; font-size: 12.5px; font-weight: 500; appearance: none; -webkit-appearance: none; cursor: pointer; transition: border-color 140ms ease; }",
      ".rls-select:hover { border-color: var(--rls-ink-border); }",
      ".rls-select:focus-visible { outline: 2px solid var(--rls-ink); outline-offset: 1px; border-color: var(--rls-ink); }",
      ".rls-input, .rls-num { height: 34px; padding: 0 10px; border-radius: 9px; border: 1px solid var(--rls-border); background: var(--rls-bg-control); color: var(--rls-text); font-family: inherit; font-size: 12.5px; transition: border-color 140ms ease; }",
      ".rls-num { width: 76px; text-align: right; font-family: var(--rls-font-mono); font-weight: 600; font-variant-numeric: tabular-nums; }",
      ".rls-input:focus-visible, .rls-num:focus-visible { outline: 2px solid var(--rls-ink); outline-offset: 1px; border-color: var(--rls-ink); }",
      ".rls-pad-wrap { display: inline-flex; align-items: center; gap: 8px; font-size: 12px; color: var(--rls-text-muted); }",
      ".rls-switch { position: relative; appearance: none; -webkit-appearance: none; width: 40px; height: 22px; margin: 0; border-radius: 999px; border: 1px solid var(--rls-border); background: var(--rls-bg-recessed); cursor: pointer; flex: none; transition: background 160ms ease, border-color 160ms ease; }",
      ".rls-switch::after { content: \"\"; position: absolute; top: 2px; left: 2px; width: 16px; height: 16px; border-radius: 50%; background: var(--rls-text-dim); transition: transform 160ms cubic-bezier(0.16,1,0.3,1), background 160ms ease; }",
      ".rls-switch:checked { background: var(--rls-ink); border-color: transparent; }",
      ".rls-switch:checked::after { transform: translateX(18px); background: #ffffff; }",
      ".rls-switch:focus-visible { outline: 2px solid var(--rls-ink); outline-offset: 2px; }",
      ".rls-keys-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); }",
      ".rls-key-row { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 13px 16px; border-bottom: 1px solid var(--rls-border-subtle); border-right: 1px solid var(--rls-border-subtle); }",
      ".rls-key-row:nth-child(2n) { border-right: none; }",
      ".rls-key-row:nth-last-child(-n+2) { border-bottom: none; }",
      ".rls-keycap { width: 118px; height: 34px; padding: 0 8px; border-radius: 9px; border: 1px solid var(--rls-border); background: var(--rls-bg-control); color: var(--rls-text); text-align: center; font-family: var(--rls-font-mono); font-size: 12px; font-weight: 700; letter-spacing: 0.02em; cursor: pointer; box-shadow: inset 0 -2px 0 rgba(0,0,0,0.12); transition: width 140ms ease, border-color 140ms ease, background 140ms ease, color 140ms ease; }",
      ".rls-keycap:hover { border-color: var(--rls-ink-border); }",
      ".rls-keycap[data-capturing=\"true\"] { width: 158px; padding: 0 7px; border-color: var(--rls-ink); background: var(--rls-ink-soft); color: var(--rls-ink); box-shadow: 0 0 0 3px rgba(225,29,46,0.16); font-family: var(--rls-font-sans); font-size: 10.5px; font-weight: 600; letter-spacing: 0; }",
      ".rls-keycap:focus-visible { outline: 2px solid var(--rls-ink); outline-offset: 1px; }",
      ".rls-btn { height: 32px; padding: 0 13px; border-radius: 9px; border: 1px solid var(--rls-border); background: var(--rls-bg-recessed); color: var(--rls-text); font-family: inherit; font-size: 12.5px; font-weight: 600; display: inline-flex; align-items: center; justify-content: center; gap: 6px; white-space: nowrap; cursor: pointer; text-decoration: none; transition: border-color 140ms ease, background 140ms ease, transform 110ms ease; }",
      ".rls-btn:hover { border-color: var(--rls-ink-border); background: var(--rls-ink-soft); }",
      ".rls-btn:active { transform: scale(0.98); }",
      ".rls-btn:disabled { opacity: 0.42; cursor: default; transform: none; }",
      ".rls-btn.is-primary { background: var(--rls-ink); border-color: transparent; color: #ffffff; }",
      ".rls-btn.is-primary:hover { background: var(--rls-ink-hover); }",
      ".rls-btn.is-sm { height: 28px; padding: 0 10px; font-size: 12px; border-radius: 7px; }",
      ".rls-btn.is-ghost { background: transparent; border-color: transparent; color: var(--rls-text-dim); }",
      ".rls-btn.is-ghost:hover { background: var(--rls-bg-recessed); color: var(--rls-text); border-color: var(--rls-border); }",
      ".rls-btn:focus-visible { outline: 2px solid var(--rls-ink); outline-offset: 2px; }",
      ".rls-tpl-body { padding: 12px 16px 14px; display: flex; flex-direction: column; gap: 10px; }",
      ".rls-tpl-desc { font-size: 12px; line-height: 1.45; color: var(--rls-text-muted); }",
      ".rls-tpl-list { display: flex; flex-direction: column; gap: 6px; }",
      ".rls-tpl-item { display: flex; align-items: center; gap: 8px; padding: 8px 10px; border-radius: 9px; border: 1px solid var(--rls-border-subtle); background: color-mix(in srgb, var(--rls-bg-recessed) 55%, transparent); }",
      ".rls-tpl-idx { font-family: var(--rls-font-mono); font-size: 11px; font-weight: 600; color: var(--rls-text-muted); font-variant-numeric: tabular-nums; flex: none; }",
      ".rls-tpl-text { flex: 1 1 auto; min-width: 0; font-size: 12.5px; color: var(--rls-text); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }",
      ".rls-tpl-empty { padding: 12px; border-radius: 9px; border: 1px dashed var(--rls-border); font-size: 12px; color: var(--rls-text-muted); text-align: center; }",
      ".rls-tpl-actions { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }",
      ".rls-links-bar { display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; padding: 12px 16px; border-radius: 14px; border: 1px solid var(--rls-border); background: var(--rls-bg-card); }",
      ".rls-links-actions { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }",
      ".rls-notice { padding: 10px 13px; border-radius: 10px; font-size: 12.5px; line-height: 1.45; font-weight: 500; border: 1px solid transparent; }",
      ".rls-notice.is-error { color: var(--dsw-state-error-primary, #f87171); background: rgba(239,68,68,0.09); border-color: rgba(239,68,68,0.28); }",
      ".rls-notice.is-warn { color: var(--dsw-state-warning-primary, #f59e0b); background: rgba(245,158,11,0.09); border-color: rgba(245,158,11,0.3); }",
      ".rls-notice.is-saved { color: var(--dsw-alias-state-success-primary, #22c55e); background: rgba(34,197,94,0.09); border-color: rgba(34,197,94,0.28); }",
      "@media (max-width: 580px) { .rls-keys-grid { grid-template-columns: 1fr; } .rls-key-row { border-right: none; } .rls-key-row:nth-last-child(-n+2) { border-bottom: 1px solid var(--rls-border-subtle); } .rls-key-row:last-child { border-bottom: none; } .rls-row { flex-direction: column; align-items: stretch; gap: 10px; } .rls-row-ctrl { justify-content: flex-start; } .rls-select { width: 100%; } }",
      "@media (prefers-reduced-motion: reduce) { .rls-switch, .rls-switch::after, .rls-btn, .rls-select, .rls-keycap, .rls-row { transition: none; } }"
    ].join("\n");
    const SUPPORT_STYLES = [
      ".lr-support { position: relative; display: flex; align-items: center; gap: 13px; flex-wrap: wrap; padding: 13px 40px 13px 16px; border: 1px solid rgba(245,158,11,0.35); border-radius: 14px; background: linear-gradient(120deg, rgba(245,158,11,0.09) 0%, var(--rls-bg-card, var(--dsw-alias-bg-layer-1, #14161b)) 58%); overflow: hidden; animation: lr-support-in 420ms cubic-bezier(0.22,1,0.36,1) both; }",
      ".lr-support-star { display: inline-flex; flex: none; animation: lr-support-twinkle 2.6s ease-in-out infinite; }",
      ".lr-support-spark { position: absolute; font-size: 10px; color: #f59e0b; pointer-events: none; animation: lr-support-spark 2.6s ease-in-out infinite; }",
      ".lr-support-body { min-width: 180px; flex: 1; }",
      ".lr-support-title { font-family: var(--rls-font-display, system-ui, sans-serif); font-size: 13.5px; font-weight: 700; color: var(--rls-text, var(--dsw-alias-label-primary, #f3f2ee)); }",
      ".lr-support-text { font-size: 12px; line-height: 17px; margin-top: 2px; color: var(--rls-text-muted, var(--dsw-alias-label-tertiary, #999)); }",
      ".lr-support-cta { display: inline-flex; align-items: center; gap: 7px; height: 32px; padding: 0 14px; font-size: 12.5px; font-weight: 600; white-space: nowrap; color: var(--rls-text, var(--dsw-alias-label-primary, #f3f2ee)); background: linear-gradient(135deg, rgba(245,158,11,0.2), rgba(245,158,11,0.08)); border: 1px solid rgba(245,158,11,0.48); border-radius: 9px; cursor: pointer; text-decoration: none; transition: transform 150ms ease, box-shadow 150ms ease, border-color 150ms ease; }",
      ".lr-support-cta:hover { transform: translateY(-1px); border-color: rgba(245,158,11,0.82); box-shadow: 0 4px 16px rgba(245,158,11,0.22); }",
      ".lr-support-cta:active { transform: translateY(0) scale(0.98); box-shadow: none; }",
      ".lr-support-cta:focus-visible, .lr-support-close:focus-visible { outline: 2px solid var(--rls-ink, #e11d2e); outline-offset: 2px; }",
      ".lr-support-close { position: absolute; top: 8px; right: 8px; display: inline-flex; align-items: center; justify-content: center; width: 24px; height: 24px; padding: 0; font: inherit; font-size: 11px; line-height: 1; color: var(--rls-text-muted, var(--dsw-alias-label-tertiary, #888)); background: transparent; border: none; border-radius: 7px; cursor: pointer; transition: color 120ms ease, background 120ms ease; }",
      ".lr-support-close:hover { color: var(--rls-text, var(--dsw-alias-label-primary, #f3f2ee)); background: var(--rls-bg-recessed, var(--dsw-alias-bg-layer-2, #1b1e25)); }",
      ".lr-support-thanks { padding-top: 11px; padding-bottom: 11px; }",
      ".lr-support-thanks .lr-support-star { animation: lr-support-pop 700ms cubic-bezier(0.34,1.56,0.64,1) both; }",
      "@keyframes lr-support-in { from { opacity: 0; transform: translateY(-4px); } to { opacity: 1; transform: translateY(0); } }",
      "@keyframes lr-support-twinkle { 0%, 100% { transform: scale(1) rotate(0deg); filter: drop-shadow(0 0 1px transparent); } 50% { transform: scale(1.18) rotate(-9deg); filter: drop-shadow(0 0 7px rgba(245,158,11,0.65)); } }",
      "@keyframes lr-support-spark { 0%, 100% { opacity: 0; transform: scale(0.5) rotate(0deg); } 50% { opacity: 0.85; transform: scale(1) rotate(45deg); } }",
      "@keyframes lr-support-pop { 0% { transform: scale(0.4) rotate(-30deg); } 62% { transform: scale(1.4) rotate(10deg); } 100% { transform: scale(1) rotate(0deg); } }",
      "@media (prefers-reduced-motion: reduce) { .lr-support, .lr-support-star, .lr-support-spark, .lr-support-cta, .lr-support-close { animation: none; transition: none; } }"
    ].join("\n");
    const sectionCard = (num, title, children, key) => React.createElement("section", { key, className: "rls-card" },
      React.createElement("div", { className: "rls-card-head" },
        React.createElement("div", { className: "rls-card-title" },
          React.createElement("span", { className: "rls-card-num" }, num),
          React.createElement("span", null, title))),
      children);
    const tplSection = () => {
      const items = Array.isArray(state.settings.templates) ? state.settings.templates : [];
      const draft = state.tplDraft ?? null;
      const setDraft = (value) => setState((prev) => ({ ...prev, tplDraft: value }));
      const commit = (next) => save({ templates: next });
      return sectionCard("05", L.tplTitle,
        React.createElement("div", { className: "rls-tpl-body" },
          React.createElement("div", { className: "rls-tpl-desc" }, L.tplDesc),
          React.createElement("div", { className: "rls-tpl-list" },
            items.length === 0 ? React.createElement("div", { className: "rls-tpl-empty" }, L.tplEmpty) : null,
            items.map((entry, index) => draft && draft.index === index
              ? React.createElement("div", { key: index, className: "rls-tpl-item" },
                  React.createElement("input", { className: "rls-input", style: { flex: "1 1 auto", minWidth: 0 }, value: draft.text, onChange: (e) => setDraft({ ...draft, text: e.target.value }), onKeyDown: (e) => { if (e.key === "Enter") { commit(items.map((v, i) => i === index ? { text: draft.text } : v)); setDraft(null); } if (e.key === "Escape") setDraft(null); }, "aria-label": L.tplPlaceholder, autoFocus: true }),
                  React.createElement("button", { type: "button", className: "rls-btn is-primary is-sm", onClick: () => { commit(items.map((v, i) => i === index ? { text: draft.text } : v)); setDraft(null); } }, L.tplSave),
                  React.createElement("button", { type: "button", className: "rls-btn is-ghost is-sm", onClick: () => setDraft(null) }, L.tplCancel))
              : React.createElement("div", { key: index, className: "rls-tpl-item" },
                  React.createElement("span", { className: "rls-tpl-idx" }, String(index + 1).padStart(2, "0")),
                  React.createElement("span", { className: "rls-tpl-text", title: entry.text }, entry.text),
                  React.createElement("button", { type: "button", className: "rls-btn is-ghost is-sm", onClick: () => setDraft({ index, text: entry.text }) }, L.tplEdit),
                  React.createElement("button", { type: "button", className: "rls-btn is-ghost is-sm", onClick: () => commit(items.filter((_, i) => i !== index)) }, L.tplRemove))),
            draft && draft.index === null
              ? React.createElement("div", { className: "rls-tpl-item" },
                  React.createElement("input", { className: "rls-input", style: { flex: "1 1 auto", minWidth: 0 }, value: draft.text, onChange: (e) => setDraft({ ...draft, text: e.target.value }), onKeyDown: (e) => { if (e.key === "Enter") { commit([...items, { text: draft.text }]); setDraft(null); } if (e.key === "Escape") setDraft(null); }, "aria-label": L.tplPlaceholder, autoFocus: true }),
                  React.createElement("button", { type: "button", className: "rls-btn is-primary is-sm", onClick: () => { commit([...items, { text: draft.text }]); setDraft(null); } }, L.tplSave),
                  React.createElement("button", { type: "button", className: "rls-btn is-ghost is-sm", onClick: () => setDraft(null) }, L.tplCancel))
              : React.createElement("div", { className: "rls-tpl-actions" },
                  React.createElement("button", { type: "button", className: "rls-btn", onClick: () => setDraft({ index: null, text: "" }) }, L.tplAdd),
                  React.createElement("button", { type: "button", className: "rls-btn is-ghost", onClick: () => commit([]), disabled: items.length === 0 }, L.tplReset)))),
        "templates");
    };
    const row = (label, desc, control, key) => React.createElement("div", { key, className: "rls-row", title: typeof desc === "string" && desc !== "" ? desc : undefined },
      React.createElement("div", { className: "rls-row-info" },
        React.createElement("div", { className: "rls-row-label" }, label),
        desc ? React.createElement("div", { className: "rls-row-desc" }, desc) : null),
      React.createElement("div", { className: "rls-row-ctrl" }, control));
    const captureKey = (which) => {

      if (captureRef.current?.which === which) { cancelCapture(); return; }

      cancelCapture();
      setState((prev) => ({ ...prev, capture: which, captureKey: "", keyHint: "" }));
      const handler = (e) => {

        if (e.key === "Escape") { cancelCapture(); setState((prev) => ({ ...prev, keyHint: "" })); return; }
        const modifiers = [];
        if (e.ctrlKey) modifiers.push("Ctrl");
        if (e.altKey) modifiers.push("Alt");
        if (e.shiftKey) modifiers.push("Shift");
        if (e.metaKey) modifiers.push("Meta");

        if (["Control", "Alt", "Shift", "Meta", "OS"].includes(e.key)) { setState((prev) => ({ ...prev, captureKey: modifiers.join("+") })); return; }

        const key = shortcutKey(e, modifiers);

        if (!/^[a-z0-9]$/.test(key)) {
          cancelCapture();

          setState((prev) => ({ ...prev, keyHint: e.key === " " ? "Space" : String(e.key) }));
          return;
        }

        e.preventDefault();
        const hotkey = [...modifiers, key].join("+");
        setState((prev) => ({ ...prev, keyHint: "" }));
        cancelCapture();
        save({ keys: { ...settingsRef.current.keys, [which]: hotkey } });
      };
      window.addEventListener("keydown", handler, true);
      captureRef.current = { which, cancel: () => { window.removeEventListener("keydown", handler, true); } };
    };
    const cancelCapture = () => {
      captureRef.current?.cancel();
      captureRef.current = undefined;
      setState((prev) => ({ ...prev, capture: null, captureKey: "" }));
    };

    React.useEffect(() => () => { captureRef.current?.cancel(); captureRef.current = undefined; }, []);
    const keyRow = (label, which, fallback, onClickCapture) => {
      const armed = state.capture === which;
      return React.createElement("div", { key: "key-" + which, className: "rls-key-row", title: L.capture },
        React.createElement("div", { className: "rls-row-info" },
          React.createElement("div", { className: "rls-row-label" }, label),
          React.createElement("div", { className: "rls-row-desc" }, L.capture)),
        React.createElement("input", {
          readOnly: true,
          className: "rls-keycap",
          "data-capturing": armed ? "true" : undefined,
          value: armed ? (state.captureKey === "" ? L.capture : state.captureKey) : formatHotkeyText(state.settings.keys[which], fallback),
          onClick: onClickCapture,
          "aria-label": label,
          title: L.capture
        }));
    };
    const supportAnswered = state.settings.support === "dismissed" || state.settings.support === "thanked";
    const thankStar = () => {
      setState((prev) => ({ ...prev, supportPopped: true }));
      save({ support: "thanked" });
    };
    const dismissSupport = () => save({ support: "dismissed" });
    const supportBanner = state.loaded !== true || (supportAnswered && state.supportPopped !== true) ? null
      : state.supportPopped === true ? React.createElement("div", { className: "lr-support lr-support-thanks", role: "status" },
        React.createElement("span", { className: "lr-support-star", "aria-hidden": "true" }, starIcon(22)),
        React.createElement("span", { className: "lr-support-text" }, L.supportThanks))
      : React.createElement("div", { className: "lr-support" },
        React.createElement("span", { className: "lr-support-star", "aria-hidden": "true" }, starIcon(24)),
        React.createElement("span", { className: "lr-support-spark", style: { top: 8, left: 46 }, "aria-hidden": "true" }, "✦"),
        React.createElement("span", { className: "lr-support-spark", style: { bottom: 10, left: 28, animationDelay: "1.3s" }, "aria-hidden": "true" }, "✦"),
        React.createElement("div", { className: "lr-support-body" },
          React.createElement("div", { className: "lr-support-title" }, L.supportTitle),
          React.createElement("div", { className: "lr-support-text" }, L.supportMessage)),
        React.createElement("a", { className: "lr-support-cta", href: REPO_URL, target: "_blank", rel: "noreferrer", "aria-label": L.supportTitle, title: L.supportTitle, onClick: thankStar },
          STAR_ICON, L.starAction),
        React.createElement("button", { type: "button", className: "lr-support-close", "aria-label": L.supportDismiss, title: L.supportDismiss, onMouseDown: (e) => e.preventDefault(), onClick: dismissSupport }, "✕"));
    return React.createElement("div", { "data-dsh-redline-settings": "" },
      React.createElement("style", null, SETTINGS_STYLES + "\n" + SUPPORT_STYLES + "\n" + UPDATE_STYLES),
      React.createElement("div", { className: "rls-hero" },
        React.createElement("div", { className: "rls-hero-brand" },
          React.createElement("div", { className: "rls-emblem", "aria-hidden": "true" }, BRAND_MARK),
          React.createElement("div", { className: "rls-hero-copy" },
            React.createElement("div", { className: "rls-hero-name" }, "dsh-", React.createElement("span", null, "redline")),
            React.createElement("div", { className: "rls-hero-sub" }, L.title))),
        React.createElement("img", { src: HERO_PREVIEW_SVG, width: 128, height: 60, alt: "", className: "rls-hero-stage", title: L.title })),
      state.error !== "" ? React.createElement("div", { className: "rls-notice is-error", role: "alert" }, L.unreachable + " (" + state.error + ")") : null,
      supportBanner,
      UpdateSettings({ updater, whatsNew, t: makeUpdateT(lang) }),
      sectionCard("01", L.secInterface, [
        row(L.lang, L.langDesc, React.createElement("select", { className: "rls-select", value: state.settings.lang, onChange: (e) => save({ lang: e.target.value }), "aria-label": L.lang },
          React.createElement("option", { value: "auto" }, L.auto),
          React.createElement("option", { value: "en" }, "English"),
          React.createElement("option", { value: "pt" }, "Português (Brasil)"),
          React.createElement("option", { value: "es" }, "Español"),
          React.createElement("option", { value: "fr" }, "Français"),
          React.createElement("option", { value: "de" }, "Deutsch"),
          React.createElement("option", { value: "ja" }, "日本語"),
          React.createElement("option", { value: "zh" }, "简体中文"),
          React.createElement("option", { value: "ru" }, "Русский")), "lang"),
        row(L.theme, L.themeDesc, React.createElement("select", { className: "rls-select", value: state.settings.theme ?? "dark", onChange: (e) => save({ theme: e.target.value }), "aria-label": L.theme },
          React.createElement("option", { value: "dark" }, L.themeDark),
          React.createElement("option", { value: "light" }, L.themeLight),
          React.createElement("option", { value: "contrast" }, L.themeContrast)), "theme"),
        row(L.mainToolbarDock, L.mainToolbarDockDesc, React.createElement("select", { className: "rls-select", value: normalizeDockSetting(state.settings.toolbarDock, "dock-bottom-center"), onChange: (e) => save({ toolbarDock: e.target.value }), "aria-label": L.mainToolbarDock },
          React.createElement("option", { value: "dock-bottom-left" }, L.mainToolbarDockBottomLeft),
          React.createElement("option", { value: "dock-bottom-center" }, L.mainToolbarDockBottomCenter),
          React.createElement("option", { value: "dock-bottom-right" }, L.mainToolbarDockBottomRight),
          React.createElement("option", { value: "dock-top-left" }, L.mainToolbarDockTopLeft),
          React.createElement("option", { value: "dock-top-center" }, L.mainToolbarDockTopCenter),
          React.createElement("option", { value: "dock-top-right" }, L.mainToolbarDockTopRight)), "toolbardock"),
        row(L.drawDock, L.drawDockDesc, React.createElement("select", { className: "rls-select", value: normalizeDockSetting(state.settings.drawDock, "dock-top-center"), onChange: (e) => save({ drawDock: e.target.value }), "aria-label": L.drawDock },
          React.createElement("option", { value: "dock-bottom-left" }, L.mainToolbarDockBottomLeft),
          React.createElement("option", { value: "dock-bottom-center" }, L.mainToolbarDockBottomCenter),
          React.createElement("option", { value: "dock-bottom-right" }, L.mainToolbarDockBottomRight),
          React.createElement("option", { value: "dock-top-left" }, L.mainToolbarDockTopLeft),
          React.createElement("option", { value: "dock-top-center" }, L.mainToolbarDockTopCenter),
          React.createElement("option", { value: "dock-top-right" }, L.mainToolbarDockTopRight)), "drawdock"),
        row(L.mainToolbarHide, L.mainToolbarHideDesc, React.createElement("input", { type: "checkbox", className: "rls-switch", checked: state.settings.hideToolbar === true, onChange: (e) => save({ hideToolbar: e.target.checked }), "aria-label": L.mainToolbarHide }), "toolbarhide"),
        row(L.tourReplay, L.tourReplayDesc, React.createElement("button", { type: "button", className: "rls-btn", onClick: () => save({ tourDone: false }), "aria-label": L.tourReplay }, L.tourReplay), "tour")
      ], "sec-interface"),
      sectionCard("02", L.secShortcuts,
        React.createElement("div", { className: "rls-keys-grid" },
          keyRow(L.hotkeyComment, "comment", "c", () => captureKey("comment")),
          keyRow(L.hotkeyAdjust, "adjust", "v", () => captureKey("adjust")),
          keyRow(L.hotkeyDraw, "draw", "d", () => captureKey("draw")),
          keyRow(L.hotkeyHidePins, "hidePins", "h", () => captureKey("hidePins"))),
        "sec-shortcuts"),
      sectionCard("03", L.secCapture, [
        row(L.screenshot, L.screenshotDesc, [
          React.createElement("input", { key: "shot-cb", type: "checkbox", className: "rls-switch", checked: state.settings.screenshot === true, onChange: (e) => save({ screenshot: e.target.checked }), "aria-label": L.screenshot }),
          React.createElement("span", { key: "shot-pad", className: "rls-pad-wrap" },
            L.pad,
            React.createElement("input", { type: "number", className: "rls-num", min: 16, max: 200, value: state.settings.cropPad, onChange: (e) => save({ cropPad: Number(e.target.value) }), "aria-label": L.pad }))
        ], "shot"),
        row(L.quality, L.qualityDesc, React.createElement("select", { className: "rls-select", value: state.settings.captureQuality ?? "padrao", onChange: (e) => save({ captureQuality: e.target.value }), "aria-label": L.quality },
          React.createElement("option", { value: "leve" }, L.qualityLight),
          React.createElement("option", { value: "padrao" }, L.qualityStandard),
          React.createElement("option", { value: "alta" }, L.qualityHigh)), "quality"),
        row(L.timeout, L.timeoutDesc, React.createElement("input", { type: "number", className: "rls-num", min: 0, max: 60, value: state.settings.captureTimeout ?? 12, onChange: (e) => save({ captureTimeout: Number(e.target.value) }), "aria-label": L.timeout }), "timeout"),
        row(L.auditLimit, L.auditLimitDesc, React.createElement("input", { type: "number", className: "rls-num", min: 50, max: 2000, value: state.settings.auditLimit ?? 400, onChange: (e) => save({ auditLimit: Number(e.target.value) }), "aria-label": L.auditLimit }), "audit")
      ], "sec-capture"),
      sectionCard("04", L.secHandoff, [
        row(L.smartContextBudget, L.smartContextBudgetDesc, React.createElement("input", { type: "checkbox", className: "rls-switch", "data-setting": "smartContextBudget", checked: state.settings.smartContextBudget !== false, onChange: (e) => save({ smartContextBudget: e.target.checked }), "aria-label": L.smartContextBudget }), "smart-budget"),
        row(L.autoCaptureErrors, L.autoCaptureErrorsDesc, React.createElement("input", { type: "checkbox", className: "rls-switch", "data-setting": "autoCaptureErrors", checked: state.settings.autoCaptureErrors !== false, onChange: (e) => save({ autoCaptureErrors: e.target.checked }), "aria-label": L.autoCaptureErrors }), "auto-errors"),
        row(L.groupByComponent, L.groupByComponentDesc, React.createElement("input", { type: "checkbox", className: "rls-switch", "data-setting": "groupByComponent", checked: state.settings.groupByComponent !== false, onChange: (e) => save({ groupByComponent: e.target.checked }), "aria-label": L.groupByComponent }), "group-comp"),
        row(L.captureComponentProps, L.captureComponentPropsDesc, React.createElement("input", { type: "checkbox", className: "rls-switch", "data-setting": "captureComponentProps", checked: state.settings.captureComponentProps !== false, onChange: (e) => save({ captureComponentProps: e.target.checked }), "aria-label": L.captureComponentProps }), "comp-props")
      ], "sec-handoff"),
      tplSection(),
      React.createElement("div", { key: "links", className: "rls-links-bar" },
        React.createElement("div", { className: "rls-row-label" }, L.links),
        React.createElement("div", { className: "rls-links-actions" },
          React.createElement("a", { href: REPO_URL, target: "_blank", rel: "noreferrer", className: "rls-btn", title: L.repo }, L.repo + " ↗"),
          React.createElement("a", { href: REPO_URL + "/issues", target: "_blank", rel: "noreferrer", className: "rls-btn", title: L.issues }, L.issues + " ↗"))),
      state.keyError !== "" ? React.createElement("div", { className: "rls-notice is-error", role: "alert" }, state.keyError === "duplicate-key" ? L.duplicateKey : state.keyError === "not-loaded" ? L.notLoaded : L.saveError + " (" + state.keyError + ")") : null,
      state.keyHint !== "" ? React.createElement("div", { className: "rls-notice is-warn", role: "status" }, L.reservedKey.replace("{k}", state.keyHint)) : null,
      state.saved ? React.createElement("div", { className: "rls-notice is-saved", role: "status" }, "✓ " + L.savedNote) : null);
  }

  function registerSettingsSection(ctx) {
    ctx.slots.inject("settings.section", () => ctx.slots.register({
      name: "settings.section",
      id: "dsh-redline",
      order: 95,
      label: () => "Redline",
      inject: () => ({})
    }, RedlineSettings));
  }

  function buildPlugin(require) {
      const UI_LOCALES = {
        en: {"viewPending":"View pending annotations","sendNow":"Send the annotations to the agent now","sendBtn":"Send","discard":"Discard annotations","removePin":"Remove this pin","noComment":"(no comment)","commentTool":"Comment","sendPrompt":"Apply the page annotations.","elementFallback":"Element","untitledPage":"(untitled)","cropAlt":"Crop of the annotated element","attachmentUnavailable":"(attachment unavailable)","reportMd":"Report .md","reportJson":"Report .json","reportFailed":"Report download failed","chatCardTitle":"Browser comments (Redline)","chatCardCount":"{n} comment(s)","dockCountOne":"{n} web element","dockCountMany":"{n} web elements","locateInPage":"Locate on page","dockNoticeExportOk":"Report exported.","dockNoticeExportError":"Report export failed.","dockNoticeBulkError":"Action failed.","dockPreview":"Preview context","dockPreviewEmpty":"Nothing to preview yet.","dockQualityLight":"Light","dockQualityStandard":"Standard","dockQualityHigh":"High","dockPreviewWeight":"{quality} - {kb} KB of context images","dockPreviewChars":"{chars} of {budget} context characters","dockPreviewDropped":"{n} dropped by the context budget","dockPreviewContext":"Full context sent to the agent","dockSelectAll":"Select all","dockSelectedCount":"{n} selected","dockResolveSelected":"Resolve ({n})","dockDeleteSelected":"Delete ({n})","dockBulkResolveOk":"{n} pins resolved.","dockBulkDeleteOk":"{n} pins deleted.","dockResolvedMarker":"Resolved","dockResolvedCount":"{n} resolved"},
        pt: {"viewPending":"Ver as anotações pendentes","sendNow":"Enviar as anotações ao agente agora","sendBtn":"Enviar","discard":"Descartar anotações","removePin":"Remover este pin","noComment":"(sem comentário)","commentTool":"Comentar","sendPrompt":"Aplique as anotações da página.","elementFallback":"Elemento","untitledPage":"(sem título)","cropAlt":"Recorte do elemento anotado","attachmentUnavailable":"(anexo indisponível)","reportMd":"Relatório .md","reportJson":"Relatório .json","reportFailed":"Falha ao baixar o relatório","chatCardTitle":"Comentários do navegador (Redline)","chatCardCount":"{n} comentário(s)","dockCountOne":"{n} elemento da página","dockCountMany":"{n} elementos da página","locateInPage":"Localizar na página","dockNoticeExportOk":"Relatório exportado.","dockNoticeExportError":"Falha ao exportar o relatório.","dockNoticeBulkError":"Ação falhou.","dockPreview":"Pré-visualizar contexto","dockPreviewEmpty":"Nada para pré-visualizar ainda.","dockQualityLight":"Leve","dockQualityStandard":"Padrão","dockQualityHigh":"Alta","dockPreviewWeight":"{quality} - {kb} KB de imagens do contexto","dockPreviewChars":"{chars} de {budget} caracteres de contexto","dockPreviewDropped":"{n} descartados pelo limite de contexto","dockPreviewContext":"Contexto completo enviado ao agente","dockSelectAll":"Selecionar todos","dockSelectedCount":"{n} selecionados","dockResolveSelected":"Resolver ({n})","dockDeleteSelected":"Excluir ({n})","dockBulkResolveOk":"{n} pins resolvidos.","dockBulkDeleteOk":"{n} pins excluídos.","dockResolvedMarker":"Resolvido","dockResolvedCount":"{n} resolvidos"},
        es: {"viewPending":"Ver anotaciones pendientes","sendNow":"Enviar anotaciones al agente ahora","sendBtn":"Enviar","discard":"Descartar anotaciones","removePin":"Eliminar este pin","noComment":"(sin comentario)","commentTool":"Comentar","sendPrompt":"Aplica las anotaciones de la página.","elementFallback":"Elemento","untitledPage":"(sin título)","cropAlt":"Recorte del elemento anotado","attachmentUnavailable":"(adjunto no disponible)","reportMd":"Informe .md","reportJson":"Informe .json","reportFailed":"Error al descargar el informe","chatCardTitle":"Comentarios del navegador (Redline)","chatCardCount":"{n} comentario(s)","dockCountOne":"{n} elemento web","dockCountMany":"{n} elementos web","locateInPage":"Ubicar en la página","dockNoticeExportOk":"Informe exportado.","dockNoticeExportError":"Error al exportar el informe.","dockNoticeBulkError":"Error en la acción.","dockPreview":"Previsualizar contexto","dockPreviewEmpty":"Nada que previsualizar todavía.","dockQualityLight":"Ligera","dockQualityStandard":"Estándar","dockQualityHigh":"Alta","dockPreviewWeight":"{quality} - {kb} KB de imágenes de contexto","dockPreviewChars":"{chars} de {budget} caracteres de contexto","dockPreviewDropped":"{n} descartados por límite de contexto","dockPreviewContext":"Contexto completo enviado al agente","dockSelectAll":"Seleccionar todo","dockSelectedCount":"{n} seleccionados","dockResolveSelected":"Resolver ({n})","dockDeleteSelected":"Eliminar ({n})","dockBulkResolveOk":"{n} pines resueltos.","dockBulkDeleteOk":"{n} pines eliminados.","dockResolvedMarker":"Resuelto","dockResolvedCount":"{n} resueltos"},
        fr: {"viewPending":"Voir les annotations en attente","sendNow":"Envoyer les annotations à l'agent maintenant","sendBtn":"Envoyer","discard":"Ignorer les annotations","removePin":"Supprimer ce repère","noComment":"(sans commentaire)","commentTool":"Commenter","sendPrompt":"Applique les annotations de la page.","elementFallback":"Élément","untitledPage":"(sans titre)","cropAlt":"Capture de l'élément annoté","attachmentUnavailable":"(pièce jointe indisponible)","reportMd":"Rapport .md","reportJson":"Rapport .json","reportFailed":"Échec du téléchargement du rapport","chatCardTitle":"Commentaires du navigateur (Redline)","chatCardCount":"{n} commentaire(s)","dockCountOne":"{n} élément web","dockCountMany":"{n} éléments web","locateInPage":"Localiser sur la page","dockNoticeExportOk":"Rapport exporté.","dockNoticeExportError":"Échec de l'exportation du rapport.","dockNoticeBulkError":"L'action a échoué.","dockPreview":"Aperçu du contexte","dockPreviewEmpty":"Rien à prévisualiser pour l'instant.","dockQualityLight":"Légère","dockQualityStandard":"Standard","dockQualityHigh":"Haute","dockPreviewWeight":"{quality} - {kb} Ko d'images de contexte","dockPreviewChars":"{chars} sur {budget} caractères de contexte","dockPreviewDropped":"{n} exclus par la limite de contexte","dockPreviewContext":"Contexte complet envoyé à l'agent","dockSelectAll":"Tout sélectionner","dockSelectedCount":"{n} sélectionnés","dockResolveSelected":"Résoudre ({n})","dockDeleteSelected":"Supprimer ({n})","dockBulkResolveOk":"{n} repères résolus.","dockBulkDeleteOk":"{n} repères supprimés.","dockResolvedMarker":"Résolu","dockResolvedCount":"{n} résolus"},
        de: {"viewPending":"Ausstehende Anmerkungen anzeigen","sendNow":"Anmerkungen jetzt an den Agenten senden","sendBtn":"Senden","discard":"Anmerkungen verwerfen","removePin":"Diesen Pin entfernen","noComment":"(kein Kommentar)","commentTool":"Kommentieren","sendPrompt":"Wende die Seitenanmerkungen an.","elementFallback":"Element","untitledPage":"(ohne Titel)","cropAlt":"Ausschnitt des markierten Elements","attachmentUnavailable":"(Anhang nicht verfügbar)","reportMd":"Bericht .md","reportJson":"Bericht .json","reportFailed":"Berichtsdownload fehlgeschlagen","chatCardTitle":"Browser-Kommentare (Redline)","chatCardCount":"{n} Kommentar(e)","dockCountOne":"{n} Web-Element","dockCountMany":"{n} Web-Elemente","locateInPage":"Auf Seite finden","dockNoticeExportOk":"Bericht exportiert.","dockNoticeExportError":"Berichtsexport fehlgeschlagen.","dockNoticeBulkError":"Aktion fehlgeschlagen.","dockPreview":"Kontext-Vorschau","dockPreviewEmpty":"Noch nichts zum Anzeigen.","dockQualityLight":"Leicht","dockQualityStandard":"Standard","dockQualityHigh":"Hoch","dockPreviewWeight":"{quality} - {kb} KB Kontextbilder","dockPreviewChars":"{chars} von {budget} Kontextzeichen","dockPreviewDropped":"{n} durch Kontextlimit verworfen","dockPreviewContext":"Vollständiger Kontext für den Agenten","dockSelectAll":"Alle auswählen","dockSelectedCount":"{n} ausgewählt","dockResolveSelected":"Erledigen ({n})","dockDeleteSelected":"Löschen ({n})","dockBulkResolveOk":"{n} Pins erledigt.","dockBulkDeleteOk":"{n} Pins gelöscht.","dockResolvedMarker":"Erledigt","dockResolvedCount":"{n} erledigt"},
        ja: {"viewPending":"保留中の注釈を表示","sendNow":"注釈を今すぐエージェントへ送信","sendBtn":"送信","discard":"注釈を破棄","removePin":"このピンを削除","noComment":"(コメントなし)","commentTool":"コメント","sendPrompt":"ページの注釈を適用してください。","elementFallback":"要素","untitledPage":"(無題)","cropAlt":"注釈要素の切り抜き","attachmentUnavailable":"(添付ファイルを利用できません)","reportMd":"レポート .md","reportJson":"レポート .json","reportFailed":"レポートのダウンロードに失敗しました","chatCardTitle":"ブラウザコメント (Redline)","chatCardCount":"{n} 件のコメント","dockCountOne":"{n} 件の要素","dockCountMany":"{n} 件の要素","locateInPage":"ページ上で表示","dockNoticeExportOk":"レポートを書き出しました。","dockNoticeExportError":"レポートの書き出しに失敗しました。","dockNoticeBulkError":"操作に失敗しました。","dockPreview":"コンテキストをプレビュー","dockPreviewEmpty":"プレビューできる内容がありません。","dockQualityLight":"軽量","dockQualityStandard":"標準","dockQualityHigh":"高画質","dockPreviewWeight":"{quality} - コンテキスト画像 {kb} KB","dockPreviewChars":"コンテキスト文字数 {chars} / {budget}","dockPreviewDropped":"コンテキスト上限により {n} 件省略","dockPreviewContext":"エージェントへ送信される全コンテキスト","dockSelectAll":"すべて選択","dockSelectedCount":"{n} 件選択中","dockResolveSelected":"解決 ({n})","dockDeleteSelected":"削除 ({n})","dockBulkResolveOk":"{n} 件のピンを解決しました。","dockBulkDeleteOk":"{n} 件のピンを削除しました。","dockResolvedMarker":"解決済み","dockResolvedCount":"{n} 件解決済み"},
        zh: {"viewPending":"查看待发送标注","sendNow":"立即把标注发送给智能体","sendBtn":"发送","discard":"丢弃标注","removePin":"移除此标注","noComment":"（无评论）","commentTool":"评论","sendPrompt":"应用页面批注。","elementFallback":"元素","untitledPage":"（无标题）","cropAlt":"标注元素截图","attachmentUnavailable":"（附件不可用）","reportMd":"报告 .md","reportJson":"报告 .json","reportFailed":"报告下载失败","chatCardTitle":"浏览器批注（Redline）","chatCardCount":"{n} 条批注","dockCountOne":"{n} 个页面元素","dockCountMany":"{n} 个页面元素","locateInPage":"在页面中定位","dockNoticeExportOk":"报告已导出。","dockNoticeExportError":"报告导出失败。","dockNoticeBulkError":"操作失败。","dockPreview":"预览上下文","dockPreviewEmpty":"暂无可预览的内容。","dockQualityLight":"轻量","dockQualityStandard":"标准","dockQualityHigh":"高","dockPreviewWeight":"{quality} - {kb} KB 上下文图像","dockPreviewChars":"{chars} / {budget} 上下文字符","dockPreviewDropped":"{n} 个因上下文预算被丢弃","dockPreviewContext":"发送给代理的完整上下文","dockSelectAll":"全选","dockSelectedCount":"已选 {n} 项","dockResolveSelected":"解决 ({n})","dockDeleteSelected":"删除 ({n})","dockBulkResolveOk":"已解决 {n} 个 pin。","dockBulkDeleteOk":"已删除 {n} 个 pin。","dockResolvedMarker":"已解决","dockResolvedCount":"{n} 个已解决"},
        ru: {"viewPending":"Посмотреть ожидающие аннотации","sendNow":"Отправить аннотации агенту сейчас","sendBtn":"Отправить","discard":"Отбросить аннотации","removePin":"Убрать эту метку","noComment":"(без комментария)","commentTool":"Комментарий","sendPrompt":"Примени аннотации со страницы.","elementFallback":"Элемент","untitledPage":"(без названия)","cropAlt":"Фрагмент размеченного элемента","attachmentUnavailable":"(вложение недоступно)","reportMd":"Отчёт .md","reportJson":"Отчёт .json","reportFailed":"Не удалось скачать отчёт","chatCardTitle":"Комментарии со страницы (Redline)","chatCardCount":"Комментариев: {n}","dockCountOne":"{n} элемент","dockCountMany":"{n} элементов","locateInPage":"Найти на странице","dockNoticeExportOk":"Отчёт выгружен.","dockNoticeExportError":"Не удалось выгрузить отчёт.","dockNoticeBulkError":"Действие не выполнено.","dockPreview":"Превью контекста","dockPreviewEmpty":"Пока нечего показать.","dockQualityLight":"Лёгкое","dockQualityStandard":"Обычное","dockQualityHigh":"Высокое","dockPreviewWeight":"{quality}, {kb} КБ картинок в контексте","dockPreviewChars":"{chars} из {budget} символов контекста","dockPreviewDropped":"{n} отброшено бюджетом контекста","dockPreviewContext":"Полный контекст, который уйдёт агенту","dockSelectAll":"Выбрать все","dockSelectedCount":"Выбрано: {n}","dockResolveSelected":"Закрыть ({n})","dockDeleteSelected":"Удалить ({n})","dockBulkResolveOk":"Закрыто меток: {n}.","dockBulkDeleteOk":"Удалено меток: {n}.","dockResolvedMarker":"Закрыто","dockResolvedCount":"Закрыто: {n}"}
      };
      const t = (key) => {
        const active = prefsLang();
        return (UI_LOCALES[active] ?? UI_LOCALES.en)[key] ?? UI_LOCALES.en[key] ?? key;
      };

    try { React = require("react"); } catch { log("react indisponível no client — card do composer desativado"); }
    try { primitives = require("@deepseek-ai/dsh-client-ui-primitives"); } catch { primitives = undefined; }
    const h = React ? React.createElement : () => null;
    let started = false;
    let apiReady = null;
    let clientCtx = null;
    let lastViewedSession = "";
    let lastReportedViewedSession = "";
    let overlaySource;
    let bridgeSource;
    let bridgePumpTimer;

    function normalizeSessionId(value) {
      if (typeof value === "string") return value;
      if (value !== null && typeof value === "object") {
        const candidate = value.sessionId ?? value.id ?? value.session?.id ?? "";
        return typeof candidate === "string" ? candidate : "";
      }
      return "";
    }

    const injected = new WeakSet();
    const attemptCount = new WeakMap();
    const docGeneration = new WeakMap();
    const lastRecovery = new WeakMap();
    const injectBusy = new WeakSet();
    const budgetResumeAt = new WeakMap();
    const ladderArmed = new WeakMap();
    const MAX_INJECT_ATTEMPTS = 12;
    const BUDGET_PAUSE_MS = 30000;
    const DEFERRED_RETRY_MS = 1000;
    const evtLog = [];
    const guestUrlCache = new WeakMap(); // getURL() is sync IPC; refresh only from navigation events, never the pump.
    let lastReport = "";

    function freshDocument(webview, event) {
      const wasInjected = injected.has(webview);
      injected.delete(webview);
      attemptCount.delete(webview);
      budgetResumeAt.delete(webview);
      docGeneration.set(webview, (docGeneration.get(webview) ?? 0) + 1);
      log(`webview [${event}]: fresh document (wasInjected=${wasInjected}) url="${guestUrl(webview).slice(0, 60)}"`);
    }

    function scheduleInject(webview, delay, reason) {
      const generation = docGeneration.get(webview) ?? 0;
      setTimeout(() => {
        if ((docGeneration.get(webview) ?? 0) !== generation) return;
        void inject(webview, reason);
      }, delay);
    }

    function scheduleRetry(webview, reason, delay, generation) {
      setTimeout(() => {
        if ((docGeneration.get(webview) ?? 0) !== generation) return;
        if (injected.has(webview)) return;
        void inject(webview, `retry:${reason}`);
      }, delay);
    }

    function backoffFor(attempts) {
      return Math.min(120 * 2 ** Math.min(attempts - 1, 5), 2000);
    }

    async function report(payload) {
      try {
        const at = payload.at ?? new Date().toISOString();
        evtLog.push({ at, kind: payload.kind, detail: payload.detail ?? payload.sessionId ?? payload.error ?? "" });
        if (evtLog.length > 8) evtLog.shift();
        if (identifiedApiBase === "") return false;
        const body = JSON.stringify({ ...payload, at, history: evtLog.slice(-6) });
        if (body === lastReport) return true;
        lastReport = body;
        const response = await fetch(`${API_BASE}/.lr/client-ping`, {
          method: "POST",
          headers: authHeaders({ "content-type": "application/json" }),
          body
        });
        if (!response.ok) {
          if (payload.kind === "view") lastReport = "";
          return false;
        }
        if (payload.kind === "view" && typeof payload.sessionId === "string" && payload.sessionId !== "") {
          lastReportedViewedSession = payload.sessionId;
        }
        return true;
      } catch {
        if (payload?.kind === "view") lastReport = "";
        return false;
      }
    }

    function rememberViewedSession(raw, { notify = false } = {}) {
      const sid = normalizeSessionId(raw);
      if (sid === "") return "";
      const changed = sid !== lastViewedSession;
      lastViewedSession = sid;
      if (changed || lastReportedViewedSession !== sid) {
        void report({ kind: "view", at: new Date().toISOString(), sessionId: sid }).then((ok) => {
          if ((ok || notify) && (changed || notify)) notifyPendingChanged();
        });
      } else if (notify) {
        notifyPendingChanged();
      }
      return sid;
    }

    async function loadOverlaySource() {
      if (overlaySource !== undefined) return overlaySource;
      try {
        const response = await fetch(`${API_BASE}/.lr/overlay.js`, { cache: "no-store", headers: authHeaders() });
        if (!response.ok) return null;
        overlaySource = await response.text();
        return overlaySource;
      } catch {
        return null;
      }
    }

    const chunkSourceCache = new Map();
    const chunkSourceInFlight = new Map();
    const WARM_FEATURE_CHUNKS = ["pins", "audit", "reference", "motion", "style", "repro", "draw", "diff", "shared-a11y", "shared-diff"];
    const ALLOWED_CLIENT_CHUNKS = new Set([
      "pins",
      "draw",
      "audit",
      "tour",
      "style",
      "repro",
      "diff",
      "reference",
      "motion",
      "shared-a11y",
      "shared-diff",
      "html2canvas",
      "locale-pt",
      "locale-es",
      "locale-fr",
      "locale-de",
      "locale-ja",
      "locale-zh",
      "locale-ru",
    ]);

    async function loadChunkSource(name) {
      if (typeof name !== "string" || !ALLOWED_CLIENT_CHUNKS.has(name)) return null;
      if (chunkSourceCache.has(name)) return chunkSourceCache.get(name);
      const pending = chunkSourceInFlight.get(name);
      if (pending) return pending;
      const endpoint =
        name === "html2canvas"
          ? `${API_BASE}/.lr/vendor/html2canvas.min.js`
          : `${API_BASE}/.lr/chunks/${name}.js`;
      const task = (async () => {
        try {
          const response = await fetch(endpoint, { cache: "no-store", headers: authHeaders() });
          if (!response.ok) return null;
          const source = await response.text();
          if (source) chunkSourceCache.set(name, source);
          return source || null;
        } catch {
          return null;
        } finally {
          chunkSourceInFlight.delete(name);
        }
      })();
      chunkSourceInFlight.set(name, task);
      return task;
    }

    let featureChunksWarmed = false;
    function warmFeatureChunkSources() {
      if (featureChunksWarmed) return;
      featureChunksWarmed = true;
      void Promise.all(WARM_FEATURE_CHUNKS.map((name) => loadChunkSource(name))).catch(() => {});
    }

    async function loadBridgeSource() {
      if (bridgeSource !== undefined) return bridgeSource;
      try {
        const response = await fetch(`${API_BASE}/.lr/bridge.js`, { cache: "no-store", headers: authHeaders() });
        if (!response.ok) return null;
        bridgeSource = await response.text();
        return bridgeSource;
      } catch {
        return null;
      }
    }

    async function loadInitialSettings() {
      try {
        const response = await fetch(`${API_BASE}/.lr/settings`, { cache: "no-store", headers: authHeaders() });
        if (response.ok) {
          const data = await response.json().catch(() => null);
          if (data?.ok === true && data.settings !== null && typeof data.settings === "object") {
            syncPrefs(data.settings, { broadcast: false });
            return data.settings;
          }
        }
      } catch {}
      return latestSettings;
    }

    async function broadcastSettingsToWebviews(settings) {
      if (settings === null || typeof settings !== "object") return;
      const serialized = JSON.stringify(settings).replace(/</g, "\\u003c");
      const script = `(() => { try { window.__LR__ = Object.assign({}, window.__LR__ || {}, { settings: ${serialized} }); if (window.__LR_OVERLAY__ && typeof window.__LR_OVERLAY__.applySettings === "function") { window.__LR_OVERLAY__.applySettings(${serialized}); } } catch {} })()`;
      for (const webview of [...document.querySelectorAll("webview")]) {
        if (!injected.has(webview)) continue;
        if (guestHasNoPage(guestUrl(webview))) continue;
        try {
          await webview.executeJavaScript(script, false);
        } catch {}
      }
    }
    settingsBroadcasters.add(broadcastSettingsToWebviews);

    function guestUrl(webview) {
      const cached = guestUrlCache.get(webview);
      if (cached !== undefined) return cached;
      try {
        if (typeof webview.getURL === "function") {
          const own = String(webview.getURL() ?? "");
          if (own !== "") return own;
        }
      } catch {}
      return String(webview.getAttribute?.("src") ?? "");
    }

    function rememberGuestUrl(webview, eventUrl) {
      if (typeof eventUrl === "string" && eventUrl !== "") {
        guestUrlCache.set(webview, eventUrl);
        return;
      }
      if (typeof webview.getURL === "function") {
        try {
          const own = String(webview.getURL() ?? "");
          guestUrlCache.set(webview, own !== "" ? own : String(webview.getAttribute?.("src") ?? ""));
        } catch {
          guestUrlCache.set(webview, String(webview.getAttribute?.("src") ?? ""));
        }
        return;
      }
      guestUrlCache.delete(webview);
    }

    function guestHasNoPage(url) {
      return url === "" || url.startsWith("about:") || url.startsWith("devtools:") || url.startsWith("chrome");
    }

    const MOUNT_STATE_PROBE = `(() => { const lrMountState = document.getElementById("dsh-redline-host"); if (lrMountState !== null) return "present"; if (document.readyState === "loading") return "loading"; return window.__LR_LOADED__ === true ? "loaded" : "absent"; })()`;

    async function mountState(webview) {
      try {
        const state = await webview.executeJavaScript(MOUNT_STATE_PROBE, false);
        return typeof state === "string" ? state : "absent";
      } catch {
        return "absent";
      }
    }

    async function inject(webview, reason = "scan") {
      const t0 = Date.now();
      const generation = docGeneration.get(webview) ?? 0;
      const url = guestUrl(webview);
      if (guestHasNoPage(url)) {
        log(`inject: skip (hasNoPage) reason=${reason} url="${url.slice(0, 60)}"`);
        return;
      }
      if (injected.has(webview)) {
        log(`inject: skip (already injected) reason=${reason} url="${url.slice(0, 60)}"`);
        return;
      }
      if (injectBusy.has(webview)) return;
      injectBusy.add(webview);
      try {
        let attempts = attemptCount.get(webview) ?? 0;
        if (attempts >= MAX_INJECT_ATTEMPTS) {
          if (Date.now() < (budgetResumeAt.get(webview) ?? 0)) return;
          attemptCount.delete(webview);
          budgetResumeAt.delete(webview);
          attempts = 0;
        }
        log(`inject: start attempt #${attempts + 1} reason=${reason} url="${url.slice(0, 60)}"`);

        if (identifiedApiBase === "") {
          const base = await resolveApiBase();
          if (base === null) {
            log(`inject: host not identified, deferring reason=${reason}`);
            scheduleRetry(webview, "host-unidentified", DEFERRED_RETRY_MS, generation);
            return;
          }
        }
        if ((docGeneration.get(webview) ?? 0) !== generation) return;

        const tSource0 = Date.now();
        const [source, relay, initialSettings] = await Promise.all([
          loadOverlaySource(),
          loadBridgeSource(),
          loadInitialSettings(),
        ]);
        const sourceMs = Date.now() - tSource0;
        if (source === null || relay === null) {
          log(`inject: sources unavailable (${sourceMs}ms), overlay=${source !== null} relay=${relay !== null}`);
          await report({ kind: "inject-fail", at: new Date().toISOString(), url: url.slice(0, 80), error: source === null ? "overlay source indisponível" : "bridge source indisponível" });
          scheduleRetry(webview, "sources-unavailable", DEFERRED_RETRY_MS * 2, generation);
          return;
        }
        if ((docGeneration.get(webview) ?? 0) !== generation) return;

        const tExec0 = Date.now();
        const configObj = { apiBase: API_BASE, injectedBy: "webview" };
        if (initialSettings !== null && typeof initialSettings === "object") {
          configObj.settings = initialSettings;
        }
        const config = JSON.stringify(configObj).replace(/</g, "\\u003c");
        const prefix = `try { for (const key of Object.keys(localStorage)) { if (key === "lr-drawings" || key.startsWith("lr-drawings:")) localStorage.removeItem(key); } } catch {}\nwindow.__LR__ = Object.assign({}, window.__LR__ || {}, ${config});\nwindow.__LR_BRIDGE_MODE__ = (window.location && window.location.origin === ${JSON.stringify(API_BASE)}) ? "direct" : "client";\n`;
        const bundle = `${prefix}${relay}\n${source}`;
        const repair = `${prefix}try { delete window.__LR_LOADED__; } catch {}\n${relay}\n${source}`;
        const spend = () => {
          attempts += 1;
          attemptCount.set(webview, attempts);
          if (attempts >= MAX_INJECT_ATTEMPTS) budgetResumeAt.set(webview, Date.now() + BUDGET_PAUSE_MS);
        };
        try {
          await webview.executeJavaScript(bundle, false);
          spend();
          let state = await mountState(webview);
          if (state === "loaded") {
            await webview.executeJavaScript(repair, false);
            spend();
            state = await mountState(webview);
          }
          const execMs = Date.now() - tExec0;
          const totalMs = Date.now() - t0;
          if (state !== "present") {
            log(`inject: NOT CONFIRMED (${totalMs}ms total, exec=${execMs}ms, sources=${sourceMs}ms) state=${state}`);
            scheduleRetry(webview, "not-confirmed", backoffFor(attempts), generation);
            return;
          }
          if ((docGeneration.get(webview) ?? 0) !== generation) return;
          injected.add(webview);
          wakeBridgePump("inject-ok", webview);
          warmFeatureChunkSources();
          log(`inject: SUCCESS (${totalMs}ms total, exec=${execMs}ms, sources=${sourceMs}ms) reason=${reason} url="${url.slice(0, 60)}"`);
          await report({ kind: "inject-ok", at: new Date().toISOString(), url: url.slice(0, 80), detail: `${totalMs}ms` });
          void syncGuestViewport().catch(() => {});
        } catch (error) {
          const errMs = Date.now() - t0;
          spend();
          log(`inject: FAIL (${errMs}ms) url="${url.slice(0, 60)}" error="${String(error).slice(0, 100)}"`);
          await report({ kind: "inject-fail", at: new Date().toISOString(), url: url.slice(0, 80), error: String(error).slice(0, 160) });
          scheduleRetry(webview, "exception", backoffFor(attempts), generation);
        }
      } finally {
        injectBusy.delete(webview);
        void flushTrace();
      }
    }

    const bridgeBusy = new WeakMap();
    const BRIDGE_BATCH = 20;
    const BRIDGE_WAKE_MARKER = "__LR_BRIDGE_WAKE__";
    const BRIDGE_ACTIVE_MS = 28;
    const BRIDGE_BURST_MS = 16;
    const BRIDGE_BACKOFF_STEPS = [28, 60, 120, 240, 400];
    const BRIDGE_NO_ELIGIBLE_MS = 500;
    const BRIDGE_EMPTY_HOLD_TICKS = 3;
    const BRIDGE_INTERACTION_WINDOW_MS = 1200;
    const BRIDGE_PUSH_COOLDOWN_MS = 12;
    const BRIDGE_SPURIOUS_WAKE_LIMIT = 4;

    const trackedWebviews = new Set();
    const priorityWebviews = new Set();
    const lastPushWakeAt = new WeakMap();
    const spuriousPushWakes = new WeakMap();

    let bridgePumpRunning = false;
    let bridgePumpInFlight = false;
    let bridgePumpScheduledDelay = 0;
    let bridgePumpIdleTicks = 0;
    let bridgePumpLastActivityAt = 0;
    let bridgePumpPendingHiddenWake = false;
    let bridgePumpWakeImmediate = false;
    let bridgePumpListenersAttached = false;

    async function bridgeCall(message) {
      const type = typeof message?.type === "string" ? message.type : "";
      const payload = message?.payload !== null && typeof message?.payload === "object" ? message.payload : {};
      const requestBody = type === "annotations.submit" && lastViewedSession !== ""
        ? { type, payload, sessionId: lastViewedSession }
        : { type, payload };
      try {
        const response = await fetch(`${API_BASE}/.lr/bridge`, {
          method: "POST",
          headers: authHeaders({ "content-type": "application/json" }),
          body: JSON.stringify(requestBody)
        });
        const data = await response.json().catch(() => ({}));
        if (type === "settings.update" && response.ok && data.ok === true && data.settings !== null && typeof data.settings === "object") {
          syncPrefs(data.settings);
        }
        const ok = response.ok && data.ok === true;
        if (type === "annotations.submit" && !ok) {
          log(`bridgeCall: annotations.submit failed status=${response.status} err=${String(data.error ?? "").slice(0, 120)}`);
        }
        return { id: message.id, ok, data, error: data.error ?? (response.ok ? "" : `HTTP ${response.status}`) };
      } catch (error) {
        if (type === "annotations.submit") {
          log(`bridgeCall: annotations.submit threw ${String(error?.message ?? error).slice(0, 120)}`);
        }
        return { id: message.id, ok: false, data: null, error: String(error?.message ?? error).slice(0, 120) };
      }
    }

    async function cropImageFromDataUrl(sourceDataUrl, rect, viewport, pad = 72, quality = 0.84, maxEdge = 1280) {
      if (typeof sourceDataUrl !== "string" || sourceDataUrl === "" || typeof document === "undefined") return null;
      const rx = Number(rect?.x);
      const ry = Number(rect?.y);
      const rw = Number(rect?.w ?? rect?.width);
      const rh = Number(rect?.h ?? rect?.height);
      if (!Number.isFinite(rx) || !Number.isFinite(ry) || !Number.isFinite(rw) || !Number.isFinite(rh) || rw <= 0 || rh <= 0) return null;
      return new Promise((resolve) => {
        const img = new Image();
        img.onload = () => {
          try {
            const natW = img.naturalWidth || img.width;
            const natH = img.naturalHeight || img.height;
            if (natW <= 0 || natH <= 0) { resolve(null); return; }
            const vpW = Number(viewport?.w ?? viewport?.width) || natW;
            const vpH = Number(viewport?.h ?? viewport?.height) || natH;
            const scaleX = natW / Math.max(1, vpW);
            const scaleY = natH / Math.max(1, vpH);
            const safePad = Number.isFinite(Number(pad)) ? Math.max(0, Math.min(240, Number(pad))) : 72;
            const rawSx = Math.floor((rx - safePad) * scaleX);
            const rawSy = Math.floor((ry - safePad) * scaleY);
            const rawEx = Math.ceil((rx + rw + safePad) * scaleX);
            const rawEy = Math.ceil((ry + rh + safePad) * scaleY);
            const intersects = rawEx > 0 && rawSx < natW && rawEy > 0 && rawSy < natH;
            const sx = intersects ? Math.max(0, Math.min(natW - 1, rawSx)) : 0;
            const sy = intersects ? Math.max(0, Math.min(natH - 1, rawSy)) : 0;
            const ex = intersects ? Math.min(natW, Math.max(sx + 1, rawEx)) : natW;
            const ey = intersects ? Math.min(natH, Math.max(sy + 1, rawEy)) : natH;
            const sw = Math.max(1, ex - sx);
            const sh = Math.max(1, ey - sy);
            const longest = Math.max(sw, sh);
            const shrink = longest > maxEdge ? maxEdge / longest : 1;
            const dw = Math.max(1, Math.round(sw * shrink));
            const dh = Math.max(1, Math.round(sh * shrink));
            const canvas = document.createElement("canvas");
            canvas.width = dw;
            canvas.height = dh;
            const ctx2d = canvas.getContext("2d");
            if (!ctx2d) { resolve(null); return; }
            ctx2d.drawImage(img, sx, sy, sw, sh, 0, 0, dw, dh);
            resolve(canvas.toDataURL("image/jpeg", quality));
          } catch {
            resolve(null);
          }
        };
        img.onerror = () => resolve(null);
        img.src = sourceDataUrl;
      });
    }

    function compositeOverlayOnDataUrl(baseDataUrl, overlayDataUrl, quality = 0.84, maxEdge = 1280) {
      if (typeof baseDataUrl !== "string" || baseDataUrl === "" || typeof overlayDataUrl !== "string" || overlayDataUrl === "") {
        return Promise.resolve(null);
      }
      const loadImg = (src) =>
        new Promise((resolve) => {
          const img = new Image();
          img.onload = () => resolve(img);
          img.onerror = () => resolve(null);
          img.src = src;
        });
      return Promise.all([loadImg(baseDataUrl), loadImg(overlayDataUrl)]).then(([baseImg, overlayImg]) => {
        if (!baseImg || !overlayImg) return null;
        try {
          const natW = baseImg.naturalWidth || baseImg.width;
          const natH = baseImg.naturalHeight || baseImg.height;
          if (natW <= 0 || natH <= 0) return null;
          const longest = Math.max(natW, natH);
          const shrink = longest > maxEdge ? maxEdge / longest : 1;
          const dw = Math.max(1, Math.round(natW * shrink));
          const dh = Math.max(1, Math.round(natH * shrink));
          const canvas = document.createElement("canvas");
          canvas.width = dw;
          canvas.height = dh;
          const ctx2d = canvas.getContext("2d");
          if (!ctx2d) return null;
          ctx2d.imageSmoothingEnabled = true;
          ctx2d.imageSmoothingQuality = "high";
          ctx2d.drawImage(baseImg, 0, 0, dw, dh);
          ctx2d.drawImage(overlayImg, 0, 0, dw, dh);
          return canvas.toDataURL("image/jpeg", quality);
        } catch {
          return null;
        }
      });
    }

    function isUniformNativeBitmap(nativeImage) {
      try {
        if (!nativeImage || typeof nativeImage.getSize !== "function" || typeof nativeImage.toBitmap !== "function") {
          return false;
        }
        const size = nativeImage.getSize();
        const w = Number(size?.width) || 0;
        const h = Number(size?.height) || 0;
        if (w < 32 || h < 32) return false;
        const raw = nativeImage.toBitmap();
        if (!raw || raw.length < w * h * 4) return false;
        const bytes = raw instanceof Uint8Array ? raw : new Uint8Array(raw);
        const scaleEst = Math.max(1, Math.round(Math.sqrt(bytes.length / (w * h * 4))));
        const bw = w * scaleEst * h * scaleEst * 4 <= bytes.length ? w * scaleEst : w;
        const bh = bw === w ? h : h * scaleEst;
        let r0 = -1, g0 = -1, b0 = -1;
        const cols = 6;
        const rows = 6;
        for (let ry = 0; ry < rows; ry += 1) {
          const py = Math.min(bh - 1, Math.floor(((ry + 0.5) * bh) / rows));
          for (let rx = 0; rx < cols; rx += 1) {
            const px = Math.min(bw - 1, Math.floor(((rx + 0.5) * bw) / cols));
            const idx = (py * bw + px) * 4;
            const b = bytes[idx];
            const g = bytes[idx + 1];
            const r = bytes[idx + 2];
            if (r0 === -1) {
              r0 = r; g0 = g; b0 = b;
            } else if (Math.abs(r - r0) > 4 || Math.abs(g - g0) > 4 || Math.abs(b - b0) > 4) {
              return false;
            }
          }
        }
        return true;
      } catch {
        return false;
      }
    }

    function encodeNativeImageToDataUrl(nativeImage, jpegQ) {
      if (!nativeImage) return "";
      if (typeof nativeImage.isEmpty === "function" && nativeImage.isEmpty()) return "";
      let dataUrl = "";
      if (typeof nativeImage.toJPEG === "function") {
        const buf = nativeImage.toJPEG(jpegQ);
        if (buf && buf.length > 0) {
          let bin = "";
          const bytes = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
          for (let i = 0; i < bytes.length; i += 0x8000) {
            bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
          }
          dataUrl = `data:image/jpeg;base64,${btoa(bin)}`;
        }
      }
      if (dataUrl === "" && typeof nativeImage.toDataURL === "function") {
        const candidate = nativeImage.toDataURL();
        if (typeof candidate === "string" && candidate.startsWith("data:image/")) {
          dataUrl = candidate;
        }
      }
      return dataUrl;
    }

    const pendingListeners = new Set();
    function notifyPendingChanged() {
      for (const listener of [...pendingListeners]) {
        try { listener(); } catch {}
      }
    }

    function raceTimeout(promise, ms, fallback = null) {
      let timer = null;
      return Promise.race([
        Promise.resolve(promise).catch(() => fallback),
        new Promise((resolve) => {
          timer = setTimeout(() => resolve(fallback), ms);
        }),
      ]).finally(() => {
        if (timer !== null) clearTimeout(timer);
      });
    }

    async function captureWebviewNativeFrame(webview, options = {}) {
      if (!webview || typeof webview.capturePage !== "function") return null;
      const qualityMode = latestSettings?.captureQuality;
      const defaultJpegQ = qualityMode === "leve" ? 72 : qualityMode === "alta" ? 92 : 84;
      const jpegQ = Math.max(40, Math.min(98, Math.round(Number(options.quality) || defaultJpegQ)));
      const budgetMs = Math.max(700, Math.min(4800, Number(options.timeoutMs) || 3200));
      const hideTimeoutMs = 550;
      const captureTimeoutMs = Math.max(700, Math.min(3400, budgetMs - 300));
      const rawRect = options.rect && typeof options.rect === "object" ? options.rect : null;
      const clipRect =
        rawRect &&
        Number.isFinite(Number(rawRect.x)) &&
        Number.isFinite(Number(rawRect.y)) &&
        Number.isFinite(Number(rawRect.width)) &&
        Number.isFinite(Number(rawRect.height)) &&
        Number(rawRect.width) >= 4 &&
        Number(rawRect.height) >= 4
          ? {
              x: Math.max(0, Math.floor(Number(rawRect.x))),
              y: Math.max(0, Math.floor(Number(rawRect.y))),
              width: Math.max(1, Math.ceil(Number(rawRect.width))),
              height: Math.max(1, Math.ceil(Number(rawRect.height))),
            }
          : null;

      const rawVpW = Number(options.viewport?.width ?? options.viewport?.w) || 0;
      const rawVpH = Number(options.viewport?.height ?? options.viewport?.h) || 0;
      const vpRect =
        rawVpW >= 4 && rawVpH >= 4
          ? { x: 0, y: 0, width: Math.ceil(rawVpW), height: Math.ceil(rawVpH) }
          : null;
      const rejectUniform = options.rejectUniform === true;

      const TIMEOUT_SENTINEL = Symbol("capture-timeout");
      let nativeImage = null;
      let clipped = false;
      const isValidNativeImage = (img) =>
        Boolean(img && img !== TIMEOUT_SENTINEL && (typeof img.isEmpty !== "function" || !img.isEmpty()));
      const waitGuestPaint = async (delayMs) => {
        await new Promise((resolve) => setTimeout(resolve, delayMs));
        if (typeof webview.executeJavaScript === "function") {
          await raceTimeout(
            webview.executeJavaScript(`new Promise((r) => { try { void document.documentElement?.offsetHeight; } catch {} requestAnimationFrame(() => requestAnimationFrame(r)); })`, false),
            260,
            null
          );
        }
      };
      try {
        if (typeof webview.executeJavaScript === "function") {
          const clipJson = clipRect ? JSON.stringify(clipRect) : "null";
          await raceTimeout(
            webview.executeJavaScript(
              `(() => new Promise((resolve) => {
                const h = document.getElementById("dsh-redline-host");
                if (!h) { resolve(); return; }
                const clip = ${clipJson};
                const hideNode = (node) => {
                  if (!node || !node.style || node.dataset.lrClientHid === "1" || node.style.visibility === "hidden") return false;
                  node.dataset.lrClientHid = "1";
                  node.dataset.lrPrevVis = node.style.visibility || "";
                  node.style.visibility = "hidden";
                  return true;
                };
                let hidAny = false;
                const root = h.shadowRoot ? h.shadowRoot.getElementById("rl-root") : null;
                if (clip && root) {
                  const pad = 6;
                  const cL = clip.x - pad, cT = clip.y - pad, cR = clip.x + clip.width + pad, cB = clip.y + clip.height + pad;
                  for (const child of root.children) {
                    const cls = child.classList;
                    const alwaysHide = cls && (cls.contains("rl-reticle-layer") || cls.contains("rl-pins-layer") || cls.contains("rl-draw-canvas") || cls.contains("rl-ref-overlay") || cls.contains("rl-diff-layer"));
                    let overlaps = alwaysHide;
                    if (!overlaps && typeof child.getBoundingClientRect === "function") {
                      const r = child.getBoundingClientRect();
                      if (r.width > 0 && r.height > 0 && r.left < cR && r.right > cL && r.top < cB && r.bottom > cT) {
                        overlaps = true;
                      }
                    }
                    if (overlaps && hideNode(child)) hidAny = true;
                  }
                } else if (root) {
                  for (const child of root.children) {
                    if (hideNode(child)) hidAny = true;
                  }
                } else {
                  hidAny = hideNode(h);
                }
                if (hidAny || ${Boolean(options.flushPaint)} || !clip) { requestAnimationFrame(() => requestAnimationFrame(() => resolve())); } else { resolve(); }
              }))()`,
              false
            ),
            hideTimeoutMs,
            null
          );
        }
        if (clipRect) {
          try {
            const candidate = await raceTimeout(webview.capturePage(clipRect), captureTimeoutMs, TIMEOUT_SENTINEL);
            if (isValidNativeImage(candidate) && !isUniformNativeBitmap(candidate)) {
              nativeImage = candidate;
              clipped = true;
            }
          } catch {
            nativeImage = null;
          }
        }
        if (!nativeImage) {
          const retryDelays = [0, 140, 260];
          let lastUniformCandidate = null;
          for (let attempt = 0; attempt < retryDelays.length; attempt += 1) {
            if (retryDelays[attempt] > 0) {
              await waitGuestPaint(retryDelays[attempt]);
            }
            const attemptTimeout = Math.max(600, captureTimeoutMs - attempt * 350);
            let full = await raceTimeout(
              attempt === 1 && vpRect ? webview.capturePage(vpRect) : webview.capturePage(),
              attemptTimeout,
              TIMEOUT_SENTINEL
            );
            if (!isValidNativeImage(full) || isUniformNativeBitmap(full)) {
              if (isValidNativeImage(full)) lastUniformCandidate = full;
              if (vpRect && attempt > 0) {
                const alt = await raceTimeout(
                  attempt === 1 ? webview.capturePage() : webview.capturePage(vpRect),
                  Math.max(500, attemptTimeout - 200),
                  TIMEOUT_SENTINEL
                );
                if (isValidNativeImage(alt)) {
                  if (!isUniformNativeBitmap(alt)) {
                    nativeImage = alt;
                    clipped = false;
                    break;
                  }
                  lastUniformCandidate = alt;
                }
              }
              continue;
            }
            nativeImage = full;
            clipped = false;
            break;
          }
          if (!nativeImage && lastUniformCandidate && !rejectUniform) {
            nativeImage = lastUniformCandidate;
            clipped = false;
          }
        }
      } catch {
        return null;
      } finally {
        if (typeof webview.executeJavaScript === "function") {
          await raceTimeout(
            webview.executeJavaScript(
              `(() => {
                const restore = (node) => {
                  if (!node || !node.style || node.dataset.lrClientHid !== "1") return;
                  node.style.visibility = node.dataset.lrPrevVis || "";
                  delete node.dataset.lrPrevVis;
                  delete node.dataset.lrClientHid;
                };
                const h = document.getElementById("dsh-redline-host");
                if (!h) return;
                restore(h);
                if (h.shadowRoot) {
                  for (const el of h.shadowRoot.querySelectorAll('[data-lr-client-hid="1"]')) restore(el);
                }
              })()`,
              false
            ),
            250,
            null
          );
        }
      }

      const dataUrl = encodeNativeImageToDataUrl(nativeImage, jpegQ);
      if (dataUrl === "") return null;
      const vw = Number(options.viewport?.width) || null;
      const vh = Number(options.viewport?.height) || null;
      return {
        ok: true,
        engine: "electron-capture-page",
        dataUrl,
        clipped,
        width: clipped && clipRect ? clipRect.width : vw,
        height: clipped && clipRect ? clipRect.height : vh,
      };
    }

    async function enrichSubmitWithNativeCapture(webview, message) {
      if (!message || message.type !== "annotations.submit") return message;
      if (latestSettings?.screenshot === false) return message;
      const payload = message.payload;
      if (payload === null || typeof payload !== "object") return message;
      const sketchOverlay = typeof payload.sketchOverlay === "string" && payload.sketchOverlay !== "" ? payload.sketchOverlay : "";
      const sketchFallback = typeof payload.sketchFallback === "string" && payload.sketchFallback !== "" ? payload.sketchFallback : "";
      const stripSketchTransport = (obj) => {
        if (!obj || typeof obj !== "object") return obj;
        if (!("sketchOverlay" in obj) && !("sketchFallback" in obj)) return obj;
        const copy = { ...obj };
        delete copy.sketchOverlay;
        delete copy.sketchFallback;
        return copy;
      };
      if (!webview || typeof webview.capturePage !== "function") {
        if (sketchFallback !== "" && (!payload.screenshot || payload.screenshot === "")) {
          const clean = stripSketchTransport(payload);
          clean.screenshot = sketchFallback;
          return { ...message, payload: clean };
        }
        return { ...message, payload: stripSketchTransport(payload) };
      }
      if (payload.deferShotEnrich === true) return { ...message, payload: stripSketchTransport(payload) };
      const listKey = Array.isArray(payload.annotations) ? "annotations" : Array.isArray(payload.pins) ? "pins" : null;
      if (listKey === null || payload[listKey].length === 0) return { ...message, payload: stripSketchTransport(payload) };
      const items = payload[listKey];
      const isDrawPin = (pin) =>
        Boolean(
          pin &&
          typeof pin === "object" &&
          (pin.kind === "draw" || pin.selector === "canvas:drawing" || pin.tag === "canvas")
        );
      const drawPins = items.filter(isDrawPin);
      const hasDrawPin = drawPins.length > 0;
      const hasViewportShot =
        (typeof payload.screenshot === "string" && payload.screenshot !== "") ||
        (typeof payload.screenshotId === "string" && payload.screenshotId !== "");
      const alreadyHostEnrichedDraw =
        hasDrawPin &&
        sketchOverlay === "" &&
        sketchFallback === "" &&
        drawPins.every((pin) => pin.hostEnriched === true);
      const needsViewport = hasDrawPin && !hasViewportShot && !alreadyHostEnrichedDraw;
      const needsAnyCrop = items.some((pin) => {
        if (!pin || typeof pin !== "object" || isDrawPin(pin)) return false;
        const hasShot =
          (typeof pin.shot === "string" && pin.shot !== "") ||
          (typeof pin.shotId === "string" && pin.shotId !== "") ||
          (typeof pin.screenshot === "string" && pin.screenshot !== "");
        if (hasShot) return false;
        const r = pin.rect;
        return r !== null && typeof r === "object" && Number(r.w ?? r.width) > 0 && Number(r.h ?? r.height) > 0;
      });
      if (!needsViewport && !needsAnyCrop) return { ...message, payload: stripSketchTransport(payload) };
      try {
        const qualityMode = latestSettings?.captureQuality;
        const jpegQ = qualityMode === "leve" ? 72 : qualityMode === "alta" ? 92 : 84;
        const maxEdge = qualityMode === "leve" ? 900 : qualityMode === "alta" ? 1680 : 1280;
        const cropPad = Number.isFinite(Number(latestSettings?.cropPad)) ? Number(latestSettings.cropPad) : 72;
        const frame = await captureWebviewNativeFrame(webview, {
          quality: jpegQ,
          viewport: payload.viewport,
          timeoutMs: 4200,
          rejectUniform: needsViewport,
        });
        const fullDataUrl = frame?.dataUrl || "";
        if (fullDataUrl === "") {
          if (needsViewport && sketchFallback !== "") {
            const fallbackPayload = stripSketchTransport(payload);
            fallbackPayload.screenshot = sketchFallback;
            fallbackPayload[listKey] = items.map((pin) => (isDrawPin(pin) ? { ...pin, shot: sketchFallback } : pin));
            return { ...message, payload: fallbackPayload };
          }
          return { ...message, payload: stripSketchTransport(payload) };
        }

        const nextPayload = stripSketchTransport(payload);
        let drawViewportShot = fullDataUrl;
        if (needsViewport) {
          if (sketchOverlay !== "") {
            const composited = await compositeOverlayOnDataUrl(fullDataUrl, sketchOverlay, jpegQ / 100, maxEdge);
            if (composited) drawViewportShot = composited;
          }
          nextPayload.screenshot = drawViewportShot;
          delete nextPayload.screenshotId;
        } else if (!hasDrawPin) {
          nextPayload.screenshot = null;
          delete nextPayload.screenshotId;
        }
        if (needsAnyCrop || (needsViewport && hasDrawPin)) {
          const enrichedItems = [];
          for (const pin of items) {
            if (!pin || typeof pin !== "object") { enrichedItems.push(pin); continue; }
            if (isDrawPin(pin)) {
              const hasOwnShot =
                (typeof pin.shot === "string" && pin.shot !== "") ||
                (typeof pin.shotId === "string" && pin.shotId !== "") ||
                (typeof pin.screenshot === "string" && pin.screenshot !== "");
              if (needsViewport && (!hasOwnShot || drawPins.length === 1)) {
                const updatedPin = { ...pin, shot: drawViewportShot };
                delete updatedPin.shotId;
                enrichedItems.push(updatedPin);
              } else {
                enrichedItems.push(pin);
              }
              continue;
            }
            if (!needsAnyCrop) { enrichedItems.push(pin); continue; }
            const hasShot =
              (typeof pin.shot === "string" && pin.shot !== "") ||
              (typeof pin.shotId === "string" && pin.shotId !== "") ||
              (typeof pin.screenshot === "string" && pin.screenshot !== "");
            if (hasShot || !pin.rect || typeof pin.rect !== "object") {
              enrichedItems.push(pin);
              continue;
            }
            const cropped = await cropImageFromDataUrl(fullDataUrl, pin.rect, payload.viewport, pin.rect.padding ?? cropPad, jpegQ / 100, maxEdge);
            if (cropped) {
              enrichedItems.push({ ...pin, shot: cropped });
            } else {
              enrichedItems.push({ ...pin, shot: fullDataUrl });
            }
          }
          nextPayload[listKey] = enrichedItems;
        }
        return { ...message, payload: nextPayload };
      } catch {
        if (needsViewport && sketchFallback !== "") {
          const fallbackPayload = stripSketchTransport(payload);
          fallbackPayload.screenshot = sketchFallback;
          fallbackPayload[listKey] = items.map((pin) => (isDrawPin(pin) ? { ...pin, shot: sketchFallback } : pin));
          return { ...message, payload: fallbackPayload };
        }
        return { ...message, payload: stripSketchTransport(payload) };
      }
    }

    const activeBridgeDrains = new Set();

    async function drainBridge(webview) {
      const raw = await webview.executeJavaScript(`window.__LR_BRIDGE_DRAIN__ ? window.__LR_BRIDGE_DRAIN__(${BRIDGE_BATCH}) : '[]'`, false);
      if (typeof raw !== "string" || raw === "" || raw === "[]") return 0;
      let messages;
      try {
        messages = JSON.parse(raw);
      } catch {
        return 0;
      }
      if (!Array.isArray(messages) || messages.length === 0) return 0;
      const sliced = messages.slice(0, BRIDGE_BATCH);
      const urgent = [];
      const normal = [];
      const deferredWarm = [];
      for (const msg of sliced) {
        if (msg?.type === "capture.viewport" || msg?.type === "annotations.submit" || msg?.type === "annotations.clear") {
          urgent.push(msg);
        } else if (msg?.type === "chunk.load" && Array.isArray(msg?.payload?.names)) {
          deferredWarm.push(msg);
        } else {
          normal.push(msg);
        }
      }
      const batch = urgent.length > 0 && deferredWarm.length > 0
        ? [...urgent, ...normal, ...deferredWarm]
        : sliced;
      for (const message of batch) {
        let answer = null;
        try {
          if (message?.type === "chunk.load") {
            const batchRaw = Array.isArray(message?.payload?.names) ? message.payload.names : null;
            if (batchRaw) {
              const validNames = [];
              for (const rawName of batchRaw) {
                if (typeof rawName === "string" && ALLOWED_CLIENT_CHUNKS.has(rawName) && !validNames.includes(rawName)) {
                  validNames.push(rawName);
                }
              }
              if (validNames.length === 0) {
                answer = { id: message.id, ok: false, data: null, error: "no valid chunks requested" };
              } else {
                const sources = await Promise.all(validNames.map((n) => loadChunkSource(n)));
                const loadedNames = [];
                const combinedParts = [];
                let totalBytes = 0;
                for (let idx = 0; idx < validNames.length; idx += 1) {
                  const src = sources[idx];
                  if (src) {
                    loadedNames.push(validNames[idx]);
                    combinedParts.push(src);
                    totalBytes += src.length;
                  }
                }
                if (combinedParts.length === 0) {
                  answer = { id: message.id, ok: false, data: null, error: "failed to fetch requested chunks" };
                } else {
                  try {
                    await webview.executeJavaScript(`${combinedParts.join("\n;\n")}\n;void 0;`, false);
                    answer = {
                      id: message.id,
                      ok: true,
                      data: { ok: true, names: loadedNames, bytes: totalBytes },
                      error: "",
                    };
                  } catch (err) {
                    answer = { id: message.id, ok: false, data: null, error: String(err?.message ?? err).slice(0, 160) };
                  }
                }
              }
            } else {
              const chunkName = typeof message?.payload?.name === "string" ? message.payload.name : "";
              if (!ALLOWED_CLIENT_CHUNKS.has(chunkName)) {
                answer = { id: message.id, ok: false, data: null, error: `unsupported chunk "${chunkName}"` };
              } else {
                const source = await loadChunkSource(chunkName);
                if (!source) {
                  answer = { id: message.id, ok: false, data: null, error: `failed to fetch chunk "${chunkName}"` };
                } else {
                  try {
                    await webview.executeJavaScript(`${source}\n;void 0;`, false);
                    answer = { id: message.id, ok: true, data: { ok: true, name: chunkName, bytes: source.length }, error: "" };
                  } catch (err) {
                    answer = { id: message.id, ok: false, data: null, error: String(err?.message ?? err).slice(0, 160) };
                  }
                }
              }
            }
          } else if (message?.type === "capture.viewport" && typeof webview.capturePage === "function") {
            const nativeShot = await captureWebviewNativeFrame(webview, message.payload || {});
            if (nativeShot && nativeShot.ok === true && nativeShot.dataUrl) {
              answer = { id: message.id, ok: true, data: nativeShot, error: "" };
            } else {
              answer = { id: message.id, ok: true, data: { ok: true, unavailable: true, engine: null, error: "capture-page-unavailable" }, error: "" };
            }
          }
          if (!answer) {
            const prepared = await enrichSubmitWithNativeCapture(webview, message);
            answer = await bridgeCall(prepared);
            if ((message?.type === "annotations.submit" || message?.type === "annotations.clear") && answer?.ok === true) {
              notifyPendingChanged();
            }
          }
        } catch (err) {
          answer = {
            id: message?.id,
            ok: false,
            data: null,
            error: String(err?.message ?? err).slice(0, 160),
          };
        }

        const payload = JSON.stringify(JSON.stringify([answer]));
        try {
          await webview.executeJavaScript(`window.__LR_BRIDGE_DELIVER__ ? window.__LR_BRIDGE_DELIVER__(${payload}) : null`, false);
        } catch {
          // Ignore delivery error for this message so remaining messages in batch still process
        }
      }
      return batch.length;
    }

    function isDocumentHidden() {
      try {
        if (typeof document === "undefined" || document === null) return false;
        return document.hidden === true || document.visibilityState === "hidden";
      } catch {
        return false;
      }
    }

    function computeBridgePumpDelay({ drained, hasEligibleWebview, emptyTicks, now, lastActivityAt }) {
      if (drained > 0) return BRIDGE_BURST_MS;
      if (!hasEligibleWebview) return BRIDGE_NO_ELIGIBLE_MS;
      if (now - lastActivityAt < BRIDGE_INTERACTION_WINDOW_MS) return BRIDGE_ACTIVE_MS;
      if (emptyTicks <= BRIDGE_EMPTY_HOLD_TICKS) return BRIDGE_ACTIVE_MS;
      const stepIndex = Math.min(BRIDGE_BACKOFF_STEPS.length - 1, emptyTicks - BRIDGE_EMPTY_HOLD_TICKS);
      return BRIDGE_BACKOFF_STEPS[stepIndex];
    }

    function hasAnyEligibleTrackedWebview() {
      for (const webview of trackedWebviews) {
        if (webview.isConnected === false) {
          trackedWebviews.delete(webview);
          priorityWebviews.delete(webview);
          continue;
        }
        if (!guestHasNoPage(guestUrl(webview))) return true;
      }
      return false;
    }

    function hasReadyPriorityWebview() {
      for (const webview of priorityWebviews) {
        if (webview.isConnected === false) {
          priorityWebviews.delete(webview);
          trackedWebviews.delete(webview);
          continue;
        }
        if (bridgeBusy.get(webview) !== true) return true;
      }
      return false;
    }

    function clearBridgePumpTimer() {
      if (bridgePumpTimer !== undefined) {
        clearTimeout(bridgePumpTimer);
        bridgePumpTimer = undefined;
      }
      bridgePumpScheduledDelay = 0;
    }

    function scheduleBridgePump(delay) {
      if (!bridgePumpRunning) return;
      if (isDocumentHidden()) {
        clearBridgePumpTimer();
        return;
      }
      const ms = Math.max(0, Math.round(delay));
      if (bridgePumpTimer !== undefined && bridgePumpScheduledDelay <= ms && ms > 0) return;
      clearBridgePumpTimer();
      bridgePumpScheduledDelay = ms;
      bridgePumpTimer = setTimeout(() => {
        bridgePumpTimer = undefined;
        bridgePumpScheduledDelay = 0;
        void runBridgePumpCycle();
      }, ms);
      bridgePumpTimer?.unref?.();
    }

    function markBridgeActivity(targetWebview = null) {
      const now = Date.now();
      bridgePumpLastActivityAt = now;
      bridgePumpIdleTicks = 0;
      if (targetWebview) priorityWebviews.add(targetWebview);
      if (!bridgePumpRunning) return;
      if (isDocumentHidden()) {
        bridgePumpPendingHiddenWake = true;
        return;
      }
      if (bridgePumpInFlight) return;
      if (bridgePumpTimer === undefined || bridgePumpScheduledDelay > BRIDGE_ACTIVE_MS) {
        scheduleBridgePump(BRIDGE_ACTIVE_MS);
      }
    }

    function wakeBridgePump(reason = "wake", targetWebview = null) {
      const now = Date.now();
      const isPush = reason === "console-wake" || reason === "ipc-wake";
      if (isPush && targetWebview) {
        const prevWake = lastPushWakeAt.get(targetWebview) ?? 0;
        const spurious = spuriousPushWakes.get(targetWebview) ?? 0;
        const cooldown = spurious >= BRIDGE_SPURIOUS_WAKE_LIMIT ? BRIDGE_ACTIVE_MS * 4 : BRIDGE_PUSH_COOLDOWN_MS;
        if (now - prevWake < cooldown) {
          priorityWebviews.add(targetWebview);
          if (!isDocumentHidden() && bridgePumpRunning && !bridgePumpInFlight && (bridgePumpTimer === undefined || bridgePumpScheduledDelay > cooldown)) {
            scheduleBridgePump(cooldown);
          }
          return;
        }
        lastPushWakeAt.set(targetWebview, now);
      }
      if (targetWebview) priorityWebviews.add(targetWebview);
      if (!isPush) {
        bridgePumpLastActivityAt = now;
        bridgePumpIdleTicks = 0;
      }
      if (!bridgePumpRunning) return;
      if (isDocumentHidden()) {
        bridgePumpPendingHiddenWake = true;
        return;
      }
      if (bridgePumpInFlight) {
        bridgePumpWakeImmediate = true;
        return;
      }
      if (targetWebview && bridgeBusy.get(targetWebview) === true) {
        if (bridgePumpTimer === undefined || bridgePumpScheduledDelay > BRIDGE_ACTIVE_MS) {
          scheduleBridgePump(BRIDGE_ACTIVE_MS);
        }
        return;
      }
      scheduleBridgePump(0);
    }

    async function pumpBridge(targets = null) {
      if (isDocumentHidden()) {
        bridgePumpPendingHiddenWake = true;
        return { drained: 0, hasEligibleWebview: false, skippedHidden: true };
      }
      let webviews;
      if (Array.isArray(targets) && targets.length > 0) {
        webviews = targets;
      } else {
        if (trackedWebviews.size === 0) refreshTrackedWebviews();
        webviews = [...trackedWebviews];
      }
      let drained = 0;
      let hasEligibleWebview = false;
      for (const webview of webviews) {
        if (webview.isConnected === false) {
          trackedWebviews.delete(webview);
          priorityWebviews.delete(webview);
          continue;
        }
        if (guestHasNoPage(guestUrl(webview))) continue;
        hasEligibleWebview = true;
        if (bridgeBusy.get(webview) === true) continue;
        bridgeBusy.set(webview, true);
        try {
          if (!injected.has(webview)) {
            const last = lastRecovery.get(webview) ?? 0;
            if (Date.now() - last >= 500) {
              lastRecovery.set(webview, Date.now());
              void inject(webview, "pump-recovery");
            }
            continue;
          }
          const drainTask = drainBridge(webview);
          activeBridgeDrains.add(drainTask);
          let count = 0;
          try {
            count = await drainTask;
            drained += count;
          } finally {
            activeBridgeDrains.delete(drainTask);
          }
          if (targets) {
            if (count > 0) spuriousPushWakes.delete(webview);
            else spuriousPushWakes.set(webview, (spuriousPushWakes.get(webview) ?? 0) + 1);
          } else if (count > 0) {
            spuriousPushWakes.delete(webview);
          }
        } catch (error) {
          await report({ kind: "diag", at: new Date().toISOString(), detail: `bridge: ${String(error?.message ?? error).slice(0, 160)}` }).catch(() => {});
        } finally {
          bridgeBusy.set(webview, false);
        }
      }
      return { drained, hasEligibleWebview, skippedHidden: false };
    }

    async function runBridgePumpCycle() {
      if (!bridgePumpRunning) return;
      if (isDocumentHidden()) {
        clearBridgePumpTimer();
        bridgePumpPendingHiddenWake = true;
        return;
      }
      if (bridgePumpInFlight) return;
      bridgePumpInFlight = true;
      bridgePumpWakeImmediate = false;
      const targetedList = [];
      if (priorityWebviews.size > 0) {
        for (const wv of [...priorityWebviews]) {
          if (wv.isConnected === false) {
            priorityWebviews.delete(wv);
            trackedWebviews.delete(wv);
            continue;
          }
          if (bridgeBusy.get(wv) !== true) {
            priorityWebviews.delete(wv);
            targetedList.push(wv);
          }
        }
      }
      const targets = targetedList.length > 0 ? targetedList : null;
      let result = { drained: 0, hasEligibleWebview: false, skippedHidden: false };
      try {
        result = await pumpBridge(targets);
      } catch {
      } finally {
        bridgePumpInFlight = false;
      }
      if (!bridgePumpRunning) return;
      if (result.skippedHidden || isDocumentHidden()) {
        clearBridgePumpTimer();
        bridgePumpPendingHiddenWake = true;
        return;
      }
      const now = Date.now();
      if (result.drained > 0) {
        bridgePumpLastActivityAt = now;
        bridgePumpIdleTicks = 0;
      } else if (targets === null) {
        bridgePumpIdleTicks += 1;
      }
      if ((bridgePumpWakeImmediate || priorityWebviews.size > 0) && hasReadyPriorityWebview()) {
        bridgePumpWakeImmediate = false;
        scheduleBridgePump(0);
        return;
      }
      bridgePumpWakeImmediate = false;
      const nextDelay = computeBridgePumpDelay({
        drained: result.drained,
        hasEligibleWebview: result.hasEligibleWebview || hasAnyEligibleTrackedWebview(),
        emptyTicks: bridgePumpIdleTicks,
        now,
        lastActivityAt: bridgePumpLastActivityAt
      });
      scheduleBridgePump(nextDelay);
    }

    const GUEST_REQUEST_TIMEOUT_MS = 8000;

    function parseViewportState(raw) {
      if (raw === null || raw === undefined || raw === "") return { w: null, z: 100 };
      if (typeof raw === "object") {
        const wRaw = (raw.w === null || raw.w === undefined || raw.w === "") ? null : Number(raw.w);
        const w = (Number.isFinite(wRaw) && wRaw > 0) ? wRaw : null;
        const zRaw = (raw.z === null || raw.z === undefined || raw.z === "") ? 100 : Number(raw.z);
        return { w, z: [50, 75, 100, 125, 150, 200].includes(zRaw) ? zRaw : 100 };
      }
      if (typeof raw === "string") {
        const s = raw.trim();
        if (s === "") return { w: null, z: 100 };
        try {
          const o = JSON.parse(s);
          if (o && typeof o === "object") return parseViewportState(o);
        } catch {}
        const n = Number(s);
        if (Number.isFinite(n) && n > 0) return { w: n, z: 100 };
      }
      if (typeof raw === "number" && Number.isFinite(raw) && raw > 0) return { w: raw, z: 100 };
      return { w: null, z: 100 };
    }

    async function askGuestViewport() {
      const states = [];
      for (const webview of document.querySelectorAll('webview[data-sidebar-browser-frame="webview"]')) {
        if (!injected.has(webview)) continue;
        if (guestHasNoPage(guestUrl(webview))) continue;
        if (bridgeBusy.get(webview) === true) continue;
        bridgeBusy.set(webview, true);
        states.push((async () => {
          try {
            const state = await webview.executeJavaScript(
              `(() => { const host = document.getElementById("dsh-redline-host"); if (host === null) return null; return host.getAttribute("data-lr-viewport"); })()`,
              false
            );
            return typeof state === "string" ? state : (state == null ? "" : String(state));
          } catch {
            return null;
          } finally {
            bridgeBusy.set(webview, false);
            if (bridgePumpRunning && !bridgePumpInFlight && priorityWebviews.has(webview) && !isDocumentHidden()) {
              scheduleBridgePump(0);
            }
            void flushTrace();
          }
        })());
      }
      if (states.length === 0) return null;
      const settled = await Promise.race([
        Promise.all(states),
        new Promise((resolve) => setTimeout(() => resolve(null), GUEST_REQUEST_TIMEOUT_MS))
      ]);
      if (settled === null) return null;
      const raws = settled.filter((s) => s !== null);
      return raws.length === 1 ? raws[0] : raws[0] ?? null;
    }

    async function syncGuestViewport() {
      const state = await askGuestViewport();
      if (state === null) return;
      log(`guest viewport: ${state}`);
      report({ kind: "diag", detail: `viewport: ${state}` });
    }

    function onBridgeVisibilityChange() {
      if (!bridgePumpRunning) return;
      if (isDocumentHidden()) {
        clearBridgePumpTimer();
        return;
      }
      const immediate = bridgePumpPendingHiddenWake || priorityWebviews.size > 0;
      bridgePumpPendingHiddenWake = false;
      bridgePumpLastActivityAt = Date.now();
      bridgePumpIdleTicks = 0;
      scheduleBridgePump(immediate ? 0 : BRIDGE_ACTIVE_MS);
    }

    function onHostBridgeActivity() {
      markBridgeActivity();
    }

    function startBridgePump() {
      if (bridgePumpRunning) return;
      bridgePumpRunning = true;
      bridgePumpIdleTicks = 0;
      bridgePumpLastActivityAt = Date.now();
      bridgePumpPendingHiddenWake = false;
      if (!bridgePumpListenersAttached) {
        bridgePumpListenersAttached = true;
        try { document.addEventListener?.("visibilitychange", onBridgeVisibilityChange); } catch {}
        try {
          if (typeof window !== "undefined" && typeof window.addEventListener === "function") {
            window.addEventListener("pointerdown", onHostBridgeActivity, { passive: true, capture: true });
            window.addEventListener("keydown", onHostBridgeActivity, { passive: true, capture: true });
            window.addEventListener("focus", onHostBridgeActivity, { passive: true });
          }
        } catch {}
      }
      if (!isDocumentHidden()) {
        scheduleBridgePump(BRIDGE_ACTIVE_MS);
      }
    }

    function stopBridgePump() {
      bridgePumpRunning = false;
      clearBridgePumpTimer();
      priorityWebviews.clear();
      bridgePumpPendingHiddenWake = false;
      bridgePumpWakeImmediate = false;
      if (bridgePumpListenersAttached) {
        bridgePumpListenersAttached = false;
        try { document.removeEventListener?.("visibilitychange", onBridgeVisibilityChange); } catch {}
        try {
          if (typeof window !== "undefined" && typeof window.removeEventListener === "function") {
            window.removeEventListener("pointerdown", onHostBridgeActivity, true);
            window.removeEventListener("keydown", onHostBridgeActivity, true);
            window.removeEventListener("focus", onHostBridgeActivity);
          }
        } catch {}
      }
    }

    function armFallbackLadder(webview) {
      const generation = docGeneration.get(webview) ?? 0;
      if (ladderArmed.get(webview) === generation) return;
      ladderArmed.set(webview, generation);
      [400, 1500, 4000, 8000].forEach((delay) => {
        setTimeout(() => {
          if (injected.has(webview)) return;
          log(`timer (${delay}ms): checking inject url="${guestUrl(webview).slice(0, 60)}"`);
          void inject(webview, `timer:${delay}`);
        }, delay);
      });
    }

    function wireWebview(webview) {
      if (!(webview instanceof Element) || webview.dataset.liveReviewWired === "1") return;
      webview.dataset.liveReviewWired = "1";
      trackedWebviews.add(webview);
      rememberGuestUrl(webview);
      log(`wireWebview: attached, src="${String(webview.getAttribute?.("src") ?? "").slice(0, 60)}" url="${guestUrl(webview).slice(0, 60)}"`);

      webview.addEventListener("did-start-loading", () => {
        freshDocument(webview, "did-start-loading");
        armFallbackLadder(webview);
        markBridgeActivity();
      });
      webview.addEventListener("dom-ready", () => {
        rememberGuestUrl(webview);
        freshDocument(webview, "dom-ready");
        scheduleInject(webview, 40, "dom-ready");
        markBridgeActivity();
      });
      webview.addEventListener("did-navigate", (event) => {
        rememberGuestUrl(webview, event?.url);
        freshDocument(webview, "did-navigate");
        scheduleInject(webview, 120, "did-navigate");
        markBridgeActivity();
      });
      webview.addEventListener("did-navigate-in-page", (event) => {
        if (event?.isMainFrame !== false) rememberGuestUrl(webview, event?.url);
        markBridgeActivity();
        void (async () => {
          if (await mountState(webview) === "present") return;
          freshDocument(webview, "did-navigate-in-page");
          scheduleInject(webview, 120, "did-navigate-in-page");
        })();
      });
      webview.addEventListener("console-message", (event) => {
        if (event?.message === BRIDGE_WAKE_MARKER) {
          wakeBridgePump("console-wake", webview);
        }
      });
      webview.addEventListener("ipc-message", (event) => {
        if (event?.channel === BRIDGE_WAKE_MARKER) {
          wakeBridgePump("ipc-wake", webview);
        }
      });
      webview.addEventListener("focus", () => {
        markBridgeActivity();
      });
      armFallbackLadder(webview);
    }

    const COALESCED_SCAN_MS = 200;
    const REPORT_SCAN_DEBOUNCE_MS = 200;
    let hostMutationObserver = null;
    let coalescedScanTimer;

    function isWebviewNode(node) {
      if (!node || typeof node !== "object") return false;
      const tag = node.tagName || node.nodeName;
      return typeof tag === "string" && tag.toUpperCase() === "WEBVIEW";
    }

    function collectWebviewsInNode(node, out) {
      if (!node || typeof node !== "object") return;
      if (node.nodeType !== undefined && node.nodeType !== 1 && node.nodeType !== 11) return;
      if (isWebviewNode(node)) {
        out.push(node);
        return;
      }
      if ("firstElementChild" in node && node.firstElementChild === null) return;
      if (typeof node.getElementsByTagName === "function") {
        const list = node.getElementsByTagName("webview");
        for (let i = 0; i < list.length; i += 1) out.push(list[i]);
      } else if (typeof node.querySelectorAll === "function") {
        const list = node.querySelectorAll("webview");
        for (let i = 0; i < list.length; i += 1) out.push(list[i]);
      }
    }

    function trackAndWireWebview(webview) {
      const added = !trackedWebviews.has(webview);
      if (added) trackedWebviews.add(webview);
      wireWebview(webview);
      return added;
    }

    function pruneDisconnectedWebviews(removedNodes = null) {
      if (trackedWebviews.size === 0) return false;
      let removed = false;
      if (removedNodes && typeof removedNodes.length === "number") {
        for (let i = 0; i < removedNodes.length; i += 1) {
          const node = removedNodes[i];
          if (trackedWebviews.has(node)) {
            trackedWebviews.delete(node);
            priorityWebviews.delete(node);
            removed = true;
          }
        }
      }
      for (const webview of [...trackedWebviews]) {
        if (webview.isConnected === false) {
          trackedWebviews.delete(webview);
          priorityWebviews.delete(webview);
          removed = true;
        }
      }
      return removed;
    }

    function refreshTrackedWebviews() {
      const current = [...document.querySelectorAll("webview")];
      let added = false;
      for (const webview of current) {
        if (trackAndWireWebview(webview)) added = true;
      }
      for (const webview of [...trackedWebviews]) {
        if (webview.isConnected === false || !current.includes(webview)) {
          trackedWebviews.delete(webview);
          priorityWebviews.delete(webview);
        }
      }
      return added;
    }

    function scan() {
      const added = refreshTrackedWebviews();
      if (added) wakeBridgePump("webview-added");
      return added;
    }

    function scheduleReportScan() {
      if (startOnce.scanTimer !== undefined) return;
      startOnce.scanTimer = setTimeout(() => {
        startOnce.scanTimer = undefined;
        void reportScan().catch(() => {});
      }, REPORT_SCAN_DEBOUNCE_MS);
      startOnce.scanTimer?.unref?.();
    }

    function scheduleCoalescedScan() {
      if (coalescedScanTimer !== undefined) return;
      coalescedScanTimer = setTimeout(() => {
        coalescedScanTimer = undefined;
        const added = scan();
        if (added) scheduleReportScan();
      }, COALESCED_SCAN_MS);
      coalescedScanTimer?.unref?.();
    }

    function handleHostMutations(records) {
      if (!Array.isArray(records)) {
        scheduleCoalescedScan();
        return;
      }
      if (records.length === 0) return;
      const addedWebviews = [];
      let sawRemovals = false;
      for (let i = 0; i < records.length; i += 1) {
        const record = records[i];
        if (!record || typeof record !== "object") continue;
        const addedNodes = record.addedNodes;
        if (addedNodes && typeof addedNodes.length === "number" && addedNodes.length > 0) {
          for (let j = 0; j < addedNodes.length; j += 1) {
            collectWebviewsInNode(addedNodes[j], addedWebviews);
          }
        }
        const removedNodes = record.removedNodes;
        if (trackedWebviews.size > 0 && removedNodes && typeof removedNodes.length === "number" && removedNodes.length > 0) {
          sawRemovals = true;
          pruneDisconnectedWebviews(removedNodes);
        }
      }
      if (sawRemovals && trackedWebviews.size > 0) {
        pruneDisconnectedWebviews();
      }
      if (addedWebviews.length === 0) return;
      let anyNew = false;
      let anyUninjected = false;
      for (let i = 0; i < addedWebviews.length; i += 1) {
        const webview = addedWebviews[i];
        if (trackAndWireWebview(webview)) anyNew = true;
        if (!injected.has(webview)) anyUninjected = true;
      }
      if (anyNew) wakeBridgePump("webview-added");
      if (anyNew || anyUninjected) scheduleReportScan();
    }

    function stopHostMutationObserver() {
      if (hostMutationObserver !== null) {
        try { hostMutationObserver.disconnect?.(); } catch {}
        hostMutationObserver = null;
      }
      if (coalescedScanTimer !== undefined) {
        clearTimeout(coalescedScanTimer);
        coalescedScanTimer = undefined;
      }
      if (startOnce.scanTimer !== undefined) {
        clearTimeout(startOnce.scanTimer);
        startOnce.scanTimer = undefined;
      }
    }

    function createViewCapture() {
      return function ViewCaptureTail(props) {
        try {
          rememberViewedSession(props?.sessionId ?? props?.session?.id ?? "");
        } catch {}
        return null;
      };
    }

    const BAR_CSS = `
      .lr-dock, .lr-node {
        --lr-ink: var(--brand-vermilion, #e11d2e);
        --lr-ink-hover: #f02e3f;
        --lr-ink-soft: rgba(225, 29, 46, 0.13);
        --lr-ink-border: rgba(225, 29, 46, 0.44);
        --lr-bg: var(--dsw-alias-bg-layer-1, #14161b);
        --lr-recessed: var(--dsw-alias-bg-layer-2, #1b1e25);
        --lr-surface: var(--dsw-specific-tip, #1d2028);
        --lr-border: var(--dsw-alias-border-l1, rgba(255, 255, 255, 0.11));
        --lr-border-subtle: var(--dsw-alias-border-l2, rgba(255, 255, 255, 0.065));
        --lr-text: var(--dsw-alias-label-primary, #f3f2ee);
        --lr-text-dim: var(--dsw-alias-label-secondary, #b2b6c2);
        --lr-text-muted: var(--dsw-alias-label-tertiary, #808796);
        --lr-success: var(--dsw-alias-state-success-primary, #22c55e);
        --lr-danger: var(--dsw-state-error-primary, #f43f5e);
        --lr-display: "Bricolage Grotesque", "Plus Jakarta Sans", "DM Sans", var(--dsw-font-family, system-ui, sans-serif);
        --lr-sans: "DM Sans", "Segoe UI", var(--dsw-font-family, system-ui, -apple-system, sans-serif);
        --lr-mono: "JetBrains Mono", var(--ds-font-family-code, ui-monospace, "Cascadia Code", monospace);
        color: var(--lr-text);
        font-family: var(--lr-sans);
        -webkit-font-smoothing: antialiased;
      }
      .lr-dock, .lr-dock *, .lr-dock *::before, .lr-dock *::after,
      .lr-node, .lr-node *, .lr-node *::before, .lr-node *::after { box-sizing: border-box; }

      /* ── Composer Attachment Dock ─────────────────────────────── */
      .lr-dock {
        z-index: 4;
        width: calc(100% - var(--dsh-composer-side-clearance, 12px) * 2 - var(--dsh-composer-dock-inset, 8px) * 4);
        max-width: calc(var(--dsh-composer-card-max-width, 780px) - 4 * var(--dsh-composer-dock-inset, 8px));
        flex: none;
        margin: 0 auto;
        position: relative;
      }
      .lr-anchor { width: fit-content; max-width: 100%; position: relative; }

      .lr-capsule {
        position: relative;
        display: inline-flex;
        align-items: center;
        max-width: 100%;
        height: 40px;
        border-radius: 12px;
        border: 1px solid var(--lr-border);
        background: radial-gradient(180px 70px at 0% 0%, rgba(225, 29, 46, 0.11) 0%, transparent 72%), var(--lr-bg);
        color: var(--lr-text);
        overflow: hidden;
        box-shadow: 0 8px 22px -10px rgba(0, 0, 0, 0.28), 0 1px 2px rgba(0, 0, 0, 0.08);
        transition: border-color 150ms ease, box-shadow 150ms ease;
      }
      .lr-capsule:hover,
      .lr-capsule[data-open="true"] {
        border-color: var(--lr-ink-border);
      }

      .lr-summary {
        min-width: 0;
        height: 100%;
        display: inline-flex;
        align-items: center;
        gap: 9px;
        padding: 0 10px 0 8px;
        border: 0;
        background: transparent;
        color: inherit;
        font: inherit;
        cursor: pointer;
        transition: background 140ms ease;
      }
      .lr-summary:hover { background: color-mix(in srgb, var(--lr-recessed) 62%, transparent); }
      .lr-summary:focus-visible,
      .lr-send:focus-visible,
      .lr-clear:focus-visible,
      .lr-remove:focus-visible,
      .lr-report-md:focus-visible,
      .lr-report-json:focus-visible,
      .lr-preview:focus-visible,
      .lr-bulk-select-all:focus-visible,
      .lr-bulk-resolve:focus-visible,
      .lr-bulk-delete:focus-visible,
      .lr-row-main:focus-visible,
      .lr-notice-dismiss:focus-visible,
      .lr-node-pin:focus-visible,
      .lr-node-sections-label:focus-visible {
        outline: 2px solid var(--lr-ink);
        outline-offset: -2px;
      }

      .lr-lead {
        flex: none;
        width: 24px;
        height: 24px;
        border-radius: 7px;
        background: var(--lr-ink);
        color: #ffffff;
        display: grid;
        place-items: center;
        box-shadow: 0 3px 10px rgba(225, 29, 46, 0.3);
      }
      .lr-lead svg { display: block; }

      .lr-count {
        font-size: 13px;
        font-weight: 600;
        letter-spacing: -0.01em;
        line-height: 1.2;
        font-variant-numeric: tabular-nums;
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
      }
      .lr-chevron {
        flex: none;
        color: var(--lr-text-muted);
        display: inline-flex;
        align-items: center;
        transition: transform 160ms cubic-bezier(0.16, 1, 0.3, 1), color 140ms ease;
      }
      .lr-capsule[data-open="true"] .lr-chevron {
        transform: rotate(180deg);
        color: var(--lr-ink);
      }

      .lr-capsule-actions {
        display: inline-flex;
        align-items: center;
        height: 100%;
        gap: 6px;
        padding-left: 2px;
      }
      .lr-send {
        flex: none;
        height: 26px;
        padding: 0 11px;
        margin-right: 4px;
        border: 0;
        border-radius: 7px;
        background: var(--lr-ink);
        color: #ffffff;
        font-family: var(--lr-sans);
        font-size: 12px;
        font-weight: 600;
        line-height: 1;
        white-space: nowrap;
        cursor: pointer;
        box-shadow: 0 4px 12px rgba(225, 29, 46, 0.28);
        transition: background 140ms ease, transform 110ms ease;
      }
      .lr-send:hover { background: var(--lr-ink-hover); }
      .lr-send:active { transform: scale(0.97); }

      .lr-clear {
        flex: none;
        width: 34px;
        height: 100%;
        padding: 0;
        border: 0;
        border-left: 1px solid var(--lr-border-subtle);
        background: transparent;
        color: var(--lr-text-muted);
        font-family: var(--lr-sans);
        font-size: 12px;
        display: grid;
        place-items: center;
        cursor: pointer;
        transition: background 140ms ease, color 140ms ease;
      }
      .lr-clear:hover {
        background: color-mix(in srgb, var(--lr-recessed) 75%, transparent);
        color: var(--lr-text);
      }

      /* Hover Preview Tooltip */
      .lr-tip {
        position: absolute;
        bottom: calc(100% + 10px);
        left: 0;
        z-index: 25;
        width: max-content;
        min-width: 240px;
        max-width: min(336px, calc(100vw - 32px));
        padding: 11px 13px;
        border-radius: 12px;
        border: 1px solid var(--lr-border);
        background: var(--lr-bg);
        color: var(--lr-text);
        box-shadow: 0 18px 42px -12px rgba(0, 0, 0, 0.45), 0 2px 8px rgba(0, 0, 0, 0.16);
        pointer-events: none;
        animation: lr-card-enter 160ms cubic-bezier(0.16, 1, 0.3, 1) both;
      }
      .lr-tip-item + .lr-tip-item {
        margin-top: 9px;
        padding-top: 9px;
        border-top: 1px solid var(--lr-border-subtle);
      }
      .lr-tip-title {
        font-size: 13px;
        font-weight: 600;
        line-height: 1.35;
        color: var(--lr-text);
        margin: 0 0 3px;
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
      }
      .lr-tip-target {
        font-size: 11.5px;
        color: var(--lr-text-dim);
        margin: 0 0 2px;
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
      }
      .lr-tip-target code {
        font-family: var(--lr-mono);
        font-size: 11px;
        color: var(--lr-ink);
      }
      .lr-tip-page {
        font-size: 11.5px;
        color: var(--lr-text-muted);
        margin: 0;
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
      }

      /* Expanded Popover */
      .lr-details {
        z-index: 20;
        position: absolute;
        bottom: calc(100% + 10px);
        left: 0;
        width: min(468px, calc(100vw - 32px));
        max-height: min(460px, 60vh);
        display: flex;
        flex-direction: column;
        border-radius: 14px;
        border: 1px solid var(--lr-border);
        background: var(--dsw-specific-tip, #f7f8fa);
        color: var(--lr-text);
        overflow: hidden;
        box-shadow: 0 24px 56px -14px rgba(0, 0, 0, 0.48), 0 4px 14px rgba(0, 0, 0, 0.18);
        animation: lr-card-enter 180ms cubic-bezier(0.16, 1, 0.3, 1) both;
      }
      .lr-details-head {
        flex: none;
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 10px;
        flex-wrap: wrap;
        padding: 10px 12px;
        border-bottom: 1px solid var(--lr-border-subtle);
        background: radial-gradient(220px 84px at 0% 0%, rgba(225, 29, 46, 0.11) 0%, transparent 74%), var(--lr-recessed);
      }
      .lr-details-brand {
        min-width: 0;
        flex: 1 1 130px;
        display: flex;
        flex-direction: column;
        gap: 1px;
      }
      .lr-details-name {
        font-family: var(--lr-display);
        font-size: 13px;
        font-weight: 700;
        letter-spacing: -0.018em;
        line-height: 1.2;
        color: var(--lr-text);
      }
      .lr-details-name span { color: var(--lr-ink); }
      .lr-details-page {
        font-size: 11.5px;
        line-height: 1.3;
        color: var(--lr-text-muted);
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
      }

      .lr-report {
        display: inline-flex;
        align-items: center;
        gap: 5px;
        flex-wrap: wrap;
      }
      .lr-report-md,
      .lr-report-json,
      .lr-preview,
      .lr-bulk-select-all,
      .lr-bulk-resolve,
      .lr-bulk-delete {
        height: 26px;
        padding: 0 9px;
        border-radius: 7px;
        border: 1px solid var(--lr-border);
        background: var(--lr-bg);
        color: var(--lr-text-dim);
        font-family: var(--lr-sans);
        font-size: 11.5px;
        font-weight: 600;
        line-height: 1;
        white-space: nowrap;
        cursor: pointer;
        transition: border-color 140ms ease, background 140ms ease, color 140ms ease;
      }
      .lr-report-md:hover,
      .lr-report-json:hover,
      .lr-preview:hover,
      .lr-bulk-select-all:hover {
        border-color: var(--lr-ink-border);
        background: var(--lr-ink-soft);
        color: var(--lr-text);
      }
      .lr-preview[data-active="true"] {
        border-color: var(--lr-ink-border);
        background: var(--lr-ink-soft);
        color: var(--lr-ink);
      }
      .lr-bulk-resolve:not(:disabled):hover {
        border-color: rgba(34, 197, 94, 0.45);
        background: rgba(34, 197, 94, 0.12);
        color: var(--lr-success);
      }
      .lr-bulk-delete:not(:disabled):hover {
        border-color: var(--lr-ink-border);
        background: var(--lr-ink-soft);
        color: var(--lr-ink);
      }
      .lr-bulk-select-all:disabled,
      .lr-bulk-resolve:disabled,
      .lr-bulk-delete:disabled {
        opacity: 0.42;
        cursor: default;
      }

      .lr-bulk {
        flex: none;
        display: flex;
        align-items: center;
        flex-wrap: wrap;
        gap: 6px 8px;
        padding: 8px 12px;
        border-bottom: 1px solid var(--lr-border-subtle);
        background: color-mix(in srgb, var(--lr-recessed) 48%, transparent);
        font-size: 11.5px;
      }
      .lr-bulk-meta {
        display: inline-flex;
        align-items: center;
        gap: 6px;
        margin-right: auto;
        color: var(--lr-text-muted);
        font-variant-numeric: tabular-nums;
      }
      .lr-bulk-count { font-weight: 500; color: var(--lr-text-dim); }
      .lr-bulk-resolved { color: var(--lr-success); font-weight: 500; }
      .lr-bulk-sep { color: var(--lr-text-muted); user-select: none; }
      .lr-bulk-actions { display: inline-flex; align-items: center; gap: 5px; }

      .lr-details-scroll {
        flex: 1 1 auto;
        min-height: 0;
        overflow-y: auto;
        overscroll-behavior: contain;
        padding: 8px;
        scrollbar-width: thin;
        scrollbar-color: var(--lr-border) transparent;
      }

      .lr-list { margin: 0; padding: 0; list-style: none; display: flex; flex-direction: column; gap: 2px; }
      .lr-row {
        display: flex;
        align-items: flex-start;
        position: relative;
        min-width: 0;
        border-radius: 10px;
        border: 1px solid transparent;
        transition: background 140ms ease, border-color 140ms ease;
      }
      .lr-row:hover {
        background: color-mix(in srgb, var(--lr-recessed) 72%, transparent);
        border-color: var(--lr-border-subtle);
      }
      .lr-row-resolved { opacity: 0.58; }

      .lr-select {
        appearance: none;
        -webkit-appearance: none;
        flex: none;
        position: relative;
        width: 16px;
        height: 16px;
        margin: 11px 0 0 10px;
        border-radius: 5px;
        border: 1.5px solid var(--lr-border);
        background: var(--lr-bg);
        cursor: pointer;
        transition: border-color 140ms ease, background 140ms ease, box-shadow 140ms ease;
      }
      .lr-select:hover:not(:disabled) {
        border-color: var(--lr-ink);
      }
      .lr-select:checked {
        border-color: var(--lr-ink);
        background: var(--lr-ink);
        box-shadow: 0 2px 8px rgba(225, 29, 46, 0.28);
      }
      .lr-select:checked::after {
        content: "";
        position: absolute;
        left: 4px;
        top: 1px;
        width: 4.5px;
        height: 8.5px;
        border: solid #ffffff;
        border-width: 0 2px 2px 0;
        transform: rotate(42deg);
      }
      .lr-select:disabled {
        opacity: 0.4;
        cursor: default;
      }

      .lr-row-main {
        flex: 1 1 auto;
        min-width: 0;
        display: flex;
        flex-direction: column;
        gap: 5px;
        padding: 9px 36px 9px 9px;
        border: 0;
        border-radius: 10px;
        background: transparent;
        color: inherit;
        text-align: left;
        font: inherit;
        cursor: pointer;
      }
      .lr-target-line {
        display: flex;
        align-items: center;
        gap: 6px;
        min-width: 0;
      }
      .lr-index {
        flex: none;
        width: 19px;
        height: 19px;
        border-radius: 6px;
        background: var(--lr-ink);
        color: #ffffff;
        font-family: var(--lr-mono);
        font-size: 10.5px;
        font-weight: 700;
        font-variant-numeric: tabular-nums;
        display: grid;
        place-items: center;
      }
      .lr-badge {
        flex: none;
        max-width: 96px;
        padding: 1px 6px;
        border-radius: 5px;
        border: 1px solid var(--lr-border-subtle);
        background: var(--lr-recessed);
        color: var(--lr-text-dim);
        font: 600 11px/16px var(--lr-mono);
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
      }
      .lr-target {
        min-width: 0;
        font-family: var(--lr-mono);
        font-size: 11px;
        line-height: 16px;
        color: var(--lr-text-muted);
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
      }
      .lr-comment {
        color: var(--lr-text);
        white-space: pre-wrap;
        word-break: break-word;
        font-size: 13px;
        font-weight: 500;
        line-height: 1.45;
        overflow: hidden;
        display: -webkit-box;
        -webkit-line-clamp: 4;
        -webkit-box-orient: vertical;
      }
      .lr-resolved {
        flex: none;
        align-self: center;
        margin-right: 34px;
        color: var(--lr-success);
        font-size: 11px;
        font-weight: 600;
        white-space: nowrap;
      }
      .lr-remove {
        opacity: 0.42;
        position: absolute;
        top: 8px;
        right: 7px;
        width: 26px;
        height: 26px;
        padding: 0;
        border: 1px solid transparent;
        border-radius: 7px;
        background: transparent;
        color: var(--lr-text-muted);
        font-size: 11.5px;
        display: grid;
        place-items: center;
        cursor: pointer;
        transition: opacity 130ms ease, background 130ms ease, color 130ms ease, border-color 130ms ease;
      }
      .lr-row:hover .lr-remove,
      .lr-remove:focus-visible { opacity: 1; }
      .lr-remove:hover {
        background: var(--lr-ink-soft);
        border-color: var(--lr-ink-border);
        color: var(--lr-ink);
      }

      /* Inline Notice & Error Strips */
      .lr-report-error {
        margin: 0 0 8px;
        padding: 8px 11px;
        border-radius: 9px;
        border: 1px solid var(--lr-ink-border);
        background: var(--lr-ink-soft);
        color: var(--lr-danger);
        font-size: 12px;
        font-weight: 500;
      }
      .lr-notice {
        margin: 0 0 8px;
        padding: 8px 11px;
        border-radius: 9px;
        border: 1px solid transparent;
        font-size: 12px;
        font-weight: 500;
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
        min-width: 0;
      }
      .lr-notice-ok {
        color: var(--lr-success);
        background: rgba(34, 197, 94, 0.1);
        border-color: rgba(34, 197, 94, 0.28);
      }
      .lr-notice-error {
        color: var(--lr-danger);
        background: var(--lr-ink-soft);
        border-color: var(--lr-ink-border);
      }
      .lr-notice-dismiss {
        flex: none;
        width: 22px;
        height: 22px;
        padding: 0;
        border: 0;
        border-radius: 6px;
        background: transparent;
        color: inherit;
        opacity: 0.72;
        font-size: 11px;
        display: grid;
        place-items: center;
        cursor: pointer;
      }
      .lr-notice-dismiss:hover { opacity: 1; background: color-mix(in srgb, currentColor 14%, transparent); }

      /* Context Preview Panel inside Composer Popover */
      .lr-preview-panel {
        margin: 0 0 8px;
        padding: 11px 12px;
        border-radius: 10px;
        border: 1px solid var(--lr-border);
        background: var(--lr-recessed);
      }
      .lr-preview-weight,
      .lr-preview-budget {
        font-family: var(--lr-mono);
        font-size: 11.5px;
        line-height: 1.45;
        font-variant-numeric: tabular-nums;
        color: var(--lr-text-dim);
      }
      .lr-preview-weight { margin: 0 0 3px; }
      .lr-preview-budget { margin: 0 0 8px; color: var(--lr-text-muted); }
      .lr-preview-dropped {
        margin-top: 8px;
        padding: 8px 10px;
        border-radius: 8px;
        border: 1px solid var(--lr-ink-border);
        background: var(--lr-ink-soft);
        font-family: var(--lr-sans);
        font-size: 12px;
      }
      .lr-preview-dropped-title { margin-bottom: 5px; font-weight: 600; color: var(--lr-danger); }
      .lr-preview-dropped-row { display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 2px 0; }
      .lr-preview-dropped-label { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--lr-text); }
      .lr-preview-dropped-remove {
        flex: none;
        padding: 2px 6px;
        border: 0;
        border-radius: 5px;
        background: transparent;
        color: var(--lr-danger);
        cursor: pointer;
      }
      .lr-preview-dropped-remove:hover { background: rgba(225, 29, 46, 0.22); }
      .lr-preview-pin {
        padding: 8px 0;
        border-top: 1px solid var(--lr-border-subtle);
      }
      .lr-preview-comment {
        font-size: 12.5px;
        font-weight: 600;
        line-height: 1.45;
        white-space: pre-wrap;
        word-break: break-word;
        color: var(--lr-text);
      }
      .lr-preview-context,
      .lr-preview-section {
        margin-top: 8px;
        padding-top: 7px;
        border-top: 1px solid var(--lr-border-subtle);
        font-size: 12px;
      }
      .lr-preview-context summary,
      .lr-preview-section summary {
        cursor: pointer;
        font-weight: 600;
        color: var(--lr-text-dim);
        user-select: none;
      }
      .lr-preview-context summary:hover,
      .lr-preview-section summary:hover { color: var(--lr-text); }
      .lr-preview-pre {
        margin: 7px 0 0;
        padding: 9px 10px;
        max-height: 220px;
        overflow: auto;
        border-radius: 8px;
        border: 1px solid var(--lr-border-subtle);
        background: var(--lr-bg);
        font: 11px/1.55 var(--lr-mono);
        white-space: pre-wrap;
        word-break: break-word;
        color: var(--lr-text-dim);
      }

      /* ── Sent Chat Message Attachment Card ────────────────────── */
      .lr-node {
        width: min(500px, 100%);
        margin: 4px 0 8px auto;
        border-radius: 14px;
        border: 1px solid var(--lr-border);
        background: var(--lr-bg);
        overflow: hidden;
        min-width: 0;
        box-shadow: 0 12px 30px -14px rgba(0, 0, 0, 0.32), 0 1px 2px rgba(0, 0, 0, 0.08);
      }
      .lr-node-head {
        position: relative;
        display: flex;
        align-items: center;
        gap: 10px;
        padding: 11px 14px;
        border-bottom: 1px solid var(--lr-border-subtle);
        background: radial-gradient(240px 96px at 0% 0%, rgba(225, 29, 46, 0.12) 0%, transparent 74%), var(--lr-recessed);
        overflow: hidden;
      }
      .lr-node-head::after {
        content: "";
        position: absolute;
        inset: 0 0 0 auto;
        width: 110px;
        background-image: radial-gradient(circle, var(--lr-border) 1px, transparent 1px);
        background-size: 10px 10px;
        opacity: 0.65;
        mask-image: linear-gradient(90deg, transparent, #000 72%);
        -webkit-mask-image: linear-gradient(90deg, transparent, #000 72%);
        pointer-events: none;
      }
      .lr-node-head .lr-lead {
        position: relative;
        z-index: 1;
        width: 28px;
        height: 28px;
        border-radius: 8px;
      }
      .lr-node-title {
        position: relative;
        z-index: 1;
        flex: 1 1 auto;
        min-width: 0;
        font-family: var(--lr-display);
        font-size: 13.5px;
        font-weight: 700;
        letter-spacing: -0.015em;
        line-height: 1.25;
        color: var(--lr-text);
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
      }
      .lr-node-count {
        position: relative;
        z-index: 1;
        flex: none;
        white-space: nowrap;
        font-family: var(--lr-mono);
        font-size: 11.5px;
        font-weight: 600;
        font-variant-numeric: tabular-nums;
        color: var(--lr-ink);
      }

      .lr-node-viewport {
        padding: 10px 14px 4px;
      }
      .lr-node-pins {
        padding: 6px;
        display: flex;
        flex-direction: column;
        gap: 2px;
      }
      .lr-node-pin {
        display: flex;
        align-items: flex-start;
        gap: 10px;
        padding: 9px 10px;
        border-radius: 10px;
        border: 1px solid transparent;
        cursor: pointer;
        transition: background 140ms ease, border-color 140ms ease;
      }
      .lr-node-pin:hover {
        background: color-mix(in srgb, var(--lr-recessed) 72%, transparent);
        border-color: var(--lr-border-subtle);
      }
      .lr-node-idx {
        flex: none;
        width: 21px;
        height: 21px;
        margin-top: 1px;
        border-radius: 6px;
        background: var(--lr-ink);
        color: #ffffff;
        font-family: var(--lr-mono);
        font-size: 11px;
        font-weight: 700;
        font-variant-numeric: tabular-nums;
        display: grid;
        place-items: center;
        box-shadow: 0 2px 8px rgba(225, 29, 46, 0.24);
      }
      .lr-node-main {
        flex: 1 1 auto;
        min-width: 0;
      }
      .lr-node-pin-top {
        display: flex;
        align-items: flex-start;
        justify-content: space-between;
        gap: 8px;
      }
      .lr-node-comment {
        font-size: 13.5px;
        font-weight: 600;
        line-height: 1.45;
        white-space: pre-wrap;
        word-break: break-word;
        color: var(--lr-text);
      }
      .lr-node-locate {
        flex: none;
        font-size: 11.5px;
        line-height: 1.5;
        color: var(--lr-text-muted);
        opacity: 0;
        transform: translateX(-2px);
        transition: opacity 140ms ease, transform 140ms ease, color 140ms ease;
      }
      .lr-node-pin:hover .lr-node-locate,
      .lr-node-pin:focus-visible .lr-node-locate {
        opacity: 1;
        transform: translateX(0);
        color: var(--lr-ink);
      }
      .lr-node-target {
        margin-top: 3px;
        font: 11.5px/1.45 var(--lr-mono);
        color: var(--lr-text-muted);
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
      }
      .lr-node-crop { min-width: 0; }
      .lr-node-img {
        display: block;
        width: 100%;
        max-width: 100%;
        max-height: 224px;
        object-fit: contain;
        margin-top: 8px;
        border-radius: 9px;
        border: 1px solid var(--lr-border);
        background: var(--lr-recessed);
      }
      .lr-node-viewport .lr-node-img {
        margin-top: 0;
      }
      .lr-node-missing {
        display: inline-block;
        margin-top: 7px;
        font-family: var(--lr-mono);
        font-size: 11px;
        color: var(--lr-text-muted);
      }

      .lr-node-sections {
        padding: 9px 14px 11px;
        border-top: 1px solid var(--lr-border-subtle);
        background: color-mix(in srgb, var(--lr-recessed) 52%, transparent);
        font-size: 12px;
      }
      .lr-node-sections-label {
        cursor: pointer;
        font-weight: 600;
        color: var(--lr-text-dim);
        list-style: none;
        display: flex;
        align-items: center;
        gap: 7px;
        user-select: none;
        transition: color 140ms ease;
      }
      .lr-node-sections-label::-webkit-details-marker { display: none; }
      .lr-node-sections-label::before {
        content: "▸";
        font-size: 10px;
        color: var(--lr-ink);
        transition: transform 150ms cubic-bezier(0.16, 1, 0.3, 1);
      }
      .lr-node-sections[open] > .lr-node-sections-label::before {
        transform: rotate(90deg);
      }
      .lr-node-sections-label:hover { color: var(--lr-text); }
      .lr-node-section {
        margin-top: 8px;
        padding: 9px 11px;
        border-radius: 8px;
        border: 1px solid var(--lr-border-subtle);
        background: var(--lr-bg);
        font-family: var(--lr-mono);
        font-size: 11.5px;
        line-height: 1.5;
        white-space: pre-wrap;
        word-break: break-word;
        color: var(--lr-text-dim);
      }

      @keyframes lr-card-enter {
        from { opacity: 0; transform: translateY(6px) scale(0.99); }
        to { opacity: 1; transform: translateY(0) scale(1); }
      }
      @media (max-width: 520px) {
        .lr-details { width: min(440px, calc(100vw - 20px)); }
        .lr-node-head { padding: 10px 12px; }
        .lr-node-sections { padding: 8px 12px 10px; }
      }
      @media (prefers-reduced-motion: reduce) {
        .lr-tip, .lr-details { animation: none; }
        .lr-capsule, .lr-summary, .lr-chevron, .lr-send, .lr-clear,
        .lr-row, .lr-remove, .lr-node-pin, .lr-node-locate, .lr-node-sections-label::before {
          transition: none;
        }
      }
    `;

    function injectBarStyles() {
      if (document.querySelector("style[data-plugin-css='dsh-redline/bar']")) return;
      const tag = document.createElement("style");
      tag.dataset.plugin = "dsh-redline";
      tag.dataset.pluginCss = "dsh-redline/bar";
      tag.textContent = BAR_CSS;
      document.head.appendChild(tag);
    }

    const SEND_PROMPT_KEY = "sendPrompt";

    function composerTextarea() {
      const visible = [...document.querySelectorAll("textarea")].filter((t) => t.offsetParent !== null);
      return visible.length > 0 ? visible[visible.length - 1] : null;
    }

    function setComposerValue(textarea, text) {
      const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set;
      if (setter) setter.call(textarea, text);
      else textarea.value = text;
      textarea.dispatchEvent(new Event("input", { bubbles: true }));
    }

    function sessionTarget(sessionId) {
      const sessions = clientCtx?.get?.("sessions");
      if (!sessions || typeof sessions.scope !== "function" || sessionId === "") return null;
      let scope = null;
      try { scope = sessions.scope(sessionId); } catch { return null; }
      if (scope === undefined || scope === null) return null;
      let conversation = null;
      try { conversation = scope.get("conversation"); } catch { conversation = null; }
      return { conversation: conversation ?? null };
    }

    function readDraftText(shell) {
      if (!shell) return null;
      try {
        const snap = shell.snapshot;
        if (snap && typeof snap.draft === "string") return snap.draft;
      } catch {}
      try {
        const doc = shell.draftSnapshot;
        if (doc && typeof doc.text === "string") return doc.text;
      } catch {}
      try {
        const proj = shell.projection;
        if (proj && typeof proj.clipboardText === "string") return proj.clipboardText;
      } catch {}
      return null;
    }

    async function deliverPending(shownSessionId) {
      const askedSession = normalizeSessionId(shownSessionId) || lastViewedSession;
      if (activeBridgeDrains.size > 0) {
        await raceTimeout(Promise.allSettled([...activeBridgeDrains]), 1200, null);
      }
      try {
        const response = await fetch(`${API_BASE}/.lr/deliver`, {
          method: "POST",
          headers: authHeaders({ "content-type": "application/json" }),
          body: JSON.stringify({ sessionId: askedSession })
        });
        const data = await response.json();
        if (!data.ok || !data.hasPending) return false;
        const targetId = data.sessionId || askedSession;

        const conversationSvc = clientCtx?.get?.("conversation");
        const input = typeof conversationSvc?.input === "object" && conversationSvc.input !== null ? conversationSvc.input : undefined;
        const shell = typeof input?.shell === "function" ? input.shell(targetId) : undefined;
        let draft = readDraftText(shell);
        const schedulePendingRefresh = () => {
          setTimeout(notifyPendingChanged, 120);
          setTimeout(notifyPendingChanged, 450);
        };
        if (draft !== null && draft.trim() !== "" && shell?.actions && typeof shell.actions.submit === "function") {
          shell.actions.submit();
          schedulePendingRefresh();
          return true;
        }

        if (draft === null || draft.trim() === "") {
          const textarea = composerTextarea();
          if (textarea !== null) {
            setComposerValue(textarea, t(SEND_PROMPT_KEY));
            await new Promise((resolve) => setTimeout(resolve, 150));
            draft = readDraftText(shell);
            if (draft === null || draft.trim() === "") draft = textarea.value;
          }
        }

        if (typeof draft === "string" && draft.trim() !== "" && shell?.actions && typeof shell.actions.submit === "function") {
          shell.actions.submit();
          schedulePendingRefresh();
          return true;
        }

        const target = sessionTarget(targetId);
        if (target !== null && target.conversation && typeof target.conversation.send === "function") {
          report({ kind: "diag", detail: "deliver: fallback conversation.send (composer textarea ausente)" });
          await target.conversation.send(t(SEND_PROMPT_KEY));
          schedulePendingRefresh();
          return true;
        }
        report({ kind: "diag", detail: "deliver: sem shell e sem conversation.send" });
        return false;
      } catch (error) {
        log("deliverPending falhou:", String(error).slice(0, 140));
        return false;
      }
    }

    const NODE_KIND = "dsh-redline-annotations";

    function cardPins(value) {
      if (!Array.isArray(value)) return [];
      return value
        .filter((pin) => pin !== null && typeof pin === "object")
        .map((pin) => ({
          tag: typeof pin.tag === "string" ? pin.tag.slice(0, 64) : "",
          selector: typeof pin.selector === "string" ? pin.selector.slice(0, 2000) : "",
          comment: typeof pin.comment === "string" ? pin.comment.slice(0, 4000) : "",
          screenshotPath: typeof pin.screenshotPath === "string" ? (pin.screenshotPath.split(/[\\/]/).pop() ?? "").replace(/[^A-Za-z0-9._-]/g, "") : "",
          afterShotPath: typeof pin.afterShotPath === "string" ? (pin.afterShotPath.split(/[\\/]/).pop() ?? "").replace(/[^A-Za-z0-9._-]/g, "") : "",
          pastedShotPath: typeof pin.pastedShotPath === "string" ? (pin.pastedShotPath.split(/[\\/]/).pop() ?? "").replace(/[^A-Za-z0-9._-]/g, "") : ""
        }));
    }

    function cardSections(value) {
      if (!Array.isArray(value)) return [];
      return value
        .filter((section) => section !== null && typeof section === "object")
        .map((section) => ({
          name: typeof section.name === "string" ? section.name.slice(0, 200) : "",
          text: typeof section.text === "string" ? section.text : ""
        }))
        .filter((section) => section.text !== "");
    }

    function cardPreviewPins(value) {
      if (!Array.isArray(value)) return [];
      return value
        .filter((pin) => pin !== null && typeof pin === "object")
        .map((pin) => ({
          id: typeof pin.id === "string" ? pin.id : "",
          comment: typeof pin.comment === "string" ? pin.comment.slice(0, 4000) : "",
          screenshot: typeof pin.screenshot === "string" ? (pin.screenshot.split(/[\\/]/).pop() ?? "").replace(/[^A-Za-z0-9._-]/g, "") : ""
        }));
    }

    let lastUserMessageSeq = null;
    function redlineNodeDefinition() {
      return {
        kind: NODE_KIND,
        target: "chat",
        match(event) {
          if (event?.type !== "user/message") return null;
          if (event?.surfaceOp !== "append") return null;
          if (event.data?.source?.kind === "user" && typeof event.seq === "number") lastUserMessageSeq = event.seq;
          if (event.data?.source?.kind !== ID) return null;
          return { id: String(event.data.id), role: "start", exclusive: true };
        },
        start(_context, match) {
          const source = match.event?.data?.source;
          return {
            pins: cardPins(source?.pins),
            pageTitle: typeof source?.pageTitle === "string" ? source.pageTitle : "",
            screenshotPath: typeof source?.screenshotPath === "string" ? (source.screenshotPath.split(/[\\/]/).pop() ?? "").replace(/[^A-Za-z0-9._-]/g, "") : "",
            sections: cardSections(source?.sections),
            userSeq: lastUserMessageSeq
          };
        },
        update(context) {
          return context.state;
        },
        buildViewNode(context) {
          const seq = context.start?.event.seq ?? context.matches[0]?.event.seq ?? 0;
          const userSeq = typeof context.state?.userSeq === "number" ? context.state.userSeq : null;
          const loc = context.start?.location ?? context.matches[0]?.location ?? { kind: "unresolved" };
          return {
            key: context.key,
            kind: NODE_KIND,
            id: context.id,
            target: "chat",
            anchorSeq: userSeq !== null ? userSeq - 0.5 : seq - 1.5,
            location: loc,
            visibility: "visible",
            data: context.state,
            groupTree: "exchange"
          };
        }
      };
    }

    function RedlineAnnotationsCard({ node }) {
      React.useSyncExternalStore(subscribePrefs, prefsSnapshot);
      const data = node?.data ?? {};
      const pins = cardPins(data.pins);
      const pageTitle = typeof data.pageTitle === "string" ? data.pageTitle : "";
      const sections = cardSections(data.sections);
      const viewportName = typeof data.screenshotPath === "string" ? (data.screenshotPath.split(/[\\/]/).pop() ?? "").replace(/[^A-Za-z0-9._-]/g, "") : "";
      const cropNames = [...new Set([...(viewportName !== "" ? [viewportName] : []), ...pins.flatMap((pin) => [pin.screenshotPath, pin.afterShotPath, pin.pastedShotPath]).filter((name) => name !== "")])];
      const [images, setImages] = React.useState({});
      React.useEffect(() => {
        if (cropNames.length === 0) return;
        let alive = true;
        const created = [];
        resolveApiBase().then((base) => {
          if (!alive || base === null) return false;
          authHeaders();
          return true;
        }).then((identified) => {
          if (!alive || !identified) {
            if (alive) setImages((prev) => {
              const next = { ...prev };
              for (const name of cropNames) if (next[name] === undefined) next[name] = "";
              return next;
            });
            return;
          }
          for (const name of cropNames) {
            fetch(`${API_BASE}/.lr/attachments/${name}`, { headers: authHeaders() })
              .then((response) => (response.ok ? response.blob() : Promise.reject(new Error(`http ${response.status}`))))
              .then((blob) => {
                if (!alive) return;
                const url = URL.createObjectURL(blob);
                created.push(url);
                setImages((prev) => ({ ...prev, [name]: url }));
              })
              .catch(() => { if (alive) setImages((prev) => ({ ...prev, [name]: "" })); });
          }
        }).catch(() => {
          if (alive) setImages((prev) => {
            const next = { ...prev };
            for (const name of cropNames) if (next[name] === undefined) next[name] = "";
            return next;
          });
        });
        return () => {
          alive = false;
          for (const url of created) URL.revokeObjectURL(url);
        };
      }, [cropNames.join("|")]);
      return h(
        "div",
        { className: "lr-node" },
        h(
          "div",
          { className: "lr-node-head" },
          h("span", { className: "lr-lead", dangerouslySetInnerHTML: { __html: chatIcon } }),
          h("span", { className: "lr-node-title" }, t("chatCardTitle")),
          h("span", { className: "lr-node-count" }, t("chatCardCount").replace("{n}", String(pins.length)))
        ),
        viewportName !== "" && h(
          "div",
          { className: "lr-node-viewport" },
          h(
            "div",
            { className: "lr-node-crop" },
            typeof images[viewportName] === "string" && images[viewportName] !== ""
              ? h("img", { className: "lr-node-img", alt: t("cropAlt"), src: images[viewportName] })
              : images[viewportName] === "" ? h("span", { className: "lr-node-missing" }, t("attachmentUnavailable")) : null
          )
        ),
        pins.length > 0 && h(
          "div",
          { className: "lr-node-pins" },
          pins.map((pin, index) =>
            h(
              "div",
              {
                className: "lr-node-pin",
                key: `${index}-${pin.selector}`,
                role: "button",
                tabIndex: 0,
                title: t("locateInPage"),
                onClick: () => sendLocate(pin.selector),
                onKeyDown: (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); sendLocate(pin.selector); } }
              },
              h("span", { className: "lr-node-idx" }, String(index + 1)),
              h(
                "div",
                { className: "lr-node-main" },
                h(
                  "div",
                  { className: "lr-node-pin-top" },
                  h("div", { className: "lr-node-comment" }, pin.comment || t("noComment")),
                  h("span", { className: "lr-node-locate", "aria-hidden": "true" }, "↗")
                ),
                h("div", { className: "lr-node-target" }, `<${pin.tag}> ${pin.selector}${pageTitle !== "" ? ` — ${pageTitle}` : ""}`),
                pin.screenshotPath !== "" && pin.screenshotPath !== viewportName && h(
                  "div",
                  { className: "lr-node-crop" },
                  typeof images[pin.screenshotPath] === "string" && images[pin.screenshotPath] !== ""
                    ? h("img", { className: "lr-node-img", alt: t("cropAlt"), src: images[pin.screenshotPath] })
                    : images[pin.screenshotPath] === "" ? h("span", { className: "lr-node-missing" }, t("attachmentUnavailable")) : null
                ),
                pin.afterShotPath !== "" && pin.afterShotPath !== pin.screenshotPath && pin.afterShotPath !== viewportName && h(
                  "div",
                  { className: "lr-node-crop" },
                  typeof images[pin.afterShotPath] === "string" && images[pin.afterShotPath] !== ""
                    ? h("img", { className: "lr-node-img", alt: t("cropAlt"), src: images[pin.afterShotPath] })
                    : images[pin.afterShotPath] === "" ? h("span", { className: "lr-node-missing" }, t("attachmentUnavailable")) : null
                ),
                pin.pastedShotPath !== "" && pin.pastedShotPath !== pin.screenshotPath && pin.pastedShotPath !== pin.afterShotPath && pin.pastedShotPath !== viewportName && h(
                  "div",
                  { className: "lr-node-crop" },
                  typeof images[pin.pastedShotPath] === "string" && images[pin.pastedShotPath] !== ""
                    ? h("img", { className: "lr-node-img", alt: t("cropAlt"), src: images[pin.pastedShotPath] })
                    : images[pin.pastedShotPath] === "" ? h("span", { className: "lr-node-missing" }, t("attachmentUnavailable")) : null
                )
              )
            )
          )
        ),
        sections.length > 0 && h(
          "details",
          { className: "lr-node-sections" },
          h("summary", { className: "lr-node-sections-label" }, sections.map((section) => section.name).filter((name) => name !== "").join(" · ")),
          sections.map((section, index) => h("div", { className: "lr-node-section", key: `${index}-${section.name}` }, section.text))
        )
      );
    }

    function startStatusArming() {
      if (startStatusArming.timer !== undefined) return;
      let lastCmdId = "";
      startStatusArming.timer = setInterval(async () => {
        try {
          const r = await fetch(`${API_BASE}/.lr/status?fields=cmd`, { cache: "no-store", headers: authHeaders() });
          if (!r.ok) return;
          const j = await r.json();

          if (j.cmd && typeof j.cmd.id === "string" && j.cmd.id !== lastCmdId) {
            lastCmdId = j.cmd.id;
            try {
              if (j.cmd.op === "slots-snapshot") {
                const snap = clientCtx?.slots?.snapshot?.("conversation.chat.node");
                report({ kind: "diag", detail: `card: snapshot completo: ${JSON.stringify(snap)?.slice(0, 2200) ?? "vazio/undefined"}` });
              }
              if (j.cmd.op === "dom-probe") {
                const slotNames = [...new Set([...document.querySelectorAll("[data-slot]")].map((el) => el.getAttribute("data-slot")))];
                const firstUser = document.querySelector('[data-chat-flow-kind="user"]');
                const nodeAnchor = firstUser?.querySelector('[data-slot="conversation.chat.node"]');
                const inside = nodeAnchor ? nodeAnchor.outerHTML.replace(/\s+/g, " ").slice(0, 700) : "(sem anchor chat.node dentro da bolha user)";
                report({ kind: "diag", detail: `card: DOM probe v2 — slotsRenderizados=${JSON.stringify(slotNames)} | chatNodeAnchorNaBolha=${nodeAnchor ? "sim" : "não"} | ${inside}` });
              }
            } catch (error) {
              report({ kind: "diag", detail: `card: cmd ${j.cmd.op} falhou: ${String(error).slice(0, 120)}` });
            }
            fetch(`${API_BASE}/.lr/client-ping`, { method: "POST", headers: authHeaders({ "content-type": "application/json" }), body: JSON.stringify({ kind: "cmd-done", id: j.cmd.id }) }).catch(() => {});
          }
        } catch {}
      }, 1500);
    }

    function PendingCommentsCard({ sessionId: shownSessionId }) {
      React.useSyncExternalStore(subscribePrefs, prefsSnapshot);
      const [state, setState] = React.useState({ count: 0, pins: [], pageTitle: "", open: false, hovered: false, notice: null, selected: [], bulkBusy: false });
      const noticeTimer = React.useRef(undefined);
      const showNotice = (kind, text) => {
        if (noticeTimer.current !== undefined) clearTimeout(noticeTimer.current);
        noticeTimer.current = setTimeout(() => {
          noticeTimer.current = undefined;
          setState((prev) => (prev.notice === null ? prev : { ...prev, notice: null }));
        }, 4000);
        setState((prev) => ({ ...prev, notice: { kind, text } }));
      };
      React.useEffect(() => () => {
        if (noticeTimer.current !== undefined) clearTimeout(noticeTimer.current);
      }, []);
      const dismissNotice = () => {
        if (noticeTimer.current !== undefined) {
          clearTimeout(noticeTimer.current);
          noticeTimer.current = undefined;
        }
        setState((prev) => (prev.notice === null ? prev : { ...prev, notice: null }));
      };
      const sessionIdRef = React.useRef("");
      sessionIdRef.current = normalizeSessionId(shownSessionId) || lastViewedSession;
      React.useEffect(() => {
        if (sessionIdRef.current !== "") {
          rememberViewedSession(sessionIdRef.current, { notify: true });
        }
      }, [shownSessionId]);
      React.useEffect(() => {
        let alive = true;
        let inFlight = false;
        let queued = false;
        const tick = async () => {
          if (inFlight) { queued = true; return; }
          inFlight = true;
          try {
            const response = await fetch(`${API_BASE}/.lr/pending?sessionId=${encodeURIComponent(sessionIdRef.current)}`, { cache: "no-store", headers: authHeaders() });
            if (!response.ok) return;
            const data = await response.json();
            if (data?.ok !== true) return;
            const nextCount = data.count ?? 0;
            const nextSnapshotId = data.snapshotId ?? null;
            const nextPins = Array.isArray(data.pins) ? data.pins : [];
            const nextSig = nextPins.map((p) => `${p.id}:${p.status ?? "queued"}:${p.comment ?? ""}:${p.screenshotPath ?? ""}`).join("|");
            if (alive) {
              setState((prev) => (prev.count === nextCount && prev.snapshotId === nextSnapshotId && prev.pinSig === nextSig
                ? prev
                : {
                    ...prev,
                    count: nextCount,
                    pins: nextPins,
                    pageTitle: data.pageTitle ?? "",
                    snapshotId: nextSnapshotId,
                    pinSig: nextSig,
                    ...(nextCount === 0 ? { open: false, hovered: false, selected: [] } : {}),
                  }));
            }
          } catch {}
          finally {
            inFlight = false;
            if (queued && alive) {
              queued = false;
              void tick();
            }
          }
        };
        pendingListeners.add(tick);
        tick();
        const timer = setInterval(tick, 1500);
        return () => {
          alive = false;
          pendingListeners.delete(tick);
          clearInterval(timer);
        };
      }, []);
      const [preview, setPreview] = React.useState(null);
      const [previewImages, setPreviewImages] = React.useState({});
      const previewImagesRef = React.useRef({});
      const loadPreview = async () => {
        if (sessionIdRef.current === "") return;
        try {
          const response = await fetch(`${API_BASE}/.lr/preview?sessionId=${encodeURIComponent(sessionIdRef.current)}`, { cache: "no-store", headers: authHeaders() });
          if (!response.ok) throw new Error(`http ${response.status}`);
          const data = await response.json();
          const sections = cardSections(data?.sections);
          const pins = cardPreviewPins(data?.pins);
          const context = typeof data?.context === "string" ? data.context : "";
          if (sections.length === 0 && pins.length === 0 && context === "") {
            showNotice("ok", t("dockPreviewEmpty"));
            return;
          }
          setPreview({ context, sections, pins, bytes: Number.isFinite(Number(data.bytes)) ? Number(data.bytes) : 0, captureQuality: data.captureQuality === "leve" || data.captureQuality === "alta" ? data.captureQuality : "padrao", chars: Number.isFinite(Number(data.chars)) ? Number(data.chars) : 0, budget: Number.isFinite(Number(data.budget)) ? Number(data.budget) : 0, dropped: Array.isArray(data.dropped) ? data.dropped.filter((item) => item !== null && typeof item === "object" && typeof item.id === "string") : [] });
        } catch {
          showNotice("error", t("dockNoticeBulkError"));
        }
      };
      const closePreview = () => {
        for (const url of Object.values(previewImagesRef.current)) URL.revokeObjectURL(url);
        previewImagesRef.current = {};
        setPreviewImages({});
        setPreview(null);
      };
      React.useEffect(() => {
        if (preview === null) return;
        let alive = true;
        const created = [];
        for (const pin of preview.pins) {
          if (pin.screenshot === "" || previewImagesRef.current[pin.screenshot] !== undefined) continue;
          fetch(`${API_BASE}/.lr/attachments/${pin.screenshot}`, { headers: authHeaders() })
            .then((response) => (response.ok ? response.blob() : Promise.reject(new Error(`http ${response.status}`))))
            .then((blob) => {
              if (!alive) return;
              const url = URL.createObjectURL(blob);
              created.push(url);
              previewImagesRef.current[pin.screenshot] = url;
              setPreviewImages((prev) => ({ ...prev, [pin.screenshot]: url }));
            })
            .catch(() => {
              if (alive) setPreviewImages((prev) => ({ ...prev, [pin.screenshot]: "" }));
            });
        }
        return () => {
          alive = false;
        };
      }, [preview]);
      React.useEffect(() => () => {
        for (const url of Object.values(previewImagesRef.current)) URL.revokeObjectURL(url);
        previewImagesRef.current = {};
      }, []);
      const clear = async () => {
        try {
          await fetch(`${API_BASE}/.lr/pending/clear`, {
            method: "POST",
            headers: authHeaders({ "content-type": "application/json" }),
            body: JSON.stringify({ sessionId: sessionIdRef.current })
          });
          setState((prev) => ({ ...prev, count: 0, pins: [], open: false, hovered: false }));
        } catch {}
      };
      const removePin = async (pinId) => {
        try {
          await fetch(`${API_BASE}/.lr/pending/remove-pin`, {
            method: "POST",
            headers: authHeaders({ "content-type": "application/json" }),
            body: JSON.stringify({ sessionId: sessionIdRef.current, pinId })
          });
          const response = await fetch(`${API_BASE}/.lr/pending?sessionId=${encodeURIComponent(sessionIdRef.current)}`, { cache: "no-store", headers: authHeaders() });
          const data = await response.json();
          setState((prev) => ({ ...prev, count: data.count ?? 0, pins: data.pins ?? [], open: (data.count ?? 0) > 0 && prev.open }));
        } catch {}
      };
      const removePreviewPin = async (pinId) => {
        await removePin(pinId);
        void loadPreview();
      };
      const downloadReport = async (format) => {
        try {
          const response = await fetch(`${API_BASE}/.lr/report?sessionId=${encodeURIComponent(sessionIdRef.current)}&format=${format}`, { cache: "no-store", headers: authHeaders() });
          if (!response.ok) throw new Error(`http ${response.status}`);
          const blob = await response.blob();
          const url = URL.createObjectURL(blob);
          const anchor = document.createElement("a");
          anchor.href = url;
          anchor.download = `redline-report-${state.snapshotId ?? new Date().toISOString().slice(0, 10)}.${format}`;
          anchor.click();
          URL.revokeObjectURL(url);
          setState((prev) => ({ ...prev, reportError: false }));
          showNotice("ok", t("dockNoticeExportOk"));
        } catch {
          setState((prev) => ({ ...prev, reportError: true }));
          showNotice("error", t("dockNoticeExportError"));
        }
      };
      const pinStatus = (pin) => (pin !== null && typeof pin === "object" && pin.status === "resolvido" ? "resolvido" : "queued");
      const selectablePins = () => state.pins.filter((pin) => pinStatus(pin) !== "resolvido");
      const resolvedCount = () => state.pins.filter((pin) => pinStatus(pin) === "resolvido").length;
      const togglePin = (pinId) => {
        setState((prev) => ({ ...prev, selected: prev.selected.includes(pinId) ? prev.selected.filter((id) => id !== pinId) : [...prev.selected, pinId] }));
      };
      const toggleSelectAll = () => {
        setState((prev) => {
          const selectable = prev.pins.filter((pin) => pinStatus(pin) !== "resolvido").map((pin) => pin.id);
          const allSelected = selectable.length > 0 && selectable.every((id) => prev.selected.includes(id));
          return { ...prev, selected: allSelected ? [] : selectable };
        });
      };
      const runBulk = async (action) => {
        if (state.selected.length === 0 || state.bulkBusy) return;
        setState((prev) => ({ ...prev, bulkBusy: true }));
        try {
          const response = await fetch(`${API_BASE}/.lr/pending/bulk`, {
            method: "POST",
            headers: authHeaders({ "content-type": "application/json" }),
            body: JSON.stringify({ sessionId: sessionIdRef.current, ids: state.selected, action })
          });
          if (!response.ok) throw new Error(`http ${response.status}`);
          const data = await response.json();
          const applied = Array.isArray(data?.ids) ? data.ids : [];
          showNotice("ok", t(action === "resolve" ? "dockBulkResolveOk" : "dockBulkDeleteOk").replace("{n}", String(applied.length)));
        } catch {
          showNotice("error", t("dockNoticeBulkError"));
        } finally {
          setState((prev) => ({ ...prev, bulkBusy: false, selected: [] }));
          try {
            const refresh = await fetch(`${API_BASE}/.lr/pending?sessionId=${encodeURIComponent(sessionIdRef.current)}`, { cache: "no-store", headers: authHeaders() });
            const data = await refresh.json();
            setState((prev) => ({ ...prev, count: data.count ?? 0, pins: data.pins ?? [], open: (data.count ?? 0) > 0 && prev.open }));
          } catch {}
        }
      };
      if (state.count === 0) return null;
      const countText = t(state.count === 1 ? "dockCountOne" : "dockCountMany").replace("{n}", String(state.count));
      return h(
        "div",
        { className: "lr-dock" },
        h(
          "div",
          { className: "lr-anchor" },
          state.hovered && !state.open &&
            h(
              "div",
              { className: "lr-tip" },
              state.pins.slice(0, 3).map((pin) =>
                h(
                  "div",
                  { key: pin.id, className: "lr-tip-item" },
                  h("div", { className: "lr-tip-title" }, pin.text || pin.comment || t("elementFallback")),
                  h("div", { className: "lr-tip-target" }, h("code", {}, `${pin.tag}${pin.role ? ` · role=${pin.role}` : ""}`)),
                  h("div", { className: "lr-tip-page" }, state.pageTitle || t("untitledPage"))
                )
              )
            ),
          h(
            "div",
            {
              className: "lr-capsule",
              "data-open": state.open ? "true" : "false",
              onMouseEnter: () => setState((prev) => ({ ...prev, hovered: true })),
              onMouseLeave: () => setState((prev) => ({ ...prev, hovered: false }))
            },
            h(
              "button",
              {
                type: "button",
                className: "lr-summary",
                title: t("viewPending"),
                "aria-expanded": state.open,
                onClick: () => setState((prev) => ({ ...prev, open: !prev.open, hovered: false }))
              },
              h("span", { className: "lr-lead", dangerouslySetInnerHTML: { __html: chatIcon } }),
              h("span", { className: "lr-count" }, countText),
              h(
                "span",
                { className: "lr-chevron", "aria-hidden": "true" },
                h(
                  "svg",
                  { width: 12, height: 12, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: 2.2, strokeLinecap: "round", strokeLinejoin: "round" },
                  h("path", { d: "M6 15l6-6 6 6" })
                )
              )
            ),
            h(
              "div",
              { className: "lr-capsule-actions" },
              h(
                "button",
                {
                  type: "button",
                  className: "lr-send",
                  title: t("sendNow"),
                  onClick: async () => {
                    const ok = await deliverPending(sessionIdRef.current);
                    if (!ok) setState((prev) => ({ ...prev, deliverError: true }));
                  }
                },
                t("sendBtn")
              ),
              h("button", { type: "button", className: "lr-clear", title: t("discard"), "aria-label": t("discard"), onClick: clear }, "✕")
            )
          ),
          state.open &&
            h(
              "div",
              { className: "lr-details" },
              h(
                "div",
                { className: "lr-details-head" },
                h(
                  "div",
                  { className: "lr-details-brand" },
                  h("div", { className: "lr-details-name" }, "dsh-", h("span", null, "redline")),
                  state.pageTitle !== "" && h("div", { className: "lr-details-page", title: state.pageTitle }, state.pageTitle)
                ),
                h(
                  "div",
                  { className: "lr-report" },
                  h("button", { type: "button", className: "lr-report-md", title: t("reportMd"), onClick: () => downloadReport("md") }, t("reportMd")),
                  h("button", { type: "button", className: "lr-report-json", title: t("reportJson"), onClick: () => downloadReport("json") }, t("reportJson")),
                  h("button", { type: "button", className: "lr-preview", "data-active": preview !== null ? "true" : "false", title: t("dockPreview"), onClick: () => { if (preview === null) void loadPreview(); else closePreview(); } }, preview === null ? t("dockPreview") : "✕")
                )
              ),
              h(
                "div",
                { className: "lr-bulk" },
                h("button", { type: "button", className: "lr-bulk-select-all", onClick: toggleSelectAll, disabled: state.bulkBusy || selectablePins().length === 0 }, t("dockSelectAll")),
                h(
                  "div",
                  { className: "lr-bulk-meta" },
                  h("span", { className: "lr-bulk-count" }, t("dockSelectedCount").replace("{n}", String(state.selected.length))),
                  resolvedCount() > 0 ? h("span", { className: "lr-bulk-sep", "aria-hidden": "true" }, "·") : null,
                  resolvedCount() > 0 ? h("span", { className: "lr-bulk-resolved" }, t("dockResolvedCount").replace("{n}", String(resolvedCount()))) : null
                ),
                h(
                  "div",
                  { className: "lr-bulk-actions" },
                  h("button", { type: "button", className: "lr-bulk-resolve", title: t("dockResolveSelected").replace("{n}", String(state.selected.length)), onClick: () => void runBulk("resolve"), disabled: state.selected.length === 0 || state.bulkBusy }, t("dockResolveSelected").replace("{n}", String(state.selected.length))),
                  h("button", { type: "button", className: "lr-bulk-delete", title: t("dockDeleteSelected").replace("{n}", String(state.selected.length)), onClick: () => void runBulk("delete"), disabled: state.selected.length === 0 || state.bulkBusy }, t("dockDeleteSelected").replace("{n}", String(state.selected.length)))
                )
              ),
              h(
                "div",
                { className: "lr-details-scroll" },
                preview !== null && h(
                  "div",
                  { className: "lr-preview-panel" },
                  h("div", { className: "lr-preview-weight" }, t("dockPreviewWeight").replace("{quality}", preview.captureQuality === "leve" ? t("dockQualityLight") : preview.captureQuality === "alta" ? t("dockQualityHigh") : t("dockQualityStandard")).replace("{kb}", String(Math.round(preview.bytes / 1024)))),
                  preview.budget > 0 && h(
                    "div",
                    { className: "lr-preview-budget" },
                    t("dockPreviewChars").replace("{chars}", String(preview.chars)).replace("{budget}", String(preview.budget)),
                    preview.dropped.length > 0 && h(
                      "div",
                      { className: "lr-preview-dropped" },
                      h("div", { className: "lr-preview-dropped-title" }, t("dockPreviewDropped").replace("{n}", String(preview.dropped.length))),
                      preview.dropped.map((item) => h("div", { className: "lr-preview-dropped-row", key: item.id },
                        h("span", { className: "lr-preview-dropped-label" }, item.label ?? ""),
                        h("button", { type: "button", className: "lr-preview-dropped-remove", title: t("removePin"), onClick: () => void removePreviewPin(item.id) }, "✕")))
                    )
                  ),
                  preview.pins.map((pin) =>
                    h(
                      "div",
                      { className: "lr-preview-pin", key: pin.id },
                      h("div", { className: "lr-preview-comment" }, pin.comment || t("noComment")),
                      typeof previewImages[pin.screenshot] === "string" && previewImages[pin.screenshot] !== ""
                        ? h("img", { className: "lr-node-img", alt: t("cropAlt"), src: previewImages[pin.screenshot] })
                        : previewImages[pin.screenshot] === "" ? h("span", { className: "lr-node-missing" }, t("attachmentUnavailable")) : null
                    )
                  ),
                  preview.context !== "" && h(
                    "details",
                    { className: "lr-preview-context" },
                    h("summary", {}, t("dockPreviewContext")),
                    h("pre", { className: "lr-preview-pre" }, preview.context)
                  ),
                  preview.sections.map((section, index) =>
                    h(
                      "details",
                      { className: "lr-preview-section", key: `${index}-${section.name}` },
                      h("summary", {}, section.name),
                      h("pre", { className: "lr-preview-pre" }, section.text)
                    )
                  )
                ),
                state.reportError === true && h("div", { className: "lr-report-error" }, t("reportFailed")),
                state.notice !== null && h(
                  "div",
                  { className: `lr-notice ${state.notice.kind === "error" ? "lr-notice-error" : "lr-notice-ok"}`, role: "status" },
                  h("span", { style: { minWidth: 0 } }, state.notice.text),
                  h("button", { type: "button", className: "lr-notice-dismiss", title: "✕", "aria-label": "✕", onClick: dismissNotice }, "✕")
                ),
                h(
                  "ul",
                  { className: "lr-list" },
                  state.pins.map((pin, idx) =>
                    h(
                      "li",
                      { className: `lr-row${pinStatus(pin) === "resolvido" ? " lr-row-resolved" : ""}`, key: pin.id },
                      h("input", {
                        type: "checkbox",
                        className: "lr-select",
                        checked: state.selected.includes(pin.id),
                        disabled: pinStatus(pin) === "resolvido",
                        onChange: () => togglePin(pin.id),
                        "aria-label": `${t("dockSelectedCount").replace("{n}", String(state.selected.length))} — ${pin.tag} ${pin.selector.slice(0, 40)}`
                      }),
                      h(
                        "button",
                        { type: "button", className: "lr-row-main", title: pin.comment, onClick: () => sendLocate(pin.selector) },
                        h("span", { className: "lr-target-line" }, h("span", { className: "lr-index" }, String(pin.index ?? idx + 1)), h("span", { className: "lr-badge" }, `<${pin.tag}>`), h("span", { className: "lr-target" }, pin.selector.slice(0, 70))),
                        h("span", { className: "lr-comment" }, pin.comment || t("noComment"))
                      ),
                      pinStatus(pin) === "resolvido" ? h("span", { className: "lr-resolved", title: t("dockResolvedMarker") }, `✓ ${t("dockResolvedMarker")}`) : null,
                      h("button", { type: "button", className: "lr-remove", title: t("removePin"), "aria-label": t("removePin"), onClick: () => removePin(pin.id) }, "✕")
                    )
                  )
                )
              )
            )
        )
      );
    }

    const chatIcon =
      '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.25" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 19L19 5M14 5h5v5M5 10V5h5M19 14v5h-5"/></svg>';

    function startOnce() {
      log(`startOnce: readyState="${document.readyState}" webviews=${document.querySelectorAll("webview").length}`);
      apiReady = apiReady ?? resolveApiBase();
      apiReady.then(async (base) => {
        log(`startOnce: apiReady resolved to ${base}`);
        flushTrace();
        void readStoredPrefs();
        if (lastViewedSession !== "" && lastReportedViewedSession !== lastViewedSession) {
          await report({ kind: "view", at: new Date().toISOString(), sessionId: lastViewedSession });
        }
        notifyPendingChanged();
        for (const webview of document.querySelectorAll("webview")) freshDocument(webview, "api-ready");
        scan();
        markBridgeActivity();
        void reportScan().catch(() => {});
      }, (error) => log(`startOnce: apiReady rejected ${String(error?.message ?? error).slice(0, 120)}`));
      if (started) return;
      started = true;
      injectBarStyles();
      if (React) startStatusArming();
      scan();
      startBridgePump();
      reportScan();
      const observer = new MutationObserver((records) => {
        handleHostMutations(records);
      });
      hostMutationObserver = observer;
      observer.observe(document.documentElement, { childList: true, subtree: true });
      log("watcher ativo — aguardando páginas do navegador comum");
    }

    async function reportScan() {
      if (trackedWebviews.size === 0) refreshTrackedWebviews();
      const webviews = [...trackedWebviews];
      for (const webview of webviews) {
        if (webview.isConnected === false) {
          trackedWebviews.delete(webview);
          priorityWebviews.delete(webview);
          continue;
        }
        if (!injected.has(webview)) {
          const attempts = attemptCount.get(webview) ?? 0;
          if (attempts < 6) {
            log(`reportScan: webview un-injected (attempt #${attempts}), calling inject()`);
            await inject(webview);
          }
        }
      }
    }

    function sendLocate(selector) {
      if (typeof selector !== "string" || selector === "") return;
      for (const webview of [...document.querySelectorAll("webview")]) {
        if (!injected.has(webview)) continue;
        if (guestHasNoPage(guestUrl(webview))) continue;
        webview
          .executeJavaScript(`window.postMessage({ source: "dsh-redline", type: "locate", selector: ${JSON.stringify(selector)} }, "*")`, false)
          .catch(() => {
            void flushTrace();
          });
        return;
      }
    }

    return {
      name: "dsh-redline-client",
      inject: ["slots", "uiConversation"],
      apply(ctx) {
        log("plugin.apply() called");
        try {
          clientCtx = ctx;
          const injectScope = (deps, setup) => {
            if (typeof ctx.inject !== "function") return [];
            const fiber = ctx.inject(deps, setup);
            return [() => fiber.dispose?.()];
          };
          for (const off of injectScope(["remote.pluginManager"], (scope) => {
            updater.manager = scope.remote?.pluginManager;
            scope.effect(() => () => { updater.manager = undefined; }, "dsh-redline: update manager binding");
          })) if (typeof ctx.effect === "function") ctx.effect(() => off, "dsh-redline: update plugin manager scope");
          if (typeof ctx.effect === "function") {
            ctx.effect(() => {
              const timerId = window.setTimeout(() => { updater.check(); }, 15000);
              timerId.unref?.();
              whatsNew.load();
              return () => window.clearTimeout(timerId);
            }, "dsh-redline: update auto-check");
          }
          if (typeof ctx.effect === "function") {
            ctx.effect(() => () => {
              stopBridgePump();
              stopHostMutationObserver();
            }, "dsh-redline: bridge pump");
          }

          if (React) {
            ctx.slots.inject("conversation.input.dock", () =>
              ctx.slots.register({ name: "conversation.input.dock", id: "dsh-redline", order: 5, inject: (sessionId) => ({ sessionId }) }, PendingCommentsCard)
            );

            try {
              const dispose = ctx.uiConversation.events.register(redlineNodeDefinition());
              if (typeof dispose === "function" && typeof ctx.effect === "function") {
                ctx.effect(() => dispose, "dsh-redline: chat node definition");
              }
            } catch (error) {
              report({ kind: "diag", detail: `conversation node registration failed: ${String(error).slice(0, 140)}` });
            }
            ctx.slots.inject("conversation.chat.node", () =>
              ctx.slots.register({ name: "conversation.chat.node", key: NODE_KIND }, RedlineAnnotationsCard)
            );
          }

          registerSettingsSection(ctx);
          if (React) {
            ctx.slots.inject("shell.overlay", () =>
              ctx.slots.register({ name: "shell.overlay", id: "dsh-redline-whats-new" }, WhatsNewDialog)
            );
          }
          ctx.slots.inject("conversation.chat.turnTail", () =>
            ctx.slots.register({ name: "conversation.chat.turnTail", id: "dsh-redline" }, createViewCapture())
          );
          try { report({ kind: "diag", detail: `client aplicado (react=${React ? "sim" : "não"}): slots dock + chat.node + turnTail registrados` }); } catch {}
          if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", () => startOnce());
          else startOnce();
        } catch (error) {
          log("apply falhou:", String(error).slice(0, 160));
          report({ kind: "apply-fail", at: new Date().toISOString(), error: String(error).slice(0, 160) });
        }
      }
    };
  }

  try {
    window.__ModuleLoader__.load({
      id: ID,
      factory: (require) => {
        const plugin = buildPlugin(require);
        try {
          if (typeof module !== "undefined" && module && "exports" in module) module.exports = plugin;
        } catch {}
        return plugin;
      }
    });
  } catch (error) {
    if (!/duplicate/i.test(String(error))) throw error;
  }
})();
