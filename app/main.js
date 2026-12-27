import { analyzeTrack } from "./analyzer.js";
import { getTracksToAnalyze } from "./analysis-queue.js";
import { createAiCueDrafts } from "./ai-cues.js";
import {
  HOT_CUE_SLOTS,
  PROJECT_FORMAT,
  PROJECT_VERSION,
  getNextHotCueSlot,
  mergeAutoCues,
  parseProject,
  serializeProject,
  validateCueDraft,
} from "./cues.js";
import { loadLocalSession, saveLocalSession } from "./local-session.js";

const AUDIO_EXTENSIONS = new Set([
  "mp3", "wav", "m4a", "aac", "aif", "aiff", "flac", "ogg", "opus",
]);
const HOT_COLORS = {
  A: "#c7f36b", B: "#66d8c3", C: "#80b4ff", D: "#bb9cff",
  E: "#ff9f76", F: "#ff7c87", G: "#f1ce64", H: "#d8e0d0",
};
const SECTION_COLORS = [
  ["intro", "#73d7c2"],
  ["verse", "#9b91f2"],
  ["hook", "#f388b7"],
  ["chorus", "#f388b7"],
  ["build", "#f1bc69"],
  ["drop", "#ff796c"],
  ["peak", "#ff796c"],
  ["break", "#78b7ed"],
  ["outro", "#a5af9c"],
];
const AI_LOG_LIMIT = 100;
const AI_LOG_HEARTBEAT_MS = 15_000;

const state = {
  tracks: [],
  selectedTrackId: null,
  waveformLoadId: 0,
  audioContext: null,
  isAnalyzing: false,
  analyzingMethod: null,
  aiAvailable: false,
  statusTimer: null,
  toastTimer: null,
  isRestoringSession: false,
  localSessionReady: false,
  sessionSaveQueue: Promise.resolve(),
  pendingAudioOperations: [],
};

const elements = {
  audioInput: document.querySelector("#audio-input"),
  projectInput: document.querySelector("#project-input"),
  addTracksButton: document.querySelector("#add-tracks-button"),
  emptyAddButton: document.querySelector("#empty-add-button"),
  dropZone: document.querySelector("#drop-zone"),
  trackList: document.querySelector("#track-list"),
  queueHeadingCount: document.querySelector("#queue-heading-count"),
  queueHint: document.querySelector("#queue-hint"),
  clearQueueButton: document.querySelector("#clear-queue-button"),
  emptyStudio: document.querySelector("#empty-studio"),
  studioContent: document.querySelector("#studio-content"),
  currentTrackName: document.querySelector("#current-track-name"),
  currentTrackFile: document.querySelector("#current-track-file"),
  removeTrackButton: document.querySelector("#remove-track-button"),
  audioPlayer: document.querySelector("#audio-player"),
  waveform: document.querySelector("#waveform"),
  waveformMessage: document.querySelector("#waveform-message"),
  waveformCueCount: document.querySelector("#waveform-cue-count"),
  cueKind: document.querySelector("#cue-kind"),
  hotSlotField: document.querySelector("#hot-slot-field"),
  hotCueSlot: document.querySelector("#hot-cue-slot"),
  cueLabel: document.querySelector("#cue-label"),
  addCueButton: document.querySelector("#add-cue-button"),
  cueTimePreview: document.querySelector("#cue-time-preview"),
  cueList: document.querySelector("#cue-list"),
  trackCueCount: document.querySelector("#track-cue-count"),
  hotCueCount: document.querySelector("#hot-cue-count"),
  trackCount: document.querySelector("#track-count"),
  cueCount: document.querySelector("#cue-count"),
  setLength: document.querySelector("#set-length"),
  genreProfile: document.querySelector("#genre-profile"),
  autoCueButton: document.querySelector("#auto-cue-button"),
  aiCueButton: document.querySelector("#ai-cue-button"),
  aiCueHelp: document.querySelector("#ai-cue-help"),
  aiLogList: document.querySelector("#ai-log-list"),
  aiLogEmpty: document.querySelector("#ai-log-empty"),
  clearAiLogButton: document.querySelector("#clear-ai-log-button"),
  analysisNote: document.querySelector("#analysis-note"),
  toastRegion: document.querySelector("#toast-region"),
  statusMessage: document.querySelector("#status-message"),
  openProjectButton: document.querySelector("#open-project-button"),
  exportProjectButton: document.querySelector("#export-project-button"),
  exportCsvButton: document.querySelector("#export-csv-button"),
  genreProfile: document.querySelector("#genre-profile"),
};

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (character) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
  })[character]);
}

function makeId() {
  if (typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

function formatTime(seconds) {
  if (!Number.isFinite(seconds) || seconds < 0) {
    return "0:00";
  }
  const wholeSeconds = Math.floor(seconds);
  const minutes = Math.floor(wholeSeconds / 60);
  return `${minutes}:${String(wholeSeconds % 60).padStart(2, "0")}`;
}

function getSelectedTrack() {
  return state.tracks.find((track) => track.id === state.selectedTrackId) ?? null;
}

function isAudioFile(file) {
  if (file.type.startsWith("audio/")) {
    return true;
  }
  const extension = file.name.split(".").pop()?.toLowerCase() ?? "";
  return AUDIO_EXTENSIONS.has(extension);
}

function showStatus(message, tone = "info") {
  window.clearTimeout(state.statusTimer);
  elements.statusMessage.textContent = message;
  elements.statusMessage.dataset.tone = tone;
  if (message) {
    state.statusTimer = window.setTimeout(() => {
      elements.statusMessage.textContent = "";
      elements.statusMessage.dataset.tone = "info";
    }, 6500);
  }
}

function showToast(title, message, tone) {
  window.clearTimeout(state.toastTimer);
  const toast = document.createElement("section");
  toast.className = "toast";
  toast.dataset.tone = tone;
  toast.setAttribute("role", tone === "error" ? "alert" : "status");

  const icon = document.createElement("span");
  icon.className = "toast-icon";
  icon.setAttribute("aria-hidden", "true");
  icon.textContent = tone === "success" ? "✓" : tone === "warning" ? "!" : "×";

  const content = document.createElement("div");
  content.className = "toast-content";
  const heading = document.createElement("strong");
  heading.className = "toast-title";
  heading.textContent = title;
  const detail = document.createElement("p");
  detail.className = "toast-detail";
  detail.textContent = message;
  content.append(heading, detail);

  const dismissButton = document.createElement("button");
  dismissButton.className = "toast-dismiss";
  dismissButton.type = "button";
  dismissButton.setAttribute("aria-label", "Dismiss notification");
  dismissButton.textContent = "×";
  const dismiss = () => {
    window.clearTimeout(state.toastTimer);
    toast.remove();
  };
  dismissButton.addEventListener("click", dismiss, { once: true });

  toast.append(icon, content, dismissButton);
  elements.toastRegion.replaceChildren(toast);
  const duration = tone === "error" ? 15_000 : tone === "warning" ? 12_000 : 7_000;
  state.toastTimer = window.setTimeout(dismiss, duration);
}

function appendAiLog(message, tone = "info") {
  const loggedAt = new Date();
  const item = document.createElement("li");
  item.className = "ai-log-entry";
  item.dataset.tone = tone;

  const time = document.createElement("time");
  time.dateTime = loggedAt.toISOString();
  time.textContent = loggedAt.toLocaleTimeString();

  const detail = document.createElement("span");
  detail.textContent = message;
  item.append(time, detail);
  elements.aiLogList.append(item);

  while (elements.aiLogList.children.length > AI_LOG_LIMIT) {
    elements.aiLogList.firstElementChild.remove();
  }
  elements.aiLogEmpty.hidden = true;
  elements.clearAiLogButton.disabled = false;
  elements.aiLogList.scrollTop = elements.aiLogList.scrollHeight;
}

function clearAiLog() {
  elements.aiLogList.replaceChildren();
  elements.aiLogEmpty.hidden = false;
  elements.clearAiLogButton.disabled = true;
}

function formatElapsed(milliseconds) {
  const totalSeconds = Math.floor(milliseconds / 1000);
  const minutes = Math.floor(totalSeconds / 60);
  return `${String(minutes).padStart(2, "0")}:${String(totalSeconds % 60).padStart(2, "0")}`;
}

function sectionColor(label) {
  return SECTION_COLORS.find(([key]) => label.toLowerCase().includes(key))?.[1] ?? "#a5af9c";
}

function sectionCategory(label) {
  const normalized = label.toLowerCase();
  return SECTION_COLORS.find(([key]) => normalized.includes(key))?.[0] ?? "other";
}

function cueColor(cue) {
  return cue.kind === "hot" ? HOT_COLORS[cue.slot] : sectionColor(cue.label);
}

function totalCueCount() {
  return state.tracks.reduce((total, track) => total + track.cues.length, 0);
}

function formatSetLength(seconds) {
  if (!seconds) {
    return "—";
  }
  const minutes = Math.round(seconds / 60);
  if (minutes === 0) {
    return "<1 min";
  }
  const hours = Math.floor(minutes / 60);
  const remainingMinutes = minutes % 60;
  return hours ? `${hours}h ${remainingMinutes}m` : `${minutes} min`;
}

function updateSummary() {
  const totalDuration = state.tracks.reduce(
    (total, track) => total + (Number.isFinite(track.durationSec) ? track.durationSec : 0),
    0,
  );
  elements.trackCount.textContent = String(state.tracks.length);
  elements.cueCount.textContent = String(totalCueCount());
  elements.setLength.textContent = formatSetLength(totalDuration);
  elements.queueHeadingCount.textContent = String(state.tracks.length);
  elements.queueHint.textContent = state.tracks.length
    ? `${state.tracks.length} track${state.tracks.length === 1 ? "" : "s"} · auto-saved locally`
    : "Session auto-saves in this browser";
  elements.clearQueueButton.hidden = state.tracks.length === 0;
  elements.addTracksButton.disabled = state.isRestoringSession;
  elements.emptyAddButton.disabled = state.isRestoringSession;
  elements.dropZone.disabled = state.isRestoringSession;
  elements.audioInput.disabled = state.isRestoringSession;
  elements.openProjectButton.disabled = state.isRestoringSession;
  elements.exportProjectButton.disabled = state.tracks.length === 0;
  elements.exportCsvButton.disabled = state.tracks.length === 0;
  elements.autoCueButton.disabled =
    state.isAnalyzing || !state.tracks.some((track) => track.file);
  elements.autoCueButton.textContent = state.isAnalyzing
    && state.analyzingMethod === "heuristic"
    ? "Analyzing queue…"
    : "✳ Auto-cue queue";
  elements.aiCueButton.disabled =
    state.isAnalyzing || !state.aiAvailable || !state.tracks.some((track) => track.file);
  elements.aiCueButton.textContent = state.isAnalyzing
    && state.analyzingMethod === "local-ai"
    ? "Analyzing with local AI…"
    : "✦ Auto-cue with local AI";
}

function renderQueue() {
  elements.trackList.innerHTML = state.tracks.map((track, index) => {
    const selected = track.id === state.selectedTrackId;
    const relinkMessage = track.analysisError
      ? "Analysis needs review"
      : track.analysis
        ? `~${track.analysis.bpm} BPM`
        : track.file
          ? formatTime(track.durationSec)
          : "Audio not linked";
    return `
      <li class="track-row${selected ? " is-selected" : ""}">
        <button class="track-select" type="button" data-action="select-track" data-track-id="${escapeHtml(track.id)}" aria-pressed="${selected}">
          <span class="track-index">${String(index + 1).padStart(2, "0")}</span>
          <span class="track-row-copy">
            <span class="track-row-name">${escapeHtml(track.name)}</span>
            <span class="track-row-meta">${escapeHtml(relinkMessage)} · <span class="track-row-cue-count">${track.cues.length} cues${track.cues.some((cue) => cue.source === "auto") ? " · auto" : ""}</span></span>
          </span>
        </button>
        <button class="queue-remove" type="button" data-action="remove-track" data-track-id="${escapeHtml(track.id)}" aria-label="Remove ${escapeHtml(track.name)}">×</button>
      </li>`;
  }).join("");
}

function renderCueList(track) {
  const sortedCues = [...track.cues].sort((left, right) => left.positionSec - right.positionSec);
  const hotCount = track.cues.filter((cue) => cue.kind === "hot").length;
  elements.hotCueCount.textContent = String(hotCount);
  elements.waveformCueCount.textContent = `${track.cues.length} marker${track.cues.length === 1 ? "" : "s"}`;
  elements.trackCueCount.textContent = track.cues.length
    ? `${track.cues.length} cue${track.cues.length === 1 ? "" : "s"}`
    : "No cues yet";

  if (!sortedCues.length) {
    elements.cueList.innerHTML = '<div class="cue-empty">No cues yet. Play the track, pause at a useful moment, and add one above.</div>';
    return;
  }

  elements.cueList.innerHTML = sortedCues.map((cue) => {
    const tag = cue.kind === "hot" ? `HOT ${cue.slot}` : "MEMORY";
    const cueOrigin = cue.source !== "auto"
      ? cue.kind
      : cue.method === "local-ai"
        ? "LOCAL AI · model"
        : `AUTO · ${cue.confidence ?? "estimate"}`;
    return `
      <div class="cue-row" data-cue-id="${escapeHtml(cue.id)}" data-cue-kind="${cue.kind}" data-cue-source="${cue.source === "auto" ? "auto" : "manual"}" data-cue-slot="${cue.kind === "hot" ? cue.slot : ""}" data-cue-category="${cue.kind === "memory" ? sectionCategory(cue.label) : ""}" title="${escapeHtml(cue.reason ?? "")}">
        <span class="cue-badge">${cue.kind === "hot" ? escapeHtml(cue.slot) : "M"}</span>
        <span class="cue-kind-label">${escapeHtml(tag)}<small>${escapeHtml(cueOrigin)}</small></span>
        <input class="cue-rename" type="text" maxlength="80" value="${escapeHtml(cue.label)}" aria-label="Cue label">
        <span class="cue-time">${formatTime(cue.positionSec)}</span>
        <button class="cue-delete" type="button" data-action="remove-cue" data-cue-id="${escapeHtml(cue.id)}" aria-label="Remove cue ${escapeHtml(cue.label)}">×</button>
      </div>`;
  }).join("");
}

function renderSlotOptions(track) {
  const selectedSlot = elements.hotCueSlot.value;
  const usedSlots = new Set(track.cues.filter((cue) => cue.kind === "hot").map((cue) => cue.slot));
  elements.hotCueSlot.innerHTML = HOT_CUE_SLOTS.map((slot) => {
    const used = usedSlots.has(slot);
    return `<option value="${slot}" ${used ? "disabled" : ""}>${slot}${used ? " — in use" : ""}</option>`;
  }).join("");
  if (selectedSlot && !usedSlots.has(selectedSlot)) {
    elements.hotCueSlot.value = selectedSlot;
  } else {
    elements.hotCueSlot.value = getNextHotCueSlot(track.cues) ?? HOT_CUE_SLOTS[0];
  }
  elements.hotCueSlot.disabled = !getNextHotCueSlot(track.cues);
  elements.addCueButton.disabled = !track.file ||
    (elements.cueKind.value === "hot" && !getNextHotCueSlot(track.cues));
}

function renderCurrentTrack() {
  const track = getSelectedTrack();
  elements.emptyStudio.hidden = Boolean(track);
  elements.studioContent.hidden = !track;
  if (!track) {
    elements.audioPlayer.removeAttribute("src");
    elements.audioPlayer.load();
    drawWaveform(null);
    return;
  }

  elements.currentTrackName.textContent = track.name;
  elements.currentTrackFile.textContent = track.fileName;
  elements.removeTrackButton.disabled = false;
  elements.hotSlotField.hidden = elements.cueKind.value !== "hot";
  const generatedCount = track.cues.filter((cue) => cue.source === "auto").length;
  if (track.analysisError) {
    elements.analysisNote.hidden = false;
    elements.analysisNote.textContent =
      `${track.analysisError} Previously generated cues, if any, were left in place.`;
  } else if (track.analysis) {
    elements.analysisNote.hidden = false;
    elements.analysisNote.textContent = track.analysis.method === "local-ai"
      ? `Local AI estimate: ~${track.analysis.bpm} BPM · ${generatedCount} model suggestions. ${track.analysis.warning}`
      : `Auto-cue estimate: ~${track.analysis.bpm} BPM · ${track.analysis.profile} profile · ` +
        `${generatedCount} generated cues. ${track.analysis.warning}`;
  } else if (generatedCount) {
    elements.analysisNote.hidden = false;
    elements.analysisNote.textContent =
      `${generatedCount} saved automatic suggestions. Review their positions and labels before relying on them.`;
  } else {
    elements.analysisNote.hidden = true;
    elements.analysisNote.textContent = "";
  }

  if (elements.audioPlayer.dataset.trackId !== track.id) {
    elements.audioPlayer.dataset.trackId = track.id;
    if (track.url) {
      elements.audioPlayer.src = track.url;
      elements.audioPlayer.load();
      elements.waveformMessage.hidden = false;
      elements.waveformMessage.textContent = "Loading waveform…";
      loadWaveform(track);
    } else {
      elements.audioPlayer.removeAttribute("src");
      elements.audioPlayer.load();
      elements.waveformMessage.hidden = false;
      elements.waveformMessage.textContent = "Add the matching audio file to relink this track.";
      track.peaks = null;
      drawWaveform(track);
    }
  } else {
    drawWaveform(track);
  }
  renderSlotOptions(track);
  renderCueList(track);
  updateCueTimePreview();
}

function makeLocalSessionSnapshot() {
  return {
    version: 1,
    selectedTrackId: state.selectedTrackId,
    genreProfile: elements.genreProfile.value,
    tracks: state.tracks.map((track) => ({
      id: track.id,
      fileName: track.fileName,
      name: track.name,
      sizeBytes: track.sizeBytes,
      durationSec: Number.isFinite(track.durationSec) ? track.durationSec : null,
      cues: track.cues.map((cue) => ({ ...cue })),
      analysis: track.analysis ? { ...track.analysis } : null,
      analysisError: track.analysisError ?? null,
    })),
  };
}

function queueLocalSessionSave() {
  const snapshot = makeLocalSessionSnapshot();
  const audioOperations = [...state.pendingAudioOperations];
  const save = state.sessionSaveQueue.then(() =>
    saveLocalSession(snapshot, audioOperations),
  );
  state.sessionSaveQueue = save.catch(() => {});
  return save.then(() => {
    state.pendingAudioOperations = state.pendingAudioOperations.filter(
      (operation) => !audioOperations.includes(operation),
    );
    return true;
  }).catch((error) => {
    const message = error instanceof Error ? error.message : "Unknown local storage error.";
    showStatus(`Could not save this session in the browser: ${message}`, "error");
    return false;
  });
}

function restoreLocalSession(savedSession, audioFiles) {
  if (
    savedSession?.version !== 1 ||
    !Array.isArray(savedSession.tracks) ||
    !audioFiles ||
    typeof audioFiles.get !== "function"
  ) {
    throw new Error("The saved local session has an unsupported format.");
  }

  const ids = new Set();
  for (const track of savedSession.tracks) {
    if (typeof track.id !== "string" || !track.id || ids.has(track.id)) {
      throw new Error("The saved local session contains an invalid track ID.");
    }
    ids.add(track.id);
    if (
      track.analysis !== null &&
      (!track.analysis ||
        !Number.isFinite(track.analysis.bpm) ||
        !["heuristic", "local-ai"].includes(track.analysis.method) ||
        typeof track.analysis.warning !== "string")
    ) {
      throw new Error(`Saved analysis data for ${track.fileName} is invalid.`);
    }
    if (track.analysisError !== null && typeof track.analysisError !== "string") {
      throw new Error(`Saved error data for ${track.fileName} is invalid.`);
    }
  }

  const projectTracks = parseProject(JSON.stringify({
    format: PROJECT_FORMAT,
    version: PROJECT_VERSION,
    tracks: savedSession.tracks.map(({ id, analysis, analysisError, ...track }) => track),
  }));
  state.tracks = projectTracks.map((track, index) => {
    const savedTrack = savedSession.tracks[index];
    const file = audioFiles.get(savedTrack.id);
    const matchingFile = file &&
      typeof file.arrayBuffer === "function" &&
      file.name === track.fileName &&
      file.size === track.sizeBytes
      ? file
      : null;
    return {
      ...track,
      id: savedTrack.id,
      file: matchingFile,
      url: matchingFile ? URL.createObjectURL(matchingFile) : null,
      peaks: null,
      analysis: savedTrack.analysis ? { ...savedTrack.analysis } : null,
      analysisError: savedTrack.analysisError,
    };
  });

  const hasSelectedTrack = state.tracks.some(
    (track) => track.id === savedSession.selectedTrackId,
  );
  state.selectedTrackId = hasSelectedTrack
    ? savedSession.selectedTrackId
    : state.tracks[0]?.id ?? null;
  const validProfile = Array.from(elements.genreProfile.options)
    .some((option) => option.value === savedSession.genreProfile);
  elements.genreProfile.value = validProfile ? savedSession.genreProfile : "mixed";
}

function render() {
  renderQueue();
  updateSummary();
  renderCurrentTrack();
  if (state.localSessionReady) {
    return queueLocalSessionSave();
  }
  return Promise.resolve(false);
}

function drawWaveform(track) {
  const canvas = elements.waveform;
  const bounds = canvas.getBoundingClientRect();
  if (!bounds.width || !bounds.height) {
    return;
  }
  const scale = window.devicePixelRatio || 1;
  canvas.width = Math.round(bounds.width * scale);
  canvas.height = Math.round(bounds.height * scale);
  const context = canvas.getContext("2d");
  context.scale(scale, scale);
  const width = bounds.width;
  const height = bounds.height;
  context.clearRect(0, 0, width, height);

  const centerY = height / 2;
  context.strokeStyle = "#30372b";
  context.lineWidth = 1;
  context.beginPath();
  context.moveTo(0, centerY);
  context.lineTo(width, centerY);
  context.stroke();

  if (track?.peaks?.length) {
    const step = width / track.peaks.length;
    context.fillStyle = "#a7cb62";
    track.peaks.forEach((peak, index) => {
      const barHeight = Math.max(2, peak * (height * 0.83));
      context.globalAlpha = 0.35 + peak * 0.65;
      context.fillRect(index * step, centerY - barHeight / 2, Math.max(1, step * 0.66), barHeight);
    });
    context.globalAlpha = 1;
  } else if (track?.durationSec > 0) {
    context.fillStyle = "#333a2e";
    for (let index = 0; index < 120; index += 1) {
      const barHeight = 3 + ((index * 17) % 17);
      const x = (index / 120) * width;
      context.fillRect(x, centerY - barHeight / 2, Math.max(1, width / 240), barHeight);
    }
    context.globalAlpha = 0.3;
  }

  if (track?.durationSec > 0) {
    for (const cue of track.cues) {
      const x = Math.min(width - 1, (cue.positionSec / track.durationSec) * width);
      context.strokeStyle = cueColor(cue);
      context.fillStyle = cueColor(cue);
      context.lineWidth = cue.kind === "hot" ? 2 : 1;
      context.globalAlpha = cue.kind === "hot" ? 0.95 : 0.68;
      context.beginPath();
      context.moveTo(x, 0);
      context.lineTo(x, height);
      context.stroke();
      context.font = "9px monospace";
      context.fillText(cue.kind === "hot" ? cue.slot : "M", Math.min(x + 3, width - 12), 12);
    }
    context.globalAlpha = 1;

    const playheadX = (elements.audioPlayer.currentTime / track.durationSec) * width;
    context.strokeStyle = "#f4f5ed";
    context.lineWidth = 1;
    context.beginPath();
    context.moveTo(playheadX, 0);
    context.lineTo(playheadX, height);
    context.stroke();
  }
}

function updateCueTimePreview() {
  elements.cueTimePreview.textContent = `at ${formatTime(elements.audioPlayer.currentTime)}`;
}

function releaseTrack(track) {
  if (track.url) {
    URL.revokeObjectURL(track.url);
  }
}

function selectTrack(trackId) {
  if (state.selectedTrackId === trackId) {
    return;
  }
  state.selectedTrackId = trackId;
  render();
}

function removeTrack(trackId) {
  const index = state.tracks.findIndex((track) => track.id === trackId);
  if (index < 0) {
    return;
  }
  const [track] = state.tracks.splice(index, 1);
  releaseTrack(track);
  state.pendingAudioOperations.push({ type: "delete", id: trackId });
  if (state.selectedTrackId === trackId) {
    state.selectedTrackId = state.tracks[Math.min(index, state.tracks.length - 1)]?.id ?? null;
  }
  render();
  showStatus(`Removed ${track.name} from this session.`);
}

function getDisplayName(fileName) {
  return fileName.replace(/\.[^.]+$/, "").replace(/[_]+/g, " ").trim() || fileName;
}

async function addFiles(fileList) {
  const files = Array.from(fileList);
  const unsupported = files.filter((file) => !isAudioFile(file));
  const audioFiles = files.filter(isAudioFile);
  const audioOperations = [];
  let added = 0;
  let relinked = 0;

  for (const file of audioFiles) {
    const existingFile = state.tracks.find(
      (track) => track.file && track.fileName === file.name && track.sizeBytes === file.size,
    );
    if (existingFile) {
      continue;
    }

    const savedTrack = state.tracks.find(
      (track) => !track.file && track.fileName === file.name && track.sizeBytes === file.size,
    );
    if (savedTrack) {
      savedTrack.file = file;
      savedTrack.url = URL.createObjectURL(file);
      savedTrack.peaks = null;
      savedTrack.durationSec = null;
      audioOperations.push({ type: "put", id: savedTrack.id, file });
      if (state.selectedTrackId === savedTrack.id) {
        delete elements.audioPlayer.dataset.trackId;
      }
      relinked += 1;
      if (!state.selectedTrackId) {
        state.selectedTrackId = savedTrack.id;
      }
      continue;
    }

    const track = {
      id: makeId(),
      file,
      fileName: file.name,
      name: getDisplayName(file.name),
      sizeBytes: file.size,
      durationSec: null,
      cues: [],
      url: URL.createObjectURL(file),
      peaks: null,
    };
    state.tracks.push(track);
    audioOperations.push({ type: "put", id: track.id, file });
    added += 1;
    if (!state.selectedTrackId) {
      state.selectedTrackId = track.id;
    }
    readDuration(track);
  }

  state.pendingAudioOperations.push(...audioOperations);
  const saved = await render();
  if (added || relinked) {
    const parts = [];
    if (added) parts.push(`Added ${added} track${added === 1 ? "" : "s"}`);
    if (relinked) parts.push(`relinked ${relinked} saved track${relinked === 1 ? "" : "s"}`);
    if (saved) {
      showStatus(`${parts.join("; ")}. The session and audio are saved in this browser.`, "success");
    }
  }
  if (unsupported.length) {
    showStatus(`Skipped ${unsupported.length} unsupported file${unsupported.length === 1 ? "" : "s"}. Choose local audio files.`, "error");
  } else if (!added && !relinked && audioFiles.length) {
    showStatus("Those tracks are already in the queue.");
  }
}

function readDuration(track) {
  const metadataAudio = new Audio();
  metadataAudio.preload = "metadata";
  metadataAudio.src = track.url;
  metadataAudio.addEventListener("loadedmetadata", () => {
    if (!Number.isFinite(metadataAudio.duration)) {
      track.error = "The browser could not read this track's duration.";
      showStatus(`${track.fileName}: the browser could not read its duration.`, "error");
    } else {
      track.durationSec = metadataAudio.duration;
    }
    render();
    metadataAudio.removeAttribute("src");
  }, { once: true });
  metadataAudio.addEventListener("error", () => {
    track.error = "This browser could not read the audio format.";
    showStatus(`${track.fileName}: this browser could not read the audio format.`, "error");
    metadataAudio.removeAttribute("src");
    render();
  }, { once: true });
}

async function loadWaveform(track) {
  const requestId = ++state.waveformLoadId;
  if (!track.file) {
    return;
  }
  elements.waveformMessage.hidden = false;
  elements.waveformMessage.textContent = "Reading audio locally…";
  let audioContext;
  try {
    const AudioContextClass = window.AudioContext ?? window.webkitAudioContext;
    if (!AudioContextClass) {
      throw new Error("This browser does not support local waveform analysis.");
    }
    audioContext = new AudioContextClass();
    state.audioContext = audioContext;
    const fileData = await track.file.arrayBuffer();
    const audioBuffer = await audioContext.decodeAudioData(fileData);
    const channel = audioBuffer.getChannelData(0);
    const binCount = 1800;
    const peaks = new Float32Array(binCount);
    for (let bin = 0; bin < binCount; bin += 1) {
      const start = Math.floor((bin / binCount) * channel.length);
      const end = Math.max(start + 1, Math.floor(((bin + 1) / binCount) * channel.length));
      let peak = 0;
      for (let sample = start; sample < end; sample += 1) {
        peak = Math.max(peak, Math.abs(channel[sample]));
      }
      peaks[bin] = peak;
    }
    track.peaks = peaks;
    track.durationSec = audioBuffer.duration;
    if (requestId === state.waveformLoadId && getSelectedTrack()?.id === track.id) {
      elements.waveformMessage.hidden = true;
      render();
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown audio decode error.";
    if (requestId === state.waveformLoadId && getSelectedTrack()?.id === track.id) {
      elements.waveformMessage.hidden = false;
      elements.waveformMessage.textContent = "Waveform unavailable. You can still use the audio player and cues.";
      drawWaveform(track);
      showStatus(`${track.fileName}: ${message}`, "error");
    }
  } finally {
    if (audioContext && audioContext.state !== "closed") {
      await audioContext.close();
    }
    if (state.audioContext === audioContext) {
      state.audioContext = null;
    }
  }
}

async function analyzeFile(track, profile) {
  const AudioContextClass = window.AudioContext ?? window.webkitAudioContext;
  if (!AudioContextClass) {
    throw new Error("This browser does not support local audio analysis.");
  }
  const audioContext = new AudioContextClass();
  try {
    const audioBuffer = await audioContext.decodeAudioData(await track.file.arrayBuffer());
    return analyzeTrack(
      audioBuffer.getChannelData(0),
      audioBuffer.sampleRate,
      audioBuffer.duration,
      profile,
    );
  } finally {
    if (audioContext.state !== "closed") {
      await audioContext.close();
    }
  }
}

async function analyzeFileWithAi(track) {
  const response = await fetch("/api/ai-analyze", {
    method: "POST",
    headers: {
      "Content-Type": track.file.type || "application/octet-stream",
      "X-Audio-Filename": encodeURIComponent(track.file.name),
    },
    body: track.file,
  });
  const result = await response.json();
  if (!response.ok) {
    throw new Error(result.error || `Local AI analysis failed (${response.status}).`);
  }
  return result;
}

function yieldToBrowser() {
  return new Promise((resolve) => requestAnimationFrame(resolve));
}

async function runAutoCueQueue(method) {
  const linkedTracks = state.tracks.filter((track) => track.file);
  const tracksToAnalyze = getTracksToAnalyze(state.tracks, method);
  const previouslyAnalyzedCount = linkedTracks.length - tracksToAnalyze.length;
  if (!tracksToAnalyze.length) {
    if (method === "local-ai" && previouslyAnalyzedCount) {
      const message = `No new tracks to analyze. Skipped ${previouslyAnalyzedCount} already analyzed track${previouslyAnalyzedCount === 1 ? "" : "s"}.`;
      appendAiLog(message, "success");
      showStatus(message);
      return;
    }
    showStatus("Add or relink downloaded audio files before auto-cueing.", "error");
    return;
  }
  if (method === "local-ai" && !state.aiAvailable) {
    showStatus(elements.aiCueHelp.textContent, "error");
    return;
  }

  state.isAnalyzing = true;
  state.analyzingMethod = method;
  elements.audioPlayer.pause();
  render();
  const failures = [];
  let analyzed = 0;
  const profile = elements.genreProfile.value;
  if (method === "local-ai") {
    appendAiLog(
      `AI queue started for ${tracksToAnalyze.length} new track${tracksToAnalyze.length === 1 ? "" : "s"}; skipped ${previouslyAnalyzedCount} already analyzed.`,
      "active",
    );
  }

  for (const [index, track] of tracksToAnalyze.entries()) {
    showStatus(
      method === "local-ai"
        ? `Analyzing track ${index + 1} of ${tracksToAnalyze.length} with local AI: ${track.name}…`
        : `Analyzing track ${index + 1} of ${tracksToAnalyze.length}: ${track.name}…`,
    );
    await yieldToBrowser();
    let heartbeatId = null;
    let requestStartedAt = 0;
    if (method === "local-ai") {
      appendAiLog(`Submitting ${track.name} (${index + 1}/${tracksToAnalyze.length}) to the on-device model.`, "active");
      requestStartedAt = Date.now();
      heartbeatId = window.setInterval(() => {
        appendAiLog(
          `Still waiting for ${track.name} (${formatElapsed(Date.now() - requestStartedAt)} elapsed). No model progress percentage is available.`,
          "active",
        );
      }, AI_LOG_HEARTBEAT_MS);
    }
    try {
      const result = method === "local-ai"
        ? await analyzeFileWithAi(track)
        : await analyzeFile(track, profile);
      const suggestedCues = method === "local-ai"
        ? createAiCueDrafts(result, track.durationSec)
        : [
          ...result.memoryCues.map((cue) => ({ ...cue, method: "heuristic" })),
          ...result.hotCues.map((cue) => ({ ...cue, method: "heuristic" })),
        ];
      const proposedCues = suggestedCues.map((cue) => ({ id: makeId(), ...cue }));
      track.cues = mergeAutoCues(track.cues, proposedCues);
      track.analysis = {
        bpm: result.bpm,
        profile: method === "heuristic" ? result.profile : null,
        method,
        warning: method === "local-ai"
          ? "AI section labels and positions are estimates; review them by listening."
          : result.warning,
      };
      track.analysisError = null;
      analyzed += 1;
      if (method === "local-ai") {
        const memoryCount = suggestedCues.filter((cue) => cue.kind === "memory").length;
        const hotCount = suggestedCues.filter((cue) => cue.kind === "hot").length;
        appendAiLog(
          `Finished ${track.name}: ${Math.round(result.bpm)} BPM, ${result.segments.length} sections, ${memoryCount} memory and ${hotCount} hot cues drafted.`,
          "success",
        );
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : "Unknown analysis error.";
      track.analysisError = message;
      failures.push(`${track.name}: ${message}`);
      if (method === "local-ai") {
        appendAiLog(`Failed ${track.name}: ${message}`, "error");
      }
    } finally {
      if (heartbeatId !== null) {
        window.clearInterval(heartbeatId);
      }
    }
    render();
  }

  state.isAnalyzing = false;
  state.analyzingMethod = null;
  render();
  const unlinkedCount = state.tracks.length - linkedTracks.length;
  if (method === "local-ai") {
    appendAiLog(
      `AI queue finished: analyzed ${analyzed} of ${tracksToAnalyze.length} new tracks; skipped ${previouslyAnalyzedCount} already analyzed${failures.length ? `; ${failures.length} failed` : ""}.`,
      failures.length ? "error" : "success",
    );
  }
  const toastTone = failures.length ? "error" : unlinkedCount ? "warning" : "success";
  const methodLabel = method === "local-ai" ? "Local AI" : "Auto-cue";
  const toastTitle = failures.length
    ? `${methodLabel} finished — review needed`
    : unlinkedCount
      ? `${methodLabel} finished — some tracks skipped`
      : `${methodLabel} complete`;
  const toastDetails = [
    `Analyzed ${analyzed} of ${tracksToAnalyze.length} selected linked tracks.`,
    method === "local-ai" && previouslyAnalyzedCount
      ? `Skipped ${previouslyAnalyzedCount} already analyzed track${previouslyAnalyzedCount === 1 ? "" : "s"}.`
      : "",
    failures.length ? `${failures.length} need manual review.` : "",
    unlinkedCount ? `${unlinkedCount} skipped because audio is not linked.` : "",
    "Manual cues were preserved.",
  ].filter(Boolean).join(" ");
  showStatus("");
  showToast(toastTitle, toastDetails, toastTone);
}

async function autoCueQueue() {
  await runAutoCueQueue("heuristic");
}

async function autoCueQueueWithAi() {
  await runAutoCueQueue("local-ai");
}

async function checkLocalAiAvailability() {
  try {
    const response = await fetch("/api/ai-status", { headers: { Accept: "application/json" } });
    const status = await response.json();
    if (!response.ok) {
      throw new Error(status.message || `Local AI status check failed (${response.status}).`);
    }
    state.aiAvailable = status.available === true;
    elements.aiCueHelp.textContent = status.message;
  } catch (error) {
    state.aiAvailable = false;
    elements.aiCueHelp.textContent = error instanceof Error
      ? `Could not check local AI: ${error.message}`
      : "Could not check local AI. Restart CuePilot and try again.";
  }
  render();
}

function addCue() {
  const track = getSelectedTrack();
  if (!track) {
    showStatus("Select a track before adding a cue.", "error");
    return;
  }
  if (!track.file) {
    showStatus("Add the matching local audio file before editing this track.", "error");
    return;
  }
  const kind = elements.cueKind.value;
  try {
    const cueDraft = validateCueDraft({
      kind,
      positionSec: elements.audioPlayer.currentTime,
      label: elements.cueLabel.value,
      slot: elements.hotCueSlot.value,
      cues: track.cues,
      durationSec: track.durationSec,
    });
    track.cues.push({ id: makeId(), ...cueDraft, source: "manual" });
    elements.cueLabel.value = "";
    render();
    showStatus(`Added ${kind === "hot" ? `hot cue ${cueDraft.slot}` : "memory cue"} to ${track.name}.`, "success");
  } catch (error) {
    showStatus(error instanceof Error ? error.message : "Could not add cue.", "error");
  }
}

function downloadFile(fileName, content, contentType) {
  const blob = new Blob([content], { type: contentType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  document.body.append(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function exportProject() {
  if (!state.tracks.length) {
    return;
  }
  const date = new Date();
  const stamp = date.toISOString().slice(0, 10);
  downloadFile(`cuepilot-${stamp}.json`, serializeProject(state.tracks), "application/json");
  showStatus("CuePilot project saved. Reopen it later and add the same audio files to relink them.", "success");
}

function csvCell(value) {
  return `"${String(value ?? "").replaceAll('"', '""')}"`;
}

function exportCueSheet() {
  if (!state.tracks.length) {
    return;
  }
  const rows = [["Track", "Audio file", "Cue type", "Hot-cue slot", "Label", "Time", "Seconds"]];
  for (const track of state.tracks) {
    const cues = [...track.cues].sort((left, right) => left.positionSec - right.positionSec);
    if (!cues.length) {
      rows.push([track.name, track.fileName, "", "", "", "", ""]);
      continue;
    }
    for (const cue of cues) {
      rows.push([
        track.name,
        track.fileName,
        cue.kind,
        cue.kind === "hot" ? cue.slot : "",
        cue.label,
        formatTime(cue.positionSec),
        cue.positionSec.toFixed(3),
      ]);
    }
  }
  const csv = rows.map((row) => row.map(csvCell).join(",")).join("\r\n");
  downloadFile("cuepilot-cue-sheet.csv", `\uFEFF${csv}`, "text/csv;charset=utf-8");
  showStatus("Cue sheet exported as CSV. It is a reference sheet, not a Rekordbox import file.", "success");
}

async function openProject(file) {
  let tracks;
  try {
    tracks = parseProject(await file.text());
  } catch (error) {
    showStatus(error instanceof Error ? error.message : "Could not open that project.", "error");
    return;
  }
  if (state.tracks.length && !window.confirm("Replace the current session with this project? Export your current work first if you want to keep it.")) {
    return;
  }
  state.tracks.forEach(releaseTrack);
  state.tracks = tracks.map((track) => ({
    id: makeId(),
    ...track,
    file: null,
    url: null,
    peaks: null,
  }));
  state.selectedTrackId = state.tracks[0]?.id ?? null;
  state.pendingAudioOperations.push({ type: "clear" });
  render();
  showStatus("Project opened. Add the matching audio files to relink tracks and edit cues.", "success");
}

function handleQueueAction(event) {
  const button = event.target.closest("[data-action]");
  if (!button) {
    return;
  }
  const { action, trackId } = button.dataset;
  if (action === "select-track") {
    selectTrack(trackId);
  } else if (action === "remove-track") {
    removeTrack(trackId);
  }
}

function handleCueListChange(event) {
  const input = event.target.closest(".cue-rename");
  if (!input) {
    return;
  }
  const row = input.closest("[data-cue-id]");
  const track = getSelectedTrack();
  const cue = track?.cues.find((item) => item.id === row?.dataset.cueId);
  if (!cue) {
    return;
  }
  const label = input.value.trim();
  if (!label || label.length > 80) {
    input.value = cue.label;
    showStatus("Cue labels must contain 1–80 characters.", "error");
    return;
  }
  cue.label = label;
  cue.source = "manual";
  delete cue.method;
  delete cue.reason;
  delete cue.confidence;
  render();
}

function handleCueListClick(event) {
  const button = event.target.closest('[data-action="remove-cue"]');
  if (!button) {
    return;
  }
  const track = getSelectedTrack();
  if (!track) {
    return;
  }
  track.cues = track.cues.filter((cue) => cue.id !== button.dataset.cueId);
  render();
  showStatus("Cue removed from this session.");
}

function clearQueue() {
  if (!state.tracks.length) {
    return;
  }
  if (!window.confirm("Clear all tracks and cues from this session? Export your project first if you want to keep it.")) {
    return;
  }
  state.tracks.forEach(releaseTrack);
  state.tracks = [];
  state.selectedTrackId = null;
  state.pendingAudioOperations.push({ type: "clear" });
  render();
  showStatus("Session cleared.");
}

function bindEvents() {
  const openAudioPicker = () => elements.audioInput.click();
  elements.addTracksButton.addEventListener("click", openAudioPicker);
  elements.emptyAddButton.addEventListener("click", openAudioPicker);
  elements.dropZone.addEventListener("click", openAudioPicker);
  elements.audioInput.addEventListener("change", (event) => {
    void addFiles(event.currentTarget.files);
    event.currentTarget.value = "";
  });
  elements.trackList.addEventListener("click", handleQueueAction);
  elements.clearQueueButton.addEventListener("click", clearQueue);
  elements.openProjectButton.addEventListener("click", () => elements.projectInput.click());
  elements.projectInput.addEventListener("change", (event) => {
    const [file] = event.currentTarget.files ?? [];
    if (file) {
      openProject(file);
    }
    event.currentTarget.value = "";
  });
  elements.exportProjectButton.addEventListener("click", exportProject);
  elements.exportCsvButton.addEventListener("click", exportCueSheet);
  elements.removeTrackButton.addEventListener("click", () => {
    if (state.selectedTrackId) {
      removeTrack(state.selectedTrackId);
    }
  });
  elements.addCueButton.addEventListener("click", addCue);
  elements.autoCueButton.addEventListener("click", autoCueQueue);
  elements.aiCueButton.addEventListener("click", autoCueQueueWithAi);
  elements.clearAiLogButton.addEventListener("click", clearAiLog);
  elements.genreProfile.addEventListener("change", () => render());
  elements.cueKind.addEventListener("change", () => {
    const isHot = elements.cueKind.value === "hot";
    elements.hotSlotField.hidden = !isHot;
    const track = getSelectedTrack();
    if (track) {
      renderSlotOptions(track);
    }
  });
  elements.cueList.addEventListener("change", handleCueListChange);
  elements.cueList.addEventListener("click", handleCueListClick);
  elements.audioPlayer.addEventListener("timeupdate", () => {
    updateCueTimePreview();
    drawWaveform(getSelectedTrack());
  });
  elements.audioPlayer.addEventListener("loadedmetadata", () => {
    const track = getSelectedTrack();
    if (track && Number.isFinite(elements.audioPlayer.duration)) {
      track.durationSec = elements.audioPlayer.duration;
      updateSummary();
      drawWaveform(track);
      if (state.localSessionReady) {
        void queueLocalSessionSave();
      }
    }
  });
  elements.waveform.addEventListener("click", (event) => {
    const track = getSelectedTrack();
    if (!track?.file || !Number.isFinite(track.durationSec) || track.durationSec <= 0) {
      return;
    }
    const bounds = elements.waveform.getBoundingClientRect();
    const ratio = Math.min(1, Math.max(0, (event.clientX - bounds.left) / bounds.width));
    elements.audioPlayer.currentTime = ratio * track.durationSec;
    updateCueTimePreview();
    drawWaveform(track);
  });

  for (const eventName of ["dragenter", "dragover"]) {
    elements.dropZone.addEventListener(eventName, (event) => {
      event.preventDefault();
      elements.dropZone.classList.add("drag-over");
    });
  }
  for (const eventName of ["dragleave", "drop"]) {
    elements.dropZone.addEventListener(eventName, (event) => {
      event.preventDefault();
      elements.dropZone.classList.remove("drag-over");
    });
  }
  elements.dropZone.addEventListener("drop", (event) => {
    if (!state.isRestoringSession) {
      void addFiles(event.dataTransfer.files);
    }
  });
  window.addEventListener("dragover", (event) => {
    if (event.dataTransfer?.types.includes("Files")) {
      event.preventDefault();
    }
  });
  window.addEventListener("drop", (event) => {
    if (event.dataTransfer?.types.includes("Files")) {
      event.preventDefault();
      if (!state.isRestoringSession) {
        void addFiles(event.dataTransfer.files);
      }
    }
  });
  window.addEventListener("resize", () => drawWaveform(getSelectedTrack()));
}

async function main() {
  bindEvents();
  state.isRestoringSession = true;
  render();
  void checkLocalAiAvailability();

  let restoredCount = 0;
  let unlinkedCount = 0;
  let restoreError = null;
  try {
    const saved = await loadLocalSession();
    if (saved) {
      restoreLocalSession(saved.session, saved.audioFiles);
      restoredCount = state.tracks.length;
      unlinkedCount = state.tracks.filter((track) => !track.file).length;
    }
  } catch (error) {
    restoreError = error instanceof Error ? error.message : "Unknown local storage error.";
  }

  state.isRestoringSession = false;
  state.localSessionReady = restoreError === null;
  await render();
  if (restoreError) {
    showStatus(`Could not restore the local session: ${restoreError}`, "error");
  } else if (restoredCount) {
    showStatus(
      `Restored ${restoredCount} track${restoredCount === 1 ? "" : "s"} from this browser.` +
        (unlinkedCount ? ` ${unlinkedCount} need audio relinking.` : ""),
      unlinkedCount ? "warning" : "success",
    );
  }
}

main();
