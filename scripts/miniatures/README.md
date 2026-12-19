# Building and using MekStation miniatures

@spec openspec/changes/render-battle-miniatures/specs/unit-sprite-system/spec.md
@spec openspec/changes/render-battle-miniatures/specs/tactical-map-interface/spec.md
@spec openspec/changes/roll-out-prepared-weapon-mounts/specs/unit-sprite-system/spec.md

## Model files live outside git

Git keeps only the two manifests: [public/miniatures/manifest.json](../../public/miniatures/manifest.json) and [public/miniature-mounts/manifest.json](../../public/miniature-mounts/manifest.json). They record the size and SHA-256 of every model file. The model files themselves (GLB meshes and WebP previews) are published as a release of a separate repository. [config/miniature-packs.json](../../config/miniature-packs.json) is the pin. It names that repository, the release tag, the download address, and the size and SHA-256 of the pack's `index.json`. An empty index hash means the pack is not published yet.

Download the files with:

```sh
npm run miniatures:fetch
```

The command reads the pack index, checks it against the pin and the manifests, and downloads bundles. A bundle is several model files joined end to end and compressed with Brotli; the index records each bundle's compressed size and SHA-256 and its decoded size. Every bundle is checked before it is decoded, decoding stops at the recorded size, and every file is checked before anything is written. The thumbnails bundle is downloaded first. Decoding lives in one function, `decodeBundle` in [fetch/encoding.ts](fetch/encoding.ts). A file is written under a temporary name and then renamed. A file already on disk with the right size and hash is kept. A second run downloads nothing, and an interrupted run picks up where it stopped. Each run first removes temporary files a stopped run left behind. At the end it lists any files in the two folders that neither manifest names. `npm run miniatures:build` refuses to replace a folder that holds such files, so delete them with `--prune`. A failed download is tried three times, with a longer wait each time. The command ends with one summary line. It exits with code 0 only when every requested file is present and correct.

| Flag                     | Effect                                                                                                                                                |
| ------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| `--bodies <id,id>`       | Only these gallery bodies, by `referenceId`, and any weapon mounts built on them.                                                                     |
| `--thumbnails`           | Only the preview images. Combines with `--bodies`.                                                                                                    |
| `--from <folder or URL>` | Read the pack from a local folder or a mirror instead of the pinned release. The pinned index hash is still checked when it is set.                   |
| `--dest <folder>`        | Where `miniatures/` and `miniature-mounts/` are written. The default is `public`. The manifests are always read from `public`.                        |
| `--dry-run`              | Say which bundles would be downloaded and how many bytes, and write nothing.                                                                          |
| `--force`                | Download and write again even when the files are already correct.                                                                                     |
| `--prune`                | Delete files in `miniatures/` and `miniature-mounts/` that neither manifest names. Without it they are only listed. `manifest.json` is never deleted. |
| `--timeout <seconds>`    | Time limit for each download try. The default is 180. A try that runs out of time is retried like any other failure.                                  |

Pass flags after `--`, as in `npm run miniatures:fetch -- --bodies atlas-as7-d`. In PowerShell call `node --import tsx scripts/miniatures/fetch.ts --bodies atlas-as7-d` directly, because PowerShell drops the `--`.

A missing model never breaks the game. The board draws the built-in model in its place. Tests that need model bytes are skipped until the files are fetched.

## Use the pack

Keep the contents of [public/miniatures](../../public/miniatures) together. The client imports the manifest when it builds and requests the selected files from the same origin. Fetch the model files first (see above). The client does not need the STL files or a connection to the original marketplace.

- In Quick Game choose **Browse 3D models**. In the skirmish picker turn on **3D models only**. Add the actual stock design and choose its **Battle miniature**. Selecting a different print changes the appearance of copies of that design on this device.
- In the [Miniature Workshop](../../src/pages/gameplay/miniatures.tsx) choose **3D models**. Search for a chassis or model code. **Compare current map** loads the board mesh alongside the studio mesh. The maker, terms and both downloads appear under the model.
- **Automatic** prefers a maker model code match, then the reviewed default for that chassis and tonnage. **Fitted equipment** uses the construction renderer. An appearance has fixed hardware and supplies no weapons, firing arcs, battle value or damage data.
- A game must disclose the unit and weapon roster before a print can appear. Missing or incompatible facts, custom equipment, hidden units and last-known contacts cannot authorize a print. An explicitly empty list matches only a stock profile with no combat weapons. See the [viewer boundary](../../src/components/gameplay/battleMiniatures/requests.ts).

### Try the prepared weapon mounts

In **Miniature Workshop → Weapon mounts**, choose a card to preview that appearance on the named stock design. The cards are paged; the search box finds one by chassis or model code. **Use in Battle** applies it on this device, and **Show Fitted Weapon Mounts** turns mounts on for every design that has one. **Compare original** shows the source sculpt and the trial at the same angle. **Compare current map** shows the board and studio versions. The choice also appears under **Battle miniature** in Quick Game and the skirmish picker. Choose **Automatic** to restore the normal gallery selection for that design.

The [pilot](../../docs/audits/2026-12-17-arm-mount-pilot.md) covered three Panther, four Wasp and two Catapult configurations. The [installed manifest](../../public/miniature-mounts/manifest.json) lists every mount in the pack today. Each is a complete, preassembled model with the weapon or launcher face it replaces removed. There is no runtime attachment step. Keep the [trial pack](../../public/miniature-mounts) separate from the [artist gallery](../../public/miniatures). The client requests trial geometry only for a selected appearance. The board also requires the exact stock design and its full disclosed weapon list, including mount identity, location and facing. A partial or changed list uses the existing fitted or bare model.

### What changes between variants

The Catapult C1 and K2 use different prints. The C5 shares the C1 print, so its Arrow IV launcher appears in **Fitted equipment**. A maker code identifies the artist's stated configuration. It does not prove that every barrel, launcher or internal item is accurate.

Choose **Fitted equipment** to see weapons by family, size, location and facing. The Workshop also uses recorded critical slots to place jump jets. **Internals** reveals items such as PPC capacitors, laser insulators and ammunition. A small missile tile can represent several tubes. The Customizer uses the live editor equipment, so a jet preserved only in the stock source cells can be absent there.

The local board starts with the weapons disclosed to this viewer. It can draw supported melee tools, shields, sensors and jump jets when the session's critical slots agree with every disclosed weapon ID and location. Missing or ambiguous records can leave equipment out. Adjacent cells of the same tool may appear as a single item. The [fitted renderer](../../src/components/gameplay/battleMiniatures/recordedFittings.ts) never adds hardware to a fixed print. The unit record remains the authority for combat.

Artist labels can include an alternate build or a personal designation. For example, **HTM-27T · Daniel 2** remains a separate manual choice. The stock list contains the standard HTM-27T and a different named configuration. The maker's EXR-3R and Gallowglas 4A labels also have no exact stock record. Only an explicit `designId` makes a print an automatic code match.

## Verify or rebuild

Run from the repository root using its existing dependencies. The verification command reads the fetched pack, canonical units and recipes. Run `npm run miniatures:fetch` first. It requires no raw prints.

```sh
npm run miniatures:verify
npm run miniatures:build -- --check "/path/to/local/prints" "/path/to/individual.stl"
npm run miniatures:build -- --out "/path/to/staged/miniatures" "/path/to/local/prints" "/path/to/individual.stl"
```

The last two commands need all pinned inputs. Pass files or directories. The converter recursively finds local STL files by SHA-256 and verifies them again at conversion. Filenames may differ from the recorded originals. It never downloads sources, extracts archives or executes artist code. The default destination is `public/miniatures`. Use `--check` to regenerate in memory and compare every byte without writing. A normal build prepares and reads back the complete result in a temporary sibling before replacing the destination. An unrelated or obsolete file prevents a replacement. Use a fresh output directory when retiring models and review the old files separately.

The encoder converts each colour channel through a fixed table ([`srgbLinear.ts`](srgbLinear.ts)), not through `x ** 2.4`. Node 22 and Node 24 round that power differently for 33 of the 256 channel values, and the result is written into the GLB as text, so the formula gave each Node version its own file hashes. With the table the mount builder's `--check` passes under both. Keep the table.

`miniatures:verify` reads every GLB through the game decoder and Three.js, checks the previews and digests, resolves the stock definitions, adapts their weapons and exercises both map views at six facings, two twists, prone and wrecked. It checks geometry and visibility of paint. Inspect distinctive shapes and variant labels visually as well. Run the two Playwright specs in [the browser checklist](../../e2e/TESTING_CHECKLIST.md) using the project runner.

### Check the arm mount pilot

The regular `miniatures:verify` command covers both installed packs. The [mount builder](mounts/build.ts) owns the weapon-mount pack: it rebuilds every installed appearance from its recipe and compares every byte (see [Build weapon mounts from recipes](#build-weapon-mounts-from-recipes)). The game and the installed-pack verifier work without the prints.

To reconstruct the joints from the original meshes, see the [pilot measurements and source requirements](../../docs/audits/2026-12-17-arm-mount-pilot.md#reproducing-the-joints). The [connection plan](../../openspec/planning/miniature-weapon-mounts.md) describes the authoring format.

## Add a reviewed source

1. Verify author, original credit, terms and provenance. Exclude extracted game meshes, unauthorized copies, unverified reuploads and models whose terms prohibit adaptation. Keep raw files outside public assets. Record a source listing and the exact terms for each adaptation. Preserve any attribution, noncommercial and share-alike obligations. A creator's license does not determine rights to an underlying design.
2. Add a row to [sources.json](sources.json) for one stock body and maker listing. Use a workshop reference ID that matches the intended chassis, tonnage and layout. Each model needs a unique lowercase slug, display name, original filename and lowercase SHA-256. Use `designId` only for a verified maker code. Exactly one row supplies a body default. A different tonnage requires its own binding. For a second body in the same listing, use `additionalBodies` with its own reference, models and default. It inherits the credit and can override the shared frame treatment.
3. Set `attachment` only for a paired print. Record its original name, SHA-256 and three-coordinate offset in source units. The converter translates the attachment before rotating a `yUp` assembly. Both parts share one credit. Binary STL and single-solid ASCII STL are supported.
4. Measure the base, body direction and yaw from the actual mesh. For a disconnected print base set `plinthTop`. For a fused base set `baseTop` to the cut plane. Both are in upright source units. Coordinates after orientation use positive Y forward and Z up. Heights, horizontal pivot and paint masks use hundredths of body height. The optional `arms` pair specifies the lateral reach and lowest height for connected arms below the waist. Only set the lowest height to zero when a weapon rests on the ground. Use `armForward` to distinguish forward-projecting arms from swept legs. For wrists fused to the hips, `fusedArms` lowers the outer cut at the measured lateral reach. Individual poses can override the waist, pivot, cockpit or arm measurements in `alignment`. Check that turning the torso never takes a leg with it. For a quadruped with no movable turret or shoulder bearing, set `rigid` to true so its frame follows the base in a single node.
5. Define the cockpit and optional material regions using [the recipe schema](recipes.ts). Test a bright and a dark background, both teams, the front, rear, map angle, twists, prone and wrecked poses at both detail levels. Check that feet touch ground, the body sits inside its hex and leg gaps do not capture clicks.
6. Build the pack, run both verification commands, then rebuild or restart the app so the bundled manifest and public files agree. Commit [the manifest](../../public/miniatures/manifest.json) with the source recipes. The model files stay out of git: build a new pack release with `tools/build-pack.mjs` in the [SwiggitySwerve/MekStation-miniatures](https://github.com/SwiggitySwerve/MekStation-miniatures) repository, publish it, and update the pin in [config/miniature-packs.json](../../config/miniature-packs.json), so `npm run miniatures:fetch` delivers files that match the committed manifest.

### Poses and multipart kits

For each pose, measure the heading of the upper body as well as the feet. A pose-specific `alignment.yaw` in degrees overrides the shared yaw before the pivot and paint regions are applied. This keeps a turned pose facing the indicated hex side. A pose may also override `waist`, `pivot`, `cockpit`, `arms` and `reachingArms`.

For a hand or claw below the waist that reaches in front of the knees, set `reachingArms` to a pair giving the forward plane and lowest allowed height. A connected part must reach beyond that plane and stay at or above the height. The lateral `arms` test still works independently. Check the silhouette with the upper body twisted to both sides.

When the artist supplies separate parts, position them at their sockets and keep the original files, part hashes, transforms and assembly order. Put the lower body first in the assembled STL and set `baseTriangles` to its number of decoded, nondegenerate triangles before simplification. Both the lower and upper groups must contain triangles. The converter simplifies them separately, preserving the joint even when a weapon hangs below the bearing. This treatment requires a baseless, articulated assembly. Omit `baseTop`, `plinthTop`, `rigid` and the arm masks. The pivot remains the horizontal centre of the joint.

Use separate appearances for different physical weapon kits. The Panther gun numbers identify the artist's supplied parts. They have no assigned stock code. The Blackjack Omni kits are additional manual choices on the 50-ton frame. They leave the existing automatic selections in place.

## File conventions

Each appearance has a `.board.glb`, a `.studio.glb` and a transparent 224 px WebP preview. Each binary glTF 2.0 file is self-contained with a grounded base, a separate upper group on articulated designs, indexed triangles, unit normals, named materials, source credit and identity. Standard glTF coordinates are Y up and negative Z forward. Import restores the game convention. The views rotate about the vertical axis at the origin. The camera and battle tonnage transform apply after import.

Only the content-hashed, same-origin pack is a runtime data source. The converter and its parsing dependencies stay outside the browser. Tabletop shades the projected triangles in the SVG token. Orbit uses the same board vertices, grouped into the existing paint, metal and glow batches. A missing or invalid file leaves the battle playable. The workshop has a retry control and the board retries unavailable models on reconnect.

## Build weapon mounts from recipes

The [mount builder](mounts/build.ts) reproduces the [arm-mount pack](../../public/miniature-mounts) from data. Each prepared body is one JSON recipe in [mounts/bodies](mounts/bodies), named after its gallery model and validated by the [connection contract](mounts/contract.ts) (`connectionVersion` 1, described in the [connection plan](../../openspec/planning/miniature-weapon-mounts.md)). A recipe pins the source print, removes shells by ordinal and triangle count, places seats measured on the print, lists carriers such as cradles, joints, yokes and launcher faces as primitives, and maps each stock design's mount IDs to a weapon module style. The weapon modules live in [mounts/weapons](mounts/weapons). Mating profiles are listed in [profiles.json](mounts/profiles.json). An approval pins the stock roster signature, the resolved placements and the reviewed board, studio and preview digests.

```sh
npm run miniatures:mounts:build -- --check "/path/to/local/prints"
npm run miniatures:mounts:build -- --check --body wasp-wsp-1l "/path/to/local/prints"
npm run miniatures:mounts:build -- --draft --body wasp-wsp-1l --out "/path/to/staging" "/path/to/local/prints"
npm run miniatures:mounts:build -- "/path/to/local/prints"
```

A seat may also scope preparation to the designs that use it. With `empty: { "treatment": "original" }` an unoccupied seat places nothing and keeps the printed surface, so adding a seat never changes an existing assembly. A seat's own `remove` takes those shells off only for assemblies that occupy it, or that list it in `cleared` when the seat is `clearable` (the surface behind is finished and nothing is placed). Assemblies with the same active seat edits share one prepared body. `body.baked` declares stock weapons the print already shows, by stock location, weapon name and shells (or the shell they are fused into). A kept weapon at a location that also has an occupied or cleared seat is accepted only against such a declaration whose shells survive that assembly. An assembly's optional `depicted` list names non-weapon items the model shows, such as `ISTAG` in the `Head`. The builder and verifier reject any item that the stock design's own recorded fittings do not contain, using the battle gate's functions. Roster signatures come from `mountSignature` with the design's stock mounts, as in the game, so a rear-armed design signs with its rear weapons. A design whose stock facing cannot be resolved has no signature and cannot be built.

Pass the directories that hold the original prints. The builder finds them by SHA-256, as `miniatures:build` does. `--check` rebuilds every approved assembly in memory at both detail levels, with previews and the manifest, and compares every byte with the installed pack. With `--body` it compares only that body's files. `--draft` stages a new or changed body in a separate directory, skips the approval pins and prints the computed approval records for review. Review the staged models before copying any digest into a recipe. Without a flag the builder replaces the installed pack, and only when every approval matches. Each build also checks that every seat still touches its source support and the simplified body at both levels.

A seat's `parent` is the pose group it moves with: `lower` for a leg location (`Left Leg`, `Right Leg`, `Center Leg`), `upper` for every other location. The contract rejects any other pairing, using the game's own rule that leg weapons never turn with the torso. The seat's occupant, children and fixtures are encoded in that group, so a leg pod stays with the leg when the torso twists and in the prone and wrecked poses. The simplified-body contact counts only that group. A leg seat that touches only the torso fails. For every lower seat the build also turns the upper body and every placed upper seat through each torso twist the battle pose code draws (`TWIST_STEPS` from `miniaturePose`: −2 to +3 steps of 60°), and fails the build when any of them meets the leg hardware, at rest included.
