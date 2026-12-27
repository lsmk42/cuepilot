import assert from "node:assert/strict";
import test from "node:test";
import {
  HOT_CUE_SLOTS,
  getNextHotCueSlot,
  mergeAutoCues,
  parseProject,
  serializeProject,
  validateCueDraft,
} from "../app/cues.js";

test("hot-cue slots are unique and stop after A-H", () => {
  const cues = HOT_CUE_SLOTS.map((slot) => ({ kind: "hot", slot }));
  assert.equal(getNextHotCueSlot([]), "A");
  assert.equal(getNextHotCueSlot([{ kind: "hot", slot: "A" }, { kind: "hot", slot: "C" }]), "B");
  assert.equal(getNextHotCueSlot(cues), null);
});

test("memory cues accept a label and time without a hot-cue slot", () => {
  const cue = validateCueDraft({
    kind: "memory",
    positionSec: 12.5,
    label: "  First vocal  ",
    slot: undefined,
    cues: [],
    durationSec: 100,
  });
  assert.deepEqual(cue, { kind: "memory", positionSec: 12.5, label: "First vocal" });
});

test("invalid hot-cue slots and occupied slots are rejected", () => {
  assert.throws(() => validateCueDraft({
    kind: "hot",
    positionSec: 10,
    label: "Intro",
    slot: "I",
    cues: [],
    durationSec: 100,
  }), /slot from A to H/);

  assert.throws(() => validateCueDraft({
    kind: "hot",
    positionSec: 10,
    label: "Intro",
    slot: "A",
    cues: [{ kind: "hot", slot: "A" }],
    durationSec: 100,
  }), /already in use/);
});

test("regenerating automatic cues preserves manual cues and avoids occupied hot slots", () => {
  const manual = {
    id: "manual-a",
    kind: "hot",
    positionSec: 8,
    label: "My cue",
    slot: "A",
    source: "manual",
  };
  const oldAutomatic = {
    id: "old-auto",
    kind: "memory",
    positionSec: 16,
    label: "Old section",
    source: "auto",
  };
  const result = mergeAutoCues([manual, oldAutomatic], [
    { id: "new-hot", kind: "hot", positionSec: 32, label: "Peak", slot: "A" },
    { id: "new-memory", kind: "memory", positionSec: 48, label: "Section 4" },
  ]);

  assert.equal(result.length, 3);
  assert.equal(result[0], manual);
  assert.equal(result[1].slot, "B");
  assert.equal(result[1].source, "auto");
  assert.equal(result[2].label, "Section 4");
});

test("cue positions and labels are validated", () => {
  const common = { kind: "memory", slot: undefined, cues: [], durationSec: 30 };
  assert.throws(() => validateCueDraft({ ...common, positionSec: -1, label: "Intro" }), /valid time/);
  assert.throws(() => validateCueDraft({ ...common, positionSec: 31, label: "Intro" }), /beyond the end/);
  assert.throws(() => validateCueDraft({ ...common, positionSec: 2, label: "  " }), /Enter a label/);
});

test("project round-trip keeps cue data but not file paths or audio bytes", () => {
  const tracks = [{
    fileName: "song.mp3",
    name: "song",
    sizeBytes: 1024,
    durationSec: 180,
    localPath: "/private/music/song.mp3",
    file: { audio: "not serialized" },
    cues: [
      { id: "memory-1", kind: "memory", positionSec: 12.5, label: "Verse" },
      { id: "hot-1", kind: "hot", positionSec: 45, label: "Hook", slot: "A", source: "auto", method: "local-ai", reason: "Model section.", confidence: "medium" },
    ],
  }];
  const serialized = serializeProject(tracks, "2026-01-01T00:00:00.000Z");
  const restored = parseProject(serialized);
  assert.equal(restored[0].fileName, "song.mp3");
  assert.deepEqual(restored[0].cues, tracks[0].cues);
  assert.equal(serialized.includes("/private/music"), false);
  assert.equal(serialized.includes("not serialized"), false);
});

test("project import rejects duplicate hot-cue slots and unsupported versions", () => {
  const project = {
    format: "cuepilot-project",
    version: 1,
    tracks: [{
      fileName: "song.mp3",
      name: "song",
      sizeBytes: 1,
      durationSec: 100,
      cues: [
        { id: "one", kind: "hot", positionSec: 1, label: "Intro", slot: "A" },
        { id: "two", kind: "hot", positionSec: 2, label: "Hook", slot: "A" },
      ],
    }],
  };
  assert.throws(() => parseProject(JSON.stringify(project)), /already in use/);
  assert.throws(() => parseProject(JSON.stringify({ ...project, version: 2 })), /not a supported/);
  assert.throws(() => parseProject("not json"), /not valid JSON/);
});

test("CuePilot can still open CueBatch project files", () => {
  const legacyProject = {
    format: "cuebatch-project",
    version: 1,
    tracks: [],
  };
  assert.deepEqual(parseProject(JSON.stringify(legacyProject)), []);
});
