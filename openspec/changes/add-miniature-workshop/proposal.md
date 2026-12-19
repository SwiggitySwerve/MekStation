## Why

Map pieces use a small set of frames. Players need to compare more distinctive designs for the full stock roster before deciding which to adopt.

## What Changes

- Add a Miniature Workshop to Gameplay. Compare the current kit with a proposed model at the same scale and angle.
- Give each stock chassis, tonnage and body configuration an original, hand-directed shape built from the existing tabletop geometry primitives.
- Keep the proposed shapes isolated from battles, visibility, replays and saved data.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `unit-sprite-system` gains a catalog and a comparison viewer.

## Impact

One optional page and its navigation. Static metadata comes from the existing BattleMech index. This change adds no external artwork, asset loading or changes to stock data. Later changes on the same page add artist models ([`render-battle-miniatures`](../render-battle-miniatures/proposal.md)) and prepared weapon mounts ([`roll-out-prepared-weapon-mounts`](../roll-out-prepared-weapon-mounts/proposal.md)); their requirements cover the model files.
