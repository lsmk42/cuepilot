# Product Idea

## 1. Idea

**Project name:** CuePilot

> Help beginner DJs prepare a batch of local tracks by auditioning them and
> building a clear, editable Rekordbox-oriented cue map without sending audio
> off their computer.

## 2. Problem

| | |
|--|--|
| **Who has this problem?** | A beginner DJ preparing music for informal house, beach, or pool sets. |
| **What is difficult today?** | Manually finding and labeling useful cue points across roughly 30–60 new tracks takes time and gives a beginner little guidance. |
| **How do they handle it now?** | Listen through each track and add hot and memory cues in Rekordbox. |
| **Why explore it now?** | The user wants both faster preparation and a better understanding of song structure. |

## 3. Solution

| | |
|--|--|
| **Possible value** | Automatically draft an at-a-glance cue map for each local track, with editable labels, waveform review, and an easy-to-save local project. |
| **Why this approach?** | Offer lightweight beat/phrase heuristics and optional on-device music-structure analysis, explain the method, and let the DJ review it. Add Rekordbox integration only after accuracy and write safety are demonstrated. |
| **Not doing initially** | Accounts, hosted services, cloud audio analysis, a server-side database, streaming-service tracks, or direct Rekordbox library writes. Session restore uses only this browser's on-device storage. |

### Cue conventions

- **Memory cues** map the structure that exists: Intro, Verse, Hook / Chorus,
  Build, Drop / Peak, Breakdown / Bridge, Outro, and user-defined labels.
- **Hot cues** use up to eight A–H slots for performance-critical jumps, not
  every section.
- Labels are suggestions for the DJ to edit. Exact lyric transcription is not
  part of the initial implementation.

## 4. Users and use cases

| Persona | Job to be done |
|---------|----------------|
| Beginner DJ | Prepare a manageable batch of downloaded tracks for an informal set, learn the sections, and create an editable cue plan. |

## 5. First useful workflow

1. Start CuePilot locally, add downloaded audio files, and choose a cue-label
   profile.
2. Run Auto-cue queue. CuePilot estimates the beat and 8-bar phrase grid,
   proposes memory markers and up to eight performance hot cues, then shows
   the rationale and confidence for review.
3. Listen, correct or add cues, then export a local CuePilot project JSON or
   CSV reference sheet.

The current version does not alter Rekordbox. A future integration can import a
Rekordbox playlist and apply reviewed cues after a safe, version-specific
round-trip has been proven. Automatic labels are based on estimated beat
phrases and energy transitions; this is not lyric, vocal, or definitive
musical-section recognition.

## 6. How to validate the idea

| Assumption | Smallest useful way to test it | Signal |
|------------|--------------------------------|--------|
| A visual cue editor helps with batches | Prepare a 30-track set using the prototype | The DJ can place, review, and find cues faster than their current workflow |
| Section labels help a beginner learn | Try the same mixed-genre tracks and explain each label aloud | The labels match how the DJ describes and uses the track |
| Automatic timing suggestions are useful | Compare candidate cues with the DJ's reviewed cue map on a genre-diverse sample | Phrase starts and major transitions usually need less correction than manual cueing |
| Rekordbox integration can be safe | Round-trip a duplicate library on Rekordbox 7.3.0.0379 | Existing track metadata and cues remain unchanged except for explicitly approved additions |

## 7. Open questions

- [ ] Which browser-supported local audio formats are sufficient in practice?
- [ ] What Rekordbox-supported or otherwise safe import/export route preserves
  hot-cue slots and memory-cue labels in version 7.3.0.0379?
- [ ] Which labels and colors are most useful to this DJ in each genre?
- [ ] Can richer on-device vocal/structure analysis reliably distinguish a
  Verse, Hook, Build, and Drop without cloud processing?

## Related documents

- [Requirements](./requirements.md)
- [Architecture](../foundation/architecture.md)
