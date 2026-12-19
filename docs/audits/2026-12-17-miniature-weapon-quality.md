# Miniature quality and interchangeable weapons

17 December 2026 · Local feasibility study · Worktree based on `ca682cc86f08c260a7d46d0b4aebdcdd452ae370`

@spec openspec/changes/render-battle-miniatures/specs/unit-sprite-system/spec.md  
@spec openspec/changes/render-battle-miniatures/specs/tactical-map-interface/spec.md  
@spec openspec/changes/preview-equipped-miniatures/specs/unit-sprite-system/spec.md

**Keep the artist gallery on the board. Pilot interchangeable weapons on a handful of prepared bodies.** A common attachment system is feasible once somebody has identified the physical joint and separated the original weapon. A construction location such as “Right Arm” cannot tell the renderer where a barrel starts, whether the hand remains, or how many barrels share a housing.

The offline comparison, `weapon-review.html`, needs its adjacent `review-data` folder. It and the study ZIP, `MekStation-weapon-study.zip`, were local review files outside the repository; the tables and logs named below as plain file names were kept with them. All trial geometry lives outside the game. No catalog, gallery selection, released bundle or combat rule changed in this study.

**Follow-up on 17 December 2026.** The [in-game pilot](2026-12-17-arm-mount-pilot.md) makes nine of these assemblies available as optional appearances on three bodies. The results below describe the earlier offline study.

**Later state, 19 December 2026.** The game now has 42 prepared weapon mounts: Panther 19, Wasp 21 and Catapult 2. See [the 19 December audit](2026-12-19-miniatures-ship.md).

## Why the example looks cleaner

The supplied miniature matches the Catapult CPLT-K2 gallery appearance (`catapult-cplt-k2`). Its large arm guns are PPCs. The stock record puts a medium laser and a machine gun on each side of the torso. I read the two short upper apertures as lasers and the thinner lower barrels as machine guns. The sculpt does not label the individual openings.

The artist built the weapon into its housing. On one sampled axis through the upper torso insert, the insert spans 5.46 source units and extends about 0.30 beyond the surrounding shell. That leaves about 95% of its length inside the silhouette. The integrated armor, recessed end and narrow highlights do most of the work.

The [generic generator](../../src/components/gameplay/miniatureWorkshop/loadout/moduleGeometry.ts) gives a standalone weapon its own mounting block, colored pads, tube and cap. Soft rounding on each piece, a broad white rim and a full-width bright end on the coarse laser compete with the barrel. The [fitting step](../../src/components/gameplay/miniatureWorkshop/loadout/equippedModel.ts) can stretch the barrel separately from its width. The [Workshop default](../../src/components/gameplay/miniatureWorkshop/loadout/view.ts) is detail 4. The [battle loader](../../src/components/gameplay/battleMiniatures/loadBattleParts.ts) builds procedural fittings at detail 1. [Orbit](../../src/components/gameplay/BattleView3D/BattleView3D.sculptGeometry.ts) omits close machining. The [Atlas](../../src/components/gameplay/miniatureWorkshop/sculpture/atlas/equipment.ts) has more detailed custom geometry for several families. Artist GLBs follow a separate path with the weapon already present.

In the trial the medium laser has a tapered metal sleeve, a narrower collar and a small recessed optic. Studio triangles rose only from 4,680 to 4,752. Across one of each of the 42 revised styles, the studio total **fell 4.4%** and the board total **rose 9.3%**. These are geometry counts. Frame rate, memory and loading cost remain unmeasured.

## Inventory and quality

| Reviewed set                            | What it establishes                                                                                                                                                                                                                            |
| --------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 610 appearances across 173 body groups  | 1,220 installed GLBs, 563 with upper-body movement and 47 rigid. The existing [game path](../../scripts/miniatures/README.md) already supports authorized stock miniatures on Tabletop and Orbit.                                              |
| 4,263 stock designs                     | 1,112 have a compatible gallery model. Of these, 514 match a maker code and 598 share an appearance. The other 3,151 need bodies across 581 groups. Even the 65 same-name candidates in this last set are different weights.                   |
| 22,033 adapted combat weapon placements | 228 equipment IDs use 131 styles across 12 families. There are 366 explicit rear markers. Fourteen mounts lack both a positional slot list and a rear marker. Review those individually.                                                       |
| 42 trial styles                         | These styles occur on 18,211 placements (82.7%), including 4,756 of 5,602 on designs with gallery bodies. The other 89 styles have existing geometry only. Frequency does not establish physical compatibility.                                |
| 3,677 designs with an armed arm         | 10,663 weapons occupy 6,591 individual arms. Of those arms, 2,734 carry multiple weapons. Across all armed arms there are 895 combinations of weapon styles. The 3,718 weapons on arms with a hand actuator are a reason to preserve the hand. |

I screened all 610 gallery thumbnails with three new board renders per appearance, and reviewed the previous 164-style equipment kit in contact sheets. I inspected selected models and the revised weapons more closely. The gallery inventory, `gallery-review.csv`, flags 31 appearances for follow-up. Mad Cat Pathfinder is the first close-up art concern because its simplified body is shared by 20 designs. Check broad Barghest and Balius stances against bases and facing markers, and thin Celerity and Fire Scorpion silhouettes against terrain. At map size, many smaller weapons occupy just a few pixels. Preserve the silhouette and contrast. Use the unit panel for exact weapon identity.

The weapon list, `weapon-review.csv`, and placement table, `weapon-mounts.csv`, exclude internal equipment, ammunition, CASE, heat sinks, jets and sensors. Six torpedo styles use missile names in combat data. The placement table keeps both names. A separate review list, `visible-exceptions.csv`, covers 472 Workshop entries such as prominent physical weapons, shields and defensive pods. Preserve a visible signature feature when relevant. These entries create no additional models.

## What can be reused

For each shared appearance I looked for a labeled reference on the same body, at the same tonnage and configuration. I minimized changed location and facing pairs, then the number of changed weapons, with the existing selection preferred on ties. The comparison includes equipment ID, combat name, style and multiplicity. It treats absent rear markers as unmarked. Critical slot positions do not establish physical coordinates. The per-design table, `variant-actions.csv`, records every outcome.

| Closest comparison among the 598 shared designs | Designs | Implication                                                                                         |
| ----------------------------------------------- | ------: | --------------------------------------------------------------------------------------------------- |
| No labeled reference on the body                |     353 | First identify what the artist modeled.                                                             |
| Same combat weapon rows                         |      17 | Review alternate appearances before doing any mesh work.                                            |
| One affected region                             |      29 | 15 replacements, 3 additions, 3 removals and 8 more complex changes. Ten of these regions are arms. |
| Several affected regions                        |     199 | Verify the whole configuration. Changes can involve both arms and the torso.                        |

Four of the 17 matches use a different existing appearance. I compared three studio angles for each source pair. I favor **Storm Raider STM-R3 for STM-R4** because the rotary barrels and mace are visible, and **Victor VTR-9D for VTR-9K and VTR-C** because the arm housing and four-cell launcher are closer. The individual pulse emitters are hard to verify. **Hold Mongoose MON-66** on its current MON-66b pending review. MON-67 matches the gun list but loses a shoulder sphere. MON-66 and MON-66b both list a probe, unlike MON-67. The sphere’s purpose is an inference. These are recommendations only.

I examined the connectivity of the 674 preserved STL sources. Of the 610 appearances, 28 use multi-part kits, two use paired prints and 580 use one source file. Among the single-file prints, eight form one connected surface and 572 have several islands. Many islands are small details, such as bolts. The Clint’s gun shares an upper shell, the Scorpion’s body is fused, and the candidate Centurion has different arm actuators. An apparent one-for-one weapon change can require remodeling a whole limb.

## The attachment experiment

| Prepared body  | What worked on a copy                                                                                                                                                                         |
| -------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Panther        | Attach a PPC, large laser or ER PPC to the outside of the right forearm. The cradle contacts the forearm and leaves the wrist and fist free.                                                  |
| Wasp WSP-1L    | Remove the existing missile forearm at the elbow. Fit an SRM 4, medium laser, medium pulse laser or twin ER medium lasers. The paired assembly gives each barrel its own seat on one bracket. |
| Catapult K2    | Keep both arm housings, change PPC barrels and torso inserts, or fit closed covers over the unused lower ports on the K4 trial.                                                               |
| Catapult C1    | Keep both hinges and lids. Swap each LRM 15 face for a divided pair of SRM 6 launchers. The C5’s Arrow IV is in the right torso, so this arm-only change cannot represent it.                 |
| Blackjack Omni | Four left arms and four right arms fit one body in 16 visual pairings. This establishes physical interchangeability for this kit only.                                                        |

The study files (validation record `proof/validation.json`) include 84 standalone weapon GLBs and 62 assembled GLBs. Each has two detail levels. The 31 assemblies comprise 12 revised loadout examples, three matched controls with the previous kit, and 16 independent arm pairings. A control shows the old module on the same prepared frame. It does not describe how the live gallery currently draws that design.

## Implementation decision

1. **Prefer the existing gallery.** Reuse a compatible appearance when its visible weapons agree. Keep the artist model as the default. Retain the authorized fallback for missing or ambiguous data.
2. **Prepare a small number of physical attachment points.** Tie the edited base and named parts to an exact source digest. Store the moving parent, side and facing, origin, orientation, uniform scale, clearance envelope, allowed replacements, capacity and empty cover. Keep an intact hand where one exists. Support forearm brackets, elbow assemblies, full shoulder replacements, recessed torso inserts and interchangeable launcher faces. Only use a hand grip where the reference calls for it.
3. **Generate approved combinations offline first.** Remove the baked weapon, close the opening and use the existing converter to build both detail levels. Reject unsupported combinations. Never layer a new gun over a fixed one. Validate distinct barrels, joint contact, hand clearance, rear orientation, torso movement, grounding and base readability.
4. **Keep the game boundary intact.** Resolve body identity separately from access to equipment. Use only disclosed construction data. Preserve hidden contacts, fallback behavior, replay and combat rules. A later live editor could use the same prepared joints, but would also need fit feedback, caching, revocation and performance tests.

For planning, I would budget **two to four person-weeks for a first integrated pilot** with three to five prepared bodies, a limited weapon library, both board views and regression testing. A clean separable mount might take hours. A fused torso or rebuilt arm can take several artist-days. Extending this across hundreds of bodies is a multi-month art program. These are estimates based on the range of source geometry, with no measured production throughput. I would choose the Panther, Wasp and Catapult C1 first. Decide on live swapping after comparing them at ordinary board zoom and measuring load time and frame rate.

## Verification and limits

The installed pack verifier checked 1,220 GLBs and 6,100 poses per view. Some catalog adapter warnings remain, including TAG. Counts describe the adapted roster, with Workshop-only items separated. The offline study passed 58 geometry and fit tests, 21 inventory tests and two viewer tests. Deliberately allowing a wrong tonnage, losing a rear marker, collapsing duplicate mounts, ignoring a source change, moving a gun into the hand and filling missile wells each failed its check.

Three.js and the game decoder read all 146 study GLBs. For every assembled board model I checked six headings with three torso positions, one prone pose and one wreck. That produced 620 checks per renderer using the Tabletop software painter and Orbit geometry builder. These checks did not render a live WebGL battle, benchmark frame rate, certify every artist mesh, or prove that a maker code represents every physical weapon.

Credits and license links remain per appearance. The 610 models span 184 listings by 26 artists. Of these appearances, 557 carry CC BY-NC-SA 4.0. The 380 cross-posted files retain the qualification that their identity across sites was not independently verified. Keep the artist terms with every adapted model and resolve distribution rights before release. The local study confers no commercial clearance.
