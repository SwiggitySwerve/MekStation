# Run a solo campaign encounter through one engine

## Why

The interactive and standalone runners can produce different histories, and settings in the campaign have no authenticated path into a playable match. The first four worked shots produced 8 every time. Three should have required 6, 9 and 7.

## What changes

- Introduce a strict versioned selection, snapshot and journal commands, and guarded solo launches.
- Feed one recorded campaign snapshot to the existing command engine. Resolve player and automated choices through it and derive outcomes from the log.
- Exercise the next producer rules on a development path. Retain the published creation and reading contracts.

## Impact

The deltas cover campaign-presets, campaign-authority, coop-campaign-sync, encounter-system, game-session-management, to-hit-resolution, hull-down-position, replay-library and game-engine-orchestration. They extend the existing authority, encounter conversion, interactive decision, replay and combat calculation boundaries. No equipment or availability rules change.

## Non-goals

Phase 4 owns screens, preset management and applying consequences. Phase 5 owns hosted editing, conversions, production activation and removal of superseded paths.
