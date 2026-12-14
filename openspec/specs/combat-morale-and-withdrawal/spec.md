# combat-morale-and-withdrawal Specification

## Purpose

In-battle morale per side, player and forced withdrawal off a map edge, how withdrawal differs from a combat loss, and the bounded campaign prestige-morale window.

## Requirements

### Requirement: In-Battle Morale State

The session SHALL carry `battleMorale: Record<GameSide, MoraleLevel>` on the seven-level scale `ROUTED`, `BROKEN`, `SHAKEN`, `STEADY`, `CONFIDENT`, `INSPIRED`, `OVERWHELMING`. Every side SHALL start at `STEADY`. It SHALL NOT read or write campaign morale (`Contract Morale Tracking`).

#### Scenario: Battle morale starts steady

- **WHEN** a two-side session is initialized
- **THEN** `battleMorale` SHALL be `STEADY` for both sides

#### Scenario: Battle morale is independent of campaign morale

- **GIVEN** a side whose `battleMorale` has shifted to `SHAKEN`
- **THEN** campaign morale SHALL be unchanged by the battle

### Requirement: Morale Shift Rules

`battleMorale` SHALL be a deterministic, pure function of the event log:

- enemy unit destroyed: the observing side shifts up;
- own unit destroyed: the side shifts down;
- own vital-component critical: the side shifts down;
- loss of the side's heaviest unit: a further downward shift.

Morale SHALL clamp at `ROUTED` and `OVERWHELMING`. Each shift SHALL emit `MoraleShifted` with `side`, `from`, `to`, `cause` and `turn`.

#### Scenario: Losing a unit lowers morale

- **GIVEN** a side at `STEADY`
- **WHEN** one of its units is destroyed
- **THEN** it SHALL shift down one level and a `MoraleShifted` event SHALL be appended

#### Scenario: Destroying an enemy raises morale

- **GIVEN** a side at `STEADY`
- **WHEN** an enemy unit is destroyed
- **THEN** it SHALL shift up one level

#### Scenario: Morale clamps at the extremes

- **GIVEN** a side at `ROUTED`
- **WHEN** another of its units is destroyed
- **THEN** it SHALL remain `ROUTED`

#### Scenario: Morale replays from the event log

- **WHEN** a completed battle with `MoraleShifted` events is rebuilt by replay
- **THEN** each side's final `battleMorale` SHALL match the original

### Requirement: Player Withdrawal Declaration

A human player SHALL be able to declare withdrawal for a unit they own. This SHALL emit `WithdrawalDeclared` with the target edge and `declaredBy: 'player'` and set the unit's `isWithdrawing`, which SHALL be sticky for the rest of the match. The unit SHALL be routed to that edge and exit through `UnitRetreated` on reaching an edge hex.

#### Scenario: Player withdraws a unit off the chosen edge

- **GIVEN** a player unit two hexes from the north edge with enough movement to reach it
- **WHEN** the player declares withdrawal toward the north edge
- **THEN** `WithdrawalDeclared` SHALL be emitted with `edge: 'north'` and `declaredBy: 'player'`
- **AND** on reaching the edge `UnitRetreated` SHALL be emitted and the unit SHALL leave its side's victory count

#### Scenario: Withdrawal declaration is sticky

- **WHEN** a later phase is processed
- **THEN** the unit SHALL remain `isWithdrawing` and the player SHALL NOT be able to cancel

#### Scenario: Immobilized withdrawing unit stays in place

- **GIVEN** a withdrawing player unit with zero movement
- **WHEN** the movement phase resolves
- **THEN** it SHALL stay in place without error and no `UnitRetreated` SHALL be emitted

### Requirement: Forced Withdrawal Rule

Scenario config `forcedWithdrawal` SHALL default to `false`. When `true`, an end-of-phase check SHALL withdraw any unit, player or bot, whose side is at `BROKEN` or worse, or which is crippled (a vital-component critical, or more than 50% internal-structure loss), emitting `ForcedWithdrawalTriggered` with a `reason` and setting `isWithdrawing`. When `false`, no unit SHALL be withdrawn automatically. A unit already withdrawing or retreating SHALL NOT be triggered again.

#### Scenario: Broken morale forces withdrawal

- **GIVEN** `forcedWithdrawal` on and a side at `BROKEN`
- **WHEN** the end-of-phase check runs
- **THEN** each non-withdrawing unit of that side SHALL be flagged `isWithdrawing` with a `ForcedWithdrawalTriggered` (`reason: 'morale-broken'`)

#### Scenario: Crippled unit is forced to withdraw

- **GIVEN** `forcedWithdrawal` on and a unit with a through-armor engine critical
- **WHEN** the end-of-phase check runs
- **THEN** it SHALL be flagged `isWithdrawing` with `reason: 'crippled'`

#### Scenario: Rule disabled leaves units fighting

- **GIVEN** `forcedWithdrawal` off and a side at `ROUTED`
- **THEN** no unit SHALL be flagged and no `ForcedWithdrawalTriggered` emitted

#### Scenario: A unit is never withdrawn twice

- **GIVEN** a bot unit already `isRetreating` from a damage trigger in a `forcedWithdrawal` scenario
- **WHEN** the forced-withdrawal check also finds it eligible
- **THEN** it SHALL NOT be re-triggered and no duplicate event SHALL be emitted

### Requirement: Withdrawal Map-Edge Exit

A withdrawing unit, whether declared or forced, SHALL move toward its target edge and emit `UnitRetreated` on reaching an edge hex, using the existing edge resolution and detection. A withdrawn unit SHALL leave its side's victory count and SHALL be listed apart from combat losses in the post-battle summary.

#### Scenario: Withdrawn unit excluded from the victory check

- **GIVEN** a two-unit side, one of which has emitted `UnitRetreated`
- **WHEN** the victory check runs
- **THEN** only the remaining unit SHALL count, and if it is destroyed the opposing side SHALL win

#### Scenario: Post-battle summary distinguishes withdrawal from destruction

- **GIVEN** one unit destroyed in combat and one withdrawn
- **THEN** the summary SHALL list the first as a combat loss and the second as withdrawn

### Requirement: Failed Withdrawal Handling

A withdrawing unit destroyed before reaching an edge SHALL be a combat loss. Event order decides: `UnitDestroyed` before any `UnitRetreated` means combat loss.

#### Scenario: Withdrawing unit destroyed en route is a combat loss

- **WHEN** a withdrawing unit short of its edge is destroyed
- **THEN** `UnitDestroyed` SHALL be emitted with no later `UnitRetreated`, and the summary SHALL list a combat loss

### Requirement: Campaign Morale Sliding Window

Campaign prestige morale SHALL count only `recentlyAppliedOutcomes` within one campaign-month of the current campaign date, so it cannot ratchet up without bound, and the stored field SHALL be pruned of older entries. It SHALL NOT read or write `battleMorale`.

#### Scenario: Old victories drop out of the morale window

- **GIVEN** victories dated more than one campaign-month before the current date
- **WHEN** the daily morale signal is gathered
- **THEN** only outcomes inside the window SHALL count toward recent victories and defeats

#### Scenario: Morale does not ratchet monotonically to Elite

- **GIVEN** one victory per day for several months
- **THEN** the recent-victory count SHALL stay bounded and the score SHALL NOT rise every day of the campaign

#### Scenario: The stored outcome array stays bounded

- **WHEN** outcomes older than the window are present
- **THEN** they SHALL be pruned from `recentlyAppliedOutcomes`, which SHALL NOT grow without bound

#### Scenario: Campaign morale window is independent of in-battle morale

- **GIVEN** a battle in progress whose `battleMorale` has shifted
- **WHEN** the campaign morale signal is gathered
- **THEN** it SHALL read only windowed `recentlyAppliedOutcomes` and SHALL NOT read or mutate `battleMorale`

### Requirement: Unit Exit Latches Once

A unit SHALL leave a battle at most once, by whichever of `UnitDestroyed`, `UnitEjected` or `UnitRetreated` is folded first. The reducer SHALL ignore a later `UnitEjected`, `UnitRetreated`, `RetreatTriggered` or `WithdrawalDeclared` for a destroyed, ejected or retreated unit, whatever the emitter, because P2P translation and the non-interactive store eject do not guard.

#### Scenario: Eject after destruction is ignored

- **GIVEN** a destroyed unit
- **WHEN** a `UnitEjected` for it is folded (for example from a P2P eject intent)
- **THEN** it SHALL remain destroyed and not ejected

#### Scenario: Retreat after ejection is ignored

- **GIVEN** a unit whose pilot has ejected
- **WHEN** a `UnitRetreated` for it is folded
- **THEN** it SHALL remain ejected and not retreated

### Requirement: First Retreat Latch Keeps Its Edge

The retreat latch (`RetreatTriggered`, `isRetreating`) and the withdrawal latch (`WithdrawalDeclared`, `isWithdrawing`) share `retreatTargetEdge`. The first folded latch SHALL set the edge; a later one SHALL set only its own flag. A player SHALL NOT be able to declare withdrawal for a unit already retreating.

#### Scenario: Withdrawal after a bot retreat keeps the retreat edge

- **GIVEN** `RetreatTriggered` toward north
- **WHEN** `WithdrawalDeclared` toward south is folded
- **THEN** `retreatTargetEdge` SHALL remain north

#### Scenario: Bot retreat after a forced withdrawal keeps the withdrawal edge

- **GIVEN** a forced `WithdrawalDeclared` toward south
- **WHEN** `RetreatTriggered` toward north is folded
- **THEN** `retreatTargetEdge` SHALL remain south

#### Scenario: Player cannot withdraw a retreating unit

- **GIVEN** a retreating unit
- **WHEN** the player declares withdrawal for it
- **THEN** no `WithdrawalDeclared` SHALL be emitted
