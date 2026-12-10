# Settle the turn-limit outcome on MegaMek's rule

## Why

When a battle reaches its turn limit with both sides standing, MekStation has
three rules. Interactive play, auto-resolve and quick results award the side
that dealt more damage, with a draw within 5%. The specs and the reducer,
engine and calculator winner helpers count surviving units. The simulation
runner names no winner. MegaMek 48fcb2f64 resolves an expired game by victory
points when the scenario scores them, and otherwise ends it in a draw
(`megamek/src/megamek/server/victory/VictoryHelper.java:122-127`, `:243-246`;
`VictoryPointVictory.java:180-199`). Campaign contract results and the
`GameEnded` record depend on this, so it needs one rule before the record
contract freezes `GameEnded`.

## What Changes

- Add `resolveTurnLimitWinner` as the single owner of the turn-limit result.
  MekStation battles keep no victory point tally, so it returns a draw.
- Route the outcome calculator (interactive, auto-resolve, quick results), the
  reducer `checkVictoryConditions`, the engine and calculator winner helpers,
  and the runner `GameEnded` winner through it.
- Remove the damage-dealt tie-break (`isTurnLimitDraw`,
  `TURN_LIMIT_DRAW_TOLERANCE`) and the surviving-unit comparison at the turn
  limit. Damage totals stay on the outcome for display.
- Keep elimination, objective and recorded results as they are. A session
  already recorded with a turn-limit winner keeps that winner on replay.

## Capabilities

### Modified Capabilities

- `game-engine-orchestration`: auto-resolve and winner determination draw at
  the turn limit while both sides stand.
- `game-state-management`: `checkVictoryConditions` draws at the turn limit
  while both sides stand.

## Impact

Pure outcome rules and their tests. No schema, event shape or persistence
change. The runner already wrote `winner: 'draw'` for turn-limit `GameEnded`
events, and `ISimulationResult.winner` stays `null` at a timeout. Campaign
contracts already settle turn-limit battles as PARTIAL; prestige, morale, kill
XP and the daily audit now see a draw where they saw a damage-decided win.
Damage-dealt adjudication may return later as an opt-in rule option.
