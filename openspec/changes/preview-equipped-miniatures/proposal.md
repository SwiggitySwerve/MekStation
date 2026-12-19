## Why

A fixed chassis sculpture cannot tell a player which equipment a variant carries. Editors need to see the effect of a change before saving, and the enlarged workshop needs real geometry at finer detail levels.

## What Changes

- Use the stock record or the current editor snapshot to place modular original game pieces on a chassis.
- Add 1×, 2× and 4× model detail, variant selection, internal inspection and selection highlighting.
- Give hand-built bodies a Voxel studies filter and distinct mounting surfaces for the stock fittings.
- Keep the live map, catalog files, engine and recorded matches unchanged.

## Capabilities

### Modified Capabilities

- `unit-sprite-system` defines equipped workshop miniatures.
- `unit-editor` adds an optional live preview.

## Impact

The workshop and BattleMech customizer share a presentation-only geometry builder and load unit data on demand.
