# Show movement consequences

## Why

Players need to compare legal routes before they commit. A fast turn on a road can trigger a piloting check, and a friendly unit may occupy a hex that the moving unit may cross but cannot keep. The map and the order panel need to explain both outcomes.

## What Changes

- Display the active unit's walking and running envelopes together. Trace changes in evasion from the starting hex inside that reach.
- Distinguish pending and locked routes and show how a unit travels, including with animation disabled.
- Show movement points, heat, the effect on the mover's fire, defense and expected checks before submission.
- In alternating battles reserve each overlapping ground position for one independent unit. Check the live board on voluntary and forced movement.
- In those battles group consecutive running turns in a single hex into one skid check and include streets represented by paved roads.

## Capabilities

### Modified Capabilities

- `movement-system` owns occupancy and the ordered effects of a route.
- `tactical-map-interface` presents the legal ranges and visible orders.
- `tactical-movement-intent` compares the consequences of affordable modes.

## Impact

Local, Solo and hosted games share the decisions. The server still settles every hosted order. The change introduces no new roll for a historical opening or standalone simulation. No saved route, fixture or digest needs to be rewritten.
