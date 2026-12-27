# CuePilot

CuePilot is a local-first cue-preparation prototype for DJs learning to organize
tracks for a set. It runs on your Mac in a browser tab served from localhost.
Audio stays on this Mac; optional AI analysis sends the selected track only to
CuePilot's loopback server, never to an external service.

> **Current MVP:** auto-analyze a queue of local tracks, estimate tempo and
> 8-bar phrases, suggest memory/hot cues, review/edit them, then export or
> import a CuePilot JSON project. It does not yet read or write the Rekordbox
> library. Rekordbox 7.3.0.0379 is the first compatibility target; write-back
> will only be added after safe testing on a duplicate library.

## Run locally

Requirements: Python 3.9+ and a modern browser with Web Audio support.

Open macOS Terminal, change to the CuePilot project folder, and start the app:

```sh
cd /path/to/cuepilot
python3 scripts/serve.py
```

Replace `/path/to/cuepilot` with the folder's actual location. The server prints
its local URL; open <http://127.0.0.1:8765/app/> in your browser. Keep Terminal
open while using CuePilot, and press `Ctrl+C` there to stop it. No VS Code
window is required. This starts the regular browser analyzer; the **Auto-cue
with local AI** button remains disabled in this mode.

The server binds to loopback only and serves the app and optional local analysis
endpoint; the app has no server-side database, login, or cloud audio-analysis
service. CuePilot automatically saves the current queue, cues, and selected
audio to this browser's on-device storage so the session can be restored after a
reload.

Stop it with `Ctrl+C`.

## Optional local AI analysis

The regular **Auto-cue queue** uses the lightweight browser heuristic. On an
Apple Silicon Mac, the optional **Auto-cue with local AI** uses
[all-in-one-mlx](https://github.com/ssmall256/all-in-one-mlx) to estimate tempo,
beats, downbeats, section boundaries, and section labels.

To enable the AI button, run these commands in macOS Terminal from the CuePilot
project folder. Setup requires macOS 14+, Apple Silicon, and Python 3.10 or
newer. These commands install Python, create a project-local virtual
environment, and install the AI dependencies; you only need to do this once:

```sh
brew install python@3.12
python3.12 -m venv .venv-ai
.venv-ai/bin/python -m pip install -r requirements-ai.txt
```

Start the AI-enabled server in Terminal:

```sh
./.venv-ai/bin/python scripts/serve.py --port 8766
```

Open <http://127.0.0.1:8766/app/> in your browser and keep Terminal open while
using CuePilot. This is the same CuePilot server with AI enabled; there is no
separate AI server to start. You can run the command directly without
activating the virtual environment. Press `Ctrl+C` in Terminal to stop it.

On the first AI analysis, the model may download its weights. The selected
audio is sent only to CuePilot's loopback server, analyzed on this Mac, and
removed from its temporary file after analysis. The model does not return
calibrated confidence scores; review every cue by listening. Use regular
**Auto-cue queue** if AI dependencies are not installed or a track format is
unsupported. The AI activity log shows per-track requests, results, and errors;
it is kept in the page session, is not saved with projects, and reports no
model progress percentage.

## Use

1. Add downloaded audio files with **Add tracks** or drag them onto the queue.
2. Select a track and wait for its waveform to render.
3. Choose a cue-label profile and click **Auto-cue queue** for the lightweight
   heuristic, or **Auto-cue with local AI** when its local model is installed.
   Both add memory and hot-cue suggestions while preserving manually added cues.
   Local AI skips tracks that already have analysis and processes new or
   previously failed tracks.
   When the queue finishes, a notification summarizes analyzed, failed, and
   skipped tracks; the AI activity log keeps the per-track details.
4. Listen, review the suggestions, and edit labels or add/remove cues. Automatic
   labels are estimates, not guarantees of musical meaning.
5. CuePilot automatically restores the current session from this browser's
   local storage, including its audio. Use **Save project** to download a
   portable JSON backup; that file contains cues and track details, not audio,
   so reopening it in another browser requires adding the matching audio files.
6. Export a CSV if you want a quick reference sheet.

Suggested section labels include Intro, Verse, Hook / Chorus, Build, Drop /
Peak, Breakdown / Bridge, and Outro. Use the labels that fit the song; not
every genre or track has every section.

## How automatic cueing works

The regular browser analyzer estimates tempo from repeating changes in the audio
level, assumes 4/4 time for an 8-bar phrase grid, and detects sustained energy
rises and drops. Its phrase grid starts at the beginning of the track.

The optional local AI model analyzes beats, downbeats, and labeled sections.
Memory cues mark its section boundaries, aligned to a nearby downbeat when one
is available. Hot cues prioritize the intro, chorus/hook, bridge/breakdown, and
outro. The model does not output calibrated cue confidence, and its section
labels are still predictions: review the cue list and listen before using them.
CuePilot has not yet been evaluated against DJ-reviewed real-track cue maps.

## Scope and safety

- No external audio upload, accounts, server-side database, telemetry, or
  automatic Rekordbox library mutation. Session data and audio are stored in
  this browser's on-device storage. Clearing this browser's site data removes
  the automatic session, so use **Save project** for a portable cue backup.
  Optional AI setup and first use may download software and model weights;
  inference itself runs on-device.
- Automatic timing is an estimate from a beat pulse, an 8-bar phrase grid, and
  sustained energy changes, or from the optional music-structure model. Neither
  method guarantees exact cue positions or semantic section labels.
- Existing Rekordbox cues are untouched because CuePilot currently has no
  Rekordbox write path.
- Before adding integration, verify import/export behavior using a duplicate
  Rekordbox library and preserve all existing cues. Do not test experimental
  writers on the only live library.

## Development checks

The regular app has no runtime package dependencies. The optional AI model
dependencies are listed in `requirements-ai.txt`.

```sh
npm test
node --check app/main.js
python3 -m unittest discover -s tests -p 'test_*.py'
```

Product decisions and implementation boundaries are documented in
[`docs/specs/idea.md`](./docs/specs/idea.md),
[`docs/specs/requirements.md`](./docs/specs/requirements.md), and
[`docs/foundation/architecture.md`](./docs/foundation/architecture.md).

## License

MIT
