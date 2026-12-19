## ADDED Requirements

### Requirement: Chassis Section Hierarchy

The miniature system SHALL define one canonical biped section hierarchy. Its root is the pelvis. The pelvis carries the center torso and both hips. The center torso carries the head and both side torsos. Each side torso carries a shoulder, then an upper arm, a forearm and a hand. Each hip carries a thigh, then a shin and a foot. Every section SHALL name its owning BattleTech location. The shoulders belong to their side torso, the hips to the center torso, and the upper arm, forearm and hand, and the thigh, shin and foot, to their arm or leg.

A pure resolver SHALL turn any set of omitted sections into the set of those sections and all their descendants, deduplicated and in canonical order. Destroyed locations SHALL map to omissions as follows: Head omits the head; a side torso omits itself and its shoulder, upper arm, forearm and hand; an arm omits its upper arm, forearm and hand; a leg omits its thigh, shin and foot. A destroyed center torso SHALL omit nothing, because the unit is destroyed and the wreck presentation applies. The resolver SHALL accept the session's combat location strings, including rear torso keys, and location names. It SHALL ignore unknown and non-biped locations. Omission SHALL be resolved on the canonical tree even when a chassis lacks some sections. Joint frames SHALL compose from the pelvis down using the connection contract's frame math, and that math SHALL have exactly one owner in the client source.

#### Scenario: Side torso loss removes the whole arm

- **WHEN** the destroyed locations are `left_torso`
- **THEN** the omitted sections SHALL be exactly the left torso, left shoulder, left upper arm, left forearm and left hand

#### Scenario: Arm loss keeps the shoulder

- **WHEN** the destroyed locations are `right_arm`
- **THEN** the omitted sections SHALL be exactly the right upper arm, right forearm and right hand

#### Scenario: Leg loss

- **WHEN** the destroyed locations are `left_leg`
- **THEN** the omitted sections SHALL be exactly the left thigh, left shin and left foot

#### Scenario: Sub-part omission

- **WHEN** the resolver is given only the left forearm
- **THEN** it SHALL return the left forearm and the left hand
- **AND** given only the left hand, it SHALL return only the left hand

#### Scenario: Center torso, rear keys and unknown input

- **WHEN** the destroyed locations are `center_torso`, `left_torso_rear` and `nose`
- **THEN** the result SHALL equal the result for `left_torso` alone

#### Scenario: No duplicates

- **WHEN** both `left_torso` and `left_arm` are destroyed
- **THEN** each omitted section SHALL appear once, in canonical order

### Requirement: Chassis Hardpoint Tables

Every biped miniature chassis SHALL have one hardpoint table. Each hardpoint SHALL record a unique ID, its section, its BattleTech location, its facing, its pose group and an anchor. The anchor is either a reviewed seat with its rest frame or a procedural anchor. Leg hardpoints SHALL be in the lower pose group and all others in the upper. A workshop recipe SHALL receive a generated canonical table with a front hardpoint for each of the eight biped locations and a rear hardpoint for each location that has rear armor, as decided by the existing construction predicate rather than a copied list. Each prepared body SHALL receive a table generated from its recipe seats and a reviewed map from seat to section. The generator SHALL have a check mode, and it SHALL change no recipe, approval or digest.

A hardpoint SHALL count as omitted when its effective section is omitted. The effective section is the hardpoint's own section when that section belongs to the hardpoint's location, and otherwise the section of that location. The registry SHALL validate each table and SHALL drop an invalid or duplicate table with a logged reason instead of throwing.

#### Scenario: Seat on a forearm

- **GIVEN** the Wasp recipe seat `right-elbow`, whose occupant replaces the forearm
- **WHEN** its prepared table is generated
- **THEN** that hardpoint SHALL name the right forearm and the Right Arm

#### Scenario: Arm weapon hosted on the torso

- **GIVEN** a Left Arm hardpoint whose host is the torso or the shoulder
- **WHEN** the left arm is destroyed
- **THEN** that hardpoint SHALL be omitted while the torso remains

#### Scenario: Leg hardpoint group

- **WHEN** a table puts a Left Leg hardpoint in the upper pose group
- **THEN** the table SHALL be rejected and dropped with a logged reason

#### Scenario: Generated tables are current

- **WHEN** the hardpoint generator runs in check mode on unchanged recipes
- **THEN** it SHALL report no difference
- **AND** a seat without a section SHALL fail the check and name the body and seat

### Requirement: Section-Tagged Miniature Parts

Every part of a procedural miniature built for a biped recipe SHALL carry its section. A part that spans sections of one location SHALL take the most proximal of them. A part that spans sections of more than one location SHALL take the section of its most distal location, unless it includes pelvis or center torso geometry, in which case it SHALL take the center torso. For every biped recipe, the loss of each location other than the center torso SHALL remove at least one sculpture part wherever the recipe has a section of that location. Every fitted equipment part, including supports, SHALL carry its hardpoint ID and its effective section. Tagging SHALL NOT change any geometry field, part order or part ID. Removing parts by section SHALL return the same list reference when nothing is removed. Converted print and mount parts carry no section.

#### Scenario: Full coverage

- **WHEN** every biped recipe is built with and without a loadout
- **THEN** every returned part SHALL have a section
- **AND** a missing tag SHALL fail and name the recipe and part ID

#### Scenario: Fused limb follows its location

- **GIVEN** a recipe whose upper arm, forearm and shoulder are one part
- **WHEN** that arm is destroyed
- **THEN** that part SHALL be removed

#### Scenario: Every location loss is visible

- **WHEN** each of the head, side torsos, arms and legs is destroyed in turn on every biped recipe that has a section of that location
- **THEN** each loss SHALL remove at least one sculpture part
- **AND** with a weapon fitted in each arm and leg, each arm or leg loss SHALL remove at least one fitted part, including on armless recipes

#### Scenario: Tagging changes no geometry

- **WHEN** a procedural miniature is built before and after tagging
- **THEN** the parts SHALL be equal in every field except the added section and hardpoint ID

#### Scenario: Fitted parts follow their hardpoint

- **GIVEN** a design with a weapon in the left arm
- **WHEN** the left arm sections are removed
- **THEN** every part of that weapon and its supports SHALL be removed

### Requirement: Prepared Weapon Mount Assembly From Shared Parts

A prepared weapon mount SHALL be able to load as one prepared body shared by its designs plus that body's piece library at the same level, joined at run time without seat solving, fitting, trigonometry or any other floating-point operation. The assembler SHALL reorder the body surfaces into the library's recorded body order. It SHALL then append each approved piece in the approved placement order and merge surfaces per pose group and material in first-seen order, adding integer index offsets. It SHALL accept the result only when its surface digest equals the mount's approved surface hash for that level.

The assembler SHALL reject a level mismatch, a body order that is not an exact permutation of the body's surfaces, an unknown piece key, a piece surface in a pose group the body lacks, a head/cockpit shell (`Helmet`) material at either level, a `Glint` material at `board` level, and a digest mismatch, each naming the mount, level and check. `Glint` SHALL be permitted in `studio`-level weapon pieces for weapon optic lens specular highlights (`scripts/miniatures/mounts/weapons/guns.ts:18-19,118-121`; coordinator ruling, 19 December 2026). A rejected or unavailable assembly SHALL take the existing fallback, which draws the Automatic appearance. The mount gate SHALL be unchanged and SHALL run before any body or library is requested. Every assembled part SHALL report the mount's own asset ID. Designs that share a body SHALL fetch that body and its library once per level while they are cached, in caches with explicit count bounds.

`merge` and the surface digest SHALL each have exactly one owner in the client source. The build tooling SHALL import them from there. The digest SHALL hash indices as 32-bit values and SHALL honour each array's byte offset, so its hex output equals the build's previous output.

#### Scenario: Exact assembly

- **GIVEN** an approved mount whose body and library match their pinned digests
- **WHEN** the board assembles it
- **THEN** the merged surfaces' digest SHALL equal the approved surface hash
- **AND** every drawn part SHALL report the mount's asset ID

#### Scenario: One bit changes

- **WHEN** one coordinate of one piece differs by one bit
- **THEN** assembly SHALL fail on the digest check and the board SHALL draw the Automatic appearance

#### Scenario: Invalid pieces

- **WHEN** a requested piece key is missing, a piece uses a pose group the body lacks, a piece contains `Helmet` at either level, or a `board`-level piece contains `Glint`
- **THEN** assembly SHALL fail, name the check, and draw nothing from the library

#### Scenario: Studio weapon optic glint permitted

- **GIVEN** an approved `studio`-level mount whose weapon pieces include `Glint` optic reflections and whose merged surface digest matches `surfaceHashes.studio`
- **WHEN** the assembler joins it
- **THEN** assembly SHALL succeed and every part SHALL report the mount's asset ID

#### Scenario: Shared body

- **GIVEN** two designs in one battle are assembled on the same prepared body
- **WHEN** both load at board level
- **THEN** the body file and the library file SHALL each be requested once

#### Scenario: Digest owner

- **WHEN** the digest is computed for a surface whose indices are a 16-bit view at a nonzero byte offset
- **THEN** it SHALL equal the digest of the same surface with 32-bit indices at offset zero

### Requirement: Prepared Weapon Mount Parts Delivery

Mount manifest version 2 SHALL keep every version 1 asset field unchanged. An assembled mount SHALL add its body ID and ordered piece keys. The manifest SHALL list each prepared body with its board and studio file digest, its bare surface hash, and the digest of each level's piece library. For an assembled mount, the version 1 board and studio digests SHALL describe the encoding of the assembled surfaces. The catalog SHALL read versions 1 and 2. It SHALL drop an assembled mount whose body is missing, belongs to another base appearance, or has malformed digests or an empty piece list, logging the mount's ID and the reason.

The piece library SHALL be a closed little-endian binary format with exactly one owner for its encoder and decoder. Its header names the body, the level, the body order and each piece's surfaces. Its decoder SHALL reject a wrong body or level, an unknown pose group or material, `Helmet` at either level, `Glint` at `board` level (permitting `Glint` at `studio` level for weapon optic reflections), an out-of-range index, a misaligned or out-of-bounds range and a duplicate key. The fetch command SHALL accept only the body and library file names that the shared naming owner produces. It SHALL list those files instead of mesh pairs for assembled mounts and SHALL check each against the manifest. The committed mount manifest and the pack pin SHALL change only with the owner's approval of a new pack.

#### Scenario: Version 2 manifest

- **GIVEN** a version 2 manifest with one valid assembled mount and one whose body is missing
- **WHEN** the catalog loads
- **THEN** the valid mount SHALL be offered, the other SHALL be dropped with a warning naming it, and every page SHALL render

#### Scenario: Version 1 manifest

- **WHEN** the catalog reads the committed version 1 manifest
- **THEN** it SHALL offer every mount as before and drop nothing

#### Scenario: Fetch rejects an unknown member

- **WHEN** a bundle holds a member with an extension other than the known model, body and library names, or a nested path
- **THEN** the fetch command SHALL write nothing from that bundle and SHALL exit with failure

#### Scenario: Library decoder fails closed

- **WHEN** a library names another body, has an index at its surface's vertex count, or ends before a declared range
- **THEN** decoding SHALL throw and no part SHALL be drawn from it

### Requirement: Assembled Prepared Mount Verification

A model-gated parity test SHALL assemble every approved mount at both levels. It SHALL require each assembled digest to equal the approved surface hash, and each assembled encoding to equal the recorded board or studio digest, bytes and triangle count. The test SHALL include three negative controls: one dropped piece triangle, one vertex moved by 1e-3, and one piece placed in the wrong pose group. Each control SHALL fail and name the design, level and check. The offline verifier SHALL assemble mounts through the same client assembler, print the number of bodies, libraries, mounts and levels it checked, and fail when it checks none. The builder SHALL refuse a repeated piece key whose bytes differ, and SHALL refuse an approval label that would collide with a prepared body's file name.

#### Scenario: All mounts exact

- **WHEN** the parity test runs with the model files present and `MEKSTATION_REQUIRE_MODELS=1`
- **THEN** all 42 approved mounts SHALL pass at both levels, and the test SHALL report 84 assembled levels

#### Scenario: Negative controls fail

- **WHEN** the parity test runs each negative control
- **THEN** each SHALL fail and name the design, level and check

#### Scenario: Verifier with nothing to check

- **WHEN** the verifier finds zero assembled mounts in a version 2 manifest
- **THEN** it SHALL exit with failure

## MODIFIED Requirements

### Requirement: Prepared Weapon Mount Delivery

A prepared weapon mount SHALL be delivered either as a complete board and studio pair, or assembled at run time from one prepared body shared by its designs plus that body's piece library at each level, as the Prepared Weapon Mount Assembly From Shared Parts requirement defines. Every approved mount MAY be assembled, including the nine pilot appearances (coordinator ruling, 19 December 2026). Each downloaded body, library or complete file SHALL match its pinned digest, level and identity before it is decoded. Assembly SHALL involve no seat solving, fitting or geometric search at run time. A piece library SHALL contain only pose groups present in its body, SHALL NOT contain `Helmet` (head/cockpit shell) at either level, and SHALL NOT contain `Glint` at `board` level (`Glint` is permitted at `studio` level for weapon optic reflections per `scripts/miniatures/mounts/weapons/guns.ts:18-19,118-121`; coordinator ruling, 19 December 2026). The prepared body revision SHALL be pinned by the body's file digest and bare surface hash in the manifest. Any mismatch SHALL reject the mount. Every assembled part SHALL report the mount's own asset identity. Designs that share a body SHALL fetch that body's file and library once per level while they are cached.

#### Scenario: Assemble a mount

- **GIVEN** an assembled mount whose body and library match their pinned digests
- **WHEN** the board loads it
- **THEN** the drawn parts SHALL be the merged body and approved pieces, and their surface digest SHALL equal the approved surface hash
- **AND** every part SHALL report the mount's asset ID

#### Scenario: Stale body

- **GIVEN** a body file whose digest or bare surface hash differs from the manifest
- **WHEN** the board loads a mount on that body
- **THEN** the mount SHALL be rejected and the board SHALL draw the Automatic appearance

#### Scenario: Invalid library

- **WHEN** a piece library contains `Helmet` at either level, contains `Glint` at `board` level, uses a pose group its body lacks, or fails its digest
- **THEN** the mount SHALL be rejected and nothing from that library SHALL be drawn

#### Scenario: Shared body

- **GIVEN** two designs in one battle are assembled on the same prepared body
- **WHEN** both load at board level
- **THEN** the body file and the library file SHALL each be requested once

#### Scenario: Pilot appearances assembled exactly

- **WHEN** a pilot appearance is assembled at either level
- **THEN** its assembled surface digest SHALL equal its approved surface hash
- **AND** its assembled encoding SHALL equal the board or studio digest recorded before this change

### Requirement: Prepared Weapon Mount Split Equivalence

A body SHALL use assembled delivery only after a recorded proof shows, for every design on that body and at both levels, that the assembled surfaces are bitwise equal to the approved build. The surface digest SHALL equal the approved surface hash, and the encoding of the assembled surfaces SHALL equal the recorded board or studio SHA-256, byte count and triangle count. No tolerance SHALL apply. The proof SHALL run under the Node version that CI uses. It SHALL fail when one piece triangle is removed, one vertex is moved by 1e-3, or one piece is assigned to the wrong pose group. A body whose proof fails SHALL keep complete pairs.

#### Scenario: Prove every installed mount

- **WHEN** the proof runs on every approved mount at both levels
- **THEN** every comparison SHALL be bitwise equal and the result SHALL be recorded with the inputs' digests

#### Scenario: Broken inputs fail

- **WHEN** the proof runs with a removed piece triangle, a vertex moved by 1e-3, or a piece in the wrong pose group
- **THEN** each run SHALL fail and name the failing design, level and check

#### Scenario: A body fails the proof

- **WHEN** any design on a body fails a comparison
- **THEN** that body's designs SHALL ship as complete pairs until the cause is found and the proof passes
