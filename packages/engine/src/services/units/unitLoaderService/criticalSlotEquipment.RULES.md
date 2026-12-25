# Native critical equipment projection

Catalog critical counts describe ordinary criticals. At the source-loading
boundary, mounted equipment uses physical critical entries: the existing
`getEquipmentCritEntries` owner converts superheavy demand before matching
source positions. Apply it once to mapped mounts and recovered heat sinks,
ammunition and variable physical mounts. Keep standard demand, weights,
identities, explicit positions, rear flags and all existing recovery guards.

Pinned MegaMek `48fcb2f64a1b3f2d575707ce5653dad64927b587`:
`Mek.java:3484-3492` halves entry demand, rounding up;
`MtfFile.java:1156-1166` applies the same rule to sized components;
`TestMek.java:438-477` checks the complete mounted allocation.

The fixed-slot topology reads the same entry conversion for engine and gyro
occupancy when the selected superheavy gyro identifies the paired frame.
Engine.java:609-641,653-696 and Mek.java:5940-5949 define the native system positions;
ordinary gyros retain ordinary engine/gyro occupancy.

## Mixed-tech identity

The critical cells identify the installed variant. A token's own Clan or
Inner Sphere designation takes priority over a neighbour's. On a mixed
design, an unqualified `SRT 6` occupies two Inner Sphere slots and `CLSRT6`
occupies one Clan slot. The corresponding `LRT 15` and `CLLRT15` groups
occupy three and two slots. See MegaMek `48fcb2f64`,
`MtfFile.java:1052,1210–1212`, `ISSRT6.java:55–67`, `CLSRT6.java:62–74`,
`ISLRT15.java:56–70` and `CLLRT15.java:55–68`.

When a summary resolves to the other variant, the [MTF importer](../../conversion/MTFParser.sourceEquipment.ts)
uses the complete native group's ID and slots only if the catalog lists
the two IDs as alternatives for that name. It consumes the summary once.
When placing an unassigned mixed-tech entry with no free cells of its own
type, the loader can use its other-tech counterpart's available group and ID.
The [editor projection](../../construction/editableMechProjection.ts) and
[save writer](../../../utils/serialization/CustomUnitSerializer.ts) both use
[`mountedCriticalName`](../../../utils/construction/equipmentBVCatalogData.ts)
for shared display names. For a distinct Clan variant, qualify the name
only with an alias that resolves to the placed ID. For example, `Clan LRT 5`
retains its identity when the design is read again. See `CLLRT5.java:55–59`,
`CLLightMGA.java:67–69`, `CLHeavyMG.java:58–60` and `CLStreakSRM2OS.java:62–65`.

For an older save that omits the rear flag, [equipment mapping](equipmentMapping.ts)
recovers it only from an assigned rear cell that matches the mount's type,
category and tech base. Ammunition and zero-slot entries cannot supply it.
An unplaced entry gets its facing during placement. Explicit flags stay
intact. The [BV rules](../../../utils/construction/battleValueWeapons.RULES.md#marked-weapon-identity)
describe how to handle an older false default beside a marked cell.
Turret identity stays in the cell. See `MtfFile.java:1014–1021,1132–1134`.

## Shared source mounting facts

`sourceWeaponMounts.ts` owns the complete critical weapon census, summary
identity matching and reservations. The synchronous parser and runtime loader
consume that owner. Bundled catalog lookups supply fixed mass/counts; the
existing calculator and entry-conversion owners supply variable physical sizes.
All audited `sourceWeaponMountProfiles.json` identities are admitted, including
fixed shields, spikes and industrial tools categorized as miscellaneous. Its
`recover` flags do not gate recovery.
Other crit-only miscellaneous equipment remains outside this weapon boundary.

Pinned `MtfFile.java:545-548,1053-1068,1086-1175` loads in reverse native
location order, shares Talons across legs and joins eligible split weapons.
The existing slotOperations owner still decides split eligibility/adjacency.
Summary aliases consume one native mount each, including a split mount's inner
location. Ammo tokens never enter the weapon census even when ids are shared.
Explicit positions reserve their actual native group before missing groups are
recovered, including a later same-type mount in the same location.
Legacy superheavy saves can reserve more cells than the current entry demand.
Keep those explicit cells for validation; never recover extra weapons over
cells already reserved by existing equipment.
Incomplete groups and unknown tokens stay in the critical grid; incomplete
recognized weapons produce parser warnings. Source mount qualifiers remain
in the raw grid; rear and Omni flags also use existing serialized fields.
Explicit variable physical mounts are sized and reconciled on reload, while
unrepresented mounts are recovered for legacy saves.

`physicalWeaponFormulas.json` owns the physical formula ASTs used by the
existing formula registry/evaluator. Fixed sizes and masses remain catalog
facts. The Claw/Claws aliases share one formula object and native slot identity.
The legacy enum fallbacks in `PhysicalWeaponTypes.ts` retain their old guards
and results; source recovery does not call them. BV formulas in
`packages/engine/src/utils/construction/validate-bv-physical-weapons.ts` measure a separate
quantity and stay with the BV owner.

## Crit-only CASE and electronics

A source cell whose resolved id is an exact `criticalSlotEquipment` row in
`mtf-component-vocabulary.json`, and whose lookup token is one of that row's
listed spellings, is admitted (`CLCASE` resolves to IS `case` but is not a
listed spelling, so it is not mounted at the wrong mass); `classifyCriticalSlotRecoveryKind`
names it `case` or `electronics` through the one notice table. The dispatcher
recovers one mount per complete group of unreserved cells of that id at the
location (`MtfFile.java:1049-1140`, MegaMek 48fcb2f64), after source weapons,
so a targeting computer sees the recovered weapon list. Mass and criticals come
from the resolved definition, or from `createCalculatedEquipment` for the
targeting computer (`mountAs`, `MiscType.java:614-616,1098-1102`), converted
once to superheavy entries. An incomplete group, an unknown id, or a row whose
owner yields no criticals stays in the unrecovered residual. Omni pod flags use
the existing final token projection; rear flags come from the cells.
`CASE II [IS]`/`ISCASEII` identity stays with `resolveEquipmentId`.

A targeting computer is one mount per type per unit (`MtfFile.java:1076-1084`,
`hSharedEquip`); Java attaches every later TC cell, in any location, to it.
The loader recovers it only when every cell of that type in the unit totals the
owner's computed criticals and sits in one location, and never when the unit
already holds that TC. A listed TC without slots claims the cells that resolve
to its stub (the row's `mountAs`), or to its own id. Cells in several locations,
more cells than computed, or a superheavy mismatch are deliberately left in the
residual with their notice (no canonical unit; never mints an extra TC); Java
would recover one shared TC there. A listed slotless Clan TC over IS-spelled TC
cells yields two TCs (no canonical case).

## Distributed movement enhancement

Triple Strength Myomer is six spreadable criticals (`MiscType.java:10035-10049`,
MegaMek 48fcb2f64). `MtfFile.java:1053-1066` attaches every cell of a
spreadable type to one shared mount, so the cells alone install it, and
catalog movement summaries omit it. Cells of the editor's enhancement
equipment ids (`ENHANCEMENT_EQUIPMENT_IDS`) classify as `mobility`. The
dispatcher recovers only the distributed enhancement, through
`distributedEnhancementRecovery.ts`. Recovery happens when the unit's cells of
`getEnhancementEquipmentId(TSM)` total exactly the mounts that
`createEnhancementEquipmentList` returns, and every such cell is unmarked,
unreserved and unrepresented. Each mount takes one cell and a recovered id.
`installedMovementEnhancement` then sets the enhancement.

The editor can change one enhancement at a time. A listed, explicitly placed
myomer mount takes the owner's per-mount size on reopen. Removing the
enhancement removes its mounts, cells and summary. A library write refuses
unresolved myomer cells, including incomplete or surplus sets.

## Armor and structure type slots

Endo Steel, Ferro-Fibrous, Stealth and the other types that take critical slots
are ordinary placed mounts in the editor. `createArmorEquipmentList` and
`createInternalStructureEquipmentList` own their number and size;
`frameSlots.ts` joins each to its cell token. `frameSlotRecovery.ts` recovers
them from the cells when the listed and recovered mounts are exactly what the
type takes, and every open cell has the type's own token and lies outside fixed
systems. Any other count or token stays in the source-only cells.

A saved unit file holds a placed slot as its cell alone, as the catalog does;
only one without all its slots is listed. Fingerprints list both, so the receipt of a
stored draft still matches. These mounts never reach the BV equipment list.
A change of type, also through the tech base, replaces all of them.

Earlier editor saves listed placed slots too and wrote the item's name into the
cells, or its id after a second save. Both open as the type's slots. Stealth
that such a save had shrunk to one slot gets its two slots back in its own
place, or waits unplaced when that is full. Opening does not change the file.

A Stealth pair keeps its place when it is taken out of its slots, so Reset and
Auto-Fill return all six. Nothing may be placed on a source-only cell
(`keptSourceCells`), because a save refuses a design that covers one: the slot
grid shows it as taken, under its name in the file, placing by hand or
automatically passes it over, and the store turns down an order that would cover
it.

## Source-only cells

The final recognition result lists all cells without a corresponding mount.
The loader keeps the subset it can write back in `bvContext.sourceOnlySlots`.
Only the remaining cells appear in the save loss notice. Old drafts without
the placement data still need their loss list, even after a catalog refresh.

A cell must be in bounds on the current configuration and outside fixed
systems. A marker must match the vocabulary. An unknown token can be kept
verbatim in a free cell. An unrelated invalid cell does not prevent this.
Movement enhancement cells form one group. Without an installed enhancement
or a summary, the editor can retain a single kind of enhancement. A Supercharger
can also stay beside one MASC of either tech base, since a mixed-tech unit can
carry Clan MASC, or beside complete unmarked Triple Strength Myomer. Superheavy
movement layouts and conflicting myomer sets remain unresolved.

The writer restores only the recorded source token at its original position
after writing fixed systems and live mounts. Engine, gyro and cockpit edits
can keep a placement if the new layout leaves that slot free. Implicit
engine slots remain occupied even when the saved grid shows a null cell.
The writer refuses a changed frame, a conflicting layout or installation,
a stale source token, or an ambiguous
change to the corresponding movement or heat sink system. A refusal leaves
the draft editable. Fingerprinting a transient conflict does not throw.
The editor, BV projection and writer use `isSourceMarkerRemoved` to drop
superseded markers only for the armor or structure type that changed.
