function cleanLabel(label) {
  return label
    .trim()
    .replace(/[_-]+/g, " ")
    .replace(/\s+/g, " ")
    .replace(/\b[a-z]/g, (letter) => letter.toUpperCase());
}

function alignToDownbeat(positionSec, downbeats) {
  let nearest = null;
  let distance = Number.POSITIVE_INFINITY;
  for (const downbeat of downbeats) {
    const currentDistance = Math.abs(downbeat - positionSec);
    if (currentDistance < distance) {
      nearest = downbeat;
      distance = currentDistance;
    }
  }
  return distance <= 0.75 ? nearest : positionSec;
}

function hotCuePriority(segment, index) {
  if (index === 0) {
    return 120;
  }
  const label = segment.label.toLowerCase();
  if (/(chorus|hook|drop|peak)/.test(label)) {
    return 100;
  }
  if (/(bridge|breakdown)/.test(label)) {
    return 85;
  }
  if (label.includes("outro")) {
    return 75;
  }
  if (label.includes("intro")) {
    return 70;
  }
  if (label.includes("verse")) {
    return 60;
  }
  return 40;
}

export function createAiCueDrafts(result, durationSec) {
  if (
    !result ||
    !Number.isFinite(result.bpm) ||
    result.bpm <= 0 ||
    !Number.isFinite(durationSec) ||
    durationSec <= 0 ||
    !Array.isArray(result.segments) ||
    !result.segments.length ||
    !Array.isArray(result.downbeats)
  ) {
    throw new Error("The local AI model returned incomplete track analysis.");
  }

  const downbeats = result.downbeats.filter(
    (time) => Number.isFinite(time) && time >= 0 && time <= durationSec,
  );
  const segments = result.segments.map((segment) => {
    if (
      !segment ||
      !Number.isFinite(segment.start) ||
      !Number.isFinite(segment.end) ||
      segment.start < 0 ||
      segment.end <= segment.start ||
      segment.start > durationSec ||
      typeof segment.label !== "string" ||
      !segment.label.trim()
    ) {
      throw new Error("The local AI model returned an invalid section boundary.");
    }
    return {
      start: Math.min(segment.start, durationSec),
      end: Math.min(segment.end, durationSec),
      label: cleanLabel(segment.label),
    };
  }).filter((segment) => segment.end - segment.start >= 1)
    .sort((left, right) => left.start - right.start);
  if (!segments.length) {
    throw new Error("The local AI model did not return usable section boundaries.");
  }

  const positioned = segments.map((segment) => ({
    ...segment,
    positionSec: Math.round(alignToDownbeat(segment.start, downbeats) * 10) / 10,
  }));
  const memoryCues = positioned
    .filter((segment, index) =>
      index === 0 || segment.positionSec - positioned[index - 1].positionSec >= 1)
    .map((segment) => ({
      kind: "memory",
      positionSec: segment.positionSec,
      label: segment.label,
      reason: `Local AI detected a ${segment.label} section boundary.`,
      method: "local-ai",
    }));

  const hotCues = positioned
    .map((segment, index) => ({ ...segment, priority: hotCuePriority(segment, index) }))
    .sort((left, right) => right.priority - left.priority || left.positionSec - right.positionSec)
    .filter((segment, index, candidates) =>
      candidates.findIndex((other) => Math.abs(other.positionSec - segment.positionSec) < 1) === index)
    .slice(0, 8)
    .sort((left, right) => left.positionSec - right.positionSec)
    .map((segment, index) => ({
      kind: "hot",
      slot: String.fromCharCode(65 + index),
      positionSec: segment.positionSec,
      label: segment.label,
      reason: `Local AI selected this ${segment.label} section as a performance cue.`,
      method: "local-ai",
    }));

  return [...memoryCues, ...hotCues];
}
