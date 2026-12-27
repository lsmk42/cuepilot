import assert from "node:assert/strict";
import test from "node:test";
import { createAiCueDrafts } from "../app/ai-cues.js";

test("AI section boundaries become downbeat-aligned memory and hot cues", () => {
  const cues = createAiCueDrafts({
    bpm: 120,
    downbeats: [0, 20, 45, 70, 90],
    segments: [
      { start: 0, end: 0.01, label: "start" },
      { start: 0.2, end: 19.8, label: "intro" },
      { start: 20.3, end: 44.7, label: "verse" },
      { start: 45.2, end: 69.8, label: "chorus" },
      { start: 70.3, end: 89.8, label: "bridge" },
      { start: 90.2, end: 100, label: "outro" },
    ],
  }, 100);

  const memoryCues = cues.filter((cue) => cue.kind === "memory");
  const hotCues = cues.filter((cue) => cue.kind === "hot");
  assert.deepEqual(memoryCues.map((cue) => cue.positionSec), [0, 20, 45, 70, 90]);
  assert.deepEqual(memoryCues.map((cue) => cue.label), ["Intro", "Verse", "Chorus", "Bridge", "Outro"]);
  assert.deepEqual(hotCues.map((cue) => cue.slot), ["A", "B", "C", "D", "E"]);
  assert.ok(cues.every((cue) => cue.method === "local-ai"));
  assert.ok(cues.every((cue) => typeof cue.reason === "string"));
});

test("AI suggestions cap hot cues and reject malformed model results", () => {
  const segments = Array.from({ length: 12 }, (_, index) => ({
    start: index * 8,
    end: (index + 1) * 8,
    label: index % 2 ? "verse" : "chorus",
  }));
  const cues = createAiCueDrafts({
    bpm: 120,
    downbeats: [],
    segments,
  }, 96);

  assert.equal(cues.filter((cue) => cue.kind === "hot").length, 8);
  assert.throws(() => createAiCueDrafts({ bpm: 0, downbeats: [], segments }, 96), /incomplete/);
  assert.throws(() => createAiCueDrafts({
    bpm: 120,
    downbeats: [],
    segments: [{ start: -1, end: 10, label: "Intro" }],
  }, 96), /invalid section boundary/);
});
