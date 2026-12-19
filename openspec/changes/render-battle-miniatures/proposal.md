## Why

The workshop demonstrates distinctive bodies and movable equipment. In a live skirmish, several of these designs still resolve to identical generic figures. Players see mostly the roofs and backs of friendly units, so a detailed front view alone cannot solve this.

## What Changes

- Convert reviewed STL sources into local binary glTF for the workshop, Tabletop and Orbit. Keep fitted exteriors for edits and uncovered designs. Preserve the simpler kit for unresolved units and keep the flat view intact.
- Allow equipped art only where the game discloses the construction to this viewer. Separate body identity from permission to show hardware.
- Add visible depth through sculpted silhouettes, directional lighting, contact shadows, recessed joints and material highlights.
- Add the available models to Quick Game and the skirmish picker. A viewer may select an alternate miniature for one stock design or choose its fitted exterior. Show source credits, terms, downloads and the limits of fixed armament.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `unit-sprite-system` — share the body, mount, pose and paint pipeline and measure the rendered shape.
- `tactical-map-interface` — display the same authorized model in the two battle views.

## Impact

The client loads versioned, same-origin meshes on demand. Keep raw prints outside public files. Since 19 December 2026 the converted files are not in git: the committed manifests pin them and `npm run miniatures:fetch` installs them, as `roll-out-prepared-weapon-mounts` specifies. Each converted file carries attribution and terms. Review distribution rights separately before release. Match state, commands, rules, event history, saved designs and the multiplayer protocol remain unchanged.
