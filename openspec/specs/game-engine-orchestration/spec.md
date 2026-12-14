# game-engine-orchestration Specification

## Purpose

How `GameEngine` (`src/engine/GameEngine.ts`) runs battles in auto-resolve (`runToCompletion`) and interactive (`InteractiveSession`) modes: the 6-phase turn loop (Initiative → Movement → WeaponAttack → PhysicalAttack → Heat → End), BotPlayer integration, seeding and winner determination. AI algorithms, session state utilities and combat mechanics belong to their own specs.

Engine data contracts:

- `IGameEngineConfig { mapRadius?, turnLimit?, seed? }`: positive integer radius (default 7), positive integer turn limit (default 30), finite seed (default `Date.now()`).
- The default grid is a hexagonal axial grid of every `(q, r)` with `|q|, |r|, |q + r| ≤ radius`, keyed `${q},${r}`, all clear terrain at elevation 0.
- `IAdaptedUnit` extends `IUnitGameState` with `weapons`, `walkMP`, `runMP = ceil(walkMP × 1.5)` and `jumpMP` (0 without jump jets). Adapting from compendium data defaults to gunnery 4 and piloting 5.
- Inputs: non-empty player and opponent arrays with unique ids, and `gameUnits` matching the combined units by id.

## Requirements

### Requirement: GameEngine Configuration

The GameEngine SHALL accept optional configuration for map radius, turn limit, and random seed. The resolved seed SHALL drive ALL combat dice in every execution mode — auto-resolve and interactive alike, including dice consumed by optional-rule subsystems such as the MaxTech heat-scale critical location roll — and SHALL be persisted verbatim into the created session's `IGameConfig` so recovery can reconstruct the RNG. Sessions constructed without an engine (direct `InteractiveSession` construction that omits the seed) SHALL persist no seed.

#### Scenario: Default configuration

- **GIVEN** no configuration
- **THEN** mapRadius SHALL be 7, turnLimit 30, seed Date.now(), and a minimal grid of that radius SHALL be created

#### Scenario: Custom configuration

- **GIVEN** mapRadius=5, turnLimit=10, seed=42
- **THEN** the engine SHALL use those values, with seed 42 driving deterministic RNG

#### Scenario: Resolved seed is persisted on the session config

- **WHEN** the engine creates a session in either mode
- **THEN** `config.seed` SHALL equal the resolved seed and SHALL survive event-log persistence and rehydration

#### Scenario: Seed drives interactive combat dice, not only auto-resolve

- **GIVEN** an engine with an explicit seed
- **WHEN** its interactive session resolves initiative, attacks, heat, PSRs, hit locations or criticals
- **THEN** every d6 SHALL come from a roller seeded from that seed, with no `Math.random` fallback

#### Scenario: Optional-rule heat-scale criticals draw from the seeded stream

- **GIVEN** an explicit seed with the MaxTech heat-scale rule enabled
- **WHEN** a failed heat-scale critical check rolls a location in either mode
- **THEN** the location SHALL derive from that mode's seeded stream and SHALL NOT use the `Math.random` default location roller

### Requirement: Auto-Resolve Mode

The GameEngine SHALL provide a runToCompletion method that executes a fully automated battle and returns the completed game session.

#### Scenario: Run battle to completion

- **WHEN** `runToCompletion` is called with player units, opponent units and game units
- **THEN** the engine SHALL create a session with the configured radius and turn limit, start with `GameSide.Player`, run the 6-phase loop each turn with BotPlayer controlling every unit, and return the completed `IGameSession`

#### Scenario: Battle ends by elimination

- **WHEN** every unit of one side is destroyed (or a side starts with none)
- **THEN** the engine SHALL call endGame with the other side and reason `'destruction'` and return immediately

#### Scenario: Battle ends by turn limit

- **WHEN** the turn limit is reached without elimination
- **THEN** the engine SHALL pick the winner by surviving count and call endGame with reason `'turn_limit'`

### Requirement: Interactive Session Creation

The GameEngine SHALL provide a createInteractiveSession method that returns an InteractiveSession object for turn-by-turn control. The method SHALL construct a seeded d6 roller from the engine's resolved seed — a dedicated dice stream, independent of the bot-AI PRNG — and inject it into the InteractiveSession's `d6Roller` slot, so that every resolver in an engine-created session (including physical-attack special cases such as vibro-claw) draws from one shared seeded stream and none reaches the `Math.random`-backed default roller.

#### Scenario: Create interactive session

- **THEN** the returned session SHALL be in `GamePhase.Initiative` with `GameStatus.Active` and not game over

#### Scenario: Same seed and inputs produce identical interactive battles

- **GIVEN** two engines with the same seed and identical units driven through identical phase-advance sequences
- **THEN** their event streams SHALL be identical after normalizing timestamps and generated ids, with the same final outcome

#### Scenario: All resolvers share the injected stream

- **WHEN** any resolver rolls (initiative, weapon attack, heat, PSR, hit location, critical, physical special case, or optional-rule roll such as the MaxTech heat-scale critical location)
- **THEN** the roll SHALL come from, or derive deterministically from, the injected stream
- **AND** `Math.random` fallbacks SHALL be reachable only from direct InteractiveSession constructions that omit the roller

### Requirement: 6-Phase Turn Loop

The system SHALL execute a 6-phase turn loop in the following order: Initiative → Movement → WeaponAttack → PhysicalAttack → Heat → End. Units SHALL be locked before leaving Movement or WeaponAttack, attacks resolved before leaving WeaponAttack, and heat resolved before leaving Heat.

#### Scenario: Initiative phase

- **THEN** the engine SHALL call rollInitiative and advance to Movement

#### Scenario: Movement phase

- **THEN** for each non-destroyed unit the engine SHALL call `BotPlayer.playMovementPhase`, then `declareMovement` (destination, facing, movement type, MP used, heat) and `lockMovement`, then advance to WeaponAttack

#### Scenario: WeaponAttack phase

- **THEN** for each non-destroyed unit the engine SHALL call `BotPlayer.playAttackPhase` with enemy units, then `declareAttack` (target, weapons, firing arc) and `lockAttack`; then call `resolveAllAttacks` and advance to PhysicalAttack

#### Scenario: PhysicalAttack phase

- **THEN** the engine SHALL advance to Heat (physical attacks are pass-through in auto-resolve)

#### Scenario: Heat phase

- **THEN** the engine SHALL call resolveHeatPhase and advance to End

#### Scenario: End phase

- **THEN** the engine SHALL check `isGameEnded`; if over it SHALL call endGame with winner and reason, otherwise advance to Initiative

### Requirement: InteractiveSession State Access

The InteractiveSession SHALL provide methods to query game state, session data, and available actions.

#### Scenario: Get current state

- **THEN** `getState` SHALL return the current `IGameState`

#### Scenario: Get full session

- **THEN** `getSession` SHALL return the full `IGameSession` including events

#### Scenario: Get available actions for a unit

- **THEN** `getAvailableActions(unitId)` SHALL return `{ validMoves, validTargets }`, with every enemy and its usable weapon ids in `validTargets`
- **AND** a destroyed or unknown unit SHALL get empty arrays

### Requirement: InteractiveSession Player Actions

The InteractiveSession SHALL provide methods to apply player movement, weapon attack, and physical attack decisions. Each session-mutating action method — `applyMovement`, `applyAttack`, `applyPhysicalAttack`, `declareWithdrawal`, and `applyRuntimeMovementState` — SHALL reject mutation of a non-Active session with the same lifecycle error the session-management lifecycle rules mandate. The interactive physical-attack commit SHALL go through `applyPhysicalAttack` so the declaration lands on the engine's authoritative session. Movement applies only in Movement, attacks only in WeaponAttack, and never to destroyed units.

#### Scenario: Apply movement

- **WHEN** `applyMovement(unitId, to, facing, movementType)` is called in Movement
- **THEN** the session SHALL call `declareMovement` then `lockMovement`

#### Scenario: Apply attack

- **WHEN** `applyAttack(attackerId, targetId, weaponIds)` is called in WeaponAttack
- **THEN** the session SHALL build `IWeaponAttack` objects, compute the firing arc from attacker to target, call `declareAttack` and then `lockAttack`

#### Scenario: Apply physical attack declares on the engine session

- **WHEN** `applyPhysicalAttack(attackerId, targetId, attackType, limb)` is called in PhysicalAttack
- **THEN** the session SHALL call `declarePhysicalAttack` against `this.session`, the `PhysicalAttackDeclared` event SHALL appear in `getSession()`, and the once-per-session finalize/publish check SHALL run afterwards

#### Scenario: Action methods reject a completed session

- **GIVEN** `currentState.status` is `GameStatus.Completed`
- **WHEN** any session-mutating action method is called
- **THEN** it SHALL throw "Game is not active" without mutating the session

### Requirement: InteractiveSession Phase Advancement

The InteractiveSession SHALL provide an advancePhase method that progresses the game through the 6-phase turn loop. Straggler locking SHALL treat Locked, Revealed, and Resolved units as complete and SHALL NOT lock those units again during that advance.

#### Scenario: Advance from Initiative

- **THEN** advancePhase SHALL call rollInitiative and move to Movement

#### Scenario: Advance from Movement

- **THEN** advancePhase SHALL lock all unlocked units and move to WeaponAttack

#### Scenario: Advance from WeaponAttack

- **THEN** advancePhase SHALL lock all unlocked units, call resolveAllAttacks and move to PhysicalAttack

#### Scenario: Advance from PhysicalAttack

- **THEN** advancePhase SHALL move to Heat

#### Scenario: Advance from Heat

- **THEN** advancePhase SHALL call resolveHeatPhase and move to End

#### Scenario: Advance from End

- **THEN** advancePhase SHALL move to Initiative unless the game is over, in which case it SHALL not advance

#### Scenario: Advance after legal weapon completion

- **GIVEN** every active WeaponAttack unit has locked legally and the reveal boundary was emitted
- **WHEN** a phase advance is accepted
- **THEN** no extra `attack_locked` event SHALL be emitted, and the session SHALL move to PhysicalAttack without changing recorded events

#### Scenario: Reveal occurs during mixed-board straggler locking

- **GIVEN** a Pending unit precedes an already Locked unit in board key order
- **WHEN** an advance locks the Pending unit and emits `attacks_revealed` before reaching the later unit
- **THEN** the later unit SHALL stay complete and SHALL NOT emit another `attack_locked`

### Requirement: InteractiveSession AI Turn Execution

The InteractiveSession SHALL provide a runAITurn method that executes AI decisions for all units of a specified side.

#### Scenario: Run AI turn in Movement phase

- **WHEN** `runAITurn(GameSide.Opponent)` runs in Movement
- **THEN** each non-destroyed opponent unit SHALL get `BotPlayer.playMovementPhase`, `declareMovement` and `lockMovement`

#### Scenario: Run AI turn in WeaponAttack phase

- **WHEN** `runAITurn(GameSide.Opponent)` runs in WeaponAttack
- **THEN** each non-destroyed opponent unit SHALL get `BotPlayer.playAttackPhase`, `declareAttack` and `lockAttack`

#### Scenario: Run AI turn in other phases

- **THEN** runAITurn SHALL do nothing outside Movement and WeaponAttack

### Requirement: Winner Determination

The system SHALL determine the winner in order: mutual elimination → `'draw'`; one side eliminated → the other side; otherwise more surviving units wins; equal counts → `'draw'`.

#### Scenario: Winner by elimination (Player wins)

- **THEN** all opponent units destroyed SHALL return `GameSide.Player`

#### Scenario: Winner by elimination (Opponent wins)

- **THEN** all player units destroyed SHALL return `GameSide.Opponent`

#### Scenario: Draw by mutual elimination

- **THEN** all units of both sides destroyed (including in the same resolution) SHALL return `'draw'`

#### Scenario: Winner by surviving count (Player wins)

- **THEN** more surviving player units SHALL return `GameSide.Player`

#### Scenario: Winner by surviving count (Opponent wins)

- **THEN** more surviving opponent units SHALL return `GameSide.Opponent`

#### Scenario: Draw by equal surviving count

- **THEN** equal surviving counts SHALL return `'draw'`

### Requirement: Game Over Detection

The InteractiveSession SHALL provide an isGameOver method that checks if the game has ended.

#### Scenario: Game is over

- **THEN** isGameOver SHALL be true when every unit of one side is destroyed

#### Scenario: Game is not over

- **THEN** isGameOver SHALL be false while both sides have survivors

### Requirement: Game Outcome Calculation

The InteractiveSession SHALL provide a getResult method that returns the game outcome when the game is over.

#### Scenario: Get result when game is over

- **THEN** getResult SHALL return an `IGameOutcome` with winner, reason and statistics

#### Scenario: Get result when game is not over

- **THEN** getResult SHALL return null

### Requirement: Interactive and Spectator Turn Loops Progress Through PhysicalAttack

The interactive and spectator turn-loop drivers SHALL drive every phase of the 6-phase turn loop — including PhysicalAttack — by running the AI turn and advancing the phase when the engine sits in that phase, and SHALL re-read the live engine phase before each phase guard so a single driver tick always makes forward progress toward Heat, End, and game-over. The drivers SHALL NOT stall indefinitely on any single phase.

#### Scenario: Driver advances out of PhysicalAttack

- **GIVEN** a driver whose session is in `GamePhase.PhysicalAttack` and not over
- **WHEN** the driver ticks
- **THEN** it SHALL run the PhysicalAttack AI turn and call `advancePhase`, leaving PhysicalAttack

#### Scenario: A single tick walks the full phase order without livelock

- **WHEN** a started session runs one full-turn tick
- **THEN** it SHALL run Movement → WeaponAttack → PhysicalAttack → Heat → End exactly once each and reach the game-over / next-turn check

#### Scenario: Loop terminates on elimination

- **GIVEN** a timer-driven loop over a fixture where one side is eliminated
- **THEN** `isGameOver` SHALL become true and the loop SHALL stop, never remaining in PhysicalAttack with `isGameOver` false

### Requirement: Auto-Resolve Outcome Integrity

The game outcome returned by auto-resolve SHALL be consistent with the completed session's record: the reported turns-played count SHALL equal the number of turns actually executed, and the end reason 'turn_limit' SHALL only be reported when the executed turn count reached the configured turn limit.

#### Scenario: Turn-limit reason requires the limit to be reached

- **GIVEN** a turn limit of 9 and reason 'turn_limit'
- **THEN** turns played SHALL be at least 9

#### Scenario: Outcome statistics match the session record

- **THEN** turns played, per-side losses and damage totals SHALL match the session's event record

#### Scenario: Early termination reports its true reason

- **GIVEN** a battle ending before the turn limit without elimination
- **THEN** the reason SHALL name the actual condition (e.g. objective, stalemate) and SHALL NOT be 'turn_limit'

### Requirement: Single-Player Launch Seed Threading

Every single-player launch surface — the pre-battle launch and skirmish flows and the quick-game start actions — SHALL accept an optional explicit seed sourced from a `?seed=N` query parameter on its page route, mirroring the multiplayer WebSocket seed convention. The parameter SHALL be parsed with `Number.parseInt` and guarded by `Number.isFinite`; when absent or invalid, the surface SHALL fall back to `Date.now()` (the pre-change behavior) without throwing. The parsed seed SHALL be passed into the GameEngine configuration so the resulting battle is reproducible.

#### Scenario: Explicit seed produces a reproducible launch

- **GIVEN** a launch page with `?seed=424242`
- **WHEN** the battle launches (auto-resolve, interactive, skirmish or quick-game start)
- **THEN** the GameEngine SHALL use seed 424242
- **AND** another launch with the same seed and identical units, pilot stats, forces, map, deployment, rules and turn limit SHALL produce the same outcome

#### Scenario: Independent pre-battle auto-resolve preserves completed history

- **GIVEN** two fresh encounters with identical inputs and seed 424242, each auto-resolved through its own page load with `?seed=424242`
- **THEN** encounter and session ids SHALL differ while persisted seeds and gameplay inputs match (only identity and presentation metadata may differ)
- **AND** winners, turn counts and event counts SHALL match without pinning a seed-to-outcome golden
- **AND** the first Completed encounter's session link and saved history SHALL be unchanged after the second run

#### Scenario: Absent seed preserves current behavior

- **THEN** without `?seed` the engine seed SHALL fall back to `Date.now()`

#### Scenario: Invalid seed falls back silently

- **GIVEN** `?seed=abc`
- **THEN** the `Number.isFinite` guard SHALL fail and the seed SHALL fall back to `Date.now()` without throwing or seeding `NaN`

### Requirement: Recovered Session Dice Re-Seeding

When rehydrating an interactive session from persisted state, the recovery factory SHALL reconstruct the session RNG from the persisted `config.seed` when one is present: a fresh seeded PRNG for bot-AI decisions and a seeded d6 roller for combat dice, both re-seeded **from position zero**. Recovery SHALL NOT claim continuation of the interrupted dice stream — no roll count or PRNG position is persisted, so the post-recovery roll sequence is a re-seeded stream, not a resumption. Sessions whose persisted config carries no seed — including all sessions persisted before this capability and all multiplayer-recovered matches — SHALL be rehydrated with exactly the pre-change RNG wiring, byte-identical in behavior.

#### Scenario: Recovered session with a persisted seed gets seeded dice

- **GIVEN** a persisted single-player session with a finite `config.seed`
- **THEN** recovery SHALL seed the bot-AI PRNG and the combat d6 roller from it, starting at position zero

#### Scenario: Identical rehydrations produce identical continuations

- **GIVEN** the same seeded session rehydrated twice and driven through identical continuations
- **THEN** both event streams SHALL be identical after normalizing timestamps and ids
- **AND** the check SHALL be run-to-run equality only, pinning no outcome, roll value or sequence to the seed

#### Scenario: Recovery is re-seed, not continuation

- **THEN** a recovered session's dice SHALL restart at stream position zero, and nothing SHALL assume they match an uninterrupted run

#### Scenario: Sessions without a persisted seed recover unchanged

- **GIVEN** a legacy single-player session or a multiplayer match with no seed
- **THEN** recovery SHALL use exactly the pre-change RNG wiring, and multiplayer recovery SHALL be unchanged

### Requirement: Exhaustive Auto-resolve End-reason Conversion

The GameEngine auto-resolve adapter SHALL explicitly handle every member of the existing outcome-reason union and SHALL fail TypeScript checking when a new member is not handled. It SHALL preserve the current mappings exactly: `concede` to `concede`, `turn_limit` to `turn_limit`, `objective` to `objective`, and `elimination`, `mutual_destruction`, `aborted`, and `timeout` to `destruction`.

The legacy `aborted` and `timeout` mappings SHALL stay as listed; changing them is separate work. Seeded `runToCompletion`, QuickResolve, and campaign fast-forward outcomes, event streams, and digests SHALL remain unchanged.

#### Scenario: Every existing reason retains its mapping

- **THEN** each current reason's terminal event SHALL use the mapping above

#### Scenario: Future reason requires an explicit decision

- **GIVEN** a new outcome-reason member with no adapter case
- **THEN** TypeScript checking SHALL fail at the exhaustive guard

### Requirement: One campaign action and event path

The solo development engine SHALL resolve player, automated and headless actions against the same campaign snapshot with the same validation, activation, dice and event path. It SHALL rebuild battle state at every event boundary and continue exact seeded play from a saved command boundary using only recorded battle facts. The service SHALL recheck access before loading or saving a battle. Terminal outcomes SHALL retain the original campaign, scenario, unit and pilot identities.

#### Scenario: Restart between two commands

- **WHEN** an encounter is saved mid-battle, reloaded and given the same remaining decisions
- **THEN** accepted actions, dice, ordered events, damage, state, next turn and terminal outcome equal uninterrupted play
- **AND** a refused command advances neither events nor random state

#### Scenario: A planner proposes an illegal action

- **WHEN** the proposed action fails validation or a physical attack produces a restriction without a declaration
- **THEN** the automated player submits one Pass through the same command path
- **AND** only the accepted command and its events enter the history

#### Scenario: The campaign replays a scenario

- **WHEN** the same campaign seed and scenario ID are used for a new encounter
- **THEN** the combat seed stays the same and the encounter gets a new match identity
- **AND** another accepted command advances its own match without applying campaign consequences

### Requirement: Solo player actions and visible history

The server SHALL accept a player decision only for the current battle position and authorized side. The player view SHALL derive displayed state from the visible event sequence, withholding sealed opposing choices until reveal, the private seed, continuation rolls, command log and opposing combat profiles. The server SHALL retain the complete evidence for recovery.

#### Scenario: Reopen during a sealed choice

- **WHEN** the owner resumes while the opponent has a sealed declaration
- **THEN** the visible log and state still hide that declaration
- **AND** an action based on an obsolete event count changes nothing

#### Scenario: An earlier result invalidates a locked choice

- **WHEN** the engine emits an invalidated attack while advancing a locked WeaponAttack phase and confirms a phase change or game end in that batch
- **THEN** the complete resolution stays in order and recovery can continue past it
- **AND** an invalid new declaration still consumes no activation or dice

### Requirement: Verified solo history reuse

The source MAY reuse verification of the same committed match digest within a bounded cache on the same database handle. It SHALL still verify the saved content, owner, campaign and encounter linkage, and reconstruct the continuation state from the saved record. Unknown history SHALL pass full command replay before its verification is reused.

#### Scenario: Alternating completed matches

- **WHEN** the owner repeatedly opens two unchanged matches
- **THEN** each can retain its own verification without keeping mutable sessions in the cache
- **AND** modified evidence, lost authority or a mismatched live encounter cannot be accepted on the strength of a cache hit
