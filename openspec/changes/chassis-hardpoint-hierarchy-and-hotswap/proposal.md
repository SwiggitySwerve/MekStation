## Why

The owner asked on 19 December 2026 for weapons to be hot-swapped at run time instead of shipped as baked model permutations, and for "a hardpoint table per chassis and hierarchical connection points all the way down". Each of the 42 installed prepared weapon mounts is a complete copy of one of three prepared bodies, followed by its weapon pieces. Together they total 120.5 MB. A read-only study proved that every baked mount is the prepared body plus its placed pieces, concatenated exactly: 84 of 84 files re-encode byte for byte, and 6 of 6 bare bodies match the digests pinned in the recipes. Shipping the bodies and a piece library per body costs about 18–27 MB instead (study: `_scratch/miniature-pack-build/hotswap-study/study.md`, sections 2.3 and 2.4).

No miniature knows its own anatomy today. A part carries only a pose group, `lower` or `upper`. So a battle cannot show a blown-off arm, leg, side torso or head, even after the game has disclosed that the location was destroyed.

## What Changes

- Add one canonical biped section hierarchy: pelvis, center torso, head, side torsos, shoulders, upper arms, forearms, hands, hips, thighs, shins and feet. It includes parent–child joint frame math and one cascade rule that turns omitted sections, or destroyed BattleTech locations, into the full set of omitted sections.
- Add a hardpoint table per chassis. Every hardpoint names its section, its BattleTech location, its facing, its pose group and an anchor: a reviewed seat frame on a prepared body, or a procedural anchor on a workshop recipe. Procedural recipes get a generated canonical table. The prepared bodies get a table generated from their recipes and a hand-authored seat-to-section map.
- Tag every part of the procedural (Fitted) miniature with its section. Tag every fitted equipment part with its section and hardpoint.
- When the game has disclosed a destroyed location to the viewer, draw the procedural miniature with that location's sections and hardpoints removed. A prepared print or mount cannot be cut by section, so a unit with a disclosed section loss falls back to the procedural body. An intact unit keeps its print or mount unchanged.
- Assemble prepared weapon mounts at run time. A mount becomes one shared prepared body plus a per-body piece library, both checked against the manifest. The assembler only copies arrays and adds integer offsets. It accepts the result only when its surface digest equals the approved `surfaceHashes` value. Manifest version 2 describes this. The builder emits it, the fetch command and the verifier read it, and a parity test proves all 84 assembled levels exact.
- Move `merge` and `surfaceDigest` into `src` as their one owner, and move the connection frame math out of the Node-only mount contract into `src`.

## Non-goals

- OmniMechs, quads, tripods, LAMs and other non-biped configurations. They resolve to no hierarchy and omit nothing. The owner deferred OmniMechs.
- Free per-seat combination of weapons without a per-design approval (study option d1).
- Articulated limb posing. The joint math is defined and tested, but no renderer poses limbs in this change.
- Severed-limb visuals for actuator critical hits. Actuators stay advisory, and only destroyed locations remove sections in battle.
- Cutting section geometry out of an artist print.
- Publishing pack-3, changing `config/miniature-packs.json`, or changing the committed mount manifest. Each of these needs the owner's word.
- Any change to combat data, rules, sessions, saves, replays, the multiplayer protocol, Phase 6 files (TopBar, BattleView3D, CompactBattle) or the gallery manifest.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `unit-sprite-system`: adds the chassis section hierarchy, chassis hardpoint tables, section-tagged miniature parts, prepared mount assembly from shared parts, delivery of those parts under manifest version 2, and verification of assembled mounts.
- `tactical-map-interface`: adds disclosed section loss on battle miniatures.

The `unit-sprite-system` delta also modifies Prepared Weapon Mount Delivery and Prepared Weapon Mount Split Equivalence. The coordinator ruled on 19 December 2026 that every approved mount assembles, pilots included, under exact digest equality. Those two requirements are still deltas in the active change `roll-out-prepared-weapon-mounts`, so that change must archive first. `design.md` gives the archive order.

## Impact

- New folder `src/components/gameplay/miniatureHierarchy/`.
- New `src/components/gameplay/miniatureAssets/surfaces.ts`, `pieceLibrary.ts` and `assembleMount.ts`.
- Changed: `decode.ts`, `load.ts`, `pack.ts`, `catalog.ts` and `ModelSource.tsx`.
- Changed: the battle miniature request, roster and loader in `src/components/gameplay/battleMiniatures/`, and the roster producers `mapEquipment.ts` and `soloBattle/SoloBattleBoard.tsx`.
- Changed: workshop sculpture tagging and `loadout/equippedModel.ts`.
- Changed: the mount builder, the fetch command and the pack verifier under `scripts/miniatures/`.

Integration points:

- The disclosure gate in `requests.ts`.
- The print gate and fallbacks in `loadBattleParts.ts`.
- `BattleMiniatureContext`, which both battle views read unchanged.
- The pinned pack release.

Byte, heap and load-time figures are advisory trends under AGENTS.md invariant 6.

Temporal availability, tech base, rules level, weight and critical slots: not applicable. This change is presentation only and adds or changes no equipment.
