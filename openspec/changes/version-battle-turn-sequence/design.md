## Context

The event log is the authority for play and recovery. A saved battle can be between the dice roll and the order decision, between activations, or in either of two physical windows. The map, automatic opponent and server must agree about that point.

## Goals / Non-Goals

Teach and enforce the requested sequence for new playable matches. Preserve previous releases and existing recorded decisions. This change does not migrate saved games, replace the standalone simulation loop, or authorize access to hidden moves.

## Decisions

1. The recorded opening opts into release 4 with `turnSequence: 'alternating'`. Derive the runtime flag from that opening. Retain the pinned rules and seed of release 3. The existing deployment rule stays intact.
2. Separate the roll from the order decision. Use the existing initiative modifiers and tie rule. The winner may lead or defer. Automated winners defer. Filter for phase eligibility before interleaving the two sides, preserving each side's stable roster order and allowing an unmatched tail.
3. A unit lock finishes one activation. Advancing the phase is a separate command. Re-evaluate the active actor on every command. A phase cannot auto-commit pending choices. A pass spends the activation without declaring an attack.
4. The previous phase disambiguates early and regular physical attacks. Only declarations since the current entry can resolve. A pending or already resolved window consumes no dice. Applying displacement cannot admit a new actor after commitments close. Declarations resolve in event order against the live board. A later declaration that an earlier strike moved out of reach resolves void with its restriction code. It rolls no dice and applies no damage, displacement or charge and Death From Above miss effects.
5. A volley reserves eligible shots and available ammunition before applying damage. One host command commits results in deterministic event order, including simultaneous return fire. A reviewer can follow individual effects without resubmitting a command.
6. Show only routes and effects available in the viewer's projection. Preserve sealed declarations, authority checks and the distinction between a known unit and its last known contact.
7. Recorded Quick Game and encounter auto-resolve use the same automated commands as spectator play. Suppress interactive persistence and publication, leaving the completed log and campaign result to the caller. The demo also supplies a stable id. In release 4 the final round remains playable through heat and its end checks, including a game limited to a single round.

## Rule Provenance

This sequence is a house rule. It does not claim MegaMek parity. `src/utils/gameplay/RULES.md` lists the evidence at MegaMek `48fcb2f64a1b3f2d575707ce5653dad64927b587`, the pin in `config/reference-policy/derivation.json`.

- Requested variants: the winner leads or defers, sides alternate one-for-one until one runs out, and an early physical window comes before shooting. In that window Street Fighter allows one melee attack and declaring it spends the turn's melee. Upstream sorts the lowest initiative first and allocates turns in proportion to unit count (`TurnOrdered.java:580`, `681-704`; `TWRulesGame.java:90-93`). It resolves all physical attacks after firing (`TWPhaseEndManager.java:228-233`) and marks `street_fighter` `NOT_IMPLEMENTED` (`SpaCatalog.java:111`).
- Kept local simplifications: a tie goes to the player side, where upstream rerolls (`TurnOrdered.java:512-547`). A charge also needs a forward run, but upstream allows walking and bars only jumping, backward steps, ending prone and evading (`ChargeAttackAction.java:436-456`).
- Upstream mechanics not modelled: per-team rolls and per-class turn allocation (`TurnOrdered.java:413-548`, `706-911`), and charges declared as a movement step into the target's hex (`ChargeAttackAction.java:432-434`, `466-491`).
- Local decision: a void later charge or Death From Above leaves the attacker in place. Upstream moves a charger into the target's original hex (`TWGameManager.java:15438-15445`) and drops a Death From Above attacker into it (`TWGameManager.java:16980-16992`).
- Evade attack bars match upstream: no ranged fire (`ComputeToHitIsImpossible.java:328-331`) and no physical attack (`PhysicalAttackAction.java:103-106`). Its activations are a local decision. An evading unit keeps its shooting activation, where any shot is recorded as invalid without a roll. Beside an enemy it receives a pass-only activation in ordinary melee, and with Street Fighter in early melee. Evade is its own movement type, so it never qualifies for a charge or Death From Above. Retaining these activation boundaries keeps existing event streams reproducible.
- Release 4 alone enables these rules. Earlier releases, their seeds and their recorded physical outcomes replay unchanged.

## Risks / Trade-offs

A second physical phase in one turn can accidentally reuse the first phase's orders. Scope locks, resolution and reveals by entry and sequence. A new initiative prompt can stall automation. Exercise both winners and an uneven force. Replaying earlier releases under new rules could silently change a saved match. Select the producer at creation and reject contradictory openings.

## Migration Plan

Deploy the reader with the writer. Enable the sequence only at new playable launch sites. Older readers request a reload for a newer producer. Returning launch sites to the old writer must retain the new reader for games already created.
