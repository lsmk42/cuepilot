# CuePilot

CuePilot is a local-first cue-preparation prototype for DJs learning to organize
tracks for a set. It runs on your Mac in a browser tab served from localhost.
Audio is selected and processed by the browser; it is not uploaded to a server.

> **Current MVP:** auto-analyze a queue of local tracks, estimate tempo and
> 8-bar phrases, suggest memory/hot cues, review/edit them, then export or
> import a CuePilot JSON project. It does not yet read or write the Rekordbox
> library. Rekordbox 7.3.0.0379 is the first compatibility target; write-back
> will only be added after safe testing on a duplicate library.

## Run locally

Requirements: Python 3.9+ and a modern browser with Web Audio support.

```sh
python3 scripts/serve.py
```

Open <http://127.0.0.1:8765>. The server binds to loopback only and serves the
static app; it has no API, database, login, or external service connection.

Stop it with `Ctrl+C`.

## Use

1. Add downloaded audio files with **Add tracks** or drag them onto the queue.
2. Select a track and wait for its waveform to render.
3. Choose a cue-label profile and click **Auto-cue queue**. CuePilot analyzes
   each linked track locally, then adds an estimated phrase map and up to eight
   hot-cue suggestions. It preserves manually added cues when you re-run it.
4. Listen, review the suggestions, and edit labels or add/remove cues. Automatic
   labels are based on beat and energy changes, not vocal or lyric detection.
5. Export a CuePilot project JSON as your local working file. You can reopen it
   later and relink the audio by adding files with the same filenames and sizes.
6. Export a CSV if you want a quick reference sheet.

Suggested section labels include Intro, Verse, Hook / Chorus, Build, Drop /
Peak, Breakdown / Bridge, and Outro. Use the labels that fit the song; not
every genre or track has every section.

## How automatic cueing works

CuePilot analyzes each selected audio file in your browser. It estimates tempo
from repeating changes in the audio level, assumes 4/4 time for an 8-bar phrase
grid, and detects sustained energy rises and drops. Memory-cue suggestions mark
the estimated phrases; hot-cue suggestions prioritize the track start, stronger
transitions, and spaced phrase points. The selected profile chooses wording
such as Drop / Peak for House or Hook / Chorus for vocal genres.

This is transparent signal processing, not a trained music model. It does
**not** detect lyrics or vocals, so a Hook / Chorus label is an energy-based
guess. Review the cue list and listen before using it. Tracks without a stable
beat pulse are reported for manual cueing.

## Scope and safety

- No cloud analysis, accounts, database, telemetry, or automatic Rekordbox
  library mutation.
- Automatic timing is an estimate from a beat pulse, an 8-bar phrase grid, and
  sustained energy changes. It cannot reliably identify vocals, lyrics, or
  exact Verse/Chorus boundaries. Review every suggestion before using it.
- Existing Rekordbox cues are untouched because CuePilot currently has no
  Rekordbox write path.
- Before adding integration, verify import/export behavior using a duplicate
  Rekordbox library and preserve all existing cues. Do not test experimental
  writers on the only live library.

## Development checks

There are no runtime package dependencies.

```sh
npm test
node --check app/main.js
```

Product decisions and implementation boundaries are documented in
[`docs/specs/idea.md`](./docs/specs/idea.md),
[`docs/specs/requirements.md`](./docs/specs/requirements.md), and
[`docs/foundation/architecture.md`](./docs/foundation/architecture.md).

## License

MIT
