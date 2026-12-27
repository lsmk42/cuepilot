# CuePilot Architecture

**Status:** Local-only implementation with optional AI analysis
**Related documents:** [Product idea](../specs/idea.md) · [Requirements](../specs/requirements.md)

## 1. System overview

CuePilot is a browser application served from a Python standard-library HTTP
server bound to loopback. The browser receives selected audio through the File
API and decodes only the selected track for waveform rendering.

```mermaid
flowchart LR
  Files[Local audio files] -->|explicit file selection| Browser[Browser app]
  Browser -->|heuristic mode| WebAudio[Browser audio APIs]
  WebAudio --> Analyzer[Beat, phrase, energy heuristics]
  Browser -->|explicit local upload| Server
  Server -->|temporary audio file| Model[Optional All-In-One MLX worker]
  Model -->|beats, downbeats, sections| Server
  Analyzer -->|reviewable cue proposals| Browser
  Server -->|reviewable cue proposals| Browser
  Browser -->|automatic local session save| Storage[Browser IndexedDB]
  Storage -->|restore on reload| Browser
  Browser -->|explicit export| Project[Local CuePilot JSON / CSV]
  Server[Python static server on 127.0.0.1] -->|HTML, CSS, JavaScript only| Browser
```

There is no server-side database, cloud analysis, authentication, or telemetry.
The browser uses IndexedDB on this machine to automatically persist the current
session and its audio; that data is scoped to this browser origin. The optional
local AI endpoint receives selected audio only over loopback, passes it to a
local model worker, and deletes its temporary copy after analysis. First-time
dependency and model setup may access package and model hosts to download
software and weights; audio is not sent to those hosts.

## 2. Components

| Component | Responsibility |
|-----------|----------------|
| `scripts/serve.py` | Serve the app and optional analysis endpoint on loopback only |
| `app/main.js` | Queue tracks, batch analysis, playback, cue editing, project import/export |
| `app/analyzer.js` | Estimate beat pulse, tempo, 8-bar phrase grid, and sustained energy changes |
| `app/ai-cues.js` | Convert local model section boundaries into memory and hot-cue drafts |
| `app/cues.js` | Cue validation, preservation of manual cues, and versioned project format |
| `app/local-session.js` | Store and restore the working session and audio in browser IndexedDB |
| `scripts/ai_worker.py` | Invoke the optional All-In-One MLX model and return structured analysis |
| `requirements-ai.txt` | Pin optional Apple Silicon model dependency |
| `app/index.html`, `app/styles.css` | Local user interface |
| `tests/` | Validate cue constraints and project serialization |

## 3. Data flow and persistence

```text
User selects local audio
  → browser stores File objects and session metadata in local IndexedDB
  → browser restores the session from IndexedDB after reload
  → selected track is decoded for waveform peaks and playback
  → either local heuristics or the optional local AI model estimates structure
  → generated memory and A–H hot cues are reviewed/edited by the user
  → automatic local session save and optional JSON/CSV download
```

The current session is automatically persisted in the browser's IndexedDB,
including local audio files, cues, the selected track, and the cue-label
profile. Browser storage is local to the app's origin and may be removed when
site data is cleared. JSON project files remain portable backups containing
filenames, file sizes, durations, and cue metadata, not audio bytes or absolute
file paths. After reopening a project file, the user can re-add matching files
to relink them.

For AI analysis, the browser posts one selected audio file to the same-machine
loopback server. The server enforces a supported audio extension and size cap,
writes the upload to a temporary file, invokes the model worker, and deletes
the file after the response. The model package and weights are installed or
downloaded separately and are not bundled in the repository.

## 4. Cue model

Each cue contains:

| Field | Meaning |
|-------|---------|
| `kind` | `memory` or `hot` |
| `positionSec` | Position within the track |
| `label` | Editable section or user-defined label |
| `slot` | `A`–`H` for hot cues; omitted for memory cues |

Hot cue slots are unique per track and capped at eight. Memory cues are
uncapped. The browser heuristic estimates beat/phrase timing and energy shifts.
The optional local model estimates beat/downbeat times and labeled structural
sections; section boundaries become memory cues, and selected sections become
hot cues. The model does not provide calibrated cue confidence. Generated cues
are tagged by method and re-runs preserve manual cues.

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

The next-iteration goal is a user-driven exchange: bring selected Rekordbox
tracks or playlists into CuePilot, review the generated cues, then export a
Rekordbox-compatible result that retains track identity, memory-cue labels and
times, and hot-cue A–H slots, labels, and times. The existing CuePilot JSON and
CSV are not Rekordbox import formats. Do not implement direct database writes
or claim compatibility until the exact exchange route is verified on a
duplicate library.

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
