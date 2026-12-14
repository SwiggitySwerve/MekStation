# BattleMech movement and retained equipment mass

[The equipment calculation](retainedEquipmentWeight.ts) reads the critical cells
the loader can preserve without creating an editable mount. It excludes cells
that a live mount now occupies, including split and spread slots. It counts each
distributed movement system once, using its equipment technology and the
current chassis and engine mass. A mounted MASC, supercharger or partial wing
already contributes to the payload.

The calculation also calls [the system owner](retainedSystemWeight.ts) for
armoring, turrets, amplifiers and [combat](retainedCombatWeight.RULES.md) and
[industrial equipment](retainedIndustrialWeight.RULES.md). An editor-built unit
can require a power amplifier even without any source cells.

At MegaMek `48fcb2f64`, `verifier/TestMek.java:816-833` charges half a ton
per armored cell and one ton for the armored cockpit as a whole.
`equipment/MiscType.java:544-562` counts each turret's marked equipment once,
excluding ammunition, heat sinks and armor. A head turret carries equipment
in the head even when the mechanism occupies a torso slot. Removing or moving
a mount invalidates its old cell markers.

`verifier/TestMek.java:204-222` charges an ICE or fuel-cell design 10% of
eligible weapon mass, rounded up to a half ton. The editor uses equipment
categories and ammunition flags to identify energy weapons. It has no
explicit PPC capacitor link, so cannot infer a linked capacitor's surcharge
on an arbitrary edited design.

## Installed jump equipment

Imported movement summaries can describe movement capability instead of the
installed jet count. For an unchanged standard summary, accept an intact jet
layout if its count matches the summary directly or with the partial wing
bonus. Two ordinary improved jet cells represent one improved jet. When only
underwater maneuvering units account for the reported jump MP, count those
units once and charge no additional jets. Explicit jet selections, edited MP
and live editor jet mounts take precedence.

[The editor projection](editorMechWeight.ts) supplies the same installed
components to validation and campaign refits. For example, the Jade Hawk
JHK-03 reports 4 jump MP with a partial wing. The refit component list records
3 installed jets. The original movement summary remains 4 MP.

[The shared weight calculation](constructionRules/tonnage.ts) takes armor
tonnage directly from the editor. Campaign refits instead supply the mass of
their allocated armor points. They retain optional jump jet and LAM subtypes.
Older configurations use standard equipment when those fields are absent.
Refit configurations do not store retained critical cells. Their
mass check therefore covers the selected components, including conversion
gear and jets, and cannot certify equipment absent from that configuration.
Weight alone does not establish legal installation or slot placement.

## Installed mass in the editor

[Installed mass](mechEquipmentWeightTerms.ts) groups the current inventory
into weapons, ammunition, miscellaneous equipment, power amplifiers, carrying
space and armored components. Jets and retained systems already count toward
the structural subtotal. The six groups describe mounted mass a second way
and must never be added on top of that subtotal. The complete design uses
the structural subtotal plus the original, unrounded payload in mount order.
The editor omits this breakdown for missing inventory, missing technology
or invalid measurements. A supplied empty inventory is measurable.

The Overview reads these groups and the verifier total from
`useUnitCalculations`. Local capacity still rounds the complete sum once
to 0.01 t. The verifier rounds that same sum to kilograms before applying a
half-ton ceiling. MegaMek `48fcb2f64a1b3f2d575707ce5653dad64927b587`,
`verifier/TestEntity.java:339-357,631-668,716-725,753-770,993-1033,1995-2003,2069-2078`
and `verifier/TestMek.java:204-222,816-833` define the corresponding terms
and verifier arithmetic.

## Pinned MegaMek sources

At `48fcb2f64a1b3f2d575707ce5653dad64927b587`, under
`megamek/src/megamek/common/` the applicable rules are

- `equipment/MiscType.java:496-503,867-890,1924-1933` for jump jets, underwater
  maneuvering units and partial wings. Prototype improved jets use standard
  mass. `units/Mek.java:1938-1983` supplies the intact wing bonus in normal
  atmosphere.
- `equipment/MiscType.java:528-543` for MASC and superchargers. MASC rounds
  to the nearest ton with a one-ton minimum. A supercharger uses 10% of
  current engine mass, rounded up to a half ton.
- `equipment/MiscType.java:684-687,696-701` for mechanical jump boosters,
  tracks and QuadVee wheels. Round the complete booster once after multiplying
  chassis mass by its size and 5%. Tracks use 10% and wheels use 15%.
- `verifier/TestMek.java:191-200` for conversion gear. QuadVees and standard
  LAMs use 10% of chassis mass and bimodal LAMs use 15%, rounded up to whole
  tons. QuadVees also pay separately for their tracks or wheels.
