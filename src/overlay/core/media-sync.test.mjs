import test from "node:test";
import assert from "node:assert/strict";
import {
  computeMediaId,
  clearMediaHashCache,
  createMediaSyncState,
  isValidMediaId,
} from "./media-sync.js";

function makeFakeImage(seed, bytes = 24000) {
  const chunk = `${seed}_ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789+/`;
  const repeated = chunk.repeat(Math.ceil(bytes / chunk.length)).slice(0, bytes);
  return `data:image/webp;base64,${repeated}`;
}

function makeFakeVideo(seed, bytes = 48000) {
  const chunk = `${seed}_VIDEO_PAYLOAD_0123456789abcdef`;
  const repeated = chunk.repeat(Math.ceil(bytes / chunk.length)).slice(0, bytes);
  return `data:video/webm;base64,${repeated}`;
}

test("computeMediaId produces deterministic, collision-resistant IDs and rejects non-media strings", () => {
  clearMediaHashCache();
  assert.equal(computeMediaId(null), null);
  assert.equal(computeMediaId(""), null);
  assert.equal(computeMediaId("https://example.com/a.png"), null);
  assert.equal(computeMediaId("data:text/plain;base64,SGVsbG8="), null);

  const imgA = makeFakeImage("pinA", 16000);
  const imgB = makeFakeImage("pinB", 16000);
  const imgAFlip = imgA.slice(0, -1) + (imgA.endsWith("A") ? "B" : "A");

  const idA1 = computeMediaId(imgA);
  const idA2 = computeMediaId(imgA);
  const idB = computeMediaId(imgB);
  const idFlip = computeMediaId(imgAFlip);

  assert.ok(isValidMediaId(idA1), `expected valid media ID, got ${idA1}`);
  assert.equal(idA1, idA2, "same media must produce identical ID (cache hit)");
  assert.notEqual(idA1, idB, "distinct images of equal length must produce distinct IDs");
  assert.notEqual(idA1, idFlip, "1-char mutation must change media ID");
});

test("delta sync omits all confirmed base64 blobs on subsequent comment/resolve edits and cuts payload >95%", () => {
  const sync = createMediaSyncState();
  const viewportShot = makeFakeImage("vp", 36000);
  const pinShot = makeFakeImage("shot1", 28000);
  const afterShot = makeFakeImage("after1", 28000);
  const pastedShot = makeFakeImage("pasted1", 24000);
  const clipData = makeFakeVideo("clip1", 60000);
  const keyframeThumb = makeFakeImage("kf1", 12000);

  const rawFirst = {
    pageUrl: "http://localhost:3000/",
    pageTitle: "Redline Demo",
    screenshot: viewportShot,
    annotations: [
      {
        id: "pin-1",
        index: 1,
        kind: "comment",
        selector: "button.cta",
        comment: "Initial comment",
        resolved: false,
        shot: pinShot,
        afterShot,
        pastedShot,
        repro: {
          id: "repro-1",
          durationMs: 4200,
          clip: { mimeType: "video/webm", durationMs: 4200, sizeBytes: 45000, dataUrl: clipData },
          keyframes: [{ tMs: 0, reason: "start", label: "Start", thumbUrl: keyframeThumb }],
        },
      },
    ],
  };

  // First submit: nothing confirmed yet -> sends full base64 + IDs (strips unused keyframe thumbUrl)
  const first = sync.encodePayload(rawFirst);
  assert.equal(first.stats.sentFull, 5);
  assert.equal(first.stats.sentRefs, 0);
  assert.equal(first.payload.screenshot, viewportShot);
  assert.ok(isValidMediaId(first.payload.screenshotId));
  assert.equal(first.payload.annotations[0].shot, pinShot);
  assert.ok(isValidMediaId(first.payload.annotations[0].shotId));
  assert.equal(first.payload.annotations[0].afterShot, afterShot);
  assert.ok(isValidMediaId(first.payload.annotations[0].afterShotId));
  assert.equal(first.payload.annotations[0].pastedShot, pastedShot);
  assert.ok(isValidMediaId(first.payload.annotations[0].pastedShotId));
  assert.equal(first.payload.annotations[0].repro.clip.dataUrl, clipData);
  assert.ok(isValidMediaId(first.payload.annotations[0].repro.clip.clipId));
  assert.equal(first.payload.annotations[0].repro.keyframes.length, 1);
  assert.equal("thumbUrl" in first.payload.annotations[0].repro.keyframes[0], false);
  // Input must not be mutated
  assert.equal(rawFirst.annotations[0].repro.keyframes[0].thumbUrl, keyframeThumb);

  // Host acknowledges all 5 media IDs
  const outcome = sync.reconcileResponse({
    ok: true,
    mediaEpoch: "epoch-aaa111",
    ackMediaIds: first.stats.mediaIds,
  });
  assert.equal(outcome.needsRetry, false);
  assert.equal(sync.isDeltaEnabled(), true);
  assert.equal(sync.getConfirmedCount(), 5);

  // Second submit: user edits comment & marks resolved
  const rawSecond = {
    ...rawFirst,
    annotations: [
      {
        ...rawFirst.annotations[0],
        comment: "Updated comment after review",
        resolved: true,
      },
    ],
  };
  const second = sync.encodePayload(rawSecond);
  assert.equal(second.stats.sentFull, 0);
  assert.equal(second.stats.sentRefs, 5);
  assert.equal("screenshot" in second.payload, false);
  assert.equal(second.payload.screenshotId, first.payload.screenshotId);
  assert.equal("shot" in second.payload.annotations[0], false);
  assert.equal(second.payload.annotations[0].shotId, first.payload.annotations[0].shotId);
  assert.equal("afterShot" in second.payload.annotations[0], false);
  assert.equal(second.payload.annotations[0].afterShotId, first.payload.annotations[0].afterShotId);
  assert.equal("pastedShot" in second.payload.annotations[0], false);
  assert.equal(second.payload.annotations[0].pastedShotId, first.payload.annotations[0].pastedShotId);
  assert.equal("dataUrl" in second.payload.annotations[0].repro.clip, false);
  assert.equal(second.payload.annotations[0].repro.clip.clipId, first.payload.annotations[0].repro.clip.clipId);

  const firstBytes = Buffer.byteLength(JSON.stringify(first.payload), "utf8");
  const secondBytes = Buffer.byteLength(JSON.stringify(second.payload), "utf8");
  assert.ok(firstBytes > 150000, `expected large initial payload, got ${firstBytes}B`);
  assert.ok(secondBytes < 2000, `expected tiny delta payload (<2KB), got ${secondBytes}B`);
  assert.ok(secondBytes / firstBytes < 0.05, `expected >95% payload reduction, ratio=${(secondBytes / firstBytes).toFixed(4)}`);
});

test("adding Pin #2 sends ONLY Pin #2 base64 while Pin #1 remains a compact shotId reference", () => {
  const sync = createMediaSyncState();
  const shot1 = makeFakeImage("pin1", 25000);
  const shot2 = makeFakeImage("pin2", 25000);

  const first = sync.encodePayload({
    pageUrl: "http://localhost:3000/",
    screenshot: null,
    annotations: [{ id: "p1", comment: "First", shot: shot1 }],
  });
  sync.reconcileResponse({
    ok: true,
    mediaEpoch: "epoch-1",
    ackMediaIds: first.stats.mediaIds,
  });

  const second = sync.encodePayload({
    pageUrl: "http://localhost:3000/",
    screenshot: null,
    annotations: [
      { id: "p1", comment: "First", shot: shot1 },
      { id: "p2", comment: "Second", shot: shot2 },
    ],
  });

  assert.equal(second.stats.sentRefs, 1);
  assert.equal(second.stats.sentFull, 1);
  assert.equal("shot" in second.payload.annotations[0], false);
  assert.equal(second.payload.annotations[0].shotId, first.payload.annotations[0].shotId);
  assert.equal(second.payload.annotations[1].shot, shot2);
  assert.ok(isValidMediaId(second.payload.annotations[1].shotId));
});

test("host restart (new mediaEpoch) or cache eviction (missingMediaIds) clears evicted IDs and requests 1-shot retry", () => {
  const sync = createMediaSyncState();
  const shot1 = makeFakeImage("restart1", 20000);

  const first = sync.encodePayload({
    annotations: [{ id: "p1", shot: shot1 }],
  });
  const shotId = first.payload.annotations[0].shotId;
  sync.reconcileResponse({ ok: true, mediaEpoch: "boot-1", ackMediaIds: [shotId] });
  assert.equal(sync.hasConfirmed(shotId), true);

  // Delta send hits a restarted host that reports new epoch + missingMediaIds
  const second = sync.encodePayload({
    annotations: [{ id: "p1", shot: shot1 }],
  });
  assert.equal("shot" in second.payload.annotations[0], false);

  const recovery = sync.reconcileResponse({
    ok: true,
    mediaEpoch: "boot-2",
    ackMediaIds: [],
    missingMediaIds: [shotId],
  });
  assert.equal(recovery.epochChanged, true);
  assert.equal(recovery.needsRetry, true);
  assert.deepEqual(recovery.missingIds, [shotId]);
  assert.equal(sync.hasConfirmed(shotId), false);
  assert.equal(sync.getEpoch(), "boot-2");

  // Retry immediately restores full base64 for the missing ID
  const retry = sync.encodePayload({
    annotations: [{ id: "p1", shot: shot1 }],
  });
  assert.equal(retry.stats.sentFull, 1);
  assert.equal(retry.payload.annotations[0].shot, shot1);
  assert.equal(retry.payload.annotations[0].shotId, shotId);
});

test("legacy host without ackMediaIds stays 100% backwards compatible and never omits base64", () => {
  const sync = createMediaSyncState();
  const sharedShot = makeFakeImage("legacy", 12000);

  const first = sync.encodePayload({
    annotations: [
      { id: "p1", shot: sharedShot },
      { id: "p2", shot: sharedShot },
    ],
  });
  // Before host confirms delta support, both pins keep full base64 (safe for legacy host)
  assert.equal(first.payload.annotations[0].shot, sharedShot);
  assert.equal(first.payload.annotations[1].shot, sharedShot);

  // Legacy response without ackMediaIds or mediaEpoch
  const res = sync.reconcileResponse({ ok: true, delivered: "pending-next-message" });
  assert.equal(res.needsRetry, false);
  assert.equal(sync.isDeltaEnabled(), false);
  assert.equal(sync.getConfirmedCount(), 0);

  const second = sync.encodePayload({
    annotations: [{ id: "p1", shot: sharedShot }],
  });
  assert.equal(second.payload.annotations[0].shot, sharedShot);
});

test("confirmed IDs LRU evicts oldest entries cleanly when exceeding maxConfirmed", () => {
  const sync = createMediaSyncState({ maxConfirmed: 2 });
  const s1 = makeFakeImage("lru1", 1000);
  const s2 = makeFakeImage("lru2", 1000);
  const s3 = makeFakeImage("lru3", 1000);
  const id1 = computeMediaId(s1);
  const id2 = computeMediaId(s2);
  const id3 = computeMediaId(s3);

  sync.reconcileResponse({ ok: true, mediaEpoch: "e1", ackMediaIds: [id1, id2] });
  assert.equal(sync.hasConfirmed(id1), true);
  assert.equal(sync.hasConfirmed(id2), true);

  // Touch id1 via encodePayload so id2 becomes LRU
  sync.encodePayload({ annotations: [{ id: "p1", shot: s1 }] });
  sync.reconcileResponse({ ok: true, mediaEpoch: "e1", ackMediaIds: [id3] });

  assert.equal(sync.getConfirmedCount(), 2);
  assert.equal(sync.hasConfirmed(id1), true);
  assert.equal(sync.hasConfirmed(id2), false);
  assert.equal(sync.hasConfirmed(id3), true);
});
