## Why

The arm mount pilot showed that a gallery body can carry the weapons of a specific stock design and still read well in battle. It covers nine designs on three bodies, accepts a missing facing as forward, shows TAG nowhere, and stops at an opt-in choice per design. About 600 shared designs on roughly 90 biped bodies could use the same method. At that scale four pilot shortcuts become defects. A rear-armed design passes as forward-firing. One stale catalog entry stops every page that imports the catalog. A complete file per design costs about 3 MB. Players would need hundreds of manual choices to see the result.

## What Changes

- Gate every prepared weapon mount on the viewer's disclosed weapon rows for that exact stock design, using signature version 2. An explicit facing is used as given. A missing facing resolves from the stock record. A mixed or unknown facing loads no mount. Geometry never supplies a fact.
- Allow a mount to depict non-weapon gear such as TAG only when the viewer was already shown that fitting. Combat data stays unchanged.
- Draw what Automatic would draw when a mount is rejected. Keep the procedural body where the print gate itself fails.
- Add one device switch, "show fitted weapon mounts when available", off by default. An explicit choice for a design still wins. Preferences stay out of sessions, saves and replays.
- In the Workshop, browsing mounts selects and previews. A separate control applies a mount to battle.
- Deliver a mount as a complete board and studio pair, or as one prepared body shared by its designs plus a small additions file per design, joined after decoding. A body may use the split format only after an equality proof against the complete build.
- Drop and log an invalid catalog entry instead of failing the page. The offline verifier and a test fail on any dropped entry.
- Limit mounts to biped BattleMech bodies.
- Author bodies, seats, modules, assemblies and approvals offline under connection contract version 1, reproducible from in-repo recipes and pinned source prints, with rights and credits kept.
- Record one of three states for every stock design that has a gallery body: matched by the artist's appearance, mounted, or fixed with a stated reason.
- Rest a prone miniature on its body, stably, with nothing below the ground.
- Take the model files out of git. Git keeps the gallery and mount manifests, which name every file with its SHA-256 and size. `npm run miniatures:fetch` downloads the files from a pinned release of a separate repository and checks each one against the pin, the release index and the manifests. Without the files the app still runs. In-app download is a later change.

**State on 19 December 2026.** 42 mounts are installed: every approved Panther (19) and Wasp (21) design and the two Catapult pilot designs. The [tasks](tasks.md) mark what the first pull request does and does not include.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `tactical-map-interface` adds the battle gate for prepared weapon mounts: roster signature, depicted fittings, fallback, disclosure and unit families.
- `unit-sprite-system` adds mount selection, Workshop browsing, catalog integrity, delivery and its equality proof, offline authoring, per-design coverage states, the grounded prone posture and model files delivered outside git.

These deltas add requirements only. The pilot's own requirements are still deltas in `render-battle-miniatures`, so `design.md` sets the archive order and lists the pilot scenarios this change supersedes.

## Impact

Battle miniature loading, the miniature catalog and preferences, the Workshop, the offline mount tooling, the pack verifier, Playwright flow mapping, the installed `public/miniature-mounts/` pack, the fetch command and its pin in `config/miniature-packs.json`, and one CI job that fetches the pack. Combat data, rules, event history, saves, replays, scenario packs and the multiplayer protocol are unchanged. The 610 gallery appearances under `public/miniatures/` keep their bytes and manifest; only where the files are stored changes. Sizes, load times and frame rates are recorded as advisory trends only.
