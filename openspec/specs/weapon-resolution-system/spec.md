# weapon-resolution-system Specification

## Purpose

Defines how attacks resolve after a successful to-hit roll: the cluster hit table, Streak, Ultra/Rotary/LB-X autocannon modes, AMS interception, cluster modifiers (Artemis, Narc, MRM, Cluster Hitter), semi-guided TAG, catalog-driven weapon stats and ranges, and the weapon-picker projection and attack events. It sits between to-hit-resolution and damage-system; ECM protection comes from ecm-electronic-warfare.

## Requirements

### Requirement: Cluster Hit Table

For a standard cluster roll, the system SHALL clamp the modified 2d6 result to 2–12 and use the exact rack size. The immutable table has entries for sizes 1–30 and 40. For a larger combined salvo without an exact entry, resolve the largest fitting entry and roll separately for the remainder.

MegaMek `48fcb2f64`, `Compute.java:164–195,5579–5595`.

#### Scenario: Cluster table structure

- **WHEN** resolving a cluster attack
- **THEN** a roll of 7 with size 11 SHALL give 7 hits

#### Scenario: Cluster table lookup with roll 7, size 10

- **WHEN** a 10-missile rack rolls 7
- **THEN** 6 hits SHALL result

#### Scenario: Cluster table lookup with roll 2, size 5

- **WHEN** a 5-missile rack rolls 2
- **THEN** 1 hit SHALL result

#### Scenario: Cluster table lookup with roll 12, size 20

- **WHEN** a 20-missile rack rolls 12
- **THEN** all 20 SHALL hit

#### Scenario: Cluster size rounding

- **WHEN** size 25 rolls 7
- **THEN** the exact entry SHALL give 16 hits

#### Scenario: Out-of-range roll clamping

- **WHEN** a cluster roll is below 2 or above 12
- **THEN** it SHALL clamp to [2, 12] before lookup

### Requirement: Cluster Weapon Resolution

Cluster attacks SHALL determine landed projectiles first, then roll an independent location by firing arc for each damage group. Standard LRM and MRM hits form groups of up to five, and standard SRM hits resolve individually.

MegaMek `48fcb2f64`, `MissileWeaponHandler.java:303–309` and `SRMHandler.java:66,82–84`.

#### Scenario: LRM-10 cluster resolution

- **WHEN** an LRM-10 (size 10, 1 damage per missile) resolves
- **THEN** 6 hits SHALL resolve as two groups dealing 5 and 1 damage

#### Scenario: SRM-6 cluster resolution

- **WHEN** an SRM-6 (size 6, 2 damage per missile) resolves
- **THEN** a 2d6 cluster roll SHALL set the hits and each hit SHALL deal 2 damage to its own location

#### Scenario: Cluster hit location distribution

- **WHEN** an SRM scores 5 hits
- **THEN** 5 independent location rolls SHALL be made by firing arc and MAY hit different locations

#### Scenario: Cluster result structure

- **WHEN** a cluster attack resolves
- **THEN** the result SHALL include the cluster roll, hits, damage per hit, total damage and hit distribution

### Requirement: Streak Missile All-or-Nothing

Streak weapons SHALL hit with every missile when the to-hit roll succeeds and fire nothing when it fails. No cluster roll is made; the roll is shown as 12. Each missile SHALL roll its own location. A Streak weapon is one whose ID contains "streak" (case-insensitive); it SHALL use `resolveStreakAttack()` instead of `resolveClusterAttack()`.

#### Scenario: Streak SRM-2 all hit

- **WHEN** a Streak SRM-2 hits
- **THEN** both missiles SHALL hit for 2 damage each, with no cluster roll and separate locations

#### Scenario: Streak SRM-6 all hit

- **WHEN** a Streak SRM-6 hits
- **THEN** all 6 missiles SHALL hit, the cluster roll SHALL display as 12, and each SHALL roll its location

#### Scenario: Streak weapon detection

- **WHEN** a weapon ID contains "streak" in any case
- **THEN** it SHALL resolve through `resolveStreakAttack()`

### Requirement: Ultra AC Independent Shots

In ultra mode an Ultra AC SHALL fire 2 shots. Each shot has its own to-hit roll, hit location and full damage, and the weapon generates base heat + 1. A natural 2 on either roll SHALL jam the weapon, and that shot misses even against a to-hit number of 2. The result SHALL carry fire mode `'ultra'`, two `IShotResult` entries (shotNumber, roll, hit, hitLocation, damage, causedJam), totalHits, totalDamage, jammed and heatGenerated.

#### Scenario: Ultra AC/5 fires 2 shots

- **WHEN** an Ultra AC/5 fires in ultra mode
- **THEN** 2 independent to-hit rolls SHALL be made, each hit SHALL deal 5 to its own location, and heat SHALL be base + 1

#### Scenario: Ultra AC jam on natural 2

- **WHEN** either roll is a natural 2
- **THEN** the weapon SHALL jam (`jammed: true`) and that shot SHALL miss

#### Scenario: Ultra AC both shots hit

- **WHEN** both Ultra AC/10 shots hit
- **THEN** each SHALL deal 10, possibly to different locations, for 20 total

#### Scenario: Ultra AC one shot hits

- **WHEN** one shot hits and one misses
- **THEN** total damage SHALL equal the weapon's base damage

#### Scenario: Ultra AC result structure

- **WHEN** an Ultra AC resolves
- **THEN** the result SHALL carry mode `'ultra'`, 2 shot results and the totals listed above

### Requirement: Rotary AC Variable Rate of Fire

A Rotary AC SHALL fire a pilot-selected 1-6 shots, each with its own to-hit roll, hit location and full damage, and generate base heat × rate of fire. A natural 2 on any roll SHALL jam the weapon and that shot misses, so more shots mean more jam risk. The result SHALL carry fire mode `'rotary'`, one `IShotResult` per shot, totalHits, totalDamage, jammed and heatGenerated.

#### Scenario: Rotary AC/2 fires 4 shots

- **WHEN** a Rotary AC/2 fires at rate 4
- **THEN** 4 independent rolls SHALL be made, each hit SHALL deal 2 to its own location, and heat SHALL be base × 4

#### Scenario: Rotary AC jam on natural 2

- **WHEN** any roll is a natural 2
- **THEN** the weapon SHALL jam and that shot SHALL miss

#### Scenario: Rotary AC/5 fires 6 shots, 3 hit

- **WHEN** a Rotary AC/5 fires 6 shots and 3 hit
- **THEN** total damage SHALL be 15

#### Scenario: Rotary AC rate of fire selection

- **WHEN** a pilot selects the rate of fire
- **THEN** it SHALL be an integer 1-6, and higher rates SHALL add heat and jam chances

#### Scenario: Rotary AC result structure

- **WHEN** a Rotary AC resolves
- **THEN** the result SHALL carry mode `'rotary'`, one shot result per shot and the totals

### Requirement: LB-X Slug and Cluster Modes

An LB-X SHALL fire in `'lbx-slug'` mode or `'lbx-cluster'` mode. Slug mode is a standard autocannon shot: one roll, one location, full damage and no modifier. Cluster mode uses the cluster table at the rack size, deals 1 damage per hit with each hit at its own location, and takes -1 to-hit, applied before the roll.

#### Scenario: LB-10-X in slug mode

- **WHEN** an LB-10-X fires slug
- **THEN** one to-hit roll with no modifier SHALL deal 10 to one location on a hit

#### Scenario: LB-10-X in cluster mode

- **WHEN** an LB-10-X fires cluster
- **THEN** it SHALL use cluster size 10 at 1 damage per hit with -1 to-hit, and each hit SHALL roll its location

#### Scenario: LB-20-X cluster mode with roll 9

- **WHEN** an LB-20-X in cluster mode rolls 9
- **THEN** 16 hits SHALL deal 16 total damage to 16 rolled locations

#### Scenario: LB-X cluster mode to-hit modifier

- **WHEN** to-hit is computed for cluster mode
- **THEN** -1 SHALL apply before the roll

#### Scenario: LB-X fire mode selection

- **WHEN** a pilot selects an LB-X mode
- **THEN** it SHALL be `'lbx-slug'` or `'lbx-cluster'` and SHALL choose standard or cluster resolution

### Requirement: AMS Missile Interception

Active AMS SHALL apply -4 to the incoming missile cluster roll, clamped to a minimum of 2. Ammo-fed AMS SHALL consume 1 round and SHALL NOT activate without an available bin. Laser AMS consumes no ammo but still generates firing heat. NARC pods and Thunderbolt-style single missiles SHALL instead roll 1d6: on 1-3 the pod or missile is destroyed (a destroyed NARC pod attaches no marker), and on 4-6 it continues. The result SHALL include incomingProjectiles, projectilesIntercepted, projectilesRemaining and ammoConsumed (1 ammo-fed, 0 Laser AMS). Cluster results add clusterRoll, clusterModifier and modifiedClusterRoll; single-missile results add the 1d6 roll.

#### Scenario: AMS reduces LRM-15 hits

- **WHEN** an LRM-15 attack meets active ammo-fed AMS
- **THEN** -4 SHALL modify the cluster roll, the modified result SHALL set the hits, and 1 round SHALL be consumed

#### Scenario: AMS changes LRM-10 roll 7 from 6 hits to 3

- **WHEN** an LRM-10 rolls 7 against active AMS
- **THEN** the modified roll SHALL be 3, giving 3 hits

#### Scenario: AMS cannot reduce below the cluster table minimum

- **WHEN** AMS would reduce the roll below 2
- **THEN** it SHALL clamp to 2

#### Scenario: AMS ammo consumption

- **WHEN** ammo-fed AMS intercepts
- **THEN** 1 round SHALL be consumed, and without ammo it SHALL NOT activate

#### Scenario: Laser AMS ammo behavior

- **WHEN** Laser AMS intercepts
- **THEN** no ammo SHALL be consumed and firing heat SHALL still be generated

#### Scenario: AMS destroys a NARC pod

- **WHEN** a NARC pod meets active AMS and the 1d6 is 3 or less
- **THEN** the pod SHALL be destroyed and no NARC marker added

#### Scenario: AMS fails to destroy a Thunderbolt-style single missile

- **WHEN** the 1d6 is 4 or more
- **THEN** the missile SHALL continue to normal damage

#### Scenario: AMS result structure

- **WHEN** AMS resolves
- **THEN** the result SHALL carry the fields listed above

### Requirement: Artemis IV/V Cluster Bonus

With compatible ammunition and active guidance, Artemis IV SHALL add +2 or Artemis V +3 to the cluster roll. Apply only one. Indirect LRM or MML-LRM fire, interfering ECM or active firing-unit stealth suppresses this bonus. See MegaMek `48fcb2f64`, `LRMHandler.java:248–299`.

#### Scenario: Artemis IV adds +2 to cluster roll

- **WHEN** an Artemis IV weapon fires at a target without ECM
- **THEN** the cluster roll SHALL get +2, clamped to [2, 12]

#### Scenario: Artemis IV with roll 3 becomes 5

- **WHEN** an Artemis IV LRM-10 rolls 3
- **THEN** the lookup SHALL use roll 5, size 10, for 6 hits (3 without Artemis)

#### Scenario: Artemis V adds +3 to cluster roll

- **WHEN** an Artemis V weapon fires at a target without ECM
- **THEN** the cluster roll SHALL get +3, not stacking with Artemis IV

#### Scenario: Artemis nullified by ECM

- **WHEN** the target is ECM-protected
- **THEN** no Artemis bonus SHALL apply

#### Scenario: Artemis suppressed during indirect fire

- **WHEN** an LRM or MML-LRM attack is indirect
- **THEN** no Artemis bonus SHALL apply

#### Scenario: Artemis equipment flag

- **WHEN** the bonus is evaluated
- **THEN** it SHALL read `hasArtemisIV`/`hasArtemisV`, `ecmProtected` and `isIndirectFire`, and SHALL be 0 if either target flag is true

### Requirement: Narc Beacon Cluster Bonus

Narc and iNarc beacons SHALL add +2 to the cluster roll of NARC-compatible missile attacks against a `narcedTarget`. The bonus SHALL be 0 when the target is `ecmProtected` or the fire is indirect. Non-missile weapons SHALL get no bonus. A Narc hit that attaches a new marker SHALL log `DesignatorMarkerApplied` with marker `narc`, attacker, target, weapon, attaching team and persistent `true`.

#### Scenario: Narc beacon adds +2 to cluster roll

- **WHEN** a direct attack uses Narc-capable ammunition against a target marked by the attacker's team, without target ECM or competing guidance
- **THEN** the cluster roll SHALL get +2

#### Scenario: Narc with roll 6 becomes 8

- **WHEN** an SRM-6 rolls 6 against a narced target
- **THEN** the lookup SHALL use roll 8, size 6, for 4 hits

#### Scenario: Narc nullified by ECM

- **WHEN** the narced target is ECM-protected
- **THEN** no Narc bonus SHALL apply

#### Scenario: Narc only affects missile weapons

- **WHEN** a ballistic or energy weapon fires at a narced target
- **THEN** no Narc bonus SHALL apply

#### Scenario: Narc target status flag

- **WHEN** the bonus is evaluated
- **THEN** it SHALL be 0 unless `narcedTarget` is true and `ecmProtected` is false

#### Scenario: Narc marker event

- **WHEN** a Narc hit attaches a new marker
- **THEN** `DesignatorMarkerApplied` SHALL record marker `narc`, the attacker, the target, the weapon, the team and persistent `true`

### Requirement: TAG Designation for Semi-Guided To-Hit

TAG designation SHALL give `isSemiGuided` ammunition its to-hit behavior against a `tagDesignated` target. That behavior SHALL be 0 when the target is `ecmProtected`. Semi-guided TAG SHALL cancel positive target-movement modifiers with an equal negative modifier and apply source-backed indirect-fire relief. It SHALL NOT add a cluster bonus. A TAG hit SHALL log `DesignatorMarkerApplied` with marker `tag`, attacker, target, weapon and persistent `false`. Preview, engine commit and the simulation weapon phase SHALL price this identically. The resolved attack's recorded to-hit number SHALL equal an independent recomputation from the resolved attacker/target state, not a copy of the projection number.

#### Scenario: Semi-guided LRM with TAG cancels target movement

- **WHEN** a semi-guided LRM fires at a TAG-designated target without ECM
- **THEN** positive target-movement modifiers SHALL be cancelled and the cluster roll SHALL be unmodified by TAG

#### Scenario: Semi-guided LRM without TAG

- **WHEN** the target is not TAG-designated
- **THEN** no semi-guided TAG modifiers SHALL apply

#### Scenario: TAG nullified by ECM

- **WHEN** the TAG-designated target is ECM-protected
- **THEN** no semi-guided TAG modifiers SHALL apply

#### Scenario: TAG designation flag

- **WHEN** TAG relief is evaluated
- **THEN** it SHALL be 0 unless `tagDesignated` is true and `ecmProtected` is false

#### Scenario: TAG marker event

- **WHEN** a TAG hit sets current-turn designation
- **THEN** `DesignatorMarkerApplied` SHALL record marker `tag`, the attacker, the target, the weapon and persistent `false`

#### Scenario: Semi-guided equipment flag

- **WHEN** TAG relief is evaluated
- **THEN** it SHALL be 0 unless `isSemiGuided` is true

#### Scenario: Resolved to-hit on a moving TAG target equals an independent engine recomputation

- **GIVEN** a semi-guided LRM fired at a moving TAG-designated target without ECM
- **WHEN** the attack commits and `AttackDeclared` is recorded
- **THEN** the recorded `toHitNumber` SHALL equal an independent recomputation with the same TAG context and SHALL reflect the cancelled movement modifier, not a copied projection number

### Requirement: MRM Cluster Roll Modifier

An MRM SHALL retain its rack size. Under Total Warfare the roll modifier is 0 without Apollo and −1 with active Apollo. Under Core rules those values are −1 and 0 respectively. MRMs SHALL NOT receive Artemis or Narc bonuses.

MegaMek `48fcb2f64`, `MissileWeaponHandler.java:196–200`, `TWRulesWeapons.java:113–118` and `CoreRulesWeapons.java:122–127`.

#### Scenario: MRM-10 with a −1 roll modifier

- **WHEN** an MRM-10 with active Apollo rolls 7 under Total Warfare
- **THEN** the lookup SHALL use roll 6, size 10, for 6 hits

#### Scenario: MRM-20 with a −1 roll modifier

- **WHEN** an MRM-20 with active Apollo rolls 9 under Total Warfare
- **THEN** the lookup SHALL use roll 8, size 20, for 12 hits (16 unmodified)

#### Scenario: MRM weapon detection

- **WHEN** a standard MRM fires without Apollo under Total Warfare
- **THEN** its cluster roll SHALL be unchanged

#### Scenario: MRM modifier is negative

- **WHEN** an MRM fires without Apollo under Core rules
- **THEN** `mrmPenalty` SHALL be -1, applied to the roll

### Requirement: Combined Cluster Modifiers

The system SHALL sum eligible modifiers before clamping the roll. For standard LRMs, apply at most one guidance bonus. The loaded ammunition must support it.

- Artemis: 0, +2 or +3
- Narc: 0 or +2
- Low Profile glancing hit (attack roll equals the target number or exceeds it by one) −4. Otherwise 0.
- Use the first applicable pilot bonus in order. Designated Sandblaster gives +4 at short, +3 at medium and +2 beyond medium, Cluster Master gives +2, and Cluster Hitter gives +1.
- Apply the [MRM rule](#requirement-mrm-cluster-roll-modifier) for MRM attacks.

Semi-guided TAG SHALL contribute nothing.

MegaMek `48fcb2f64`, `LRMHandler.java:248–342`, `WeaponHandler.java:2345–2346,2359–2371,2445–2449`.

#### Scenario: LRM-15 with Artemis IV and Narc

- **WHEN** an LRM-15 with active Artemis IV and compatible ammunition fires directly at a narced target without ECM or stealth
- **THEN** Artemis IV alone SHALL raise a roll of 5 to 7

#### Scenario: MRM-20 with Artemis IV

- **WHEN** an MRM-20 flagged with Artemis IV fires without Apollo under Core rules
- **THEN** the Artemis bonus SHALL be 0 (not Artemis-compatible), the total SHALL be -1, and a roll of 7 SHALL become 6

#### Scenario: Semi-guided LRM with TAG and Artemis IV

- **WHEN** a semi-guided LRM fires at a TAG-designated target
- **THEN** the designation SHALL give no cluster bonus and equipment alone SHALL NOT establish ammunition compatibility

#### Scenario: Cluster Hitter SPA adds +1

- **WHEN** Cluster Hitter is the applicable pilot bonus
- **THEN** +1 SHALL apply alongside any eligible guidance bonus

#### Scenario: Cluster modifier structure

- **WHEN** cluster modifiers are computed
- **THEN** the result SHALL include artemisBonus, narcBonus, lowProfilePenalty, sandblasterBonus, clusterHitterBonus, mrmPenalty and total (their sum)

#### Scenario: Modified roll clamped to [2, 12]

- **WHEN** a roll of 11 gets +4
- **THEN** 15 SHALL clamp to 12 for lookup

### Requirement: Cluster Weapon Type Detection

Weapon types SHALL be detected by case-insensitive substrings of the weapon ID:

| Weapon type | ID substring | Resolution |
| --- | --- | --- |
| LRM | "lrm" | cluster |
| SRM | "srm" | cluster |
| Ultra AC | "uac" or "ultra" | `resolveUltraAC()` |
| Rotary AC | "rac" or "rotary" | `resolveRotaryAC()` |
| LB-X | "lb-" or "lbx" | slug and cluster modes |
| AMS | "ams" or "anti-missile" | `resolveAMS()` |

#### Scenario: LRM weapon detection

- **WHEN** a weapon ID contains "lrm"
- **THEN** it SHALL use cluster resolution

#### Scenario: SRM weapon detection

- **WHEN** a weapon ID contains "srm"
- **THEN** it SHALL use cluster resolution

#### Scenario: Ultra AC weapon detection

- **WHEN** a weapon ID contains "uac" or "ultra"
- **THEN** it SHALL use `resolveUltraAC()`

#### Scenario: Rotary AC weapon detection

- **WHEN** a weapon ID contains "rac" or "rotary"
- **THEN** it SHALL use `resolveRotaryAC()`

#### Scenario: LB-X weapon detection

- **WHEN** a weapon ID contains "lb-" or "lbx"
- **THEN** it SHALL support slug and cluster modes

#### Scenario: AMS weapon detection

- **WHEN** a weapon ID contains "ams" or "anti-missile"
- **THEN** it SHALL use `resolveAMS()`

### Requirement: Resolve Weapon Stats from Catalog

Attack resolution SHALL read damage, heat and ranges from the weapon's catalog `IWeaponData`. It SHALL NOT use placeholders such as `damage: 5`, `heat: 3` or range `(3, 6, 9)`. An unknown weapon ID SHALL throw, or log a warning and invalidate the attack. It SHALL never fall back to a silent default.

#### Scenario: AC/20 fires with real damage

- **GIVEN** an AC/20 with catalog damage 20
- **THEN** a hit's resolved `damage` SHALL be 20

#### Scenario: PPC fires with real heat

- **GIVEN** a PPC with catalog heat 10
- **THEN** firing SHALL add 10 heat

#### Scenario: LRM-20 range brackets read from catalog

- **GIVEN** an LRM-20 with ranges 7/14/21 and a target at 15 hexes
- **THEN** the bracket SHALL be `LONG` at +4

#### Scenario: Missing weapon data throws

- **GIVEN** a weapon ID not in the catalog
- **THEN** resolution SHALL throw or invalidate the attack, not use default damage

### Requirement: Per-Weapon Range Bracket Resolution

Range brackets SHALL use each weapon's catalog ranges: `SHORT` +0, `MEDIUM` +2, `LONG` +4, and `EXTREME` +6 where defined. Beyond the last bracket the attack SHALL be rejected with `OutOfRange`.

#### Scenario: Short vs medium boundary

- **GIVEN** a Medium Laser (3/6/9)
- **THEN** 3 hexes SHALL be `SHORT` (+0) and 4 hexes `MEDIUM` (+2)

#### Scenario: Extreme range when supported

- **GIVEN** an ER PPC with an extreme range and a target in it
- **THEN** the bracket SHALL be `EXTREME` (+6)

#### Scenario: Out of range rejects attack

- **GIVEN** a Small Laser (long 3) and a target at 10 hexes
- **THEN** the attack SHALL be rejected with `OutOfRange`

### Requirement: UI Weapon State Projection

The system SHALL expose one `IUIWeaponState` per weapon for the attack-phase selector: `{weaponId, name, location, damage, heat, rangeBracket, inRange, ammoRemaining, status}`. `rangeBracket` is one of `Short | Medium | Long | OutOfRange`. `status` is `"destroyed"` for a destroyed location (row disabled), `"jammed"` for `jammed = true`, and includes `"no_ammo"` when an ammo weapon has `ammoRemaining = 0`.

#### Scenario: Projection contains range, ammo, status

- **GIVEN** a right-arm Medium Laser and a target 5 hexes away
- **THEN** the projection SHALL contain all fields above with a valid `rangeBracket`

#### Scenario: Projection reflects destroyed weapons

- **GIVEN** the weapon's location is destroyed
- **THEN** `status` SHALL be `"destroyed"` and the row disabled

#### Scenario: Projection reflects jammed weapons

- **GIVEN** `jammed = true`
- **THEN** `status` SHALL be `"jammed"`

#### Scenario: Projection reflects ammo exhaustion

- **GIVEN** an ammo weapon with `ammoRemaining = 0`
- **THEN** `ammoRemaining` SHALL be 0 and `status` SHALL include `"no_ammo"`

### Requirement: Attack Declaration Event Emission

When the player confirms fire, the system SHALL append `AttackDeclared {attackerId, targetId, weaponIds}`, with weapon IDs in order, and mark the attacker `attack_locked` until the phase reveal. Nothing SHALL be appended when no weapon is selected (the confirm button is disabled). Nothing SHALL be appended when every selected weapon is out of range; instead the inline error `"All selected weapons are out of range"` SHALL show.

#### Scenario: Confirm Fire appends AttackDeclared

- **GIVEN** a locked target and at least one selected weapon
- **WHEN** "Confirm Fire" is clicked
- **THEN** `AttackDeclared {attackerId, targetId, weaponIds}` SHALL be appended and the attacker `attack_locked`

#### Scenario: Confirm Fire with empty weapons rejected

- **GIVEN** an empty `selectedWeapons`
- **THEN** no event SHALL be appended and the button SHALL be disabled

#### Scenario: Confirm Fire with out-of-range-only weapons rejected

- **GIVEN** only out-of-range weapons selected
- **THEN** no event SHALL be appended and `"All selected weapons are out of range"` SHALL show

### Requirement: UI Weapon Preview Field

`IUIWeaponState` SHALL carry `preview: IAttackPreview | null`. When `useGameplayStore.previewEnabled === true` and the weapon is in range, `preview` SHALL be `{hitProbability, expectedDamage, damageStddev, critProbability, clusterHitsMean, clusterHitsStddev}`, with `hitProbability` equal to `hitProbability(forecastToHit(attack).finalTn)`. When the toggle is off, `preview` SHALL be `null` and `previewAttackOutcome` SHALL NOT run. For an out-of-range weapon, `preview` SHALL be `null`, not zero-filled, and the UI SHALL show `"—"`.

#### Scenario: Preview populated when toggle enabled

- **GIVEN** preview enabled, a locked target and an in-range Medium Laser
- **THEN** `preview` SHALL hold all six fields, with `hitProbability` from `forecastToHit`

#### Scenario: Preview null when toggle disabled

- **GIVEN** `previewEnabled === false`
- **THEN** `preview` SHALL be `null` and `previewAttackOutcome` SHALL NOT run

#### Scenario: Preview null for out-of-range weapons

- **GIVEN** preview enabled and `inRange === false`
- **THEN** `preview` SHALL be `null` and the columns SHALL show `"—"`

### Requirement: Preview Memoization

The `IUIWeaponState` projection SHALL be memoized on `{attackerId, targetId, weaponId, previewEnabled}`. Store updates that leave those four keys unchanged SHALL NOT recompute it.

#### Scenario: Memo hit when inputs unchanged

- **GIVEN** a cached projection for `{attackerId: "u1", targetId: "u42", weaponId: "ml-1", previewEnabled: true}`
- **WHEN** an unrelated store update fires
- **THEN** the cache SHALL be returned without calling `previewAttackOutcome`

#### Scenario: Memo miss when target changes

- **WHEN** the target changes from `"u42"` to `"u43"`
- **THEN** the projection SHALL recompute with a fresh `previewAttackOutcome`

### Requirement: Preview Toggle UI Surface

The "Preview Damage" toggle SHALL bind to `useGameplayStore.previewEnabled`. Toggling it SHALL NOT append events, change session state or ammo, or clear the attack plan. The "Exp. Dmg", "± stddev" and "Crit %" columns SHALL appear only when the toggle is on. Otherwise rows show the Phase 1 columns: name, location, damage, heat, range, ammo and hit probability.

#### Scenario: Toggle does not fire weapons

- **WHEN** the toggle is turned on with a locked target and selected weapon
- **THEN** no `AttackDeclared` SHALL be appended, and `session.events.length` and `ammoRemaining` SHALL be unchanged

#### Scenario: Toggle preserves attack plan

- **GIVEN** `selectedWeapons = ["ml-1", "sl-2"]` and `targetId = "u42"`
- **WHEN** the toggle flips repeatedly
- **THEN** both SHALL be unchanged

#### Scenario: Preview columns only visible when enabled

- **GIVEN** three weapon rows
- **WHEN** `previewEnabled` is `false`
- **THEN** only the Phase 1 columns SHALL show
- **WHEN** it flips to `true`
- **THEN** the three preview columns SHALL show on each row

### Requirement: Attack Events Declare Visual Category

`AttackResolved` payloads SHALL carry `visualCategory: 'laser' | 'missile' | 'ballistic' | 'physical'` and a `visualSubtype` color key (e.g. `med-laser`, `er-large`, `lrm`, `ac-standard`, `kick`). Missile weapons SHALL also carry `projectileCount`, equal to the number of missiles launched.

#### Scenario: Event payload carries effect category

- **WHEN** `AttackResolved` is emitted
- **THEN** it SHALL carry `visualCategory` and `visualSubtype`

#### Scenario: Cluster weapons enumerate projectile count

- **WHEN** a missile weapon resolves
- **THEN** `projectileCount` SHALL equal the missiles launched

### Requirement: Catalog-Driven Special Weapon Behavior

Weapon resolution SHALL map official BattleMech ranged-weapon catalog rows to runtime damage, heat, range bands, minimum range, ammo use, special modes and cluster behavior. Behavior that is unsupported or exists only in helpers SHALL stay explicit in the combat validation gap inventory. A static fallback row SHALL NOT count as integrated support.

#### Scenario: Autocannon special modes are catalog-backed

- **WHEN** UAC, RAC and LB-X rows are validated
- **THEN** UAC multi-shot, RAC rate of fire, LB-X slug and LB-X cluster SHALL each be a source-backed mapping or an explicit gap, and no static fallback row SHALL count as integrated

#### Scenario: Missile special modes are catalog-backed

- **WHEN** Streak, Artemis, NARC, TAG and MML-family rows are validated
- **THEN** Streak all-or-nothing, Artemis/NARC/TAG effects and MML damage hazards SHALL each be classified integrated, helper-only, partial, unsupported or out-of-scope with evidence

#### Scenario: AMS behavior is classified

- **WHEN** AMS rows are validated
- **THEN** interception behavior and helper boundaries SHALL be classified with evidence and unsupported effects SHALL stay visible as gaps

#### Scenario: Cluster behavior matches catalog rows

- **WHEN** a row declares cluster behavior
- **THEN** runtime SHALL use the canonical table, declared size and per-hit damage, and unsupported variants SHALL stay in the gap inventory
