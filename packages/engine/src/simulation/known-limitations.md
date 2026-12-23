# Known Limitations: Filter for Old Simulation Checks

`isKnownLimitation()` in `packages/engine/src/simulation/core/knownLimitations.ts`
hides some reports from old, generic simulation checks. Their wording cannot tell
a real bug from a rule the engine did not have when the check was written.

**This file is NOT the feature-status source of truth.** Rules that are not built
yet are listed in `docs/OPEN-WORK.md`.

## What is filtered

A report is hidden only when both are true:

1. Its message matches one of the message groups in `KNOWN_LIMITATION_PATTERNS`.
2. It comes from one of the legacy generic detectors listed in
   `LEGACY_GENERIC_DETECTOR_CATEGORY_RECORD` for that group, or its context sets
   `legacyGeneric` or `legacyGenericDetector`.

New validation invariants are visible by default, even when their message matches
a group. `knownLimitations.test.ts` checks this for every group.

## Why the groups remain

Most groups name rules that now work: ammo, heat shutdown, terrain costs,
piloting checks, critical hits, line of sight, physical attacks and MTF import.
They stay for legacy generic detectors only. A hidden report about a rule that
works may be a real bug, so check it before dismissing it.

## Changing it

- Do not add a new check to the list of old ones, and do not add a group for a
  rule that works.
- Remove a group once no old check produces a matching message.
