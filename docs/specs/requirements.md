# Product Requirements

**Idea:** [./idea.md](./idea.md) · **Architecture:** [../foundation/architecture.md](../foundation/architecture.md)

**Types:** `PLAT` platform · `PROD` product behavior · `NFR` non-functional · `OPS` operations

## 1. Platform

| ID | Type | Requirement | Acceptance |
|----|------|-------------|------------|
| PLAT-01 | PLAT | Run as a local browser app served only from loopback | The app opens at `127.0.0.1`; the server binds to `127.0.0.1` and exposes no remote host |
| PLAT-02 | PLAT | Use browser-selected local audio and process it on-device | Audio is never sent to an external server or third-party service |
| PLAT-03 | PLAT | Use no server-side database or account system | The current session is stored only in this browser's on-device storage; no session data is sent to the server |
| PLAT-04 | PLAT | Target macOS and Rekordbox 7.3.0.0379 initially | Compatibility is tested on that installed build before enabling any write integration |

## 2. Product behavior

| ID | Type | Requirement | Acceptance |
|----|------|-------------|------------|
| PROD-01 | PROD | Add downloaded local audio tracks to a working queue | The user can add multiple audio files or drag them into the app and see track names and durations |
| PROD-02 | PROD | Review a track using playback and a waveform | Selecting a track loads its audio locally; the user can play, seek, and see the playhead |
| PROD-03 | PROD | Add, rename, and remove memory cues | A cue stores a non-negative time and non-empty editable label and is visible at the right waveform position |
| PROD-04 | PROD | Add, rename, and remove hot cues | Each track has at most one cue per A–H slot and at most eight hot cues |
| PROD-05 | PROD | Automatically restore the current session after reload and support portable project backups | Browser storage restores track audio, cue data, selected track, and profile; JSON export/import preserves cue metadata and matching files can be relinked |
| PROD-06 | PROD | Export a readable cue reference sheet | CSV export includes each track and its cue type, slot (if any), label, and time |
| PROD-07 | PROD | Keep all changes out of Rekordbox until integration is validated | The MVP does not modify a Rekordbox database or claim its JSON/CSV export can be imported into Rekordbox |
| PROD-08 | PROD | Auto-cue the local track queue with the lightweight heuristic | One action analyzes each linked track and generates estimated memory cues on an 8-bar grid plus up to eight A–H hot-cue suggestions |
| PROD-09 | PROD | Explain and preserve generated cues | Generated cues include their analysis method and reason; re-running replaces only prior generated cues and preserves manual cues |
| PROD-10 | PROD | Exchange analyzed tracks and reviewed cues with Rekordbox through a supported import/export workflow | Import selected tracks or playlists into CuePilot and export a Rekordbox-compatible result containing track identity, memory-cue times/labels, and A–H hot-cue slots/times/labels; pass a non-destructive round-trip on a duplicate library before release |
| PROD-11 | PROD | Offer optional local AI section analysis | On Apple Silicon, the app can use a local model to estimate tempo, beats, downbeats, labeled sections, and cue suggestions without sending audio off-device |

## 3. Non-functional

| ID | Type | Requirement | Acceptance |
|----|------|-------------|------------|
| NFR-01 | NFR | Keep audio local and explicit | Audio is never sent to an external service; optional AI uses loopback only and deletes its temporary copy after analysis; package/model downloads are documented |
| NFR-02 | NFR | Report unsupported files and decode failures explicitly | The user receives a visible error and can continue with other tracks |
| NFR-03 | NFR | Preserve user edits | Importing or re-adding a track never silently replaces its saved cue map |
| NFR-04 | NFR | Support batch preparation without decoding every track at once | Only the selected track is decoded for waveform rendering |
| NFR-05 | NFR | Keep user-controlled text safe in the UI | Filenames and cue labels are rendered as text, not executable markup |

## 4. Operations

| ID | Type | Requirement | Acceptance |
|----|------|-------------|------------|
| OPS-01 | OPS | Run the base app locally with built-in Python and browser capabilities | `python3 scripts/serve.py` starts the loopback server without package installation |
| OPS-02 | OPS | Verify analysis and cue-model behavior with focused tests | `npm test` passes, including synthetic beat/energy fixtures, without runtime dependencies |
| OPS-03 | OPS | Test Rekordbox write integration only on a duplicate library | No live-library writer is enabled before a successful version-specific verification |
| OPS-04 | OPS | Keep AI dependencies optional and Apple-Silicon-local | The base app works without AI packages; the optional MLX worker reports setup/runtime errors explicitly |

## 5. Out of scope

- Streaming catalog access or tracks that cannot be opened as local audio files.
- Cloud AI, external audio upload, user accounts, synchronization,
  collaboration, or a hosted service.
- Vocal/lyric transcription or guaranteed semantic classification of
  Verse/Chorus/Build/Drop.
- Direct Rekordbox database edits, while-open writes, or unsupported claims
  that the project's JSON/CSV can be imported into Rekordbox.

## 6. Traceability and decisions

| Idea or decision | Related requirements |
|-----------------|----------------------|
| Local-only, no server database | PLAT-01–04, NFR-01, OPS-01, OPS-04 |
| Faster batch prep with learning/review | PROD-01–06 |
| Protect existing Rekordbox data | PROD-07–08, NFR-03, OPS-03 |

### Open questions

- [ ] Verify which audio codecs decode in the target browser.
- [ ] Determine a supported cue import/export route for Rekordbox 7.3.0.0379.
- [ ] Validate beat/phrase timing and energy-transition suggestions on real
  tracks from each target genre.
