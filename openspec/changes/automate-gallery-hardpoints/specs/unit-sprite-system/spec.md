## ADDED Requirements

### Requirement: Reproducible gallery body preparation

The batch preparation command SHALL enumerate the installed gallery by Workshop body, preserve all groups with reviewed mounts, and account for each selected unprepared stock ID exactly once. It SHALL validate the selected artist print's identity, byte count and SHA-256 for each detail level before measuring it. It SHALL use only installed converted models and local canonical metadata. It SHALL report invalid and missing inputs without approving or publishing any output.

#### Scenario: A group has multiple appearances and variants

- **WHEN** the command prepares a group with several artist appearances
- **THEN** it SHALL identify the exact selected model and its board and studio files and process every selected stock variant against that body
- **AND** any print distinct from the source of the measurements SHALL require its own preparation

#### Scenario: A review covers an explicit stock roster

- **WHEN** the user selects stock IDs instead of entire Workshop groups
- **THEN** the batch command SHALL reconcile the complete input manifests and approvals before restricting loadouts and eligible donor designs to the selection in gallery order
- **AND** it SHALL reject empty, duplicate, missing or already prepared requests, a selection missing the required source design, or mixed group and stock selectors

#### Scenario: A separate artist print belongs to an already reviewed group

- **WHEN** a reviewer names an unapproved design that has an exact print and a dedicated measurement recipe
- **THEN** the single-print command SHALL verify the design, recipe, source identity, both mesh digests and each detachable weapon's assignment
- **AND** it SHALL check the stock reconstruction, replacement hardware, section ownership and agreement between the two detail levels
- **AND** it SHALL reject a different default, an unsupported recipe or an approved design without changing live selection or approval

#### Scenario: An input is missing or changed

- **WHEN** either level fails its identity check or a requested group is unknown
- **THEN** the command SHALL report a failure naming that input and return an unsuccessful status
- **AND** it SHALL leave the source, installed pack, pin and existing approvals unchanged

### Requirement: Measured candidate anatomy and weapon replacement

The preparation tool SHALL fit removable sections and weapon attachment frames to the measured artist mesh. It SHALL preserve the represented configuration and physical motion groups. It SHALL use equipment location and geometry together to find potential printed weapons, record attempted removals and disclose uncertain results. Paint alone SHALL NOT authorize a removal.

#### Scenario: Different limb configurations

- **WHEN** a biped, quad, QuadVee or tripod is prepared
- **THEN** the candidate SHALL use its actual limb locations, retain the appropriate arm and leg chains and avoid phantom arms on quads
- **AND** rigid sources SHALL keep their motion group and rear positions SHALL face the rear

#### Scenario: A stock weapon appears fused into the hull

- **WHEN** no reliable automatic removal is available
- **THEN** the report SHALL retain a review reason rather than declaring the printed weapon removed
- **AND** the candidate SHALL NOT enter the released model registry

### Requirement: Candidate fit and damage evidence

The command SHALL exercise the real custom assembler with canonical stock loadouts and a non-stock probe at both detail levels. It SHALL check placement, contact, obstruction, interference and section loss on the resulting geometry and retain issues per model or variant. Review output SHALL distinguish geometric results, unverified visual work and approved mounts. It SHALL NOT change construction weight, critical slots, rules level, tech base, temporal availability or the game viewer's access to equipment and damage.

#### Scenario: Mixed weapons and location loss

- **WHEN** a measured candidate receives replacement equipment and loses an occupied location
- **THEN** the tool SHALL check that the lost location's hardware disappears and surviving geometry remains
- **AND** the reviewer SHALL be able to compare the original, stripped, equipped and damaged models

#### Scenario: Repeated runs and coverage

- **WHEN** the same files and catalog are processed twice
- **THEN** the measured plans and reported outcomes SHALL be deterministic
- **AND** a failed fit, missing variant or ambiguous removal SHALL remain distinguishable from a successful measurement and from release approval

#### Scenario: Two mounts on the same arm

- **WHEN** a weapon sits on the forearm and another on the upper arm and only the forearm is lost
- **THEN** the custom assembler SHALL keep the surviving weapon on its original attachment and omit every weapon and cover assigned to the lost section
- **AND** it SHALL preserve each weapon's assignment even if removing a socket would otherwise change the order or facing of the remaining options

#### Scenario: Angled launcher or gun

- **WHEN** the print provides a measurable launcher face or gun bore on both detail levels
- **THEN** the replacement SHALL use the measured local orientation and contact at the one size of its weapon and the mech's weight class, keeping the measured muzzle plane only for a gun alone on a seat whose barrel was measured, and the report SHALL expose yaw, pitch, roll and the fitted dimensions
- **AND** estimated axes, unmatched sockets and changes to a depicted weapon's housing or reach SHALL be flagged for visual review

#### Scenario: Fast comparison of a stock fit

- **WHEN** the command includes views
- **THEN** a reviewer SHALL be able to switch between the artist and fitted stage or compare them side by side at the same scale and angle
- **AND** the report SHALL distinguish placement across all variants from complete paired measurements of the depicted stock variant

#### Scenario: Reviewed child poses and adjacent sockets

- **WHEN** a custom loadout matches one unambiguous reviewed bracket layout
- **THEN** the generator SHALL preserve its child positions and local directions relative to the primary socket
- **AND** replacements on adjacent plugs SHALL keep their one size and the plugs SHALL NOT move; a contact between them SHALL be reported, not removed by narrowing a gun
- **AND** the generator SHALL preserve prior hardpoint data and stock approvals

#### Scenario: Launcher plate and drilled direction differ

- **WHEN** the available meshes establish that a sloping plate has forward-facing bores
- **THEN** the fit SHALL preserve the housing orientation and use the measured firing direction through the recess
- **AND** a replacement SHALL preserve its opening count and any prescribed grid for the location at the one tube size, spreading past a printed bay that is too small for it

#### Scenario: Detachable wrist tools and alternate supports

- **WHEN** a verified artist model supplies a blade, claw or lance attached to the forearm
- **THEN** the fit SHALL retain it through hand loss and remove it with its forearm, upper arm or side torso
- **AND** removing one of a pair SHALL keep the opposite tool at its original pose
- **AND** a variant that requires a different artist bracket SHALL identify its donor, record its transform and validate both meshes before reporting the fit
- **AND** a missing donor, uncertain grip or obstructed turn SHALL NOT give credit for a successful swap

#### Scenario: Concurrent measurement and close comparison

- **WHEN** a reviewer uses one or several workers on the same inputs
- **THEN** the command SHALL retain the same job identities, report order, calculations and image bytes
- **AND** each weapon with a measured projection SHALL be inspectable at the same crop across the artist, removal, stock, custom and damaged views
- **AND** an invalid worker result SHALL fail verification before its candidate is recorded

### Requirement: Corrected damage cuts on reviewed bodies

Corrected section cuts on a reviewed body SHALL change only damaged states. A prepared table SHALL cap the side walls of a cut only for a bounded upper clip-and-cap head or side-torso cut.

#### Scenario: Leg loss on a body split at the waist

- **WHEN** a Wasp or Catapult C1 loses a thigh
- **THEN** the upper caps sharing that thigh's rim SHALL be removed and all other upper geometry SHALL remain

#### Scenario: Head loss on the Catapult C1

- **WHEN** the Catapult C1 loses its head
- **THEN** the opening SHALL be capped and both center torso lasers SHALL keep their housings

#### Scenario: Side-torso loss on the Catapult C1

- **WHEN** a released model on the Catapult C1 body loses a side torso
- **THEN** the hull SHALL be closed at the cut, with no shelf of hull left above the hip
- **AND** that torso's laser housings SHALL leave with it, and the left torso SHALL take the whole tall antenna
- **AND** every hip piece of a surviving leg SHALL remain
