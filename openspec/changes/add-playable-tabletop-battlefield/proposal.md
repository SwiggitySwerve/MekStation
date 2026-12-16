## Why

During desktop play, similar unit icons, flat elevation cues and a blank border made it hard to read the fight. The player also had to piece together a move or a volley from several panels, and could lose the way back to a finished skirmish.

## What Changes

- Put original, lit miniatures on a stepped board. Continue the scenery beyond a clear playable boundary. Keep facing, identity and important costs legible as the camera turns.
- Let players give orders on the raised map, switch to a flat view, or inspect the board in Orbit. Provide a compact default and an option to see more detail.
- Show the active unit, outstanding activations and next available order together. Explain unavailable orders. Keep irreversible actions separate.
- Give each reachable hex its real movement choices. Preview the running cost from the latest waypoint and distinguish jump route allowance from the landing charge.
- Focus and refocus targets directly. Show each legal shot's forecast before assignment. Preserve earlier assignments and keep concealed contacts private.
- Connect victory and saved match reports to replay. Let players return to their matching Quick Game, review an accurate summary and start another setup.

## Capabilities

### New Capabilities

The existing map, order and results capabilities cover this work.

### Modified Capabilities

- `tactical-map-interface` covers the playable tabletop, hit testing, labels, overlay density, order controls and phase readiness.
- `unit-sprite-system` covers shared silhouette selection, the miniature kit and the base.
- `camera-controls` covers zoom, rotation and ownership of map shortcuts.
- `fog-of-war` covers disclosure of movement rejections in the live log.
- `tactical-movement-intent` covers turns in place, waypoint extension, per-mode pricing and explicit commitment.
- `tactical-attack-intent` covers working targets, single command authority, visibility and shot forecasts.
- `campaign-combat-loop` covers stock identity, final-facing cost and turn wording in solo play.
- `combat-analytics` covers damage attribution in the matrix and unit totals, and the route from a match report to its replay.
- `quick-session` covers the result handoff, repeat setup and the identity used to save a finished game.
- `quick-game-ui` covers recovery of result details, unit condition, exits, displayed critical hits and key moment labels.

## Impact

These changes touch the Pages Router game screens, the React map and panels, the gameplay and Quick Game stores, and their tests. They reuse the existing battle log and report endpoints. No new graphics package, model download, game event, persisted schema, rules edition or saved camera preference is required. Campaign advancement, shared campaign launch and changes to seeded resolution are separate work.
