## Context

The arm mount pilot installed nine complete board and studio pairs on three gallery bodies (Panther, Wasp and Catapult C1), offered only by explicit choice per design. Its rules live as deltas in the active change `render-battle-miniatures`. The [connection plan](../../planning/miniature-weapon-mounts.md) records how the pilot was built and drafts connection contract version 1. The [pilot audit](../../../docs/audits/2026-12-17-arm-mount-pilot.md) and the [weapon inventory](../../../docs/audits/2026-12-17-miniature-weapon-quality.md) give the measured results.

A backlog analysis on 18 December 2026 found 1,112 stock designs on 173 gallery bodies. Of the 598 designs that share a body, 17 already match an artist reference, 7 have a pilot appearance and 574 need prepared seats on 92 bodies. An integration review of the running game (coordinator evidence, not tracked) found four defects that only matter at that scale:

1. Mech weapon rows carry no facing. The pilot's signature treats a missing facing as forward, so a forward-firing sculpt would pass for the Atlas AS7-D's rear center torso lasers.
2. `miniatureAssets/catalog.ts` throws while the module loads. One stale entry would stop Quick Game, the solo board, the Workshop and the unit picker.
3. A complete pair costs about 3 MB per design. At 600 designs that is an estimated 1.5–1.8 GB, against about 0.55 GB for prepared bodies plus small additions files. These are unverified estimates.
4. Selection requires one manual choice per design.

The pilot's weapon gate, disclosure checks and failure paths otherwise hold. A mount can load only where Automatic could already load a print, and it adds only stock-record facts for a disclosed design.

**State on 19 December 2026.** Decisions 1 to 5, 7, 8, 9 and 11 are built, with the gaps the tasks list. Decision 6 is not: every installed mount is a complete pair. The pack holds 42 mounts on the three pilot bodies: Panther 19, Wasp 21 and Catapult 2. Leg seats were added, so the Wasp's leg weapons are mounted. On 19 December the owner decided that the model files leave git (decision 12). The [tasks](tasks.md) record what is done and what is left.

## Goals / Non-Goals

- Goal: every stock design with a gallery body ends matched, mounted or fixed for a recorded reason.
- Goal: the battle gate, catalog, selection and delivery scale to hundreds of mounts without revealing anything new to a viewer.
- Non-goal: designs with no gallery body (3,151 in the backlog). They need source models from the owner.
- Non-goal: a live socket editor, runtime seat solving or player-built mounts.
- Non-goal: any change to combat data, rules, the combat adapter, saves, replays, scenario packs or the multiplayer protocol.
- Non-goal: non-biped bodies.

## Decisions

### 1. Signature version 2 resolves facing from the stock record

One pure function computes the signature for the importer, the offline verifier and both boards. Each row keeps its unique mount ID, name and mapped location. An explicit facing is used as given. A missing facing comes from the stock record's mounts for the same location and weapon key, matched the same way the battle loader already matches stock mounts: Rear if every match is rear-mounted, Front if none is. A mixed group, a match with no rear marker, or no match makes the signature unresolvable, and no mount loads. The hash keeps the pilot's row format, so for an all-forward roster version 2 equals version 1, and the nine installed roster hashes stay valid. The first battle-gate test must assert that.

The stock record is already fetched for missing facings in `loadBattleParts.ts`, so no new data is read. Geometry never supplies a fact.

- Rejected: keep the forward default. It approves a wrong sculpt for rear-armed designs and lets two designs that differ only in facing share a signature.
- Rejected: take facing from the sculpt. Geometry is not evidence of a loadout.
- Rejected: add facing to Mech combat rows. That changes the combat adapter and is outside this change.

### 2. Depicted non-weapon gear must already be disclosed

The combat adapter drops TAG because it has no weapon catalog entry. The viewer's request already carries TAG as a recorded fitting whenever the weapon rows bind to the critical slots. Each approval therefore lists the items its sculpt depicts, and the board requires each one among the request's fittings. Undepicted fittings are allowed. CASE, heat sinks, ammunition, jump jets and internal systems are never depicted items, as the plan already excludes them.

- Rejected: add TAG to the weapon catalog. That is a rules change.
- Rejected: ignore depicted gear. A sculpt could then show equipment the viewer was never shown.

### 3. A rejected mount draws what Automatic draws

The pilot falls back to the procedural Fitted body when a selected trial is rejected, while Automatic on the same request draws the original print. The print gate has already accepted these rows, so the original print reveals nothing new. Drawing it swaps one artist sculpt for another and keeps the battle visually consistent. Where the print gate itself fails, the procedural body stays, as it does for Automatic. A mount file that fails to download or verify keeps the existing failure path from `render-battle-miniatures`.

- Rejected: keep the procedural fallback. It changes the look of a unit whenever a roster changes, for no disclosure benefit.

### 4. A device switch, off by default, with explicit choices winning

The switch "Show fitted weapon mounts when available" fills Automatic with the approved mount before the same request gates run. Requests and their keys are otherwise unchanged, so toggling reloads only visuals. The switch has its own storage key because the per-design preference parser drops any key that is not a design. Preferences never enter a session, save or replay.

- Rejected: per-design opt-in only. Hundreds of mounts would go unseen.
- Rejected: switch on by default. It contradicts the plan and the Workshop rules, and a single bad mount would reach every player without review.

### 5. Workshop browsing previews; a separate control applies

In the pilot, choosing a card applies it. At hundreds of cards, browsing would silently rewrite battle appearances. Cards now select and preview, and a separate control applies the mount to that design.

### 6. Complete or split delivery, split only after proof

A mount is either a complete pair or one prepared body shared by its designs plus a small per-design additions file at each level. The pieces are verified separately and joined after decoding by concatenating parts in body coordinates. Nothing is solved at run time. The decoder must read an upper-only additions file, which it cannot do today. Joined parts take the mount's asset identity so that Orbit and tests report the mount rather than the body. The pilot nine stay complete.

A body converts only after the equality proof passes for each of its designs at both levels. The tolerances in the delta spec come from the integration review: float32 spacing near the ±100 coordinate limit is about 7.6e-6, so 1e-4 leaves margin for per-part normalization; the pixel and silhouette thresholds are review proposals. The proof runs first on the nine pilot designs (18 comparisons), rebuilding the stripped bodies from the recovery archive, and must reject three deliberately broken inputs. If any pilot comparison fails, no other body is converted until the cause is found.

- Rejected: complete pairs only. Simplest, but an estimated 1 GB more to install, with no gain in fidelity.
- Rejected: runtime seat solving. It needs sockets, caching and revocation work that the plan defers to a separate change.

### 7. Drop invalid catalog entries

The catalog validates each entry, drops an invalid one with a warning, and exposes what it dropped. A duplicate design drops every entry for that design, which fails closed and is deterministic. The verifier and a Jest test assert that nothing was dropped, so CI fails while players keep the gallery.

- Rejected: throw while the module loads. One stale generated entry would take four pages down.

### 8. Biped bodies only

A non-Mech never reaches a mount today through four separate checks. Quadrupeds and LAMs pass a configuration, but a session unit without a unit type passes the family check. Each prepared body therefore records its configuration, and a mount is used only for a biped request. This keeps tripods, QuadVees and LAMs off version 1 even if the importer lists one by mistake. OmniMech and IndustrialMech designs on a biped body are treated as biped Mechs, since the battle request already accepts them.

### 9. Offline, data-driven authoring under contract version 1

Bodies, seats, modules, assemblies and approvals follow the [draft connection contract](../../planning/miniature-weapon-mounts.md#draft-connection-contract), referenced rather than copied here. Recipes live in the repository. Source prints stay local and are pinned by hash. The builder reproduces the installed pack byte for byte in check mode. The pilot importer was the oracle until the builder matched it, and has since been removed. Any change to a source, preparation, parent, fit, roster, module or rights record needs a new review. Rights and credits travel with each adapted model.

### 10. Three recorded states per design

A generated table gives every stock design with a gallery body exactly one state: matched, mounted or fixed with a reason. The offline check fails on gaps, duplicates, a mounted design without an installed mount, or a fixed design without a reason. This is the finish line for the rollout.

### 11. Grounded prone posture

The shared posture code tipped a model forward and rested its lowest vertex on the ground, so the Panther trial could balance on its muzzle. `tabletop/proneRest.ts` now lays each model on a stable face of its outer shape, used by `tabletop/mechMeshGround.ts`. The requirement is placed in this change rather than in `add-playable-tabletop-battlefield` or `render-battle-miniatures`, which own the related Tabletop Miniature Models text, so that no other lane's change is edited. It applies to every miniature, since mounts must not be the only models that rest correctly.

### 12. Model files live outside git

The owner decided on 19 December 2026: "Yeah we need to package the models elsewhere and then get a manifest and pull all the resources down to keep the install light enough to go fast", then "Alright, time to make, move and figure out structure on an entirely separate repo".

- Git keeps `public/miniatures/manifest.json` and `public/miniature-mounts/manifest.json`. They are the authority: each names every model file with its SHA-256 and size. The GLB and WebP files beside them are git-ignored.
- The files are delivered as a release of the public repository `SwiggitySwerve/MekStation-miniatures`: first `pack-1`, now `pack-2`, whose bundles are Brotli-compressed (803,690,448 bytes to download instead of 1,727,713,082). A release holds one bundle per gallery body, one per mount base body and one for all thumbnails, plus an `index.json` that lists each bundle and each file in it with size and hash.
- `config/miniature-packs.json` pins the repository, the tag, the download address and the hash and size of `index.json`. It is the one place those facts live.
- `npm run miniatures:fetch` reads the index, checks it against the pin, downloads the bundles it needs, checks every file against the index and the manifests, and writes only files that pass. It can fetch named bodies only, and `--from` reads a folder or a mirror instead of the pinned release.
- Without the files the app still runs. The Workshop lists every design from the manifests, draws a placeholder for a thumbnail that cannot load, and says that some model files are missing once the server confirms a thumbnail does not exist (a 404). A development build names the fetch command; any other build says the files are not included in it. A battle draws the built-in pieces, as it already does when a model fails to load.
- Tests that read model bytes are skipped unless `MEKSTATION_REQUIRE_MODELS=1`, which turns a missing file into an error. PR Checks fetches the pack and runs them, except the gallery builder tests, which are too slow for a pull request and run in Nightly Validation shards (`scripts/ci/miniature-model-tests.mjs` owns the split).
- Not in this change: downloading the files from inside an installed app. Until that exists, a build made without running the fetch first ships no model files.

- Rejected: keep the files in git. They add about 1.6 GiB to every clone.
- Rejected: serving the files through jsDelivr, as record sheets are. It refuses repositories over 50 MB.

## Relationship to `render-battle-miniatures` and archive order

The pilot's requirements exist only as deltas in the active change `render-battle-miniatures`. A MODIFIED delta here would name requirements that are not yet canonical, so this change adds requirements with distinct names instead. That implies this order:

1. Archive `render-battle-miniatures` first. Its tasks are all ticked. Its MODIFIED Tabletop Miniature Models also removes the canonical ban on imported meshes, which this change depends on.
2. Before archiving this change, resolve the pilot scenarios it supersedes, listed below. The default plan is to add a MODIFIED delta to this change for "Same-origin miniature files on authorized boards" and "Stock miniature selection and provenance" once they are canonical, rewriting those scenarios, and then validate again. The alternative is for the coordinator to amend `render-battle-miniatures` before it archives. **Done that way on 19 December 2026:** the pilot scenarios in the table below were amended in `render-battle-miniatures` to the behaviour the code now has, so no MODIFIED delta is needed here unless the coordinator rules otherwise (task 6.1).
3. Archive this change. Its ADDED requirements must not already exist in the canonical specs.

Pilot text that this change superseded (amended in `render-battle-miniatures` on 19 December 2026):

| Location in `render-battle-miniatures` | Pilot text | This change |
| --- | --- | --- |
| `tactical-map-interface` › Same-origin miniature files › Use a prepared weapon assembly | Applies when "the viewer selected an arm mount trial" | The device switch can also select a mount |
| same scenario | "the nine reviewed stock profiles allow omitted facing for forward mounts" | A missing facing resolves from the stock record; unmarked or mixed is refused |
| same scenario | A partial or conflicting roster "retains only the available fitted or base geometry" | A rejected mount draws what Automatic draws; the procedural body only where the print gate fails |
| `unit-sprite-system` › Stock miniature selection › Change appearance | "the automatic option prefers an exact maker model code and otherwise uses the assigned body default" | With the switch on, Automatic prefers an approved mount |
| `unit-sprite-system` › Stock miniature selection › Compare a prepared arm with the original | Lists "the reviewed Panther, Wasp and Catapult C1 combinations"; "choosing one applies" the appearance; "Automatic restores the gallery choice" | Lists every approved mount; cards preview only and a separate control applies; Automatic follows the switch |
| `design.md` decision 11 | Limits trials to the nine reviewed assemblies | Extends to every approved biped mount |

## Risks / Trade-offs

- **Unverified board parity.** The solo board may build weapon rows through a different builder that sets an explicit Rear facing, while Quick Game omits it. Both should resolve to the same signature, but this has not been traced. The battle-gate tests must cover both boards.
- **Unproven split format.** The saving rests on the assumption that the pilot's complete files were not simplified again after the body and hardware were merged. The proof settles this.
- **Sculpting volume.** Over half the backlog's designs sit on bodies whose baked weapons have not been identified, so seat lists for those bodies are upper bounds.
- **Visual noise at map scale.** The pilot found that similar lasers are hard to tell apart at normal zoom. The unit record stays authoritative.
- **Size and speed.** Bundle size, install size, load time and frame rate are recorded as advisory trends under AGENTS.md invariant 6 and never block a merge.

## Stop conditions

Stop and report to the coordinator, without working around it, when:

- the version 2 signature of any of the nine pilot appearances differs from its installed roster hash;
- any split equivalence comparison on the pilot nine fails, or a negative control passes;
- a privacy test shows a mount, print or fitting requested for a unit the viewer may not see in detail;
- a session, save, replay, digest or golden changes (AGENTS.md invariant 7);
- the gallery manifest under `public/miniatures/` changes;
- the work would need a change to combat data, the combat adapter or rules;
- the rights of a source print are unclear, in which case the design stays fixed with that reason.

## Open questions

- The equivalence tolerances for pixels (0.1 %) and silhouette area (0.5 %) are review proposals. The coordinator should confirm or replace them before the proof runs.
- Leg seats: settled for complete pairs. The builder has leg seats and the Wasp's leg weapons are installed. Whether split-delivery additions may carry lower-group parts is still open.
- IndustrialMech and OmniMech designs on biped bodies are treated as biped Mechs here. Confirm that matches the intent of "biped BattleMech bodies only".
