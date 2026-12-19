## Context

The existing tabletop token owns position, movement, input, plinth, targeting and wedge. The workshop owns the hand-built bodies, the wider recipe catalog and the placement of each equipment instance. Orbit is an optional lazy scene with its own hit targets.

## Goals / Non-Goals

- Preserve those owners and use a viewer-scoped projection keyed by combat instance. Keep all construction and equipment out of saved tokens and replays.
- Keep play available while art loads, when the catalog is unavailable and when optional rendering APIs fail.
- Leave tactical controls, the camera, replay reconstruction and multiplayer disclosure unchanged.

## Decisions

1. Resolve exact catalog references only within a viewer-authorized board. Treat a recorded custom construction as its own immutable input. A name, a pilot label, a partial match, a token id or an enemy contact never grants equipment access.
2. Build fitted exteriors with the same geometry used by the workshop. Add edge treatment after placement, preserving mount origins, part groups and orthogonal clearance tests. Scale uniformly for the board and measure that same shape across all six headings.
3. Project geometry through the shared ground transform. The SVG board may embed an in-memory CPU rendering with per-pixel depth and shadowing inside the clickable SVG. Keep a vector fallback and keep Three.js behind Orbit. Reuse immutable geometry and avoid re-rendering it during a pan or selection change.
4. Assign each print to one reviewed chassis and tonnage in the workshop roster. Select a same-body viewer preference, a direct maker code match or the body default in that order. Show the fitted construction when inspecting mounts or internals. Unsaved edits and recorded custom snapshots retain their own equipment.
5. Convert local, hash-pinned source files offline. Assemble paired components in source coordinates, remove print bases where needed and cut a closed bearing where the input permits it. Emit two indexed GLBs with shared ground conventions and material roles. The studio view uses the finer mesh. Both boards use the lighter mesh. Compute Tabletop bounds and its clickable outline from the actual rendered surface.
6. Keep the stock design and the visual choice separate. Quick Game adapts a browsed stock unit from its canonical record. The picker paginates all matching designs. A change to the appearance stays in this viewer's local preferences.
7. A detailed print includes fixed weapons. Only an authorized stock roster can display one. An explicitly empty roster qualifies only when the canonical combat adapter produced an empty list for that exact design. Hidden or last-known contacts, mismatched identity and missing or unmappable weapon locations never enable a print. Hosted views without a disclosed roster stay on their existing presentation.
8. Validate each same-origin download against the manifest before decoding it. Share in-flight work until the last consumer leaves. Remove revoked results synchronously. The workshop allows manual retry. A board that fell back during a network failure retries still-visible requests on reconnect.

9. Use the local session's recorded critical slots for additional fitted hardware. Require a nonempty authorized roster and complete agreement between its weapon IDs and their recorded locations. Validate section names and slot indices. Project only the cleaned name and position of supported equipment. Exclude ammo, linked effects, weapons and damage fields. Reconstruct quad leg locations from the resolved frame. A missing or ambiguous binding leaves the authorized weapon rows intact.
10. The combat adapter may display a weapon's rules equivalent. Prefer a more specific visual identity for a torpedo, prototype or one-shot weapon only when the exact stock mount ID and combat label agree. Recover placement and facing only for a matching disclosed item. Keep the renderer independent of combat resolution and preserve the game's recorded names.
11. The first arm mount trial covered nine reviewed assemblies from the Panther, Wasp and Catapult C1 study. On 19 December 2026 the pack holds 42 prepared mounts on those three bodies under [`roll-out-prepared-weapon-mounts`](../roll-out-prepared-weapon-mounts/design.md), which also replaces the pilot's forward-facing default, its procedural fallback and its click-to-apply cards; the scenarios here were amended to match. The offline preparation removes the original arm weapon or launcher face before joining the replacement to the upper group. Keep the print hash and the two assembled surface identities separate. Bind a trial to its exact stock ID and the digest of its disclosed weapon rows before consulting the board cache. The gallery default stays independent of this opt-in choice.

## Risks / Trade-offs

A print may depict different equipment from the selected variant. The game record remains authoritative. Source terms vary by artist and may restrict redistribution. More detail increases CPU and GPU work. Compare a cold view, camera rotations, movement and repeated interaction on a real board. Check the back and top, small silhouettes, labels, team and damage cues, and the failure paths. A stale asynchronous render could expose another design, so deny changed permissions immediately and test the transition.
