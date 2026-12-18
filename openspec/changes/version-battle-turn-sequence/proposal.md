## Why

Players need to see who acts next, how far each unit has moved, and which damage has actually taken effect. The existing turn driver fixes order at the initiative roll and can skip pending units. A changed driver must preserve the commands and outcomes already in match logs.

## What Changes

- Record an alternating turn sequence on new playable openings. Give the winner of each initiative roll a choice of first side.
- Require one eligible unit to declare or pass at a time. Mark movement routes until the movement phase locks.
- Offer an early physical window for charges, Death From Above and Street Fighter. Resolve those attacks before shooting and exclude early attackers from later melee.
- Settle fire after the last shooting commitment. Support lethal return fire and inspect the results individually.
- Use the same decisions in local play, Solo Operations and server-hosted matches. Preserve legacy rules when continuing an earlier battle.

## Capabilities

### Modified Capabilities

- `game-engine-orchestration` governs the order, eligibility, locks and resolution.
- `tactical-map-interface` presents decisions, routes and results.
- `multiplayer-game-surface` and `multiplayer-server` apply ownership and visibility to these actions.
- `campaign-combat-loop` uses the same host commands for player and automated steps.
- `replay-library` recognizes producer 4 without rewriting earlier recordings.

## Impact

A reader supporting producer 4 is required to open new live matches. The final numbered round in an alternating game runs through its end checks. Older logs, historical simulation timing, committed fixtures, generated data and winner rules stay unchanged.
