# Arm-mounted weapons in Quick Game

17 December 2026 · Local proof of concept · Worktree based on `ca682cc86f08c260a7d46d0b4aebdcdd452ae370`

The revision identifies the starting point. The pilot code, assets, plan and measurements were uncommitted at handoff. Checking out that revision alone will not recover them. The [offline recovery copy](#reproducing-the-joints) preserves the geometry inputs and tools separately.

**Later state, 19 December 2026.** This audit records the nine-mount pilot as it stood on 17 December. The mount work was resumed on 18 December. The pack now holds 42 mounts: Panther 19, Wasp 21 and Catapult 2. The three Panther forearm guns described below were rebuilt flush against the forearm and reinstalled. The model files no longer live in git. See [the 19 December audit](2026-12-19-miniatures-ship.md). Files below described as local review evidence were kept outside the repository and are not part of it.

@spec openspec/changes/render-battle-miniatures/specs/unit-sprite-system/spec.md  
@spec openspec/changes/render-battle-miniatures/specs/tactical-map-interface/spec.md

**Keep the nine prepared appearances optional. Leave the 610 gallery appearances and their defaults in place.** The Panther's external cradle and the Wasp's replacement arm read well up close. At normal battle zoom a change from a missile pod to a barrel is easier to see than a change between two similar lasers. The Catapult's launcher pattern is easiest to compare head-on. Use the unit record for exact weapons.

On this date the [wider mount system](../../openspec/planning/ACTIVE-CHANGES-ROADMAP.md#configurable-weapon-mounts-for-battle-miniatures) was shelved. It resumed on 18 December. The [connection plan](../../openspec/planning/miniature-weapon-mounts.md) explains how to reuse the method on other bodies. The [earlier inventory](2026-12-17-miniature-weapon-quality.md) explains why a construction location alone cannot define a joint.

## Try it

1. In **Gameplay → Miniature Workshop → Arm mounts**, choose a card. Opening the filter alone leaves preferences unchanged. A card applies the appearance to that stock design on this device.
2. Choose **Compare original** and drag to rotate both studio models together. **Compare current map** compares the board mesh with the studio mesh. Choosing a card again exits equipment inspection.
3. In **Quick Game → Browse 3D models**, add the exact stock designs. The same choice is available in **Battle miniature**. Start an interactive skirmish, inspect Tabletop, then switch to Orbit.
4. Choose **Automatic** for each design to restore its usual gallery model. A running local battle can follow the change from another tab without modifying its session.

A local interactive comparison, `arm-mounts.html`, showed all three battles and nine Workshop pairs. That standalone file was local review evidence and is not in the repository. The following captures are kept with this audit.

| Automatic gallery models                                                                                                 | Trial arms on the same Catapult, Wasp and Panther                                                                  |
| ------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------ |
| [![Original gallery models](2026-12-17-arm-mount-pilot/set1-original.png)](2026-12-17-arm-mount-pilot/set1-original.png) | [![Prepared arm assemblies](2026-12-17-arm-mount-pilot/set1-close.png)](2026-12-17-arm-mount-pilot/set1-close.png) |

[Normal Tabletop zoom](2026-12-17-arm-mount-pilot/set1-across.png) · [Orbit from the side](2026-12-17-arm-mount-pilot/set1-orbit-angle.png). The Catapult stands in water in this scenario. These are unscaled crops of the actual game.

## What changed

| Prepared body                                                          | Stock designs and visible weapons                                                         | Judgment                                                                                                                                      |
| ---------------------------------------------------------------------- | ----------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| [Panther](2026-12-17-arm-mount-pilot/trial-panther-new-kit-studio.png) | PNT-9R PPC, PNT-8Z large laser, PNT-10K ER PPC                                            | The cradle sits on the outside of the right forearm. The wrist and fist stay free. The two PPCs are hard to distinguish at map size.          |
| [Wasp](2026-12-17-arm-mount-pilot/trial-wasp-3s-studio.png)            | WSP-1 medium laser, WSP-3A medium pulse laser, WSP-3S twin ER medium lasers, WSP-1L SRM 4 | One elbow accepts four prepared forearms. Two barrels share a bracket on the 3S. The pod-to-gun change is more legible than the pulse detail. |
| [Catapult](2026-12-17-arm-mount-pilot/trial-c1-butterbee-front.png)    | CPLT-C1 LRM 15 per arm, Jenny Butterbee two SRM 6 racks per arm                           | Both hinges and lids remain. The C1 resembles its original. The Butterbee changes each face from fifteen openings to twelve.                  |

Each [pilot appearance](../../public/miniature-mounts/manifest.json) is a complete board and studio model. The offline preparation removed the original weapon or launcher face before fitting the replacement. There is no second gun hidden underneath, hand-held weapon, freeform editor or runtime socket solver. This pilot adds only external arm weapons. It leaves the existing Fitted inspection tools, custom units, gameplay data, damage and replay rules alone.

The [gallery index](../../src/components/gameplay/miniatureAssets/gallery.ts) still owns the original models. The [appearance selector](../../src/components/gameplay/miniatureAssets/catalog.ts) adds one option per reviewed stock ID. Before loading an assembly, the [battle loader](../../src/components/gameplay/battleMiniatures/loadBattleParts.ts) checks the viewer's [disclosed roster](../../src/components/gameplay/battleMiniatures/mountTrialRoster.ts) against the stock signature. Weapon IDs, names, locations, facing and multiplicity must match, regardless of row order. For these forward-facing designs an omitted arc is acceptable. A conflicting or partial disclosure cannot reuse an earlier cached trial.

The existing combat adapter skips TAG on WSP-3S. The signature matches the two adapted lasers. The proof makes no claim about TAG or the rest of the fixed sculpt matching every piece of equipment.

**Prone pose limitation.** I checked both torso twists, prone and wrecked renders for all nine assemblies at both detail levels. The weapons stayed attached. The [shared posture code](../../src/components/gameplay/tabletop/mechMeshGround.ts) tips the whole model forward and rests its lowest vertex on the ground. The Panther can appear to balance on its muzzle. On the board, the bottom of its lower body sits 5.1–8.9 model units above the ground in the trials and 15.5 in the original. I left this shared behavior unchanged. Local board and studio pose sheets, not in the repository, showed it. A later change rests every fallen model on its body; see [the 19 December audit](2026-12-19-miniatures-ship.md).

## In-game evidence

Three locally seeded Quick Games used Chromium with SwiftShader. I switched from each trial set to Automatic and back in the same battle. I checked the visible asset IDs, camera-matched captures and serialized game session. Both views returned byte-identical trial screenshots in all three games, a different image appeared under Automatic and the session stayed identical. A local evidence file, not in the repository, recorded the image digests and measured requests.

| Designs in the scene           | Orbit triangles with Automatic | With trials | Draw calls |
| ------------------------------ | -----------------------------: | ----------: | ---------: |
| PNT-9R, WSP-3S, CPLT-C1        |                         89,950 |      99,111 |  8 in both |
| PNT-8Z, WSP-1, Jenny Butterbee |                         83,274 |      90,851 |  8 in both |
| PNT-10K, WSP-3A, WSP-1L        |                         74,228 |      79,978 |  8 in both |

These are whole-scene counts. The nine board requests finished in 20–35 ms each on the local development server, excluding decode and paint. Four matched camera drags at 1280 × 800 on the first scene yielded 23.9 and 25.1 frames/s with the trials and 24.7 and 24.2 with Automatic. This short software-renderer sample cannot establish a performance difference on target hardware. The two Wasps in the third game shared one original file and loaded distinct trial files.

## Verification

- [Browser coverage](../../e2e/miniature-assets.spec.ts) and the Workshop and Customizer suites passed all 12 tests with one Chromium worker. The initial server hit its default Node heap limit after compiling the Customizer. The full rerun used an isolated 8 GiB development heap and a 120-second test timeout. I separately checked all nine pairs in the Workshop, including front, map, opposing colors and prone, plus a 390 px comparison.
- The 21 targeted suites passed 243 tests. The [roster tests](../../src/components/gameplay/battleMiniatures/__tests__/mountTrials.test.ts) rejected a deliberately ignored facing both before loading and after caching. The [Workshop tests](../../src/components/gameplay/miniatureAssets/__tests__/workshop.test.tsx) check inspection recovery, stale responses, retry and restoration.
- The [pack verifier](../../scripts/miniatures/verify.ts) read all 1,238 GLBs with the game decoder and Three.js. It checked 6,190 board poses per renderer across 610 originals and nine trials. The 173 gallery bodies still cover 1,112 stock designs, including 514 maker-code matches. The pilot's importer, `importMountTrials.ts`, since replaced by the recipe builder in `scripts/miniatures/mounts/`, reproduced all nine entries in check mode and rejected both an altered study index and an altered GLB. The 18 installed trial GLBs also matched the saved study archive byte for byte.
- Application and script typechecks, architecture checks, strict asset verification and strict OpenSpec validation passed. No production build, release or general socket conversion was performed.

## Reproducing the joints

The [connection records](2026-12-17-arm-mount-pilot/connection-records.json) preserve the four measured frames, source shell selections, six stripped body hashes and physical bindings for all nine assemblies. I rebuilt both levels from the local source meshes and the study's offline recipes in memory. All 18 complete GLBs matched the installed bytes, all six stripped GLBs matched the study hashes and the seat measurements agreed across levels. The records are dated evidence. No game code reads them.

### Run the archived check

1. Keep the local recovery ZIP, `MekStation-arm-mount-handoff.zip`, with the source permissions and notices. It is not in the repository. Its SHA-256 is `54f35aba770092a72c405f3b341fbaac61bcd9939043ae45e814012a0f2c2930`.
2. Extract into an empty, git-ignored directory inside the repository. Run `node --import tsx check.cjs` **from the extracted `arm-mount-handoff` directory**, beside its own `tsconfig.json`. It uses the archived code and the repository's installed packages. The archive README records their versions. To check the Panther's original eleven-part assembly, run `python -B sources/assemble.py` from the same directory.
3. Expect three bodies, four seats, six stripped GLBs, nine combinations, 18 complete GLBs and 22 support checks. I verified those results from a fresh extraction. Moving a Wasp child by 0.125 local units or reusing a laser ID in memory each failed the check. The comparison uses the archived manifest and study hashes. Use the [pack check](../../scripts/miniatures/README.md#check-the-arm-mount-pilot) from the repository root to test today's installation.

The ZIP contains the relevant STLs, original assembly transforms, credits, roster snapshot, authoring scripts and the converter and renderer files used in the rebuild. `SHA256SUMS` covers every other entry. It excludes installed packages, finished GLBs and game UI. It recovers the geometry experiment independently of the original working folders. Preserve the full worktree separately for the in-game pilot.

### Reading the measurements

| Field                                   | How to use it                                                                                                                                                                                                                                                              |
| --------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `baseId`, `referenceId`, `sourceSha256` | Resolve the exact gallery appearance, body reference and original input bytes, including an assembled input where applicable. The stock designs appear separately under `bindings`.                                                                                        |
| `removeShell`, `supportShell`           | Zero-based connected components in first-triangle order after the study's STL reader. Check source hash, importer, enumeration, shell count and triangle counts before trusting an ordinal. The Panther's last shell was also verified against the kit's final `Gun1.STL`. |
| `sourcePoint`, `sourceScale`            | Point before the study's conversion from the source axes and pivot, plus a multiplier on the native attachment. The Panther uses the fixed source center `[8.06, 9.25]` in `rig`. Use that function's original alignment and unit conversion.                              |
| `origin`, `forward`, `up`, `scale`      | Resolved model-space frame in the neutral `upper` group, before glTF export. Use these directly with the [connection math](../../openspec/planning/miniature-weapon-mounts.md#draft-connection-contract). Do not apply the source conversion again.                        |
| `preparedModels`                        | Hashes of the stripped board and studio GLB files. These differ from the source hash and the complete assembly hashes.                                                                                                                                                     |
| `mountIds`, `children`, `plate`         | Only the replaced weapon IDs. Child offsets and factors are local to the yoke. Observed values are in model space. A plate groups rack IDs while preserving their count. The complete stock signature also covers unchanged weapons.                                       |

The origin sets the weapon axis. The Panther cradle reaches inward from it to the forearm. The cradle, pivot and yoke dimensions live in the archived `socket.cjs`, selected by the study type. The measurements alone cannot reconstruct the supports.

The study's `inspect.cjs` enumerates shells. In `socket.cjs`, `strip` removes the old part, `rig` fixes the transform and pivot, `plan` selects the stock-specific assembly and `place` fits its parts. `assemble.cjs` builds each level, `render.cjs` merges and encodes it, and `support.cjs` checks triangle contact. The contact test checks the designated original shell and the simplified upper group. It cannot prove clearance through every pose.

The original weapon study ZIP, `MekStation-weapon-study.zip` (not in the repository), SHA-256 `88e8d1d48942cc77f707a64e0936121f99023c1708381ea1524011441a61f75a`, includes the `proof` directory for the importer. Its scripts originally lived under `quality-review` and ran **from the repository root** with `node --import tsx`. The study ZIP alone lacks the source meshes, assembly transforms, input index, roster snapshot, earlier gallery manifest and equipment reader. The recovery copy above restores those dependencies for the three pilot bodies.

### Independent review

Fable 5.2 checked the input hashes, seat frames, stock bindings and loader behavior. The review found no blocker to shelving. It identified the missing authoring inputs, the distinction between the plug and the supporting surface, and two limits on extending the method. Both asymmetric arms are right-sided, and the twin lasers and split racks do not establish a physical firing or damage identity for each barrel. The [plan](../../openspec/planning/miniature-weapon-mounts.md) now records those limits, the procedural fallback on a rejected trial, and the difference between physical fit and approval. I ran the isolated rebuild and negative checks separately.

## Sources and reproduction

Follow the [pack guide](../../scripts/miniatures/README.md#check-the-arm-mount-pilot) to run the installed verifier or use the extracted study. The original gallery manifest SHA-256 remains `1f20902fb6e4f4f5929b701b1f1ff3c48610c1cf5a19ef2dc5c1a22a5b166911`. On 17 December the separate trial manifest SHA-256 was `55b1cd6fbb55bae7667e569abe76cdbf4a7daef69492ef6b83495292ddbf3a7b`. The 42-mount manifest of 19 December has a different hash.

MekStation adapted [Alley Cat Mecha](https://www.thingiverse.com/thing:4585481) and [Wasp light mech, Liao version](https://www.thingiverse.com/thing:4445541) by Siberian_troll and [Catapult Battlemech](https://www.thingiverse.com/thing:6055646) by UnrestedGuy. The changes include pose groups, simplification, paint and replacement arm weapons. The adaptations retain [CC BY-NC-SA 4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/). The Panther follows the stricter listing terms. The Catapult file came from the artist's [Patreon release](https://www.patreon.com/UnrestedGuy/posts/catapult-83871599). Its identity across sites was not independently verified. The source notes remain in the Workshop and model files. This local pilot confers no commercial clearance.
