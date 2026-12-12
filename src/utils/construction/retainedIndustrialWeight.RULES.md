# Mass of retained BattleMech industrial equipment

[The equipment calculation](retainedEquipmentWeight.ts) removes source cells
occupied by editable mounts. [The industrial calculation](retainedIndustrialWeight.ts)
uses the remaining cells to recover the mass of known installations. It does
not change the saved design, create editable mounts or certify placement.

- [RetainedMountCounts](retainedMountCounts.ts) counts complete groups by
  location, identity and size. A salvage arm needs both cells in one arm.
  A superheavy uses half as many entries, rounded up.
- The catalog supplies fixed masses and slot counts. The fixed 10-ton cargo
  container uses the default mount size of one for its slot count. Kiso's two
  center torso cells therefore add 20 tons.
- Cargo, liquid storage and communications use the MTF size. The calculation
  skips missing or invalid sizes. Each dumper links to the first unclaimed
  variable cargo in its location. Its mass is 5% of the linked size, rounded
  up to half a ton, or zero without a link. The [shared mass owner](vehicle/variableEquipmentMass.ts)
  handles this pairing, sized equipment, drone systems and booby traps.
- An extended fuel tank weighs 10% of engine mass rounded up to half a ton.
  Variable holds and tanks require one critical slot per ton or fraction.
- Environmental sealing and the ram plate each count once across the unit.
  Both use 10% of unit mass. Sealing rounds up to half tons and the plate
  rounds up to whole tons. Actuator enhancement counts once per enhanced
  limb, with a divisor of 50 on quads and 35 otherwise. A live mount with
  positive payload mass covers the entire distributed installation or its
  enhanced limb, even if other source cells survive. A zero-weight catalog
  placeholder leaves the surviving cells responsible for the mass.

## Pinned sources

MegaMek `48fcb2f64a1b3f2d575707ce5653dad64927b587`, under
`megamek/src/megamek/common/`.

| Rule                                                                                            | Source                                                                                                  |
| ----------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| Sum of installed masses and standard rounding                                                   | `verifier/TestEntity.java:1011-1032`, `util/RoundWeight.java:58-68`                                     |
| Source markers, sized mounts, spread and superheavy entries                                     | `loaders/MtfFile.java:1005-1021,1053-1063,1151-1166`, `units/Mek.java:3484-3492`                        |
| Containers, fuel, communications and liquid storage                                             | `equipment/MiscType.java:833-840,1299-1307,8678-8685,12438-12444`, `equipment/Mounted.java:138`         |
| Dumper links and mass                                                                           | `loaders/MekFileParser.java:854-885`, `equipment/Mounted.java:729-738`                                  |
| Sealing, actuator enhancement, drone system, booby trap and ram plate                           | `equipment/MiscType.java:660-666,690-695,724-730,849-850,1261-1268,10001-10014,10126-10135,12456-12465` |
| Ejection seat, sprayer, bridge layer, fluid suction, hoist, salvage arm and paramedic equipment | `equipment/MiscType.java:5519-5525,6877-6884,7228-7236,7519-7526,7667-7674,7808-7815,9142-9148`         |
| Fluid gun and full nail/rivet bins                                                              | `equipment/AmmoType.java:2065-2068,6141-6156,6163-6174,13313-13326`                                     |

[Regression cases](__tests__/retainedIndustrialWeight.test.ts) check the
same installation masses on canonical load and after saving and reopening.
