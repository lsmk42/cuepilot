export const HOT_CUE_SLOTS = Object.freeze(["A", "B", "C", "D", "E", "F", "G", "H"]);
export const PROJECT_FORMAT = "cuepilot-project";
export const PROJECT_VERSION = 1;
const LEGACY_PROJECT_FORMAT = "cuebatch-project";
const CUE_METHODS = new Set(["heuristic", "local-ai"]);

export function getNextHotCueSlot(cues) {
  const usedSlots = new Set(
    cues.filter((cue) => cue.kind === "hot").map((cue) => cue.slot),
  );
  return HOT_CUE_SLOTS.find((slot) => !usedSlots.has(slot)) ?? null;
}

export function mergeAutoCues(existingCues, proposedCues) {
  const manualCues = existingCues.filter((cue) => cue.source !== "auto");
  const generatedCues = [];
  const usedSlots = new Set(
    manualCues.filter((cue) => cue.kind === "hot").map((cue) => cue.slot),
  );

  for (const cue of proposedCues) {
    if (cue.kind === "hot") {
      const nextSlot = HOT_CUE_SLOTS.find((slot) => !usedSlots.has(slot));
      if (!nextSlot) {
        continue;
      }
      usedSlots.add(nextSlot);
      generatedCues.push({ ...cue, slot: nextSlot, source: "auto" });
    } else {
      generatedCues.push({ ...cue, source: "auto" });
    }
  }

  return [...manualCues, ...generatedCues];
}

export function validateCueDraft({ kind, positionSec, label, slot, cues, durationSec }) {
  if (kind !== "memory" && kind !== "hot") {
    throw new Error("Choose a memory cue or hot cue.");
  }
  if (!Number.isFinite(positionSec) || positionSec < 0) {
    throw new Error("Cue position must be a valid time at or after 0.");
  }
  if (Number.isFinite(durationSec) && positionSec > durationSec) {
    throw new Error("Cue position cannot be beyond the end of the track.");
  }

  const cleanLabel = typeof label === "string" ? label.trim() : "";
  if (!cleanLabel) {
    throw new Error("Enter a label for this cue.");
  }
  if (cleanLabel.length > 80) {
    throw new Error("Cue labels must be 80 characters or fewer.");
  }

  if (kind === "hot") {
    if (!HOT_CUE_SLOTS.includes(slot)) {
      throw new Error("Choose a hot-cue slot from A to H.");
    }
    if (cues.some((cue) => cue.kind === "hot" && cue.slot === slot)) {
      throw new Error(`Hot-cue slot ${slot} is already in use on this track.`);
    }
  }

  return {
    kind,
    positionSec,
    label: cleanLabel,
    ...(kind === "hot" ? { slot } : {}),
  };
}

export function makeProjectSnapshot(tracks, exportedAt = new Date().toISOString()) {
  return {
    format: PROJECT_FORMAT,
    version: PROJECT_VERSION,
    exportedAt,
    tracks: tracks.map((track) => ({
      fileName: track.fileName,
      name: track.name,
      sizeBytes: track.sizeBytes,
      durationSec: Number.isFinite(track.durationSec) ? track.durationSec : null,
      cues: track.cues.map((cue) => ({
        id: cue.id,
        kind: cue.kind,
        positionSec: cue.positionSec,
        label: cue.label,
        ...(cue.source === "auto" ? { source: "auto" } : {}),
        ...(cue.method ? { method: cue.method } : {}),
        ...(cue.reason ? { reason: cue.reason } : {}),
        ...(cue.confidence ? { confidence: cue.confidence } : {}),
        ...(cue.kind === "hot" ? { slot: cue.slot } : {}),
      })),
    })),
  };
}

export function serializeProject(tracks, exportedAt) {
  return JSON.stringify(makeProjectSnapshot(tracks, exportedAt), null, 2);
}

export function parseProject(text) {
  let project;
  try {
    project = JSON.parse(text);
  } catch {
    throw new Error("This file is not valid JSON.");
  }

  if (
    project === null ||
    typeof project !== "object" ||
    (project.format !== PROJECT_FORMAT && project.format !== LEGACY_PROJECT_FORMAT) ||
    project.version !== PROJECT_VERSION ||
    !Array.isArray(project.tracks)
  ) {
    throw new Error("This is not a supported CuePilot project file.");
  }

  const tracks = project.tracks.map((track, trackIndex) => {
    if (
      track === null ||
      typeof track !== "object" ||
      typeof track.fileName !== "string" ||
      !track.fileName.trim() ||
      typeof track.name !== "string" ||
      !Number.isFinite(track.sizeBytes) ||
      track.sizeBytes < 0 ||
      (track.durationSec !== null &&
        (!Number.isFinite(track.durationSec) || track.durationSec < 0)) ||
      !Array.isArray(track.cues)
    ) {
      throw new Error(`Track ${trackIndex + 1} has invalid project data.`);
    }

    const ids = new Set();
    const validatedCues = [];
    for (const [cueIndex, cue] of track.cues.entries()) {
      if (
        cue === null ||
        typeof cue !== "object" ||
        typeof cue.id !== "string" ||
        !cue.id ||
        ids.has(cue.id)
      ) {
        throw new Error(`Track ${trackIndex + 1}, cue ${cueIndex + 1} has an invalid ID.`);
      }
      ids.add(cue.id);

      const validated = validateCueDraft({
        kind: cue.kind,
        positionSec: cue.positionSec,
        label: cue.label,
        slot: cue.slot,
        cues: validatedCues,
        durationSec: track.durationSec ?? Number.POSITIVE_INFINITY,
      });
      if (cue.source !== undefined && cue.source !== "auto" && cue.source !== "manual") {
        throw new Error(`Track ${trackIndex + 1}, cue ${cueIndex + 1} has an invalid source.`);
      }
      if (cue.method !== undefined && !CUE_METHODS.has(cue.method)) {
        throw new Error(`Track ${trackIndex + 1}, cue ${cueIndex + 1} has an invalid analysis method.`);
      }
      if (cue.reason !== undefined && typeof cue.reason !== "string") {
        throw new Error(`Track ${trackIndex + 1}, cue ${cueIndex + 1} has an invalid explanation.`);
      }
      if (
        cue.confidence !== undefined &&
        !["low", "medium", "high"].includes(cue.confidence)
      ) {
        throw new Error(`Track ${trackIndex + 1}, cue ${cueIndex + 1} has invalid confidence.`);
      }
      validatedCues.push({
        id: cue.id,
        ...validated,
        ...(cue.source === "auto" ? { source: "auto" } : {}),
        ...(cue.method ? { method: cue.method } : {}),
        ...(cue.reason ? { reason: cue.reason } : {}),
        ...(cue.confidence ? { confidence: cue.confidence } : {}),
      });
    }

    return {
      fileName: track.fileName,
      name: track.name,
      sizeBytes: track.sizeBytes,
      durationSec: track.durationSec,
      cues: validatedCues,
    };
  });

  return tracks;
}
