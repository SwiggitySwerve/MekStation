# indirect-fire-system Specification

## Purpose

Defines indirect fire for LRM-family weapons: eligibility, spotters and NARC/iNarc overrides, to-hit penalties, semi-guided TAG fallback, spotter election and liveness, Forward Observer, minimum range, and the engine integration contract.

## Requirements

### Requirement: LRM Indirect Fire Mode

The weapons in the Indirect-Eligible Weapon Catalog SHALL fire at targets without direct LOS when either:

- a friendly spotter that did not run or jump has LOS to the target (Forward Observer does not waive this), or
- the target carries a NARC or iNarc mark from the attacker's team.

Otherwise `computeIndirectFireContext` SHALL return a refusal with the reason. On a blocked line, an interactive command with no surviving mount SHALL emit `AttackInvalid` with reason `NoLineOfSight` and record no declaration, target lock, heat, ammo or indirect-fire event. Check the requested trajectory separately for each mount.

#### Scenario: Indirect fire with valid LOS spotter

- **WHEN** an LRM fires indirectly and a friendly unit has LOS
- **THEN** that spotter MUST be stationary or have walked, and the attack SHALL use standard to-hit plus indirect modifiers

#### Scenario: Indirect fire with no spotter and no NARC

- **WHEN** there is no friendly LOS and no friendly NARC/iNarc mark
- **THEN** the resolution SHALL have `permitted: false`, no spotter and a reason explaining why no friendly spotter is available

#### Scenario: Interactive no-spotter rejection has no side effects

- **WHEN** such an attack reaches the interactive session
- **THEN** `AttackInvalid` with reason `NoLineOfSight` SHALL be emitted, and no declaration, lock, heat, ammo or indirect event SHALL be recorded

#### Scenario: Direct-fire ineligible weapon attempts indirect

- **WHEN** an AC/20, PPC or large laser attempts indirect fire
- **THEN** it SHALL be rejected per the catalog

### Requirement: Indirect Fire To-Hit Penalty

Indirect fire SHALL add +1 to-hit on top of every other modifier.

#### Scenario: Indirect fire base penalty

- **THEN** an indirect LRM attack SHALL get +1 in addition to range, movement, terrain and other modifiers

### Requirement: Spotter Movement Penalty

A spotter that walked SHALL add a further +1, for a total of +2. A stationary spotter (`MovementType.Stationary`) adds nothing beyond the base +1. A spotter that ran or jumped SHALL be ineligible.

#### Scenario: Spotter walked this turn

- **THEN** the indirect penalty SHALL total +2

#### Scenario: Spotter stood still

- **THEN** only the base +1 SHALL apply

#### Scenario: Spotter ran or jumped

- **THEN** the unit SHALL NOT be eligible to spot

### Requirement: Indirect Fire Minimum Range

Indirect fire SHALL keep the weapon's minimum-range penalty, measured to the target.

#### Scenario: LRM minimum range applies

- **WHEN** the target is inside the LRM's minimum range
- **THEN** the penalty SHALL apply

### Requirement: Semi-Guided LRM with TAG

A semi-guided LRM SHALL use the semi-guided hit table only when a friendly TAG designation was set this turn; that resolution has `IIndirectFireResolution.basis` `'semi-guided-tag'`. A prior-turn designation counts as absent. Without a current TAG, the LRM SHALL fall back to standard indirect fire (LOS spotter or NARC), not direct fire. With none of the three, it SHALL be rejected with `'No valid spotter, no NARC, no current-turn TAG'`.

#### Scenario: Semi-guided LRM with current-turn TAG

- **THEN** the attack SHALL use the semi-guided table with basis `'semi-guided-tag'`

#### Scenario: Semi-guided LRM with stale TAG designation

- **GIVEN** the target was TAGged only on a previous turn
- **THEN** TAG SHALL count as absent, and standard indirect rules SHALL apply

#### Scenario: Semi-guided LRM without TAG and without spotter

- **THEN** the attack SHALL be rejected with `'No valid spotter, no NARC, no current-turn TAG'`

### Requirement: Arrow IV Indirect Fire (Future)

When implemented, Arrow IV artillery SHALL use artillery deviation rules and SHALL NOT require a spotter, though a spotter improves accuracy. It is not implemented yet.

#### Scenario: Arrow IV indirect fire

- **WHEN** Arrow IV fires indirectly
- **THEN** it SHALL use deviation rules and need no spotter

### Requirement: Indirect Fire LOS Validation

For a spotted indirect attack, validate sight from the spotter and measure range from the attacker. A blocked direct line SHALL exclude direct-only and forced-Direct mounts. Under the default options a clear line SHALL exclude an ordinary launcher explicitly set to Indirect. An unavailable mount SHALL NOT select a spotter, receive a target number or block an eligible sibling. An indirect attack SHALL NOT use C3.

See MegaMek `48fcb2f64a1b`, `Compute.java:1319,1562–1568,7863–7878`, `GameOptions.java:89,244` and `ComputeToHit.java:405–477`. The [trajectory rule](../../../src/utils/gameplay/weaponAttackBuilder.RULES.md#declared-trajectory-and-family-inputs) describes the represented exceptions.

#### Scenario: Attacker has no LOS but spotter does

- **THEN** the attack SHALL be permitted, with range measured from the attacker

#### Scenario: Only one mount can use the spotter

- **GIVEN** an obstructed line, a stationary spotter and an automatic LRM at Long range with gunnery 4 and no other modifiers
- **WHEN** the volley also contains a laser or an LRM set to Direct
- **THEN** only the automatic LRM SHALL fire, at 9, in either order

#### Scenario: An explicit indirect request on a clear line

- **WHEN** an ordinary LRM set to Indirect and an automatic LRM have clear direct sight
- **THEN** only the automatic mount SHALL fire directly, retaining any applicable C3 benefit
- **AND** the refused mount SHALL spend no ammunition, heat or dice

### Requirement: Engine Integration Contract

The session, preview and runner SHALL use [the shared indirect resolution](../../../src/utils/gameplay/indirectFireResolution.ts) before pricing an eligible indirect shot. It derives occupied lines of sight, candidates and team marks from the represented state. The session's `computeIndirectFireContext` delegates to that owner. A permitted indirect result SHALL identify its basis, spotter ID or null and integer penalty.

#### Scenario: Resolver invokes the contract before to-hit calculation

- **GIVEN** an LRM-15 attack from A on hex H without LOS
- **THEN** the attack SHALL use the resolved penalty and record the elected spotter for replay

#### Scenario: Helper remains pure and engine-independent

- **WHEN** synthetic spotter candidates are supplied to the pure rule in `indirectFire.ts`
- **THEN** it SHALL resolve them without constructing a game session

### Requirement: Spotter Liveness Check

If the elected spotter is destroyed before damage resolves (`S.combatState.destroyed === true`), the attack SHALL become an auto-miss. The system SHALL emit `IndirectFireSpotterLost` with reason `'Spotter destroyed before resolution'` and still consume the attack's ammo and heat. A damaged spotter that survives changes nothing.

#### Scenario: Spotter destroyed between to-hit and damage

- **GIVEN** a successful to-hit roll and a spotter destroyed by a higher-initiative attack
- **THEN** the attack SHALL auto-miss, `IndirectFireSpotterLost` SHALL be emitted, and ammo and heat SHALL be applied as if it fired

#### Scenario: Spotter survives — no penalty change

- **WHEN** the spotter is damaged but survives
- **THEN** the attack SHALL proceed with no `IndirectFireSpotterLost`

### Requirement: NARC / iNarc Spotter Override

A target marked by NARC or iNarc from the attacker's team SHALL be valid without LOS. Such a resolution has basis `'narc'` or `'inarc'`, `spotterId: null`, no spotter-walked penalty and the base +1. It SHALL emit `IndirectFireNarcOverride` carrying the basis. Marks from another team SHALL be ignored, falling back to spotter election or rejection.

#### Scenario: NARC-marked target without LOS spotter

- **THEN** `computeIndirectFireContext` SHALL return `{ permitted: true, isIndirect: true, basis: 'narc', spotterId: null, toHitPenalty: 1 }` and emit `IndirectFireNarcOverride`

#### Scenario: iNarc behaves identically with different basis tag

- **THEN** an iNarc mark SHALL give basis `'inarc'`, carried in the event payload

#### Scenario: NARC by enemy team does not enable indirect

- **GIVEN** a mark from another team
- **THEN** it SHALL be ignored, and with no LOS spotter the attack SHALL be rejected

### Requirement: Forward Observer SPA

A spotter whose pilot has `FORWARD_OBSERVER` SHALL add no spotter-walked penalty; the base +1 still applies. It SHALL emit `IndirectFireForwardObserver`, and a FO spotter that ran or jumped SHALL still be ineligible. Projection and commit SHALL both recognize FO whether abilities are stored on `pilotSpas` or legacy `abilities`, and SHALL produce the same modifier stack.

#### Scenario: FO spotter walked — no penalty add

- **GIVEN** a walked FO spotter
- **THEN** `toHitPenalty` SHALL be 1, and `IndirectFireForwardObserver` SHALL be emitted

#### Scenario: FO spotter ran — still ineligible

- **GIVEN** a FO spotter that ran
- **THEN** it SHALL NOT be eligible

#### Scenario: Projection and commit paths hydrate FO consistently

- **GIVEN** FO stored on `pilotSpas` or legacy `abilities`
- **THEN** projection and commit SHALL both recognize it and produce the same modifiers for the same board

### Requirement: Indirect-Eligible Weapon Catalog

A single catalog SHALL list the indirect-eligible families: LRM, LRM (Improved), MML with LRM ammo, Mek Mortar and NLRM. Streak LRM, ATM, MRM, Rocket Launcher and direct-fire energy or ballistic weapons SHALL NOT be eligible. The UI SHALL reject toggling an ineligible weapon to `'Indirect'`. If such a toggle bypasses the UI, the resolver SHALL treat the weapon as `'Direct'`.

#### Scenario: LRM-15 toggle to indirect mode succeeds

- **THEN** toggling an LRM-15 to `'Indirect'` SHALL be accepted

#### Scenario: AC/20 toggle to indirect mode is rejected

- **THEN** the toggle SHALL be rejected with `'AC/20 cannot fire indirectly'`, and the resolver SHALL treat a bypassed toggle as `'Direct'`

#### Scenario: MML loaded with SRM is ineligible

- **GIVEN** an MML loaded with SRM-2 ammo
- **THEN** the toggle SHALL be rejected with `'MML cannot fire indirectly with SRM ammo loaded'`

#### Scenario: Streak SRM/LRM never eligible

- **THEN** Streak SRM-2 and Streak LRM-5 toggles SHALL be rejected, because lock-on precludes indirect fire

### Requirement: Spotter-Election Determinism

With several valid spotters, the resolver SHALL elect one by these tiebreaks, in order:

1. lowest movement penalty (Stationary before Walked; Ran/Jumped are ineligible)
2. closest hex range to the target
3. lowest `entityId`, compared lexicographically

#### Scenario: Two equally-eligible stationary spotters — closer wins

- **GIVEN** stationary spotters at 4 and 7 hexes from the target
- **THEN** the one at 4 hexes SHALL be elected

#### Scenario: Equally-close stationary spotters — lowest id wins

- **GIVEN** stationary `'mek-12'` and `'mek-3'`, both 5 hexes away
- **THEN** `'mek-3'` SHALL be elected, because `'mek-12'` sorts after `'mek-3'`

#### Scenario: Stationary preferred over walked

- **THEN** a stationary spotter SHALL beat a walked one

### Requirement: Min-Range Calculation Origin

Indirect minimum range SHALL be measured from the attacker to the target, never from the spotter.

#### Scenario: Attacker within min-range despite distant spotter

- **GIVEN** the attacker 3 hexes from the target (LRM minimum 6) and the spotter 10 hexes away
- **THEN** the min-range penalty SHALL apply, ignoring the spotter's distance

#### Scenario: Attacker outside min-range with nearby spotter

- **GIVEN** the attacker 12 hexes away and the spotter 2 hexes away
- **THEN** no min-range penalty SHALL apply
