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
- **THEN** the replacement SHALL use the measured local orientation and contact at the one size of its weapon and the mech's weight class, keeping the artist's muzzle plane only as the artist's length requirement says, and the report SHALL expose yaw, pitch, roll and the fitted dimensions
- **AND** estimated axes, unmatched sockets and changes to a depicted weapon's housing or reach SHALL be flagged for visual review

#### Scenario: Fast comparison of a stock fit

- **WHEN** the command includes views
- **THEN** a reviewer SHALL be able to switch between the artist and fitted stage or compare them side by side at the same scale and angle
- **AND** the report SHALL distinguish placement across all variants from complete paired measurements of the depicted stock variant

#### Scenario: Reviewed child poses and adjacent sockets

- **WHEN** a custom loadout has more guns than points and a seat has one unambiguous reviewed bracket layout for two of them which holds both at full size
- **THEN** the assembler SHALL preserve its child positions and local directions relative to the primary socket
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

### Requirement: One weapon size per weight class from one table

A weapon SHALL have one size per weight class of the mech, taken from one table (`miniatureAssets/weaponSizes.json`, read only through `miniatureAssets/weaponSize.ts`). The classes are light, medium, heavy and assault; an ultralight mech SHALL use light and a mech above assault SHALL be one step larger again. Tonnage SHALL count as the next 5 t step up, and a mech without a tonnage SHALL get no size. Each class is one table step (1.15) larger than the class below, measured on the battle map, so the board scale of the mech is divided out. The printed barrel, the room, the pod plate, the seat's own scale and the number of guns SHALL NOT change a size, and nothing SHALL be shrunk to fit. Shapes MAY differ, including the artist's own cut-out gun. Small and medium lasers follow the same rule as every other gun. The machine gun array is its own, smaller, item. Both detail levels SHALL use the same factors. Hand-fitted stock hardware follows the table too.

#### Scenario: Two tonnages of one class

- **WHEN** the same weapon is drawn on a 20 t and a 35 t mech
- **THEN** both SHALL have the same width, height and length on the battle map

#### Scenario: A narrow barrel, collar or plain plug

- **WHEN** the same gun is drawn on a plain plug, in a printed barrel and behind a printed collar of one mech
- **THEN** it SHALL have the same width and height on all three at both detail levels

#### Scenario: A weapon that borrows a module

- **WHEN** a Light Blazer or a RISC Hyper Laser is classified, under any of its ids or by name
- **THEN** it SHALL be drawn with the module the table names for it

### Requirement: Artist's length on a printed barrel

A gun alone on an ordinary seat with a printed barrel (a `barrelFit`, measured or estimated), or whose muzzle is recorded on the seat (`muzzle`), SHALL end at the artist's muzzle plane, longer or shorter than the table, with its width and height still from the table. The artist's own cut-out gun SHALL end there too, and SHALL take one factor across the bore, so that its bores stay round and its width times its height is the table's. A closed pod SHALL grow in depth by that same factor. A launcher takes no length from a barrel, and a face of several ports gives none. The artist's own cut-out gun on a face of several ports SHALL keep its own depth, except a launcher sized by its tubes, which takes one factor on all three axes. An estimated length which leaves the muzzle covered gives none (see Covered lengths). Every gun on an extra point or in a shared bracket SHALL have the table's length, and so SHALL every other gun, unless it follows a twin. A flush lens whose rim sits under the lip of the armor MAY record a `muzzle` further out than the artist's, so long as its face still stands out less than half its smaller side. The search for points SHALL take the smallest step which clears it and SHALL report a step above 0.6 body units.

#### Scenario: A printed barrel

- **WHEN** one gun is drawn on a seat with a measured or an estimated barrel
- **THEN** its muzzle SHALL lie in the artist's muzzle plane at both detail levels

#### Scenario: An estimate inside a hand

- **WHEN** a gun at the estimated length ends with its muzzle behind the hand of the mech and at the table's length it does not
- **THEN** the gun SHALL have the table's length at both detail levels

#### Scenario: A print without a cut-out barrel

- **WHEN** the Panther's right forearm, which has no `barrelFit`, takes one gun
- **THEN** the gun SHALL reach the muzzle recorded on that seat as data, with no special case in code

#### Scenario: A flush lens under a lip

- **WHEN** a gun on a flush lens is blocked by the armor around it and a `muzzle` a little further out clears it
- **THEN** the seat SHALL keep its place and take that `muzzle`, with no extra point

#### Scenario: An extra point

- **WHEN** a gun sits on an extra point
- **THEN** it SHALL have the table's length, with which the point was measured

### Requirement: One length for one weapon on one mech

Guns of the same drawn weapon alone on ordinary seats of one mech SHALL have one length, except where the prints have barrels of different lengths: two measured or two estimated barrels each keep their own. A gun on a seat without a barrel, or on a face of ports, SHALL be as long as its twin on a measured barrel is from its seat to its muzzle, else as its twin on an estimated one. The artist's own cut-out gun on a face of ports and a closed pod SHALL take no length from a twin. The length counts from where the gun stands, so that a gun on the plate of a rack or in a collar is not shortened by the plate's or the collar's depth. A gun on an estimated barrel SHALL take the length of a twin on a measured one. A measured barrel, a flush lens and a recorded muzzle SHALL keep their own length. A lens, which stands out less than half the smaller of its width and height, and a recorded muzzle SHALL NOT give theirs to a twin. Of several twins one at the same location gives the length, else one at the mirrored location, else one on the same side, else any, by seat id; no measured distance decides, so that both detail levels choose the same twin. The rule SHALL read the guns of the intact mech, so that losing a part never changes a gun which remains.

#### Scenario: A twin without a measured barrel

- **WHEN** a mech carries the same weapon on a measured barrel in one arm and on an estimated barrel or a plain seat in the other
- **THEN** both guns SHALL have the measured length

#### Scenario: Two measured barrels

- **WHEN** the artist printed two barrels of the same weapon with different lengths
- **THEN** each gun SHALL keep the length of its own barrel

#### Scenario: A twin on a rack

- **WHEN** a gun without a barrel stands on the plate of a rack or in a collar
- **THEN** its length from there SHALL be its twin's

#### Scenario: A lost arm

- **WHEN** the arm with the measured barrel is destroyed
- **THEN** the other gun SHALL keep the length it had

### Requirement: Covered lengths

Offline preparation SHALL place the seats with the lengths which belong to a place alone: a measured barrel, a flush lens and the table. The length of an estimated barrel or of a twin SHALL then be tried at that place and SHALL NOT move the gun. Where it leaves the muzzle covered, and the table's length does not, the gun SHALL take the length of its next twin, and at last the table's, provided the change adds no other fault. Barrels whose lengths differ by no more than the size check's tolerance count as one length. The studio seat SHALL name the seats whose length it does not take (`coveredLengths`), and the board SHALL take that list over, so that both levels take the length of the same barrel. Each level measures that barrel on its own mesh.

#### Scenario: A chest gun behind a ridge

- **WHEN** a gun on the centre line takes the length of a short stub on one arm, a ridge covers its muzzle there, and the other arm has a longer barrel of the same weapon
- **THEN** the gun SHALL stay on the centre line and take the longer length

#### Scenario: No length shows the muzzle

- **WHEN** the table's length leaves the muzzle covered too
- **THEN** the gun SHALL keep the length of its barrel or twin, and the fault SHALL be listed

### Requirement: One gun per connection point

A connection point SHALL hold one gun. The one exception is a reviewed pair: a reviewed layout for exactly those weapons, or a paired launcher bay, which holds both at full table size at both detail levels without overlap. Guns SHALL NOT be narrowed, lined up or otherwise made to share a point. A gun with no point SHALL be left off.

#### Scenario: More guns than points

- **WHEN** a location and facing has more weapons than points and no reviewed pair fits them
- **THEN** the extra weapons SHALL be left off and named, and the weapons drawn SHALL keep their table size

#### Scenario: A reviewed pair that fits

- **WHEN** a seat has a reviewed layout or paired bay for two weapons and both fit it at table size without overlap
- **THEN** both SHALL be drawn on that point at table size and go with its section

### Requirement: Extra connection points fill only what the ordinary seats cannot

An extra point SHALL be a plain seat of scale 1 with `extraPoint` width, height and length: the largest gun measured clear there, in body units. Ordinary seats SHALL fill first. A gun left over, and a gun which leaves a crowded seat, SHALL take an extra point of its location and facing, nearest first (in the order of their ids), one gun each, and before it joins a reviewed pair. A gun SHALL NOT take a point when its table size passes `extraPoint` in any dimension by more than 2%, which is about how much the two detail models differ. A rear gun whose location has no ordinary rear seat SHALL take a rear extra point first and otherwise fall back to a front seat. When a gun would still be left off, the points of its location SHALL be chosen again by fit, so that as many guns as possible are held whatever the order of the loadout (the first choice stands for a location with more than 12 points). Extra points SHALL NOT change a build whose guns each have an ordinary seat, apart from that rear gun and a gun which leaves a crowded seat. The tied-bore and spaced-rack choices SHALL NOT see them.

#### Scenario: Every gun has an ordinary seat

- **WHEN** a body without crowding limits gains front extra points and a loadout fits its ordinary seats
- **THEN** the assembled model SHALL be the same as without the extra points

#### Scenario: Guns left over

- **WHEN** more guns than ordinary seats share a location and facing
- **THEN** the left-over guns SHALL take extra points large enough for them, one each

#### Scenario: A gun too large for a point

- **WHEN** a gun passes an extra point's width, height or length by more than 2%
- **THEN** it SHALL NOT be drawn on that point

#### Scenario: Loadout order

- **WHEN** every gun of a location has some point that takes it and the loadout lists the guns in another order
- **THEN** no gun SHALL be left off

#### Scenario: A rear gun on a body with only front seats

- **WHEN** a location has front ordinary seats and a rear extra point and takes a rear-mounted gun
- **THEN** the gun SHALL sit on the rear extra point, or on a front seat when it does not fit there

### Requirement: A crowded seat sends a gun to its own point

An ordinary seat MAY carry `crowded`, a list of limits `{ with?, width, height }` in body units at the studio level. With `with`, another ordinary seat of the same location, the two seats are crowded for two guns whose mean width passes `width` and whose mean height passes `height`; the pair is stated once. Without `with` the seat is crowded for a gun which alone passes both. A table SHALL be rejected for a limit on an extra point or a secondary seat, an empty list, a number which is not positive and finite, another key, a `with` which is not another ordinary seat of the location, a pair stated twice, or two limits for a gun alone.

Seats SHALL be filled as they are without limits. Then, biggest gun first (by volume, then weight, front before rear), a gun on a crowded seat, alone or beside a gun which stays, SHALL move at its true size to the first free extra point of its location which holds it. A gun which no point holds SHALL stay on its seat and SHALL be named in the assembly result (`crowdedOut`). A shared bracket SHALL be neither split nor measured against. Both detail levels SHALL choose alike, and a body without limits SHALL assemble exactly as before.

The search for points SHALL measure the limits with the gallery's clearance check, so that no pair of stock guns which is clear passes one. A limit SHALL NOT take a gun of the print's own variant out of its printed socket. A limit which changes no stock build SHALL be dropped. Before it measures limits, the search SHALL also try to move three or more touching seats of one location apart evenly about their middle. The weapon size check SHALL report as wrong a limit which no stock variant of the body meets.

#### Scenario: Two large guns on neighbouring seats

- **WHEN** two guns on two seats both pass the limit of the pair and the location has a free extra point which holds the smaller one
- **THEN** the larger gun SHALL keep its seat and the smaller one SHALL sit on the extra point at its true size

#### Scenario: Two small guns on the same seats

- **WHEN** the guns do not pass the limit
- **THEN** both SHALL stay, as without the limit

#### Scenario: No point holds the gun

- **WHEN** a gun should leave its seat and no free extra point of its location holds it
- **THEN** it SHALL stay where it was and SHALL be named in the assembly result

### Requirement: Moved connection points

Every seat, today's ordinary seats included, is to be centred on the face that carries its gun. A measured points file (`scripts/miniatures/mounts/points/<body>.json`) MAY correct an ordinary seat: same id, location, facing, group and section, a new anchor, and `moved` with the old position (`from`) and the reason (`why`). The merge SHALL replace that seat's position and axes and keep its scale. It SHALL fail, naming the body and seat, when the file was measured on other surfaces, `from` is not the seat's present origin, the id is unknown, `why` is missing, or anything but the anchor and the fitted parts differs without a `moved` entry, except that `muzzle` and `crowded` MAY be stated on a seat which keeps its place. A moved seat SHALL NOT keep the limits of its old place. What the file states for the new place wins. Without it, a printed bay (face, cover and collar), a reviewed bracket for two or more guns and the artist's length SHALL come along, and the length of an estimated stub, a measured barrel, a saddle and a pose for one gun SHALL NOT. Parts that belong to the seat SHALL move with it or be removed, never stay behind. Moving a seat SHALL NOT change which gun it takes. The hardpoint generator and the weapon size check SHALL list every moved seat with its old and new place, and the list SHALL say which measurements were dropped, kept or new.

#### Scenario: A seat is centred

- **WHEN** a points file moves a seat and the loadout is assembled
- **THEN** the seat SHALL take the gun it took before and draw it at the new place

#### Scenario: A stale file

- **WHEN** `from` does not match the seat's present origin, or the body surfaces have changed
- **THEN** the merge SHALL fail and name the body and seat

#### Scenario: A measurement is not repeated

- **WHEN** a moved seat had a measured barrel and the file does not carry one
- **THEN** the old barrel SHALL be dropped and listed as dropped, and a single gun SHALL keep the artist's length from the new place

### Requirement: Left-off guns are named and stock variants miss none

A gun without a point that takes it SHALL NOT be drawn and SHALL be named in the assembly result. Only a custom build may miss a gun this way for good. A stock variant MUST NOT: the weapon size check (`npm run miniatures:weapon-sizes`) SHALL compare the guns drawn with the loadout itself, at both detail levels, and SHALL name the variant and the gun. Until every stock gun has a point, the known gaps (a gun left off, a reviewed pair on one point, a weapon the roster cannot draw) SHALL be named one by one in `scripts/miniatures/mounts/missingStockGuns.json`. The check SHALL fail on a gap that is not in that list and on a listed gap that is gone, for the bodies of the run. A wrong size SHALL fail and can never be listed, and neither can a crowding limit which no stock variant meets. Of a launcher in a printed bay the check measures the tubes, not the box. It does not replay hand fits or the artist's cut-out guns. The build of a pack with bare bodies SHALL refuse a body with a `missing`, `withheld`, `collision`, `blocked` or `twist` entry.

#### Scenario: A stock gun loses its point

- **WHEN** the check finds a stock gun that no point takes and that the list does not name
- **THEN** it SHALL name the variant and the gun and exit unsuccessfully

#### Scenario: A listed gap is closed

- **WHEN** a listed gun now has a point
- **THEN** the check SHALL fail until the entry is taken out of the list

#### Scenario: Stock guns without a good place

- **WHEN** the check runs on the committed prepared tables and points files
- **THEN** the gaps it finds are exactly those in `scripts/miniatures/mounts/missingStockGuns.json`, by body, variant, gun, location and kind: `missing` (no connection point), `shared` (a point that holds a reviewed pair) or `withheld` (no module to draw it)
- **AND** a prepared gallery body is held to the same list, which there also names guns that cannot stand at full size yet: `collision` (two guns touch), `blocked` (something stands in front of the muzzle) or `twist` (the gun hits the mech when the waist turns); a variant with no listed gap but `shared` is clear
- **AND** a new gap fails, and so does a listed gap that is no longer there

### Requirement: A gap stays with its own gun

A gun of a prepared gallery body without a good place SHALL change nothing else on that body. It MUST NOT move another seat off its printed collar, take a fitting such as a sword, shield, rail or launcher pod from its variant, or decide between prints ahead of a body fault. Both detail levels SHALL hold the same seats.

#### Scenario: A fitting beside a gap

- **WHEN** a variant has a gun without a place and a sword the print can supply
- **THEN** the sword is fitted and the gap stays listed
- **AND** a fitting is refused for an issue the plain build does not have, and for any issue against a gun, tool or seat of its own

#### Scenario: A stock gun does not fit at its printed place

- **WHEN** a table-size gun collides on a seat that a printed gun was paired with
- **THEN** the seat stays on its printed collar at both detail levels and the collision is listed

#### Scenario: Two prints fit a mech

- **WHEN** one print fails its section or registration check and another passes both
- **THEN** the second is used, however many of its guns lack a place

#### Scenario: A gun runs through a printed tool or hand

- **WHEN** a gun crosses a blade, drill or hand that is part of its own print and named in `scripts/miniatures/gallery/printedParts.ts`
- **THEN** it is a collision and is listed

### Requirement: Table tubes in printed launcher bays

A printed launcher bay is body armor and keeps its size. The openings of a launcher in it SHALL come from the size table for the weapon and weight class: one tube size for LRM-type racks, one for SRM-type racks, and for a one-round launcher (Thunderbolt, Narc, grenade launcher) its module's own opening at the gun factor. The openings SHALL NOT be fitted to the bay; a bay too small for them is overflowed, and the frame of a one-tube face grows with its tube so that no bar crosses it. A rack SHALL keep its opening count and any prescribed rows or columns.

#### Scenario: The same rack in two bays

- **WHEN** the same launcher sits in bays of different sizes on mechs of one weight class
- **THEN** its openings SHALL have the same clear width on the battle map

#### Scenario: A bay too small for the rack

- **WHEN** the table tubes do not fit inside the printed bay
- **THEN** the tubes SHALL keep their size and spread past the bay

### Requirement: Cover plate over a cut face

Where the drawn gun is clearly thinner than the printed barrel, the flat cut face of the body SHALL be closed with a plate in the shape of that face, not a rectangle. The face SHALL be measured once, offline, from the body's own triangles and stored with the seat: the flat face through the point where the barrel met the body, about the barrel's axis and size. Where no such face can be told apart from the armor around it, there SHALL be no plate. The plate belongs to the seat's section and SHALL disappear with it. It SHALL NOT change the size of any gun. No plate is drawn for a launcher, for a gun about as thick as the printed one, or for a seat without a measured barrel, and a moved seat keeps no plate from its old place.

#### Scenario: A thin gun in a thick printed barrel

- **WHEN** a measured seat with a stored face takes a gun clearly thinner than the printed one
- **THEN** a plate with that face's outline SHALL close it, and it SHALL go when the section is lost

#### Scenario: Nothing to cover

- **WHEN** the gun is about as thick as the printed barrel, or no cut face lies under the barrel
- **THEN** no plate SHALL be drawn

### Requirement: Longer heel behind a gun on a bevel

Where the drawn gun is wider than the armor under it and corners of its back would stand in front of the armor, the seat MAY store how far to carry that back face, in its own outline, straight into the armor. The depth SHALL be measured once, offline, at each detail level, so that every corner ends inside the body. The heel is a support, not a part of the gun: it SHALL NOT change the gun's size or place, it belongs to the seat's section and disappears with it, and a moved seat keeps no depth from its old place.

#### Scenario: A gun wider than the plate

- **WHEN** a seat stores a heel depth and holds the stock gun it was measured with
- **THEN** every corner of the back of what is drawn there SHALL lie inside the armor, and the heel SHALL NOT come out elsewhere on the body or reach past the gun's outline

### Requirement: Size rules keep the viewer boundary and approved pack files

Sizes, connection points and left-off guns SHALL be worked out only for loadouts the viewer may see; a battle SHALL learn nothing about a hidden loadout from them. These rules apply to what the custom assembler and the gallery preparation draw. They do not re-make the approved mount files or gallery prints of the installed pack. Today's mount pack (manifest version 1) has no bare bodies, so the game assembles no mech from it: a released stock unit shows the same file intact and damaged, and a custom build draws the print. A pack with bare bodies would change a stock unit's drawing the moment it loses a section; whoever installs one has to decide that first.

#### Scenario: A hidden custom design

- **WHEN** a unit's loadout is not disclosed to the viewer
- **THEN** no model SHALL be assembled from it and no left-off gun SHALL be reported for it

#### Scenario: A released stock unit with today's pack

- **WHEN** a released stock unit is shown intact or after a section loss with the version 1 mount pack
- **THEN** the game SHALL draw both from the same installed pack file
