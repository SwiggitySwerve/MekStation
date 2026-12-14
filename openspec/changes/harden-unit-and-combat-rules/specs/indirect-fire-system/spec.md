## MODIFIED Requirements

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

### Requirement: Indirect Fire LOS Validation

For a spotted indirect attack, validate sight from the spotter and measure range from the attacker. A blocked direct line SHALL exclude direct-only and forced-Direct mounts. Under the default options a clear line SHALL exclude an ordinary launcher explicitly set to Indirect. An unavailable mount SHALL NOT select a spotter, receive a target number or block an eligible sibling. An indirect attack SHALL NOT use C3.

See MegaMek `48fcb2f64a1b`, `Compute.java:1319,1562–1568,7863–7878`, `GameOptions.java:89,244` and `ComputeToHit.java:405–477`. The [trajectory rule](../../../../../src/utils/gameplay/weaponAttackBuilder.RULES.md#declared-trajectory-and-family-inputs) describes the represented exceptions.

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

The session, preview and runner SHALL use [the shared indirect resolution](../../../../../src/utils/gameplay/indirectFireResolution.ts) before pricing an eligible indirect shot. It derives occupied lines of sight, candidates and team marks from the represented state. The session's `computeIndirectFireContext` delegates to that owner. A permitted indirect result SHALL identify its basis, spotter ID or null and integer penalty.

#### Scenario: Resolver invokes the contract before to-hit calculation

- **GIVEN** an LRM-15 attack from A on hex H without LOS
- **THEN** the attack SHALL use the resolved penalty and record the elected spotter for replay

#### Scenario: Helper remains pure and engine-independent

- **WHEN** synthetic spotter candidates are supplied to the pure rule in `indirectFire.ts`
- **THEN** it SHALL resolve them without constructing a game session
