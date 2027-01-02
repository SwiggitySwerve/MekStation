# Building and using MekStation miniatures

## Pack 11 coverage

All 4,263 Workshop stock designs have an Automatic model. The 754 chassis and weight profiles use 861 bodies, including alternate layouts. The game fits weapons where the design has eligible equipment. The [coverage audit](../../docs/audits/2027-01-02-miniature-coverage.md) describes the stock, swap and battle checks and their limits.

The [Pack 11 release](https://github.com/SwiggitySwerve/MekStation-miniatures/releases/tag/pack-11) contains the meshes and previews. The [model sources](https://github.com/SwiggitySwerve/MekStation-miniatures/tree/8cafd6bad4d63ade099ce7401d2ec9a6e484285c/bodies) and [placement tools](https://github.com/SwiggitySwerve/MekStation-miniatures/tree/main/weapons/points) live in the same repository. Keep this game's finished point tables, manifests and pin together. Rerun the converter, section cut and weapon display checks when adding a body.

## Model files live outside git

Git keeps only the three manifests: [public/miniatures/manifest.json](../../public/miniatures/manifest.json), [public/miniature-mounts/manifest.json](../../public/miniature-mounts/manifest.json) and [public/miniature-weapons/manifest.json](../../public/miniature-weapons/manifest.json). They record the size and SHA-256 of every model file. The model files themselves (GLB meshes and WebP previews) are published as a release of a separate repository. [config/miniature-packs.json](../../config/miniature-packs.json) is the pin. It names that repository, the release tag, the download address, and the size and SHA-256 of the pack's `index.json`. An empty index hash means the pack is not published yet.

Download the files with:

```sh
npm run miniatures:fetch
```

The command reads the pack index, checks it against the pin and the manifests, and downloads bundles. A bundle is several model files joined end to end and compressed with Brotli; the index records each bundle's compressed size and SHA-256 and its decoded size. Every bundle is checked before it is decoded, decoding stops at the recorded size, and every file is checked before anything is written. The thumbnails bundle is downloaded first. Decoding lives in one function, `decodeBundle` in [fetch/encoding.ts](fetch/encoding.ts). A file is written under a temporary name and then renamed. A file already on disk with the right size and hash is kept. A second run reads the index again and skips bundles whose files are already correct. An interrupted run picks up where it stopped. Each run first removes temporary files a stopped run left behind. At the end it lists any files in the three folders that no manifest names. `npm run miniatures:build` refuses to replace a folder that holds such files, so delete them with `--prune`. A failed download is tried three times, with a longer wait each time. The command ends with one summary line. It exits with code 0 only when every requested file is present and correct.

| Flag                     | Effect                                                                                                                                               |
| ------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| `--bodies <id,id>`       | Only these gallery bodies, by `referenceId`, any weapon mounts built on them, and the weapon shapes if one has points.                               |
| `--thumbnails`           | Only the preview images. Combines with `--bodies`.                                                                                                   |
| `--from <folder or URL>` | Read the pack from a local folder or a mirror instead of the pinned release. The pinned index hash is still checked when it is set.                  |
| `--dest <folder>`        | Where `miniatures/`, `miniature-mounts/` and `miniature-weapons/` are written. The default is `public`. The manifests are always read from `public`. |
| `--dry-run`              | Say which bundles would be downloaded and how many bytes, and write nothing.                                                                         |
| `--force`                | Download and write again even when the files are already correct.                                                                                    |
| `--prune`                | Delete files in those three folders that no manifest names. Without it they are only listed. `manifest.json` is never deleted.                       |
| `--timeout <seconds>`    | Time limit for the index and for a stall in a bundle transfer. The default is 180. Receiving bytes restarts the bundle timer.                        |

Pass flags after `--`, as in `npm run miniatures:fetch -- --bodies atlas-as7-d`. In PowerShell call `node --import tsx scripts/miniatures/fetch.ts --bodies atlas-as7-d` directly, because PowerShell drops the `--`.

When no authorized artist model can be loaded, the board uses a tactical token. Tests that need model bytes are skipped until the files are fetched. Set `MEKSTATION_REQUIRE_MODELS=1` to require those files for a local proof.

HTTP transfers keep partial bundles by SHA-256 in `.tmp/miniature-downloads`. A retry asks the original release address for the remaining bytes and checks the response range before appending. A full response must match the expected length before replacing a partial. A digest mismatch gets one clean retry. The transfer keeps its compressed file until each verified member has been written, synced and renamed.

## Desktop downloads

A packaged app carries the manifests and checked index. Once its first page is interactive, a worker checks the files in the app's own `miniature-pack` folder. It downloads previews first and then at most two bundles at once, after checking free space. The dashboard reports progress. Use Settings → Appearance to pause, resume, check or remove the models. Pause and Remove turn off automatic downloads across updates. The menu beside 3D Miniatures opens the credits and licence. The original notices sit beside the models.

Missing models use built-in pieces. When files arrive, only pieces and previews still waiting for them try again. The worker connects directly to GitHub. It does not automatically use a system proxy. On macOS the files live in Application Support and can be included in backups.

**Check Files** hashes all files and repairs only the affected bundles, as does `npm run miniatures:fetch`. Add `-- --dry-run` for a read-only check. Normal desktop starts can reuse a verified digest if the file's size and modification time match. Deleting the cache only costs a new check.

## Use the pack

Keep the contents of [public/miniatures](../../public/miniatures) together. The client imports the manifest when it builds and requests the selected files from the same origin. Fetch the model files first (see above). The client does not need the STL files or a connection to the original marketplace.

- In Quick Game choose **Browse 3D models**. In the skirmish picker turn on **3D Models Only**. Add the actual stock design and choose its **Battle miniature**. Selecting a different print changes the appearance of copies of that design on this device.
- In the [Miniature Workshop](../../src/pages/gameplay/miniatures.tsx) choose **3D models**. Search for a chassis or model code. **Compare current map** loads the board mesh alongside the studio mesh. The maker, terms and both downloads appear under the model.
- **Automatic** uses the matching profile's unarmed default or the alternate armor assigned to the exact stock ID. Otherwise it prefers a maker model code match, then the reviewed default. You can still choose a specific print. An appearance supplies no weapons, firing arcs, battle value or damage data.
- A game must disclose the unit and its weapon roster before a stock print can appear. Hidden units and last-known contacts cannot authorize a print. An explicitly empty list matches only a stock profile with no combat weapons. See the [viewer boundary](../../src/components/gameplay/battleMiniatures/requests.ts).

### Try the prepared weapon mounts

In **Miniature Workshop → Weapon mounts**, choose a card to preview that appearance on the named stock design. The cards are paged; the search box finds one by chassis or model code. **Use in Battle** applies it on this device, and **Show Fitted Weapon Mounts** turns mounts on for every design that has one. **Compare original** shows the source sculpt and the trial at the same angle. **Compare current map** shows the board and studio versions. The choice also appears under **Battle miniature** in Quick Game and the skirmish picker. Choose **Automatic** to restore the normal gallery selection for that design.

The [pilot](../../docs/audits/2026-12-17-arm-mount-pilot.md) covered three Panther, four Wasp and two Catapult configurations. The [installed manifest](../../public/miniature-mounts/manifest.json) lists the reviewed appearances. Pack 2 supplies complete stock models. The board requires the exact stock design and its disclosed weapon signature, including mount identity, location and facing. Live custom assembly needs a prepared bare body in the installed pack and a matching hardpoint table. A gallery body brings its own table: see [Put finished gallery bodies in a pack](#put-finished-gallery-bodies-in-a-pack).

### Check a chassis for hot-swap

Use an installed gallery and an empty output folder outside `public`. The [preparation command](prepareGallery.ts) reads local GLBs, manifests, recipes and canonical unit records. It never fetches prints, writes a model pack, changes the pin or approves a chassis.

```sh
npm run miniatures:prepare-gallery -- --out ../gallery-review --variants jenner-jr7-d,jenner-jr7-f,locust-lct-1v --workers 3 --views
npm run miniatures:prepare-gallery -- --out ../gallery-review --variants jenner-jr7-d,jenner-jr7-f,locust-lct-1v --workers 3 --views --check
```

Use `--variants` for a fixed list of stock IDs. The command checks both full manifests, recipes and approvals first, then limits the loadouts and possible source prints to the selection. Include the design of each group's default print. If preparation falls back to an unlabelled print, include its Workshop reference ID or a design that has its own labelled print in the selection. A missing default, unknown ID, repeated option or duplicate stock ID stops the run. The command never silently adds another design.

For whole Workshop groups, use `--bodies` with comma-separated reference IDs instead of `--variants`. Omitting both selectors processes every unprepared group. The batch command skips entire groups with reviewed mounts, including their other variants. For the classic roster, keep the exact selection in the [dated checklist](../../docs/audits/2026-12-20-classic-miniatures.md).

Use one, two or three workers. The default is one. Each worker handles one chassis at a time. Results appear in gallery order even when a later chassis finishes first. Omit `--views` for a report without images. The second command repeats the measurements and compares the entire output byte for byte. It fails on missing, changed or extra files. A failed preparation returns a nonzero status. A measured fit with a warning stays visible in the report.

Open `review.html` locally, keeping its `candidates` and `sheets` folders alongside it. Choose **Alignment problems** to see uncertain measurements or **Turned weapons** to find measured rotations of at least one degree. Search by chassis, variant, weapon, seat or issue. **Chassis link** reopens a selection.

Use **Side by side** to keep the artist model visible. **A** flips between the artist and the selected stage. Use **Zoom** beside an individual weapon to compare the same spot on each image. **Whole unit** resets the crop and **Full sheet** shows both cameras at all five stages. The left and right arrow keys step through the filtered set. Switch between the front and three-quarter cameras and between studio and board detail. If armor hides a muzzle, inspect the mesh from another angle before judging the fit.

- The image shows one identified stock fit or the indicated reference choice, a mixed custom build and the same build after left torso loss. The first two columns show the original print and the result of removal.
- **Open JSON evidence** shows every tested variant, each detail level's attachment frames, section cuts, removal records and fit warnings. The stock table shows yaw, pitch and roll in degrees and size and depth in model units. Estimated directions and adjusted housings remain flagged.
- `report.json` separates placement, removal, registration, custom assembly and damage. A clear stock fit can still have an old barrel embedded in the print. **Ready for visual review** additionally requires complete measurements for each depicted weapon on both meshes. Inspect the result for leftover parts, clipping and damage seams before considering any approval.

Run `npm run miniatures:hardpoints -- --check` to compare the prepared tables with their recipe sources. The generator derives known multi-weapon and alternate bracket positions from reviewed assemblies. Unreviewed gallery measurements stay in the output folder.

After changing seat fitting or launcher geometry, run `node --import tsx scripts/miniatures/rackPlates.ts --check`. It refits the nine classic chassis with measured launcher plates and compares them with the committed records. This takes several minutes and needs the model files. CI only checks the committed records. Use `--write` to refresh them, then run oxfmt on the file.

### Put finished gallery bodies in a pack

```sh
npm run miniatures:pack-gallery -- --out ../gallery-pack --bodies orion-on1-k
```

The [pack command](packGallery.ts) measures each body again and writes two bare GLBs for it, one per detail level. Each file carries the connection points and section cuts of its level. From that one body the game draws the guns of every stock version and every custom build, so there is no recipe, approval or drawing per version. A version whose own print the artist made keeps that print, and so does an appearance the player chose.

A body is left out, and the command returns a nonzero status, when a stock gun has no good place, when a check of the custom builds, the removals or the registration failed, or when a version needs a fitting which only a gallery script draws. Such a gun or tool needs its own connection point first. The command then builds every stock loadout from the finished files as the game does and names each gun that is left off. Failed section cuts do not keep a body out.

Two reviewed lists let a good body through. Neither covers a failed custom or registration check.

- [reviewedPrints.json](gallery/reviewedPrints.json) is for a removal check which fails although the stripped body is good, as when the artist's print names no version or does not match a unit file gun for gun. An entry, by reference ID, holds the hash of the print's file, the exact notes of the measurement and one sentence why the body is good. The check passes only for that file and while the measurement gives exactly those notes. A new, missing or changed note leaves the body out and is named. Before you add or change an entry, look at the stripped body from all sides at both levels: no stub of a printed gun and no open hole where one was removed. Run the pack command without an entry: it names every note, also the warnings of the cuts, which the `review` list of a preparation report leaves out. The hash is the report's `sourceHash`.
- A hand weapon or other melee part (blade, mace, spikes) without a model does not keep a body out when [missingStockGuns.json](mounts/missingStockGuns.json) lists it as `withheld:` for that version. The command packs the body and prints a line such as `left off: Mace (MAD-3H, Left Arm)`. A gun listed as `missing:`, a weapon the list does not name and any other fault of the version still leave the body out.

The output holds only the new files and a `manifest.json` of version 2: the installed manifest with the new bodies added. To make a pack, put the files beside the installed ones. The command never writes under `public` and never changes the pin. Look at the bodies before you publish them.

### Check a separate stock print

The Catapult K2 and K3 have their own gun housings. The H2 carries several separate rocket racks and the K5 uses two large missile bays. Fitting those designs onto the reviewed C1 can pass a placement check while losing the original silhouette. The Scorpion SCP-10M print carries its LRM 10 as a roof rack owned by the left torso and its Heavy PPC as the right roof barrel. Use the [single-print command](reviewStock.ts) with one of `catapult-cplt-k2`, `catapult-cplt-k3`, `catapult-cplt-h2`, `catapult-cplt-k5` or `scorpion-scp-10m`. Give each run its own output folder.

```sh
npm run miniatures:review-stock -- --variant catapult-cplt-k2 --out ../k2-review
npm run miniatures:review-stock -- --variant catapult-cplt-k2 --out ../k2-review --check
```

The two sheets compare the artist print, empty sockets, restored stock weapons, an arm swap and the same swap after left torso loss. The K5 probe puts an LRM-20 in the left bay and a large laser in the right. The SCP-10M probe puts an LRM-15 on the roof rack and a large laser on the barrel seat. The JSON in `candidates/` records each socket's origin, forward and up directions, dimensions, section owner, detached pieces, stock placements and surviving placements after each cut. The command rejects a missing recipe, a default substituted for a different design or an already approved stock variant. The game still uses the installed pack and its existing approvals.

#### Read a fit

Each seat has an origin, forward and up vectors and a scale in the [model frame](../../src/components/gameplay/miniatureHierarchy/frames.ts). Positive X goes right, Y forward and Z up. The report measures yaw relative to the intended front or rear, pitch above horizontal and roll around the firing axis. A vertical barrel has no independent yaw or roll. The scale places the seat’s hardware and never sizes a gun. Width and height span the actual fitted mesh. Depth measures how far it projects from the contact plane along the seat. Keep a pilot or heel inside the backing when checking the visible reach.

A launcher's face can slope even when its bores point straight ahead. Compare each opening with the corresponding opening on the print, including the corners behind lips or tabs. The stock insert uses the measured positions where available. A different rack may rearrange its tubes within the same housing. Its tubes keep the size from the weapon size table, so a rack too large for the housing spreads past it. The [layout rules](../../src/components/gameplay/miniatureAssets/weapons/layout.ts) still govern prescribed rows and columns.

An artist tool needs its own support and damage chain. A hand-held sword leaves with the hand. A wrist blade stays on its forearm if the hand is lost. A pair of claws or lances has two independently checked owners. A borrowed bracket is recorded only on the variant that needs it, with the donor identities, fitted transform, support, blade and loss evidence. The displayed carrier's removal count stays unchanged. A missing style, ambiguous source or unsupported grip remains visible in the report.

### Weapon sizes and connection points

A weapon has one size per weight class of the mech: light (and ultralight), medium, heavy, assault, and one step larger above assault. The numbers are in [weaponSizes.json](../../src/components/gameplay/miniatureAssets/weaponSizes.json), and [weaponSize.ts](../../src/components/gameplay/miniatureAssets/weaponSize.ts) is the only reader. The rim and length of a round launcher housing are the exception: the source table has no housings, so they stand in `weaponSize.ts` at `drumBox`. The printed barrel, the room and the number of guns never change a size. Two things set a length: a gun alone on a seat with a printed barrel, or a recorded muzzle, keeps the artist's length, and the same weapon elsewhere on the mech takes it over where the artist measured none ([loadoutSizing.ts](../../src/components/gameplay/miniatureAssets/loadoutSizing.ts)). A flush lens passes its length on only where no other gun of that weapon has a barrel, and only to a gun which then stands out of the armor by a quarter of its thickness and keeps its back in it. Where the muzzle of a gun of an estimated or a twin's length would be covered, it takes the next length which shows it, at last the table's ([coveredLengths.ts](gallery/coveredLengths.ts)). A length from a lens is also passed over where it brings the gun any other new fault, or where the gun would not rest on the armor even with a heel. The seat then names the lenses and weapons it was measured with (`lensLengths`), and a custom gun it does not name keeps its longer length. A length never moves a gun. A connection point holds one gun, except a reviewed pair that fits both at full size. The [requirements](../../openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md) state the rules in full.

The reviewed source table is not in the repository; `weaponSizes.json` is the committed result. With a source table at hand, the first command below remakes that file from it and `--check` compares the two without writing.

```sh
node --import tsx scripts/miniatures/weaponSizes.ts --from <table.json>
node --import tsx scripts/miniatures/weaponSizes.ts --from <table.json> --check
```

Extra points and corrected seat positions are measured per body into `mounts/points/<body>.json`, with the digests of the surfaces they were measured on. An extra point stands behind its gun, or, with a `side`, beside or under it, as on the forearms of the [Orion](mounts/points/orion-on1-k.json) or the shoulders of the [Clint](mounts/points/clint-clnt-2-3t.json). A `launcherFace` gives small launchers on a printed bay a framed face of their table size, as on the left torso of the Orion. [points.ts](mounts/points.ts) merges them into the gallery tables and the prepared tables. A file for a changed body fails.

The weapon size check assembles every stock variant at both detail levels and needs no model files. It reads the committed tables, and with `--candidates` also the records of a gallery run. It names each gun left off, each point with two guns, each weapon it cannot draw, each moved seat and each gun or printed-bay tube drawn at another size. The known gaps are committed in [missingStockGuns.json](mounts/missingStockGuns.json); the check fails on a gap that is not listed and on a listed one that is gone. A gap is `missing` (no connection point), `shared` (a point that holds a reviewed pair), `withheld` (no module to draw the weapon), or, on a gallery mech, `collision` (two guns touch), `blocked` (something stands in front of the muzzle) or `twist` (the gun hits the mech when the waist turns). A wrong size cannot be listed. It does not replay hand fits or the artist's cut-out guns. The unit tests run it on the released bodies.

A gun wider than the armor under it can have a back corner in the air. Where armor is close behind, the gallery gives the seat a longer heel ([gunBacks.ts](gallery/gunBacks.ts)). The rest are in [hangingGuns.json](mounts/hangingGuns.json), the worst first, each with its distance to the armor in body units; `open` means that no armor is behind it. With `--candidates` the check fails on a hanging gun that is not listed and on one that hangs farther than recorded. It also fails on a listed gun that has lost the armor behind it. One that hangs less passes; `--write-missing` then lowers its line, but only after a run over every variant of a mech the manifest knows. A hanging gun keeps no variant from being clear and no body out of a pack.

```sh
npm run miniatures:weapon-sizes
npm run miniatures:weapon-sizes -- --candidates ../gallery-review/candidates
```

After a gap is closed, or a new one is accepted, add `--write-missing` to write the list anew for the bodies of the run, and read the difference before committing it. A mech with an entry other than `shared` is refused by name when a pack with bare bodies is built (`miniatures:mounts:build -- --parts`), the only pack from which the game assembles mechs itself. `--list <file>` uses another list, for example for a trial.

These sizes apply to what the custom assembler and the gallery preparation draw. The approved mount files and gallery prints in the installed pack are unchanged. The installed mount pack has no bare bodies, so the game assembles no mech from it and shows none of the new sizes on released units. Some stock guns of the released bodies still have no connection point. The list above and the requirements name them.

### What changes between variants

The Catapult C1 and K2 use different prints. The C5 shares the C1 print, so its Arrow IV launcher appears in **Fitted equipment**. A maker code identifies the artist's stated configuration. It does not prove that every barrel, launcher or internal item is accurate.

Choose **Fitted equipment** to see weapons by family, size, location and facing. The Workshop also uses recorded critical slots to place jump jets. **Internals** reveals items such as PPC capacitors, laser insulators and ammunition. A small missile tile can represent several tubes. The Customizer uses the live editor equipment, so a jet preserved only in the stock source cells can be absent there.

The local board starts with the weapons disclosed to this viewer. It can draw supported melee tools, shields, sensors and jump jets when the session's critical slots agree with every disclosed weapon ID and location. Missing or ambiguous records can leave equipment out. Adjacent cells of the same tool may appear as a single item. The [fitted renderer](../../src/components/gameplay/battleMiniatures/recordedFittings.ts) never adds hardware to a fixed print. The unit record remains the authority for combat.

Artist labels can include an alternate build or a personal designation. For example, **HTM-27T · Daniel 2** remains a separate manual choice. The stock list contains the standard HTM-27T and a different named configuration. The maker's EXR-3R and Gallowglas 4A labels also have no exact stock record. Only an explicit `designId` makes a print an automatic code match.

## Verify or rebuild

Run from the repository root using its existing dependencies. The verification command reads the fetched pack, canonical units and recipes. Run `npm run miniatures:fetch` first. It requires no raw prints.

```sh
npm run miniatures:verify
node --import tsx scripts/miniatures/undrawnWeapons.ts --check
npm run miniatures:build -- --check "/path/to/local/prints" "/path/to/individual.stl"
npm run miniatures:build -- --out "/path/to/staged/miniatures" "/path/to/local/prints" "/path/to/individual.stl"
```

The picker shows **No Guns Shown** when a stock design has no visible gun models. A design that carries only targeting equipment can still have a nonempty combat roster. The [picker list](undrawnWeapons.ts) records those exceptions separately so they never grant access to hidden equipment. After changing the gallery or stock weapons, run the second command without `--check` to update the list.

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

## Bodies modelled in code

A body that MekStation models itself lives in `scripts/miniatures/bodies/`: one folder per chassis for its shape, with the shared solids, shapes and checks beside it. Build one from the repository root:

```
node --import tsx scripts/miniatures/bodies/build.ts blackjack-bj-1 <dir>/Blackjack-BJ-1.stl <folder with the kit>
node --import tsx scripts/miniatures/bodies/build.ts spider <dir>/Spider-SDR-5V.stl
node --import tsx scripts/miniatures/bodies/build.ts valkyrie <dir>/Valkyrie-VLK-QA.stl <models repository>/bodies
node --import tsx scripts/miniatures/bodies/build.ts phoenixhawk <dir>/Phoenix-Hawk-PXH-1.stl <models repository>/bodies
node --import tsx scripts/miniatures/bodies/build.ts griffin <dir>/Griffin-GRF-1N.stl <models repository>/bodies
node --import tsx scripts/miniatures/bodies/build.ts vindicator <dir>/Vindicator-VND-1R.stl <models repository>/bodies
node --import tsx scripts/miniatures/bodies/build.ts enforcer <dir>/Enforcer-ENF-4R.stl <models repository>/bodies
node --import tsx scripts/miniatures/bodies/build.ts shadowhawk <dir>/Shadow-Hawk-SHD-2H.stl
node --import tsx scripts/miniatures/bodies/build.ts stinger <dir>/Stinger-STG-3R.stl <folder with the print>
node --import tsx scripts/miniatures/bodies/build.ts cyclops <dir>/Cyclops-CP-10-Z.stl <folder with the print>
node --import tsx scripts/miniatures/bodies/build.ts trebuchet <dir>/Trebuchet-TBT-5N.stl <folder with the print>
node --import tsx scripts/miniatures/bodies/build.ts vulcan <dir>/Vulcan-VL-2T.stl <folder with the print>
node --import tsx scripts/miniatures/bodies/build.ts wolverine <dir>/Wolverine-WVR-6R.stl <folder with the print>
node --import tsx scripts/miniatures/bodies/build.ts goliath <dir>/Goliath-GOL-1H.stl <folder with the print>
node --import tsx scripts/miniatures/bodies/build.ts javelin <dir>/Javelin-JVN-10N.stl <folder with the print>
node --import tsx scripts/miniatures/bodies/build.ts firestarter <dir>/Firestarter-FS9-H.stl <folder with the print>
node --import tsx scripts/miniatures/bodies/build.ts charger <dir>/Charger-CGR-1A1.stl <folder with the print>
```

The Commando, Hunchback, Rifleman, Shadow Hawk and Spider build from code alone. [plates.ts](bodies/plates.ts) cuts convex hulls into bevelled plates over a recessed core and aligns parts between joints. It refuses planes that leave a solid open and a bevel that uses up its plate. [sculpt.ts](bodies/sculpt.ts) builds tapered shells, vents, face plates, domes and fists from those primitives. A part or fist whose `up` runs along its own direction takes a fixed one instead.

[The body registry](bodies/sculptedBodies.ts) lists the miniatures sculpted outside MekStation, including the Hatchetman. The shape, the built STL and the tool that builds it are in the [models repository](https://github.com/SwiggitySwerve/MekStation-miniatures), in `bodies/<mech>/`. MekStation keeps an exact copy of the `parts.json` beside each STL. It pins the STL by SHA-256 and names its parts in order, and [sculpted.ts](bodies/sculpted.ts) splits the file by it. The part names carry the paint: `-glass` is glass, `-frame-` a dark joint, throat or vent, `-rim` and `-bearing` bare metal, and everything else armor. To add such a body:

1. Copy its `parts.json` to `bodies/<mech>/`.
2. Write `bodies/<mech>/index.ts`, which names the parts of the centre that stay with the legs.
3. Add it to `FILE_SCULPTURES` in [sculptedBodies.ts](bodies/sculptedBodies.ts). The body builder reads this list, and `SCULPTED` combines it with the Hunchback built from code.
4. Write `gallery/<mech>Cuts.ts` with `shellCuts` from [shellCuts.ts](gallery/shellCuts.ts), so that a lost section leaves in whole parts, and list it in [finalizeLimbCuts.ts](gallery/finalizeLimbCuts.ts).

Use `useSourceOrigin: true` for a body built around its own waist axis. Check the converted board and studio bodies for loose fittings, including after each section loss. If simplification breaks a contact, pass the names of the affected parts as the third argument to `sculptedBody`. The converter keeps those complete parts and spends the remaining triangle budget on the rest of the body. Check the result at both sizes because the new allocation can affect other small parts.

For a dense body with a separate closed solid per part, pass `'parts'` as the fourth argument to `sculptedBody`. Each solid needs independent corners. The board converter reduces edges within each solid, preserving the original corners used for paint. It rejects collapses that pinch a hole, reverse a face or pierce another wall. It stops with an error if it cannot reach the board budget. For a recessed socket, keep the seat, rim and surrounding cutout together.

Use the `display` option of `describeBodyLosses` to check the decoded GLB at the stock tonnage. Cast rays from outside and check the first face, including its direction. Check inside each recess as well as along the firing path. Repeat the check after losing any neighboring section that covers the surface.

Tests of the real body read the STL from the folder in `MEKSTATION_MINIATURE_BODIES`, for example `<models repository>/bodies`. A missing or changed file there fails them. Without the variable they are skipped, or fail with `MEKSTATION_REQUIRE_MODELS=1`. Start the tests of a new body with `describeSoundBody` from [bodyFiles.test-support.ts](__tests__/bodyFiles.test-support.ts), which checks what holds for every body, and pin the number of its parts. `describeBodyLosses` from [bodyLosses.test-support.ts](__tests__/bodyLosses.test-support.ts) checks the section cuts: it needs the parts that leave with each section. A part's name starts with its section: `ct`, `lt`, `rt`, `hd`, `la`, `ra`, `ll` or `rl`.

Download these prints yourself and pass their folder to the builder. They are never committed:

- Stinger: `B-StinJaRest.stl` from UnrestedGuy’s [Stinger Battlemech](https://www.thingiverse.com/thing:7310347), [CC BY-NC-SA 4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/).
- Cyclops: `Battletech_Cyclops.stl` from JamesJuniper’s [Battletech Cyclops](https://www.thingiverse.com/thing:7352896), [CC BY-NC-SA 4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/).
- Trebuchet: `Trenchie_5N_torso.stl` and `Trenchie_LEGS_jj_stand.stl` from Cato_Zilks’ [Battletech Trebuchet](https://www.thingiverse.com/thing:5093903), [CC BY-NC 4.0](https://creativecommons.org/licenses/by-nc/4.0/).
- Vulcan: `VL_-_v1.STL` from Printed_Snail’s [Vulcan - Battletech](https://www.thingiverse.com/thing:6109730), [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).
- Wolverine: `Wolverine_6R_Static_repaired.stl` from MiniHulkMechs’ [BattleTech Wolverine Collection](https://www.thingiverse.com/thing:6793888), [CC BY-NC-SA 4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/).
- Goliath: `Goliath_Working_File.stl` from Dridge’s [Goliath](https://www.thingiverse.com/thing:4557336), [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).
- Javelin: `Javelin_V2_Posed_.stl` from theFriskyWizard’s [Jorvalin - American Mecha](https://www.thingiverse.com/thing:5386911), [CC BY-NC 4.0](https://creativecommons.org/licenses/by-nc/4.0/).
- Firestarter: `fs9_firestarter_no_base.stl` from Ellie_Valkyrie’s [Fireboy - American Mecha](https://www.printables.com/model/779789-fireboy-american-mecha), [CC BY-NC-SA 4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/).
- Charger: `charger_iic.stl` from Ellie_Valkyrie’s [Dodger IIC - American Mecha](https://www.printables.com/model/779780-dodger-iic-american-mecha), [CC BY-NC-SA 4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/).

For the 45-ton Blackjack, use the repaired files from [MiniHulkMechs’ BattleTech Blackjack Collection](https://www.thingiverse.com/thing:7053742) ([CC BY-NC-SA 4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/)). The [kit list](bodies/blackjack/kits.ts) pins the torso, right arm and static legs for each version. Replace `bj-1` in the command with `bj-1db`, `bj-1dc`, `bj-1x`, `bj-2`, `bj-2r`, `bj-3`, `bj-4` or `bj-5` and give each print its own output file. The builder measures the sockets before mirroring the arm, adds armour and separates the weapons and joints.

The same source writes the same bytes. Before it writes anything, the build reads the parts back as the gallery will and refuses the body when:

- a part is not made of closed solids facing outward. This also holds for a downloaded print: close its gaps in the chassis's own build step, before the parts are returned. A gap of no visible width counts, and so does an inside-out piece that only touches a sound one, or pokes out of it. So does a hollow that lies free inside. Inside-out pieces too small to see can pass: films thinner than 0.01, and specks where a print's surface crosses itself, up to about 0.25 square units and 1% of each connected surface.
- a part loses a shell to rounding, or has a coordinate that is not a number.
- a triangle is in the body twice: a part was added twice, or a print has a doubled face.
- a part named `WEAPON-...` shares a corner with another part. The two would weld into one shell, and the fitter could no longer lift the weapon out. Give every sculpted weapon that prefix.
- a shell, or a group of shells, is detached from the rest.
- the body does not stand from z 0 to z 100. The converter scales every print to that height, so only a body that already has it keeps its measurements.
- the output path holds a print that any body here is built from.

The STL then enters the pipeline like any other print: a row in `sources.json` with its SHA-256.

To add a chassis, add `bodies/<chassis>/`, import the shared helpers, and add one entry to `BODIES` in `bodies/build.ts`. For a body made from a downloaded print that entry is `fromPrint(<the file's name and SHA-256>, <its build>)`; pass the folder holding the file after the output path. The build stops if the file is missing or has other bytes. `bodies/printCut.ts` stands a print up, picks its shells, measures where a tube of it ends, cuts shells at planes and closes gaps. Type no number read off the artist's shells: measure it when the build runs. No artist geometry goes into git.

## Bodies shown without guns

A recipe model with `bare` set is a finished body that the game shows with no guns on it. The installed manifest marks it `unarmed`, and the model picker calls it "No guns shown". A source with `"licenseCovers": "changes"` is an adaptation whose licence covers only MekStation's changes; its `note` states the source's own terms, and the game shows both.

For an original Sculta chassis, `stockArmor` pins the SHA-256 of `armor.json` beside the body STL. That plan pins `parts.json`, the scale, the reduction budgets for the frame and two closed armor plates, and the section cuts. The manifest stores the plan hash as `armorHash`. A profile with a shared stock armor default may also have alternate stock armor for different arm or cockpit layouts. Give each alternate a nonempty `automaticFor` list of exact stock IDs from that profile. Each ID may appear only once across all rows. Leave the field off the default, which must keep at least one stock ID after all alternate assignments. Players can still select an older print or approved mount. Only the board file carries the damage table, with no joints or weapon hardpoints.

A source whose `author` is `MekStation` is MekStation's own work, not an adaptation. It needs a `note`, and its files end their credit with that note instead of the sentence about adaptations.

- **Lost sections.** The game cuts these bodies with [unarmedBodyCuts.json](../../src/components/gameplay/miniatureHierarchy/data/unarmedBodyCuts.json). After a change to one of the bodies or to its cut rules, run `npm run miniatures:body-cuts` and format that file with `npx oxfmt`. With `--check` the command compares the file with the installed board models.
- **Add or change one without rebuilding the rest.** `npm run miniatures:build -- --models <id>,<id> --out <empty folder> <folder with the STL>`. The other entries are copied from the installed manifest. All of them are checked before the first conversion. The new files move into the folder only after all of them have converted, so a failed conversion or check leaves the folder as it was. After a disk error while the finished files are moved in, run the same command again: until then new models can stand beside the old manifest, and the 3D viewer refuses models that disagree with it. Copy the result over `public/miniatures`.
  - **Compared with the recipe:** the model's name, source and stock design, whether it is `bare`, the stock armor plan hash, the SHA-256 of its source file and of a second part, and the credit written into its files (title, author, original author, listing, licence, what the licence covers, the source file names and, for MekStation's own work, the note). The files of an adaptation must end with the sentence about adaptations which the installed manifest records.
  - **Not compared,** because the manifest does not record them: `treatment`, `yUp` and the offset of a second part. After changing one of these, name the model in `--models`. Any other source `note` is read from the recipe again, and so is the list of versions with no weapons.
- **Leave one out.** Delete its row in [sources.json](sources.json), run `npm run miniatures:build -- --models ''` and `npm run miniatures:body-cuts`, delete its three files and build the pack again. A chassis shares one bundle with its other gallery appearances. Update the tests that count or list the bodies.
- **The Centurion.** A version without a print of its own shows `centurion-original`. Six CN11-O versions show their own print, and the CN11-O print stays a choice on the others. The row marked `default` in [sources.json](sources.json) decides.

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
