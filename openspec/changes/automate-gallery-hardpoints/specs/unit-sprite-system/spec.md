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

#### Scenario: Arm loss on the Panther

- **WHEN** a released Panther loses one arm or both
- **THEN** the shoulder SHALL be closed, and nothing SHALL be left loose
- **AND** the torso armor beside the arm SHALL remain

### Requirement: Repair of a cut whose outline does not close

When the game removes a lost section with a clip-and-cap cut that has no clipping box, such as a guessed plane, and the cap leaves part of the cut's outline open, the cutter SHALL try a repair that joins crossing points which differ only in their last digits and walks the whole outline. The repaired cut SHALL be taken only when less of the cut stays open than with the plain cut, not counting what was open before the cut. Where thin pieces are put back, this SHALL be judged on the finished mesh. Otherwise the plain cut SHALL stand. Only the game SHALL ask for the repair: gallery tools look for planes that close without help, so they SHALL cut without it. A cut with a clipping box, such as a [fitted loss cut](../../../artist-model-hotswap-no-procedural-fallback/specs/unit-sprite-system/spec.md), is not changed by the repair.

#### Scenario: Outline points differ in their last digits

- **WHEN** a released print loses a section and the plain cap leaves the hull open where two neighboring faces computed one crossing point differently
- **THEN** the game SHALL draw the repaired cut, which leaves less of it open

#### Scenario: The repair gains nothing

- **WHEN** the repaired cut leaves as much of the cut open as the plain cut or more, as on a print with holes of its own at that place
- **THEN** the game SHALL draw the plain cut

#### Scenario: A gallery tool cuts the same body

- **WHEN** a gallery tool removes the same section
- **THEN** it SHALL get the plain cut

### Requirement: Thin leftovers of a repaired cut stay as they are

A piece that is thin behind its face in the plane of a repaired cut, with a mean thickness under 0.35 of the width of that face, SHALL be neither closed nor removed: it SHALL stay as the plain cut leaves it. Which pieces are thin SHALL be decided by the same cut on the intact body. Where the plain cut joins such a piece to the rest of the body, it SHALL be closed as a part of the body. The finished mesh, with these pieces put back, is what the repair is judged on.

#### Scenario: A lost part leaves a strip beside the hull

- **WHEN** a repaired cut would close a thin strip of the lost part into a slab that hangs in the air
- **THEN** the hull SHALL be closed as far as the repair can, and the strip SHALL stay as the plain cut leaves it

#### Scenario: A plane slices a gun lengthwise

- **WHEN** the cut of a lost arm leaves a thin length of a gun on the torso that stays
- **THEN** that piece SHALL NOT be removed

#### Scenario: Only the cap of a thin piece was gained

- **WHEN** putting the thin pieces back leaves the repair no better than the plain cut
- **THEN** the game SHALL draw the plain cut

### Requirement: Sections that look worse repaired keep the plain cut

The game SHALL cut without the repair each section that `UNREPAIRED` (`battleMiniatures/omittedParts.ts`) lists for a print. The list SHALL name only sections of released prints without a cut table whose repaired cut looks worse. A section that gets a cut of its own SHALL leave the list.

#### Scenario: A listed print loses parts

- **WHEN** a listed print loses a listed section, alone or with others
- **THEN** that section SHALL get the plain cut, and the print's other lost sections SHALL still be repaired where that gains

#### Scenario: A listed section gets a fitted box

- **WHEN** a fitted box is committed for a listed section
- **THEN** the section SHALL be removed from the list, and the tests SHALL fail until it is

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

A gun alone on an ordinary seat with a printed barrel (a `barrelFit`, measured or estimated), or whose muzzle is recorded on the seat (`muzzle`), SHALL end at the artist's muzzle plane, longer or shorter than the table, with its width and height still from the table. The artist's own cut-out gun SHALL end there too, and SHALL take one factor across the bore, so that its bores stay round and its width times its height is the table's. A closed pod SHALL grow in depth by that same factor. A launcher takes no length from a barrel, and a face of several ports gives none. The artist's own cut-out gun on a face of several ports SHALL keep its own depth, except a launcher sized by its tubes, which takes one factor on all three axes. An estimated length which leaves the muzzle covered gives none (see Covered lengths). Every gun on an extra point or in a shared bracket SHALL have the table's length, and so SHALL every other gun, unless it follows a twin.

#### Scenario: A printed barrel

- **WHEN** one gun is drawn on a seat with a measured or an estimated barrel
- **THEN** its muzzle SHALL lie in the artist's muzzle plane at both detail levels

#### Scenario: An estimate inside a hand

- **WHEN** a gun at the estimated length ends with its muzzle behind the hand of the mech and at the table's length it does not
- **THEN** the gun SHALL have the table's length at both detail levels

#### Scenario: A print without a cut-out barrel

- **WHEN** the Panther's right forearm, which has no `barrelFit`, takes one gun
- **THEN** the gun SHALL reach the muzzle recorded on that seat as data, with no special case in code

#### Scenario: An extra point

- **WHEN** a gun sits on an extra point
- **THEN** it SHALL have the table's length, with which the point was measured

### Requirement: One length for one weapon on one mech

Guns of the same drawn weapon alone on ordinary seats of one mech SHALL have one length, except where the prints have barrels of different lengths: two measured or two estimated barrels each keep their own. A gun on a seat without a barrel, or on a face of ports, SHALL be as long as its twin on a measured barrel is from its seat to its muzzle, else as its twin on an estimated one, else as its twin on a flush lens, under the conditions below. The artist's own cut-out gun on a face of ports and a closed pod SHALL take no length from a twin. The length counts from where the gun stands, so that a gun on the plate of a rack or in a collar is not shortened by the plate's or the collar's depth. A gun on an estimated barrel SHALL take the length of a twin on a measured one. A measured barrel, a flush lens and a recorded muzzle SHALL keep their own length. A recorded muzzle SHALL NOT give its length to a twin. A lens, which stands out less than half the smaller of its width and height, SHALL give its length only where no twin has a measured or an estimated barrel, and only to a gun which at that length stands out of the armor by at least a quarter of the smaller of its table width and height and keeps its back in the armor behind a collar. It SHALL do so only on a seat, and for a drawn weapon, that offline preparation measured with that lens: the seat names them (`lensLengths`), and on any other seat, or with any other weapon, the gun keeps its next length. Both detail levels SHALL decide by the larger of their two table sizes. Of several twins one at the same location gives the length, else one at the mirrored location, else one on the same side, else any, by seat id; no measured distance decides, so that both detail levels choose the same twin. The rule SHALL read the guns of the intact mech, so that losing a part never changes a gun which remains.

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

Offline preparation SHALL place the seats with the lengths which belong to a place alone: a measured barrel, a flush lens and the table. The length of an estimated barrel or of a twin SHALL then be tried at that place and SHALL NOT move the gun. Where it leaves the muzzle covered, and the table's length does not, the gun SHALL take the length of its next twin, and at last the table's, provided the change adds no other fault. A length taken from a lens SHALL be passed over in the same way for any new fault of that gun, and where the gun, after any heel, does not rest on the armor at either detail level (see the longer heel below). Barrels whose lengths differ by no more than the size check's tolerance count as one length. The studio seat SHALL name the seats whose length it does not take (`coveredLengths`), and the board SHALL take that list over, so that both levels take the length of the same barrel. It SHALL likewise name each lens whose length a gun takes there in a stock or trial loadout, with those weapons (`lensLengths`), and no others; the board SHALL take that over too. A moved seat keeps neither list from its old place. Each level measures that barrel on its own mesh.

#### Scenario: A chest gun behind a ridge

- **WHEN** a gun on the centre line takes the length of a short stub on one arm, a ridge covers its muzzle there, and the other arm has a longer barrel of the same weapon
- **THEN** the gun SHALL stay on the centre line and take the longer length

#### Scenario: No length shows the muzzle

- **WHEN** the table's length leaves the muzzle covered too
- **THEN** the gun SHALL keep the length of its barrel or twin, and the fault SHALL be listed

### Requirement: One gun per connection point

A connection point SHALL hold one gun. The one exception is a reviewed pair: a reviewed layout for exactly those weapons, or a paired launcher bay, which holds both at full table size at both detail levels without overlap. Two equal launchers on one plain printed bay SHALL each take half of its face, side by side, else one above the other, where the table's tubes fit inside the rims of both halves. Guns SHALL NOT be narrowed, lined up or otherwise made to share a point. A gun with no point SHALL be left off.

#### Scenario: More guns than points

- **WHEN** a location and facing has more weapons than points and no reviewed pair fits them
- **THEN** the extra weapons SHALL be left off and named, and the weapons drawn SHALL keep their table size

#### Scenario: A reviewed pair that fits

- **WHEN** a seat has a reviewed layout or paired bay for two weapons and both fit it at table size without overlap
- **THEN** both SHALL be drawn on that point at table size and go with its section

### Requirement: Extra connection points fill only what the ordinary seats cannot

An extra point SHALL be a plain seat of scale 1 with `extraPoint` width, height and length: the largest gun measured clear there, in body units. Ordinary seats SHALL fill first. A gun left over SHALL take an extra point of its location and facing, nearest first (in the order of their ids), one gun each, but only where no reviewed pair or paired bay takes it. A gun SHALL NOT take a point when its table size passes `extraPoint` in any dimension by more than 2%, which is about how much the two detail models differ. A rear gun whose location has no ordinary rear seat SHALL take a rear extra point first and otherwise fall back to a front seat. When a gun would still be left off, the points of its location SHALL be chosen again by fit, so that as many guns as possible are held whatever the order of the loadout (the first choice stands for a location with more than 12 points). Extra points SHALL NOT change a build whose guns each have an ordinary seat, apart from that rear gun. The tied-bore and spaced-rack choices SHALL NOT see them.

#### Scenario: A bay holds both launchers

- **WHEN** two equal launchers share an arm whose plain bay holds both and the arm has an extra point
- **THEN** both SHALL be drawn on the bay

#### Scenario: Every gun has an ordinary seat

- **WHEN** a body gains front extra points and a loadout fits its ordinary seats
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

### Requirement: Moved connection points

Every seat, today's ordinary seats included, is to be centred on the face that carries its gun. A measured points file (`scripts/miniatures/mounts/points/<body>.json`) MAY correct an ordinary seat: same id, location, facing, group and section, a new anchor, and `moved` with the old position (`from`) and the reason (`why`). The merge SHALL replace that seat's position and axes and keep its scale. It SHALL fail, naming the body and seat, when the file was measured on other surfaces, `from` is not the seat's present origin, the id is unknown, `why` is missing, or anything but the anchor and the fitted parts differs without a `moved` entry. What the file states for the new place wins. Without it, a printed bay (face, cover and collar), a reviewed bracket for two or more guns and the artist's length SHALL come along, and the length of an estimated stub, a measured barrel, a saddle and a pose for one gun SHALL NOT. Parts that belong to the seat SHALL move with it or be removed, never stay behind. Moving a seat SHALL NOT change which gun it takes. The hardpoint generator and the weapon size check SHALL list every moved seat with its old and new place, and the list SHALL say which measurements were dropped, kept or new.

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

A gun without a point that takes it SHALL NOT be drawn and SHALL be named in the assembly result. Only a custom build may miss a gun this way for good. A stock variant MUST NOT: the weapon size check (`npm run miniatures:weapon-sizes`) SHALL compare the guns drawn with the loadout itself, at both detail levels, and SHALL name the variant and the gun. Until every stock gun has a point, the known gaps (a gun left off, a reviewed pair on one point, a weapon the roster cannot draw) SHALL be named one by one in `scripts/miniatures/mounts/missingStockGuns.json`. The check SHALL fail on a gap that is not in that list and on a listed gap that is gone, for the bodies of the run. A wrong size SHALL fail and can never be listed. Of a launcher in a printed bay the check measures the tubes, not the box. It does not replay hand fits or the artist's cut-out guns. The build of a pack with bare bodies SHALL refuse a body with a `missing`, `withheld`, `collision`, `blocked` or `twist` entry.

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

### Requirement: Longer heel behind a hanging gun back

The back of a drawn stock gun hangs where one of its corners stands more than 0.5 body units in front of the armor of its own motion group, or has no such armor behind it. Where one heel of at most 1.2 body units, of which the last 0.05 lie inside the armor, carries every stock gun of the seat into the armor and changes no other check (clearance of the probe, custom and stock loadouts, and the sections), the seat SHALL store that depth: how far to carry the back face, in its own outline, straight into the armor. The depth SHALL be measured once, offline, at each detail level, on the final seats. It SHALL NOT choose or move a seat, and one level SHALL NOT take the depth of the other. A depth from a points file is kept. What is not closed so SHALL be listed, with how far it hangs, in `scripts/miniatures/mounts/hangingGuns.json`: one line per body, seat and gun, at the worst of its variants and detail levels, the worst first. The distance goes straight back to the armor or, where there is none behind, to the nearest armor. The weapon size check SHALL fail on a hanging gun of a gallery record which is not in that list and on a listed one which hangs farther than its line says. It SHALL NOT fail on one which hangs less. A hanging back SHALL NOT keep a variant from being clear, a body out of a pack or a fitting off its variant.

A gun which takes the length of a lens is a loose plate wherever a gap shows behind it. It SHALL get its heel for any gap, in a trial build too, and where a gap stays at either detail level it SHALL pass over the lens at both. Two guns on one seat get no heel. The check does not cover the artist's cut-out guns, the guns a hand fit holds, the body another print lends with a shield, or a printed bay with a leaning plate, which has no flat back. The heel is a support, not a part of the gun: it SHALL NOT change the gun's size or place, it belongs to the seat's section and disappears with it, and a moved seat keeps no depth from its old place.

#### Scenario: A gun wider than the plate

- **WHEN** a seat stores a heel depth and holds the stock gun it was measured with
- **THEN** every corner of the back of what is drawn there SHALL lie inside the armor, and the heel SHALL NOT come out elsewhere on the body or reach past the gun's outline

#### Scenario: A heel would be too long

- **WHEN** a back corner has no armor within 1.15 body units behind it, so that its heel would be longer than 1.2
- **THEN** the seat SHALL get no heel and the gun SHALL be listed with its distance

#### Scenario: A gun hangs which the list does not allow

- **WHEN** a gallery record holds a hanging gun without a line, or farther out than its line
- **THEN** the weapon size check SHALL fail and SHALL name the body, variant, gun, seat and distance

#### Scenario: A gun as short as a lens does not rest on the armor

- **WHEN** no heel closes the gap behind a gun of a lens's length at one detail level
- **THEN** that gun SHALL take its next length at both levels

#### Scenario: A custom gun meets a lens it was not measured with

- **WHEN** a custom loadout puts a weapon on a seat which does not name that weapon for the lens of its twin
- **THEN** the gun SHALL keep the length it has without that lens

### Requirement: Size rules keep the viewer boundary and approved pack files

Sizes, connection points and left-off guns SHALL be worked out only for loadouts the viewer may see; a battle SHALL learn nothing about a hidden loadout from them. These rules apply to what the custom assembler and the gallery preparation draw. They do not re-make the approved mount files or gallery prints of the installed pack. Today's mount pack (manifest version 1) has no bare bodies, so the game assembles no mech from it: a released stock unit shows the same file intact and damaged, and a custom build draws the print. A pack with bare bodies would change a stock unit's drawing the moment it loses a section; whoever installs one has to decide that first.

#### Scenario: A hidden custom design

- **WHEN** a unit's loadout is not disclosed to the viewer
- **THEN** no model SHALL be assembled from it and no left-off gun SHALL be reported for it

#### Scenario: A released stock unit with today's pack

- **WHEN** a released stock unit is shown intact or after a section loss with the version 1 mount pack
- **THEN** the game SHALL draw both from the same installed pack file
