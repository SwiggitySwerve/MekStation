## Why

On a 320 by 720 phone the app bars, turn rail and composer leave about 225 pixels for the battlefield. The remaining controls overlap the playable area. Landscape needs a different arrangement to make the shorter dimension usable. On desktop, the side trays, bottom dock and floating minimap around live combat also take space the board could use.

## What Changes

- Share the edge controls across live sequenced skirmishes, solo campaigns and hosted player seats. One mounted board keeps the camera, open group, layers and order draft when the viewport changes.
- Centre the phase and board rotation controls. Put zoom, reset and optional fullscreen on the left and the map and order tools on the right. In portrait the controls expand along the edges.
- Open turn order for both forces from the phase pill. Open the allied roster from the Mech name. Keep the ally arrows together below the name in portrait and beside it in landscape.
- Keep site navigation available in the local Battle menu. Campaign and Match details provide the actions available to the current player. Spectators keep read-only tools.
- Use the same independent Terrain and Targeting toggles at every width. Wide boards can pin the layer rail. Offer objectives and sensors only when the board has that data.
- Show only changes in elevation and extra movement cost, and outline three full edges for partial cover or six for full cover. Explain the actual cover penalty and the outcome of a shot from the visible attack records. During movement, preview sight in yellow from the planned endpoint. A separate arc shows where the unit will face before committing.
- Keep firing controls on the map. Use the wheel, ranked targets or the map, three torso facings and explicit Fire. Support touch, mouse and keyboard browsing. Review the selected shot at the edge.
- Put the battle history behind a single icon on live screens. It opens a large scrolling list with search, and Escape clears the search before closing.
- Let a player tap a friendly label to frame movement choices, then move the camera among teammates without selecting a new actor. Labels keep reachable hex centres clear so they stay tappable.

## Capabilities

### Modified Capabilities

- `mobile-interaction-patterns` defines one layout for live players with controls over the board in portrait and landscape.
- `tactical-map-interface` defines the shared controls, camera focus and inspection. It revises Tactical Map Lenses and Effect Overlays for independent layers and movement previews.

## Impact

The server command contract accepts optional movement paths, torso direction, weapon modes and secondary targets. The existing engine validates and resolves submitted orders. A refused volley must leave no partial result. Hosted previews use only filtered events and the player's own roster. Replays, legacy simultaneous saves, spectators and unrelated routes keep their existing controls.
