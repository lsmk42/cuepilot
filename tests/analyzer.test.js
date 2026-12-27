import assert from "node:assert/strict";
import test from "node:test";
import { analyzeTrack } from "../app/analyzer.js";

function createBeatTrack({
  bpm = 120,
  durationSec = 96,
  sampleRate = 8000,
  phraseAmplitudes = [0.25, 0.3, 0.75, 0.7, 0.28, 0.68],
} = {}) {
  const samples = new Float32Array(Math.floor(durationSec * sampleRate));
  const phraseSeconds = (60 / bpm) * 32;
  const beatSeconds = 60 / bpm;
  const pulseSamples = Math.round(sampleRate * 0.035);

  for (let beat = 0; beat * beatSeconds < durationSec; beat += 1) {
    const start = Math.floor(beat * beatSeconds * sampleRate);
    const phrase = Math.min(
      phraseAmplitudes.length - 1,
      Math.floor((beat * beatSeconds) / phraseSeconds),
    );
    const amplitude = phraseAmplitudes[phrase];
    for (let offset = 0; offset < pulseSamples && start + offset < samples.length; offset += 1) {
      samples[start + offset] = amplitude * (offset % 2 === 0 ? 1 : -1);
    }
  }
  return { samples, sampleRate, durationSec };
}

test("automatic analysis estimates tempo and creates reviewed phrase/hot cue suggestions", () => {
  const track = createBeatTrack();
  const result = analyzeTrack(track.samples, track.sampleRate, track.durationSec, "house");

  assert.ok(Math.abs(result.bpm - 120) < 3, `expected ~120 BPM, got ${result.bpm}`);
  assert.equal(result.phraseBars, 8);
  assert.ok(result.memoryCues.length >= 4);
  assert.ok(result.hotCues.length >= 4 && result.hotCues.length <= 8);
  assert.equal(result.hotCues[0].slot, "A");
  assert.equal(result.hotCues[0].label, "Intro");
  assert.ok(result.memoryCues.some((cue) => cue.label === "Drop / Peak"));
  assert.match(result.warning, /vocals and lyrics are not analyzed/);
});

test("genre profile changes only the label vocabulary for energy rises", () => {
  const track = createBeatTrack();
  const urbanResult = analyzeTrack(track.samples, track.sampleRate, track.durationSec, "rnb");
  assert.ok(urbanResult.memoryCues.some((cue) => cue.label === "Hook / Chorus"));
  assert.ok(urbanResult.memoryCues.every((cue) => cue.positionSec < track.durationSec));
});

test("silent and too-short audio return explicit analysis errors", () => {
  assert.throws(
    () => analyzeTrack(new Float32Array(8000 * 30), 8000, 30),
    /No stable beat pulse/,
  );
  assert.throws(
    () => analyzeTrack(new Float32Array(8000 * 5), 8000, 5),
    /too short/,
  );
});
