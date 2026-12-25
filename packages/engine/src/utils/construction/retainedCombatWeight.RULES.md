# Mass of retained BattleMech combat systems

The loader can preserve critical cells without creating editable mounts. The
[retained equipment calculation](retainedEquipmentWeight.ts) removes positions
already occupied by live mounts, including split and spread slots.
[getRetainedCombatWeightBreakdown](retainedCombatWeight.ts) charges the remaining
recognized combat installations. It leaves ordinary equipment to the payload
owner. For example, a retained copy of an artillery token may already have
its weight in a weapon summary.

The fixed equipment catalog supplies mass and slot count. An ordinary
installation needs its full slot count in one location. A ground-mobile HPG
can split across locations. A Blue Shield or chain drape spreads around the
chassis and counts once. A paired superheavy bin uses both recognized
physical bin weights. A capability suffix can change the ammunition variant
without changing its mass. Unknown cells add no inferred weight. These rules
measure mass only and do not certify the legality of the layout.

## Pinned sources

MegaMek `48fcb2f64a1b3f2d575707ce5653dad64927b587`, paths under
`megamek/src/megamek/common/`.

| Rule                                                               | Source                                                                                                                      |
| ------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------- |
| Spread and split installations, superheavy compression             | `loaders/MtfFile.java:1053–1063,1086–1124`, `units/Mek.java:3484–3492`                                                      |
| Paired cells and ammunition mass                                   | `loaders/MtfFile.java:1044–1049,1131–1149`, `equipment/AmmoType.java:2065–2068,3029–3031,3601–3607,10085,10118,12033–12112` |
| Chain drape, modular armor, A-Pod and MASS                         | `equipment/MiscType.java:506–507,2223–2234,2532–2533,4883–4884,4952–4953`                                                   |
| Radical heat sink, laser insulator, mine dispenser and Blue Shield | `equipment/MiscType.java:7145–7146,8095–8096,8152–8153,8238–8240`                                                           |
| Command module, HarJel systems and ground-mobile HPG               | `equipment/MiscType.java:8848–8849,8957–8958,8987–8988,9020–9021,9505–9518`                                                 |
| RISC coolant, pulse module, decoy and PPC capacitor                | `equipment/MiscType.java:9545–9546,9571–9572,9636–9637,9701–9702`                                                           |
| Zero mass for Chameleon, Null and Void                             | `equipment/MiscType.java:8745–8747,9113–9115,9337–9339`                                                                     |

The [regression cases](__tests__/retainedCombatWeight.test.ts) include a
superheavy Ares with a four-ton Radical Heat Sink System in two cells, plus
six separate half-ton A-Pods. A Kodiak with three two-cell HarJel III
installations adds nine tons before and after a save.
