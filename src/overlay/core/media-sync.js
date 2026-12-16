// SPDX-License-Identifier: MIT
// Incremental pin media delta sync (client side).
// Assigns deterministic, cached content IDs to base64 screenshots and video clips
// so subsequent annotation submits transmit only compact media IDs for blobs
// already acknowledged by the host, with automatic recovery on host restart/eviction.

export const MEDIA_ID_RE = /^[A-Za-z0-9_-]{8,80}$/;

const MAX_HASH_CACHE = 96;
const DEFAULT_MAX_CONFIRMED = 400;

const hashCache = new Map();

export function isDataMediaUrl(value) {
  return (
    typeof value === "string" &&
    value.length > 24 &&
    (value.startsWith("data:image/") || value.startsWith("data:video/"))
  );
}

export function isValidMediaId(value) {
  return typeof value === "string" && MEDIA_ID_RE.test(value);
}

function mix32(v) {
  let h = v | 0;
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;
  return h >>> 0;
}

/**
 * Computes a fast, synchronous, deterministic 64-bit content ID (`m_<len>_<16hex>`)
 * for a data:image/* or data:video/* string, memoized in an LRU cache for O(1) repeats.
 */
export function computeMediaId(dataUrl) {
  if (!isDataMediaUrl(dataUrl)) return null;
  const cached = hashCache.get(dataUrl);
  if (cached !== undefined) {
    hashCache.delete(dataUrl);
    hashCache.set(dataUrl, cached);
    return cached;
  }

  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  const len = dataUrl.length;
  for (let i = 0; i < len; i += 1) {
    const ch = dataUrl.charCodeAt(i);
    h1 ^= ch;
    h1 = Math.imul(h1, 0x01000193);
    h2 = Math.imul(h2 ^ (ch + (i & 0xff)), 0x5bd1e995);
    h2 ^= h2 >>> 13;
  }

  const hi = mix32(h1 ^ len).toString(16).padStart(8, "0");
  const lo = mix32(h2 ^ Math.imul(len, 0x27d4eb2d)).toString(16).padStart(8, "0");
  const id = `m_${len}_${hi}${lo}`;

  if (hashCache.size >= MAX_HASH_CACHE) {
    hashCache.delete(hashCache.keys().next().value);
  }
  hashCache.set(dataUrl, id);
  return id;
}

export function clearMediaHashCache() {
  hashCache.clear();
}

function touchLru(set, value, maxSize) {
  if (set.has(value)) {
    set.delete(value);
    set.add(value);
    return;
  }
  if (set.size >= maxSize) {
    set.delete(set.values().next().value);
  }
  set.add(value);
}

function stripKeyframeThumbs(keyframes) {
  if (!Array.isArray(keyframes) || keyframes.length === 0) return keyframes;
  return keyframes.map((kf) => {
    if (!kf || typeof kf !== "object") return kf;
    if (typeof kf.thumbUrl !== "string") return kf;
    const { thumbUrl: _omitted, ...rest } = kf;
    return rest;
  });
}

export function createMediaSyncState({ maxConfirmed = DEFAULT_MAX_CONFIRMED } = {}) {
  const cap = Number.isInteger(maxConfirmed) && maxConfirmed > 0 ? maxConfirmed : DEFAULT_MAX_CONFIRMED;
  const confirmedIds = new Set();
  let mediaEpoch = null;
  let hostSupportsDelta = false;

  function applyMediaField(target, dataField, idField, rawValue, stats, sentInPayload) {
    const id = computeMediaId(rawValue);
    if (!id) return;
    target[idField] = id;
    stats.mediaIds.push(id);

    const alreadyConfirmed = confirmedIds.has(id);
    const dedupedInBatch = hostSupportsDelta && sentInPayload.has(id);
    if (alreadyConfirmed || dedupedInBatch) {
      delete target[dataField];
      if (alreadyConfirmed) touchLru(confirmedIds, id, cap);
      stats.sentRefs += 1;
      stats.bytesSaved += rawValue.length;
    } else {
      target[dataField] = rawValue;
      sentInPayload.add(id);
      stats.sentFull += 1;
    }
  }

  function encodePayload(payload) {
    const stats = {
      sentFull: 0,
      sentRefs: 0,
      bytesSaved: 0,
      mediaIds: [],
    };
    if (!payload || typeof payload !== "object") {
      return { payload, stats };
    }

    const sentInPayload = new Set();
    const next = { ...payload };

    if (typeof next.screenshot === "string" && next.screenshot !== "") {
      applyMediaField(next, "screenshot", "screenshotId", next.screenshot, stats, sentInPayload);
    }

    const listKey = Array.isArray(next.annotations)
      ? "annotations"
      : Array.isArray(next.pins)
        ? "pins"
        : null;

    if (listKey !== null) {
      next[listKey] = next[listKey].map((rawPin) => {
        if (!rawPin || typeof rawPin !== "object") return rawPin;
        const pin = { ...rawPin };

        if (typeof pin.shot === "string" && pin.shot !== "") {
          applyMediaField(pin, "shot", "shotId", pin.shot, stats, sentInPayload);
        }
        if (typeof pin.afterShot === "string" && pin.afterShot !== "") {
          applyMediaField(pin, "afterShot", "afterShotId", pin.afterShot, stats, sentInPayload);
        }
        if (typeof pin.pastedShot === "string" && pin.pastedShot !== "") {
          applyMediaField(pin, "pastedShot", "pastedShotId", pin.pastedShot, stats, sentInPayload);
        }

        if (pin.repro && typeof pin.repro === "object") {
          let nextRepro = pin.repro;
          if (nextRepro.clip && typeof nextRepro.clip === "object" && typeof nextRepro.clip.dataUrl === "string" && nextRepro.clip.dataUrl !== "") {
            const clip = { ...nextRepro.clip };
            applyMediaField(clip, "dataUrl", "clipId", clip.dataUrl, stats, sentInPayload);
            nextRepro = { ...nextRepro, clip };
          }
          if (Array.isArray(nextRepro.keyframes) && nextRepro.keyframes.some((kf) => kf && typeof kf.thumbUrl === "string")) {
            let strippedBytes = 0;
            for (const kf of nextRepro.keyframes) {
              if (kf && typeof kf.thumbUrl === "string") strippedBytes += kf.thumbUrl.length;
            }
            nextRepro = { ...nextRepro, keyframes: stripKeyframeThumbs(nextRepro.keyframes) };
            stats.bytesSaved += strippedBytes;
          }
          pin.repro = nextRepro;
        }

        return pin;
      });
    }

    return { payload: next, stats };
  }

  function reconcileResponse(res) {
    if (!res || typeof res !== "object") {
      return { needsRetry: false, missingIds: [], epochChanged: false };
    }

    let epochChanged = false;
    if (typeof res.mediaEpoch === "string" && res.mediaEpoch !== "") {
      hostSupportsDelta = true;
      if (mediaEpoch !== null && mediaEpoch !== res.mediaEpoch) {
        epochChanged = true;
        confirmedIds.clear();
      }
      mediaEpoch = res.mediaEpoch;
    }

    if (Array.isArray(res.ackMediaIds)) {
      hostSupportsDelta = true;
      for (const id of res.ackMediaIds) {
        if (isValidMediaId(id)) {
          touchLru(confirmedIds, id, cap);
        }
      }
    }

    const missingIds = [];
    if (Array.isArray(res.missingMediaIds)) {
      for (const id of res.missingMediaIds) {
        if (isValidMediaId(id)) {
          confirmedIds.delete(id);
          missingIds.push(id);
        }
      }
    }

    return {
      needsRetry: missingIds.length > 0,
      missingIds,
      epochChanged,
    };
  }

  return {
    encodePayload,
    reconcileResponse,
    hasConfirmed(id) {
      return confirmedIds.has(id);
    },
    getConfirmedCount() {
      return confirmedIds.size;
    },
    getEpoch() {
      return mediaEpoch;
    },
    isDeltaEnabled() {
      return hostSupportsDelta;
    },
    reset() {
      confirmedIds.clear();
      mediaEpoch = null;
      hostSupportsDelta = false;
    },
  };
}
