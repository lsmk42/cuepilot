const MIN_BPM = 55;
const MAX_BPM = 180;
const PHRASE_BEATS = 32;
const MIN_DURATION_SECONDS = 12;

function median(values) {
  if (!values.length) {
    return 0;
  }
  const sorted = [...values].sort((left, right) => left - right);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2
    ? sorted[middle]
    : (sorted[middle - 1] + sorted[middle]) / 2;
}

function getAudioFeatures(samples, sampleRate) {
  const frameSize = Math.max(256, Math.round(sampleRate * 0.025));
  const hopSize = Math.max(128, Math.round(sampleRate / 80));
  const frameCount = Math.floor((samples.length - frameSize) / hopSize) + 1;
  const rms = new Float32Array(Math.max(0, frameCount));

  for (let frame = 0; frame < frameCount; frame += 1) {
    const start = frame * hopSize;
    let sumSquares = 0;
    for (let sample = start; sample < start + frameSize; sample += 1) {
      const value = samples[sample];
      sumSquares += value * value;
    }
    rms[frame] = Math.sqrt(sumSquares / frameSize);
  }

  const onset = new Float32Array(rms.length);
  let onsetMean = 0;
  for (let frame = 1; frame < rms.length; frame += 1) {
    onset[frame] = Math.max(0, rms[frame] - rms[frame - 1]);
    onsetMean += onset[frame];
  }
  onsetMean /= Math.max(1, onset.length - 1);

  return { rms, onset, onsetMean, hopSize };
}

function estimateTempo(onset, onsetMean, sampleRate, hopSize) {
  const framesPerSecond = sampleRate / hopSize;
  const shortestLag = Math.max(1, Math.floor((framesPerSecond * 60) / MAX_BPM));
  const longestLag = Math.ceil((framesPerSecond * 60) / MIN_BPM);
  let best = { lag: 0, score: 0 };

  for (let lag = shortestLag; lag <= longestLag && lag < onset.length / 2; lag += 1) {
    let covariance = 0;
    let leftPower = 0;
    let rightPower = 0;
    for (let frame = lag; frame < onset.length; frame += 1) {
      const current = onset[frame] - onsetMean;
      const previous = onset[frame - lag] - onsetMean;
      covariance += current * previous;
      leftPower += current * current;
      rightPower += previous * previous;
    }
    const denominator = Math.sqrt(leftPower * rightPower);
    const score = denominator > 0 ? covariance / denominator : 0;
    if (score > best.score) {
      best = { lag, score };
    }
  }

  if (!best.lag || best.score < 0.08) {
    throw new Error("No stable beat pulse was found. Add cues manually for this track.");
  }

  const beatSeconds = (best.lag * hopSize) / sampleRate;
  const bpm = 60 / beatSeconds;
  let bestPhase = 0;
  let bestPhaseScore = -1;
  for (let phase = 0; phase < best.lag; phase += 1) {
    let phaseScore = 0;
    for (let frame = phase; frame < onset.length; frame += best.lag) {
      phaseScore += onset[frame];
    }
    if (phaseScore > bestPhaseScore) {
      bestPhase = phase;
      bestPhaseScore = phaseScore;
    }
  }

  return {
    bpm: Math.round(bpm * 10) / 10,
    beatSeconds,
    phaseSeconds: (bestPhase * hopSize) / sampleRate,
    score: best.score,
  };
}

function phraseEnergies(rms, hopSize, sampleRate, durationSec, phraseSeconds) {
  const energies = [];
  const frameSeconds = hopSize / sampleRate;
  const phraseCount = Math.ceil(durationSec / phraseSeconds);

  for (let phrase = 0; phrase < phraseCount; phrase += 1) {
    const startFrame = Math.floor((phrase * phraseSeconds) / frameSeconds);
    const endFrame = Math.min(
      rms.length,
      Math.max(startFrame + 1, Math.floor(((phrase + 1) * phraseSeconds) / frameSeconds)),
    );
    let total = 0;
    let count = 0;
    for (let frame = startFrame; frame < endFrame; frame += 1) {
      total += rms[frame];
      count += 1;
    }
    energies.push(count ? total / count : 0);
  }
  return energies;
}

function riseLabel(profile) {
  if (profile === "house") {
    return "Drop / Peak";
  }
  if (["rnb", "hip-hop", "pop", "afrobeats"].includes(profile)) {
    return "Hook / Chorus";
  }
  return "Energy rise";
}

function transitionConfidence(ratio, tempoScore) {
  if (ratio >= 1.7 && tempoScore >= 0.2) {
    return "high";
  }
  if (ratio >= 1.3 && tempoScore >= 0.12) {
    return "medium";
  }
  return "low";
}

function cuePosition(phraseIndex, phraseSeconds, durationSec) {
  return Math.max(0, Math.min(
    durationSec,
    Math.round(phraseIndex * phraseSeconds * 10) / 10,
  ));
}

function buildMemoryCues(phraseCount, phraseSeconds, durationSec, labels, transitions) {
  const cues = [];
  for (let phrase = 0; phrase < phraseCount; phrase += 1) {
    const positionSec = cuePosition(phrase, phraseSeconds, durationSec);
    if (phrase > 0 && durationSec - positionSec < 6) {
      continue;
    }
    const transition = transitions.get(phrase);
    const label = labels.get(phrase) ?? `Section ${phrase + 1}`;
    cues.push({
      kind: "memory",
      positionSec,
      label,
      reason: transition?.reason ?? (phrase === 0
        ? "Track start."
        : "Approximate 8-bar phrase boundary from the estimated tempo."),
      confidence: transition?.confidence ?? (phrase === 0 ? "medium" : "low"),
    });
  }
  return cues;
}

function chooseHotCueIndices(phraseCount, energies, transitions) {
  const priorities = new Map();
  const add = (phrase, priority, label, reason, confidence = "medium") => {
    if (phrase < 0 || phrase >= phraseCount) {
      return;
    }
    const current = priorities.get(phrase);
    if (!current || current.priority < priority) {
      priorities.set(phrase, { priority, label, reason, confidence });
    }
  };

  add(0, 100, "Intro", "Start of track.", "medium");
  for (const [phrase, transition] of transitions) {
    add(phrase, transition.priority, transition.label, transition.reason, transition.confidence);
    if (transition.buildPhrase !== undefined) {
      add(
        transition.buildPhrase,
        transition.priority - 1,
        "Build",
        "Energy rises across phrases before the next section.",
        transition.confidence,
      );
    }
  }
  if (phraseCount > 1) {
    add(phraseCount - 1, 80, "Outro", "Start of the final estimated phrase.", "low");
  }

  const targetCount = Math.min(8, phraseCount, Math.max(3, Math.min(6, phraseCount)));
  while (priorities.size < targetCount) {
    let bestPhrase = -1;
    let bestScore = Number.NEGATIVE_INFINITY;
    for (let phrase = 1; phrase < phraseCount; phrase += 1) {
      if (priorities.has(phrase)) {
        continue;
      }
      const nearestSelected = Math.min(...[...priorities.keys()].map((index) => Math.abs(index - phrase)));
      const energy = energies[phrase] ?? 0;
      const score = nearestSelected + energy;
      if (score > bestScore) {
        bestPhrase = phrase;
        bestScore = score;
      }
    }
    if (bestPhrase < 0) {
      break;
    }
    add(
      bestPhrase,
      1,
      `Phrase ${bestPhrase + 1}`,
      "Suggested performance jump at an estimated phrase boundary.",
      "low",
    );
  }

  return [...priorities.entries()]
    .sort(([, left], [, right]) => right.priority - left.priority)
    .slice(0, 8)
    .sort(([left], [right]) => left - right)
    .map(([phrase, cue]) => ({ phrase, ...cue }));
}

export function analyzeTrack(samples, sampleRate, durationSec, profile = "mixed") {
  if (!(samples instanceof Float32Array) || !Number.isFinite(sampleRate) || sampleRate <= 0) {
    throw new Error("Audio data could not be analyzed.");
  }
  if (!Number.isFinite(durationSec) || durationSec < MIN_DURATION_SECONDS) {
    throw new Error("Track is too short for automatic phrase analysis.");
  }

  const { rms, onset, onsetMean, hopSize } = getAudioFeatures(samples, sampleRate);
  if (rms.length < 100) {
    throw new Error("Track is too short for automatic phrase analysis.");
  }
  const tempo = estimateTempo(onset, onsetMean, sampleRate, hopSize);
  const phraseSeconds = tempo.beatSeconds * PHRASE_BEATS;
  const energies = phraseEnergies(rms, hopSize, sampleRate, durationSec, phraseSeconds);
  const typicalEnergy = median(energies.filter((energy) => energy > 0));
  const labels = new Map([[0, "Intro"]]);
  const transitions = new Map();

  for (let phrase = 1; phrase < energies.length; phrase += 1) {
    const previous = energies[phrase - 1];
    const current = energies[phrase];
    if (previous <= 0 || current <= 0 || typicalEnergy <= 0) {
      continue;
    }
    const ratio = current / previous;
    if (ratio >= 1.3 && current >= typicalEnergy * 0.85) {
      const label = riseLabel(profile);
      const transition = {
        label,
        reason: `Sustained energy rise at an estimated phrase boundary (${ratio.toFixed(1)}×).`,
        confidence: transitionConfidence(ratio, tempo.score),
        priority: 90 + Math.min(20, ratio * 5),
      };
      const previousPhrase = energies[phrase - 1];
      const earlierPhrase = energies[phrase - 2] ?? previousPhrase;
      if (previousPhrase > earlierPhrase * 1.08) {
        transition.buildPhrase = phrase - 1;
        labels.set(phrase - 1, "Build");
      }
      transitions.set(phrase, transition);
      labels.set(phrase, label);
    } else if (ratio <= 0.72 && previous >= typicalEnergy * 0.95) {
      const transition = {
        label: "Breakdown / Bridge",
        reason: `Sustained energy drop at an estimated phrase boundary (${ratio.toFixed(1)}×).`,
        confidence: transitionConfidence(1 / ratio, tempo.score),
        priority: 80 + Math.min(20, (1 / ratio) * 5),
      };
      transitions.set(phrase, transition);
      labels.set(phrase, transition.label);
    }
  }

  const phraseCount = energies.length;
  if (phraseCount > 1) {
    const outroPhrase = phraseCount - 1;
    if (!transitions.has(outroPhrase)) {
      labels.set(outroPhrase, "Outro");
    }
  }

  const memoryCues = buildMemoryCues(
    phraseCount,
    phraseSeconds,
    durationSec,
    labels,
    transitions,
  );
  const hotCueCandidates = chooseHotCueIndices(phraseCount, energies, transitions);
  const hotCues = hotCueCandidates.map((candidate, index) => ({
    kind: "hot",
    slot: String.fromCharCode(65 + index),
    positionSec: cuePosition(candidate.phrase, phraseSeconds, durationSec),
    label: candidate.label,
    reason: candidate.reason,
    confidence: candidate.confidence,
  }));

  return {
    bpm: tempo.bpm,
    tempoScore: tempo.score,
    phraseSeconds,
    phraseBars: PHRASE_BEATS / 4,
    profile,
    memoryCues,
    hotCues,
    warning: "Assumes 4/4. Phrase timing and section names are estimates from beat and energy changes; vocals and lyrics are not analyzed.",
  };
}
