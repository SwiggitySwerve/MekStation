# Unfixed Swamp Continuation With Later Rolls

This frozen capture preserves a real battle written by the unfixed writer, with
combat after its infinite-target swamp resolution.

Source: `c33afb8cb7eed3425eacee707648ff5203d75e6f`, where the factory produced
`fixedTargetNumber: Number.POSITIVE_INFINITY` and the resolver still called
`roll2d6` for that check.

The game uses seed 8, canonical Atlas AS7-D vs Marauder MAD-3R, gunnery
2/piloting 5, radius 7 and turn limit 30. Only the hex directly forward of
player deployment is swamp level 2. The player enters it in turn 1, and play
continues through turns 2 and 3 with later weapon resolutions and
swamp-recovery PSRs, ending in a concession in turn 4. The capture used
`InteractiveSession` wired as `GameEngine.createInteractiveSession`, with an
observer that returns the real `SeededD6Roller(8)` values unchanged. No source
rules, event payloads or cached state were patched.

## Evidence Files

- `.ndjson`: the entire production event history, one
  `JSON.stringify(event)` per line with final LF.
- `.events.raw-json`: the original `JSON.stringify(events)` array. The
  infinite trigger/resolution targets become null; rolls are retained.
- `.v8`: original session and actual persisted match-log rows, preserving
  positive Infinity. The production store is closed/reopened before its
  rows are captured and compared with the live session events.
- `.rolls.raw-json`: every injected d6 value in original consumption order,
  caller stack frames, command boundaries, the swamp resolution's boundary,
  all later d6 values, and later dice-bearing event payloads. This retains
  adapter-discarded draws too; it does not infer dice from recorded sums.
- `.command-states.v8`: live state snapshots after each public command,
  with event/dice counts. These are command boundaries, not a claim to
  have intercepted every internal event boundary.
- `.install-verdict.txt`: read-only compare-lock output.
- `.provenance.json`: source/branch start SHAs, capture UTC from `date -u`,
  setup, writer and capture-recipe hashes, artifact SHA-256, actual combat
  counts and terminal sequence.
- `.provenance.raw-json`: the original metadata bytes before repository
  JSON formatting. The `.json` manifest has identical values and formatted
  presentation; all source recordings, dice and state artifacts are unchanged.
- `.capture.recipe.txt`: the exact source executed during capture, matching
  `captureHelperSha256`.

## Use

`incrementalFold.storedLogs.test.ts` and
`DeepSwamp.continuationFidelity.test.ts` (in `packages/play`) read these files.
An adapted replay must consume the same later recorded rolls and live d6 values
as this unfixed reference, without skipping or repeating the historical swamp
roll. Preserve these captures; never regenerate them using the fixed writer.
