import assert from "node:assert/strict";
import test from "node:test";
import { getTracksToAnalyze } from "../app/analysis-queue.js";

test("local AI selects linked tracks without prior analysis", () => {
  const newTrack = { file: {}, analysis: null };
  const analyzedTrack = { file: {}, analysis: { method: "local-ai" } };
  const unlinkedTrack = { file: null, analysis: null };

  assert.deepEqual(
    getTracksToAnalyze([newTrack, analyzedTrack, unlinkedTrack], "local-ai"),
    [newTrack],
  );
});

test("regular auto-cue continues to include all linked tracks", () => {
  const newTrack = { file: {}, analysis: null };
  const analyzedTrack = { file: {}, analysis: { method: "heuristic" } };
  const unlinkedTrack = { file: null, analysis: null };

  assert.deepEqual(
    getTracksToAnalyze([newTrack, analyzedTrack, unlinkedTrack], "heuristic"),
    [newTrack, analyzedTrack],
  );
});
