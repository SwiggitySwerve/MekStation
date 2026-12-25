# Alternating battles

The alternating sequence is a MekStation house rule. This file is its contract.

## Authority and compatibility

`battleOpening.ts` validates the opening. `ReplayFidelityVersion.ts` owns the producer releases. Release 4 carries `turnSequence: 'alternating'`, the seed, house rules and deployment contract. The state reducer derives `sequencedTurns` only from the recorded opening. Existing sessions keep their recorded rules. The standalone simulator and proof producers use the previous release. Recorded Quick Games and encounters also use release 4 when auto-resolved. In that release, `turnLimitOutcome.ts` keeps the last numbered round playable through heat. The engine drains its pending end checks before the final time-limit result. Earlier releases keep their recorded cutoff.

## One turn

1. `turnSequence.ts` records the deciding initiative roll after the existing modifiers. Tied sides both roll again until one is ahead, as upstream does (`TurnOrdered.java:512-547`). The winner may lead or defer. A recorded roll without a recorded choice remains pending across recovery.
2. `gameSessionActivation.ts` filters the roster for eligibility, then `alternatingOrder.ts` interleaves the two sides for each window. A unit must commit or pass before the next can act. A surplus side finishes its remaining units.
3. Keep movement traces until movement locks. Only show a draft to its owner. Use the viewer's allowed event stream and currently visible tokens for committed routes.
4. `physicalTiming.ts` and `gamePhaseTransitions.ts` open the optional early window after movement. A unit joins it only with an adjacent enemy and either a qualifying move or Street Fighter. A charge needs a forward run and Death From Above needs a jump without mechanical boosters. Infantry, battle armor and ProtoMechs make neither, so their moves open no window (`movementAttack`; `Infantry.java:396-403`, `ProtoMek.java:1024-1031`). Street Fighter allows one otherwise legal melee action here. Every attack must satisfy the physical subsystem. Resolve early damage before shooting. Declaring early spends the turn's melee even on a miss. Passing preserves ordinary melee. The automatic simulator follows the same window, turn order and initiative (`simulation/runner/phases/turnOrder.ts`, `physicalAttack.ts`). A unit that declared a charge or Death From Above has no weapon fire, TAG or spot that turn, and one that fired or spotted may not declare either (`physicalAttacks/chargeAndFire.ts`, `Entity.java:11896-11902`, `11971-11974`). The computer declares one only when its damage to the target less its damage to the attacker, times the chance to hit, beats the best volley it would give up, or zero when no shooting is ahead (`weighedAgainstShooting` in `simulation/ai/BotPlayerPhysical.ts`).
5. `gameSessionAttackResolution.ts` prepares all committed shots before applying damage. Reserve ammunition once, retain return fire, and fold the deterministic results in order. Once a shot resolves, a change in eligibility cannot add a shooter to that volley. Rebuild this decision from the current turn's weapon locks and resolved shots, including when the last actor ejected without a reveal. The review controls read the settled results.
6. Resolve ordinary adjacent melee among eligible survivors, then heat and end of turn. Identify each physical window by the incoming phase change. Only resolve declarations from that window. A completed window cannot take new orders after displacement.
7. Declarations in one window resolve in event order against the live board. If an earlier strike has moved either unit out of reach, the later declaration resolves as a void `PhysicalAttackResolved` with the restriction code, such as `TargetNotAdjacent` (`resolvedTargetOrInvalidReason` in `gameSessionPhysicalResolution.ts`). It rolls no dice and applies no damage, displacement, charge or Death From Above miss effects. The attacker's melee for the window is still spent.

## Reference boundary

The pinned MegaMek reference in `config/reference-policy/derivation.json` is `48fcb2f64a1b3f2d575707ce5653dad64927b587`. `SpaCatalog.java:111` supplies the identifier `street_fighter`. `resources/megamek/common/options/messages.properties:1510-1511` describes a physical attack during shooting. MekStation explicitly resolves this attack before shooting and bars a second melee. The pilot's admitted ability list controls access. Client input cannot grant an ability.

## More than two sides

- Every side is on its own and rolls its own initiative (`freeForAllInitiative.ts`). Only tied sides roll again (`TurnOrdered.java:512-547`). The order is set at once, lowest roll first (`TurnOrdered.java:553-703`). Nobody chooses to lead or defer, so the roll itself starts movement.
- Sides take turns in that order, one activation each (`alternatingOrder.ts`).
- The last side with a unit on the field wins (`lastSideStanding` in `battleSides.ts`). A side that concedes or loses its last player leaves, and the battle goes on while two sides stand.
- A battle of two sides records the same events and rolls the same dice as before.

## Rule sources

None of this sequence is upstream parity. Each rule falls into one of three groups. Java citations are at MegaMek `48fcb2f64a1b3f2d575707ce5653dad64927b587`.

Requested variants:

- The initiative winner chooses to lead or defer (`pendingInitiativeWinner` and `chooseFirstMover` in `turnSequence.ts`). Upstream has no choice. `TurnOrdered.java:580` sorts by initiative so the lowest roll moves first.
- Sides alternate one activation at a time, and the larger side then finishes its surplus (`alternatingOrder.ts`). Upstream allocates `num_turns / min` turns to each side per round (`TurnOrdered.java:681-704`, `TWRulesGame.java:90-93`). With front-loaded initiative it uses the ceiling instead. A larger force therefore moves several units in a block.
- An early physical window opens after movement and before shooting (`entersEarlyPhysical` and `hasEarlyAttack` in `physicalTiming.ts`). Charges and Death From Above resolve only in that window. Upstream resolves all physical attacks in the single physical phase after firing (`TWPhaseEndManager.java:228-233`).
- Street Fighter allows one other melee attack in the early window. Declaring it spends that unit's melee for the turn (`physicalTypeAllowed` and `participatesInPhysicalWindow` in `physicalTiming.ts`). Upstream marks `street_fighter` `NOT_IMPLEMENTED` (`SpaCatalog.java:111`), so there is no upstream behaviour to match. Its description places the attack during the weapon attack phase (`messages.properties:1511`), not in a separate earlier window.

Local simplification:

- A charge needs a run this turn, with no backward movement (`chargeAttackerMovementRestriction` in `physicalAttacks/restrictionChargeValidationHelpers.ts`). `movementAttack` repeats this test to choose the early option (`physicalTiming.ts`). Upstream bars jumping, backward steps, ending prone and evading (`ChargeAttackAction.java:436-456`). It does not require running, so a walking unit can charge.

Actual upstream differences in mechanics:

- Upstream rolls initiative per team or player through `TurnOrdered.rollInitAndResolveTies` (`TurnOrdered.java:413-548`). It also allocates even turns and aero, small-craft and other unit-class turns separately (`TurnOrdered.java:706-911`). MekStation rolls once per side and builds one ground roster.
- Upstream declares a charge as a `CHARGE` step in the movement path and requires the path to reach the target's hex (`ChargeAttackAction.java:432-434`, `466-491`). MekStation declares the charge after movement locks, from an adjacent hex (`isAdjacentEnemy` in `physicalTiming.ts`, `declarePhysicalAttack` in `gameSessionPhysical.ts`).
- When an earlier attack has moved the target, upstream still moves a charger into the target's original hex (`TWGameManager.java:15438-15445`) and drops a Death From Above attacker into it (`TWGameManager.java:16980-16992`). In an alternating battle MekStation voids the later charge or Death From Above without moving or dropping the attacker (`resolvedTargetOrInvalidReason` in `gameSessionPhysicalResolution.ts`). Upstream, like MekStation, requires adjacency when the attack is declared (`ChargeAttackAction.java:190-191`, `DfaAttackAction.java:290-292`). Earlier releases keep their recorded outcome.

## Evade

Evade is a movement type (`movement/declaredMovementState.ts`), so an evading unit never qualifies for a charge or Death From Above. Its activation rules are a local decision that keeps event streams reproducible. Its attack bars match upstream. A landed aircraft cannot evade, but a landed Land-Air 'Mech in fighter mode can (`withTaxiLimit` in `movement/runtimeCapability.ts`).

- Shooting: an evading unit keeps its activation. Any shot it declares is recorded as `AttackInvalid` with `AttackerEvading` and rolls no dice (`invalidateEvadingAttackerAttack` in `gameSessionAttackResolutionValidation.ts`, `invalidateAttackDeclaration` in `gameSessionCore.attack.ts`). Upstream bars fire from an evading unit other than a DropShip or JumpShip (`ComputeToHitIsImpossible.java:328-331`).
- Early melee: an adjacent evading unit receives an activation only with Street Fighter (`participatesInPhysicalWindow`).
- Ordinary melee: an adjacent evading unit receives an activation unless it declared in the early window (`participatesInPhysicalWindow`).
- In either melee window the alternating engine refuses every declaration without recording an event (`declarePhysicalAttack` in `gameSessionPhysical.ts`, `physicalAttacks/restrictionValidationShared.ts`). The unit can only pass. Upstream bars physical attacks while evading (`PhysicalAttackAction.java:103-106`, `ChargeAttackAction.java:453-456`, `DfaAttackAction.java:166-168`).
- The live controls tell the owner to pass (`src/components/gameplay/turnSequence/turnPresentation.ts`).

The physical subsystem also enforces rules that this file does not list, such as a target already making a displacement attack (`ChargeAttackAction.java:236-239`) and a target that has not finished moving (`ChargeAttackAction.java:241-246`). The early window always opens after movement, so it meets the second rule.

## Commands and visibility

`InteractiveSession.phases.ts` owns the command boundary. Solo automation shares the campaign action resolver. The multiplayer host validates seats and owns dice, adjudication and audience filtering. An opposing order remains private until its applicable lock. Each physical window reveals only its own orders. Historical review may inspect an intermediate event without advancing the game.

The campaign server filters orders by the player's side in the opening and folds the visible log before sending it. The board keeps that log with its state. If the log still contains a sealed enemy order, the board asks for a reload because removing the order locally could leave its effects in the state.

A hosted player's broadcast can deliver a declaration after the lock that released it. Only mirror hydration applies `gameSessionBroadcast.ts` to preserve the visible lock and current phase. A gap in delivery also requires the seedless display mode. The board uses the hydrated session's own events. Authoritative replay and continuation use the original event fold.

## Movement and displacement

The same opening selects the stricter movement rules: no two ground units may end in the same place, and a running turn on pavement risks one skid. The [movement rules](movement/README.md) explain legal transit, landing, moving footprints and the preview. A forced displacement uses the live board after earlier resolutions. A hosted preview is advisory and consumes no dice. A refusal due to a hidden occupant must not identify the unit.
