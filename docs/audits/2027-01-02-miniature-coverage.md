# Workshop miniature coverage on 2 January 2027

[Pack 11](https://github.com/SwiggitySwerve/MekStation-miniatures/releases/tag/pack-11) adds 294 original bodies for the last 638 Workshop stock designs. There are 216 new chassis and weight profiles and 78 alternate layouts used by 122 designs. All 4,263 stock designs now have an Automatic model across 754 profiles. Of the 861 bodies, 843 have weapon positions. The other 18 have empty placement tables and serve 21 stock designs without eligible weapons. Land-Air Mechs use walking form.

## What was checked

The Workshop identified 22,123 modeled weapon occurrences. Every one had a position. The checks covered 87,083 stock housing choices including the defaults. A player can still choose a bare model explicitly. That choice leaves its weapons off. In the Customizer, an original stock ID selects the matching armor while the current edits supply the equipment. A detached copy uses the representative body for its current frame.

The [fitting tools](https://github.com/SwiggitySwerve/MekStation-miniatures/tree/8cafd6bad4d63ade099ce7401d2ec9a6e484285c/scripts/miniatures/fitting) try 28 common replacements one weapon at a time, with room for 12 in the head and 18 in the center torso. Every trial kept all the other eligible weapons. Of 589,340 trials, 579,394 changed the equipment ID and 9,946 tried the existing ID. The assembly check built 8,526 stock views and 44,246 additional views with one change of style per weapon position, counting board and studio separately.

The battle renderer drew all 22,032 modeled occurrences it received. The battle adapter explicitly excludes 40 M-Pods. It could not resolve the long equipment identifiers for 46 B-Pods and five RISC APDS devices in the weapon catalog. The renderer uses only weapons disclosed to the viewer. Of the 70 designs without a modeled gun, 63 have no combat weapon and seven carry only designators. The picker shows “Automatic · No Guns Shown” for both groups. In battle, only the 63 designs without combat weapons can display the model with an empty weapon list.

## Physical clearance

We checked each standing stock layout and all 64,960 optional housing choices one at a time on both the board and studio meshes. The sampled checks for support, clearance and obstruction passed for all 11,175 default and optional choices on the new bodies. A thin edge can pass between samples, so we also checked where the mesh triangles cross. The 567 earlier bodies keep their previous point tables so that saved choices stay stable.

Across 456 earlier bodies, the sampled check flagged 1,237 stock designs at their default placements and another 1,134 only when selecting an optional housing. In 33 designs at least half the forward samples from a default housing reached the body or another weapon. The Archer ARC-7S has a rear laser pointing into another housing. On Goliath C the rear B-Pods face into the legs. These defensive pods appear in the Workshop and are omitted in battle.

Other flags include shallow contact with armor, weak support and overlapping bounds. The triangle checks below distinguish actual contact from overlap between bounding boxes.

We also checked 511,150 single replacements on the earlier bodies. In 53,744 trials a placement raised a warning unique to the replacement layouts. Of those trials, 3,380 had a weapon with at least half its forward samples obstructed. Many trials use the same mount. These counts describe visual issues and have no effect on combat rules.

### What changed on the new bodies

We compared the first complete fit with the installed fit at both detail levels. Each row counts cases with at least one mesh warning. The same seat can affect many cases. A warning can mean a housing lacks a crossing with its own armor, crosses another section, meets another housing or has an uncertain contact.

| Cases with a warning        | First complete fit | Installed fit |
| --------------------------- | -----------------: | ------------: |
| Stock designs               |                438 |             0 |
| Optional housing selections |              3,259 |             0 |
| Single replacement trials   |             63,507 |         1,142 |

Both fits cover 638 designs and 78,190 single replacement trials. The selectable menu changed during fitting. The first fit offered 11,309 choices including defaults and the installed fit offers 11,175. That difference matters when comparing the optional rows.

Of the installed trials with a warning, 553 raised only a support warning and 583 raised a housing-pair or wrong-section warning. The remaining 6 trials had an uncertain contact. In 1,142 trials at least one finding was absent from every default and optional layout on that body. The same finding can recur in different trials. A missing crossing can be a very narrow gap. Check the model before treating it as a visible defect.

### What remains on the earlier bodies

The triangle checks covered 75,908 choices across 3,625 designs and 567 bodies. They flagged 2,587 designs at their default placements and 2,909 designs with at least one optional selection. Those groups can overlap. Strict crossings between housings appeared on 240 designs at default and 512 with an optional selection. We also checked 511,150 replacement trials at both detail levels.

| Earlier replacement trials                                               | Any mesh warning | Housing pair or other section |
| ------------------------------------------------------------------------ | ---------------: | ----------------------------: |
| Including warnings on stock layouts                                      |          407,077 |                       127,798 |
| With a warning absent from all default and optional layouts on that body |          167,901 |                        41,346 |

Each cell counts a trial once, even if both detail levels show several problems. The second column of counts is a subset of the first. The sampled check tests obstruction and fit at selected points. The triangle check also catches small gaps and contacts between samples. In 21,604 trials, both methods flagged a replacement-specific issue. They can flag different weapons in the same trial.

Reviewers inspected every earlier standing view where at least half of the forward samples hit another surface. The original 152 views and 172 additional views cover 324 combinations of design, selection, affected weapon and detail level across 55 designs. Reviewers saw an obstructed working end in 83 of 93 default views and 215 of 231 optional views. Overall, 298 views showed an obstruction, 10 were clear and 16 showed defensive pods. Eight M-Pod views were checked twice and counted once. The Cudgel CDG-1B had one borderline case where the board view showed partial blockage and the studio view looked clear.

These findings apply only to the pictured high-risk selections at the stated detail level. They do not estimate the rate across other designs, lower-risk selections or replacement trials. Standing views cannot establish firing behavior or clearance in motion.

The most useful next work is to separate cramped neighboring mounts, then check support on replacement housings. Test earlier placements with saved designs before changing them. A different choice on one seat can obstruct a weapon that did not move.

The 298 obstructed views cover 153 distinct combinations of design, selection and direction. They trace to 48 mounting sites on 31 bodies. Start with the Goliath right torso. In the standing GOL-2H, GOL-5W and GOL-6H, one housing blocks the weapon behind it at both detail levels. Check the other weapons and saved choices before moving either mount.

### Two housing choices that help

On the Banshee BNC-3M, choosing **Short Chest Collar** for the left torso PPC clears the neighboring medium laser. On the Behemoth 2, choosing **Slim Arm Companion** for the large heavy laser on the left arm clears the small heavy laser. In both cases the affected weapon had an unobstructed end-on view on both standing models. These are optional choices. The defaults are unchanged.

### Two weapons changed together

We also tried 145,528 pairs of replacements on 51 designs. This test took the same single replacement list, changed the equipment IDs of two weapons in one section facing the same way, and kept the rest of the loadout. We selected 70 section and facing combinations on 53 new bodies where fitting had changed the available positions. Only designs with two eligible weapons in the same group contributed pairs.

The fitter assigned every weapon in 145,034 cases. It could not place one weapon in each of the other 494 cases. The Workshop offers housing choices for stock designs. The Customizer uses the default housings. Its preview lists assigned weapons that lack a position, including after an edit. Each omitted weapon stays in the loadout.

During the two-weapon review we added 204 spare positions. They recovered 3,281 of the complete cases and changed placements or housing choices in 36 other complete cases. They left stock layouts and single replacements unchanged.

We measured the assigned weapons on both mesh detail levels. In 3,688 cases at least one placement or neighboring pair exceeded the sampled fit tolerances. That count includes 118 cases among the recovered and revised layouts. A case with a fit warning can also have a missing weapon. This targeted test does not cover other custom combinations or check construction legality.

Where the bounds of two weapon housings overlapped or touched, we checked their triangles on the board and studio models. We found crossings in 4,479 cases. In 3,576 of those, every weapon had a position and the sampled check found no issue. Across the 145,528 cases, 7,728 had a missing weapon, a sampled warning or a mesh contact needing review. This count includes uncertain contacts and counts each layout once.

Of the 3,317 layouts changed by the extra positions, 40 had at least one crossing. Compared with their earlier layouts, 12 cases gained a crossing between a pair of housings and 134 cases lost one. A layout can gain one crossing and lose another. A separate line-of-sight check is needed to tell whether a muzzle is blocked.

### Looking at the housings after two edits

Of the 145,528 layouts, 7,284 had a warning or crossing involving a drawn weapon. We compared each housing front with one obstacle at a time. The 568 distinct placements or pairs gave 2,146 end views, counting each direction and detail level separately. We checked each view at 128 and 288 pixels.

In 111 layouts, one obstacle hid at least half of a housing front at both resolutions in at least one detail level. This includes 69 on the Cygnus, 36 on the Cuirass and 6 on the Jade Hawk. In 4 layouts a front was entirely hidden. Of the 3,317 recovered or revised layouts, 150 had a drawn warning or crossing and zero met the halfway threshold. The mask measures a band at the front of a housing. It cannot identify the bore or establish firing clearance.

### Looking straight at each flagged weapon

For stock designs, optional housings and single replacements we checked 59,731 distinct placements or neighboring pairs. We looked back along each weapon and measured its front against one obstacle at a time. Each of the 142,918 views represents one direction and one detail level. We checked each at two resolutions.

On earlier models, 1,124 of 59,317 placements or pairs had a front at least half hidden at both resolutions in at least one detail level. In 379 a front was entirely hidden. Of 1,124 affected directions, 1,081 reached the halfway mark on both board and studio models. In 11 additional directions the reading reached it at just one resolution.

We counted each direction once, giving priority to default layouts, then optional housings, then replacements. This put 43 in the default group, 108 in the optional group and 973 in the replacement group. A single arrangement can appear on many designs.

On the new models, none of the 414 flagged arrangements met the halfway threshold. Of 1,200 views, 159 showed partial obstruction. The largest fraction at the higher resolution was 5,549 of 22,546 front pixels on the Atlas III machine gun. Several obstacles together could hide more.

### Where the replacement housing meets the model

We inspected 76,016 views of 38,008 distinct placements on the new bodies. We measured a gap between a replacement housing and its own section in 249 views. These cover 197 placements on 67 bodies. The largest gap was 0.15801 model units on the Pack Hunter II right arm. The Valiant center torso flamer has a gap of 0.04060 on the board model. Whether a gap is noticeable depends on the viewing angle and scale.

On the Vulture Mk III, 4 readings left the section boundary uncertain where a center torso pulse housing meets the waist and a left torso Ultra AC/20 meets the rear flank. Both housings also touch their own section.

### What the previews show

The Ryoken III-XP B carries the Ultra AC/20 high on the left arm. The Patriot PKM-2E has three MML 7 launchers. The borrowed housings show six tubes apiece. The Violator VT-U1 and VT-U3 show closed gauntlets. Their claw and mining drill are part of the loadout but have no separate weapon modules on these bodies.

The Uni ATAE-70 ArtilleryMech lists its Thumper in the center torso without a facing or an assigned set of slots. The editor defaults to forward. The Workshop records the facing as unknown. The fitter used the same point and housing on both paths for the original weapon and agreed on all 18 replacements. This check does not assign the missing slots.

### Equipment outside the weapon count

The Workshop supplied 53,138 equipment entries across 4,263 designs. Its classifier selected 22,123 for weapon models and marked 21,477 as internal. For another 9,538 entries on 2,138 designs the classifier returned a family with no separate weapon model. This counts equipment occurrences, including repeated items. One entry lacked a location. All modeled weapons had locations.

### What happens on Duplicate

We made a fresh Customizer copy of every stock design. Duplicate gives equipment new identities and clears the link to the catalog original. Save As can retain the original stock reference. A detached copy uses the representative armor for its frame, which changed the selected body on 172 designs. Before any edits, 55 copies omitted 180 modeled weapons from the preview. Their loadouts still contain those weapons.

On 16 of those copies the preview omitted every eligible weapon. The Customizer now names assigned weapons the model cannot show. Expand the warning for their locations. Equipment awaiting a location and unavailable files have separate messages. The [browser tests](../../e2e/miniature-inspection.spec.ts) exercise a Blade BLD-XR copy missing its two left-arm weapons and a Dasher II 3 copy missing its only modeled gun. They also reopen the original and check the saved equipment on both designs.

In the Workshop and Customizer, the ring marks the selected weapon’s connection point, including on the far side of the model. Internals lists actual items by location. The Customizer’s image detail setting changes the studio picture’s resolution. These controls do not change the construction or the weapon positions.

Enlarge Model keeps the selection and shares the rotation angle with the normal view. In a short landscape window, the controls sit beside the enlarged picture. The Workshop offers Retry for a missing stock record and Retry Weapons for a failed weapon download in both sizes. The [stock tests](../../src/components/gameplay/miniatureWorkshop/__tests__/stockControls.test.tsx) check the record warning. The [browser tests](../../e2e/miniature-controls.spec.ts) check keyboard focus and rotation through a failed weapon retry, a successful retry and closing the dialog. They use Chromium with simulated touch and mouse input. They measure the picture area, the positions of controls and the targets that receive input. They do not establish readability on every device or the physical clearance of a weapon.

We repeated all 589,340 single replacement trials on those copies. We changed inputs to the fitter, preserving occurrence order and existing slots. Removing and adding equipment in the editor can also change identity, order and allocation. Of the 9,339 incomplete previews, 9,275 used a different equipment ID and 64 used the same ID. The replacement was absent in 3,772 trials and a companion was absent in 8,846. Those counts overlap in 3,279 trials. Across the incomplete trials we counted 52,500 omitted weapon occurrences. Some omissions were present before an edit.

We also repeated the 145,528 targeted two-edit layouts on the copies. The original armor left a weapon off in 494 layouts and the copy did so in 89,048. Both previews were incomplete in 494 layouts. Only the copy was incomplete in 88,554 and only the original was incomplete in 0. The two-edit sample concentrates on a few crowded sections.

In a separate experiment on the 172 copies that changed body, we gave the fitter the original body’s weapon positions. Each copy stayed independent and kept its new equipment identities. The fitter placed all 856 weapons on those unedited copies and all 22,632 single replacement trials were complete. This experiment did not render the artwork or cover the two-edit cases. It suggests keeping a separate visual choice for a copy. The game does not currently offer that option. Choosing a bare model explicitly turns off automatic weapon fitting.

## How to interpret the result

The full stock catalog and the single replacement matrix above define the coverage claim. A successful fit confirms that the fitter assigned a model to every eligible weapon. A launcher can borrow the nearest available shape, so the visible tube count may differ from its equipment rating. A fit gives no ruling on construction legality or perfect clearance. The checks exclude edits to three or more weapons at once, flight transformations and performance on a physical graphics card. They cover selected poses and a limited set of two-weapon changes.

## Release evidence

The [model commit](https://github.com/SwiggitySwerve/MekStation-miniatures/commit/8cafd6bad4d63ade099ce7401d2ec9a6e484285c) records the manifests and index. The public release check verified all 764 assets, compared all 4,901 extracted files, and checked that upgrading from Pack 10 kept 4,019 files and installed 882 more. An ordinary repeat fetch read the public index and downloaded no bundles. A repeat with that cached index made no network requests. The index is 1,136,428 bytes with SHA-256 231356ef66f3e2a98364f39b3512046d73ddbc4ae2b932bfc4b5c0ed0ffcbeab.

See the [model guide](../../scripts/miniatures/README.md) for fetching and the [fitting rules](../miniature-weapon-mounts.md#fitted-weapons-on-unarmed-bodies) for selection, saved shapes and missing assets.
