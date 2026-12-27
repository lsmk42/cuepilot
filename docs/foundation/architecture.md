# CuePilot Architecture

**Status:** Initial local-only implementation
**Related documents:** [Product idea](../specs/idea.md) · [Requirements](../specs/requirements.md)

## 1. System overview

CuePilot is a static browser application served from a Python standard-library
HTTP server bound to loopback. The browser receives selected audio through the
File API and decodes only the selected track for waveform rendering.

```mermaid
flowchart LR
  Files[Local audio files] -->|explicit file selection| Browser[Browser app]
  Browser -->|decode and analyze selected tracks| WebAudio[Browser audio APIs]
  WebAudio --> Analyzer[Local beat, phrase, energy heuristics]
  Analyzer -->|reviewable cue proposals| Browser
  Browser -->|explicit export| Project[Local CuePilot JSON / CSV]
  Server[Python static server on 127.0.0.1] -->|HTML, CSS, JavaScript only| Browser
```

There is no database, API, cloud service, authentication, or telemetry. The
server does not receive audio content; it only serves the static application.

## 2. Components

| Component | Responsibility |
|-----------|----------------|
| `scripts/serve.py` | Serve static files on loopback only |
| `app/main.js` | Queue tracks, batch analysis, playback, cue editing, project import/export |
| `app/analyzer.js` | Estimate beat pulse, tempo, 8-bar phrase grid, and sustained energy changes |
| `app/cues.js` | Cue validation, preservation of manual cues, and versioned project format |
| `app/index.html`, `app/styles.css` | Local user interface |
| `tests/` | Validate cue constraints and project serialization |

## 3. Data flow and persistence

```text
User selects local audio
  → browser holds File objects in memory
  → selected track is decoded for waveform peaks, playback, and analysis
  → local heuristics estimate tempo, phrase starts, and energy transitions
  → generated memory and A–H hot cues are reviewed/edited by the user
  → explicit JSON/CSV download
```

No data is implicitly persisted. JSON project files contain filenames, file sizes, durations, and cue metadata, not
audio bytes or absolute file paths. After reopening a project, the user can
re-add matching files to relink them.

## 4. Cue model

Each cue contains:

| Field | Meaning |
|-------|---------|
| `kind` | `memory` or `hot` |
| `positionSec` | Position within the track |
| `label` | Editable section or user-defined label |
| `slot` | `A`–`H` for hot cues; omitted for memory cues |

Hot cue slots are unique per track and capped at eight. Memory cues are
uncapped. Structural labels are user-selected; the editor does not infer
all musical meaning. Automatic suggestions use a beat pulse, assume 4/4 for an
approximate 8-bar grid, and detect sustained average-energy shifts. The
selected genre profile changes the labels used for detected rises; it does not
train a model or inspect lyrics/vocals. Low-confidence timing failures are
reported rather than silently falling back to guessed BPM. Generated cues are
tagged and re-runs preserve manual cues.

Memory cues mark estimated phrase starts. Hot cues prioritize the track start,
stronger transitions, the last phrase, and spaced phrase points, capped at
eight. These are heuristics rather than trained genre or vocal classifiers;
the UI displays estimates and prompts the user to review them.

## 5. Rekordbox integration boundary

The installed app bundle identifies Rekordbox **7.3.0.0379** as the initial
compatibility target. The MVP does not inspect or modify Rekordbox's library.

Before implementing integration:

1. Identify a supported import/export mechanism for hot and memory cues in this
   exact version.
2. Work with a duplicate library and representative tracks from each target
   genre.
3. Verify cue times, slot assignments, labels, and preservation of unrelated
   metadata after a round-trip.
4. Only then decide whether changes can be applied while Rekordbox is open or
   require closing it. Never experiment against the only live library.

The Rekordbox writer remains a separate phase. It must be validated on
genre-diverse tracks and a duplicate library before application.

## 6. Local operation

- Start with `python3 scripts/serve.py`.
- Bind only to `127.0.0.1`.
- No runtime dependencies or build step.
- Stop the server with `Ctrl+C`.

## 7. Related docs

| Doc | Topic |
|-----|-------|
| [../specs/idea.md](../specs/idea.md) | Product goal and first workflow |
| [../specs/requirements.md](../specs/requirements.md) | Testable behavior and safety requirements |
