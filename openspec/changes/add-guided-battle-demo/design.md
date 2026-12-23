## Context

The tactical map already projects raised terrain, scenery, tokens and labels. Its live attack queue has a lifetime tied to incoming events. An animation reviewer needs to move the playhead backwards without resending an event or advancing a simulation.

## Goals / Non-Goals

The example teaches the sequence of a battle and makes movement, flight and impact easy to inspect in deliberate slow motion. Its narrated rolls and outcomes are authored examples. The example has no authority over games, campaigns, receipts, visibility, dice or replay.

## Decisions

1. Route the example through `/gameplay/demo`. Keep `/gameplay/games/demo` for hands-on play. Mount fresh playback state for a different team size.
2. Give each step its before and after views, a duration and optional movement or shot. Derive result visibility from one progress boundary. Choose deterministic content in memory without creating a session or persisting a fixture.
3. Serve animators and testers reviewing motion as well as learners. Play continues through the sequence. Manual step, replay and timeline selection each play one action and stop on its result. Looping repeats one action and overrides the optional pause at each action's end. Seeking pauses at the chosen point. Keep normalized time local to the player. Only frame consumers subscribe continuously. The board, narration and roster change at cue or result boundaries. Pause on interruption and respect reduced motion.
4. Draw on the same hex map and projected terrain as play. Use existing movement interpolation and weapon descriptors. For reversible effects, evaluate original SVG paths, lighting and debris at the requested time. The live attack queue and the demo clock remain independent.
5. Use the live initiative, alternation and physical timing helpers. Read the weapon catalog on the server. Group shots into unit declarations and prepare a settled volley followed by historical inspection steps.
6. The example supplies target numbers and contact locations. It skips melee to-hit rolls, piloting checks and displacement. The final shot removes the last center torso structure. The blast is illustrative. No engine explosion check runs.
7. Use the lesson’s assigned artist models as stand-ins for its fictional units. Missing prints use tactical markers. Leave the player’s miniature selections alone. Publish projected label and control rectangles to the demo’s damage overlay so a badge never has to cover a callsign.
8. Keep playback below the action or beside the map on a rotated phone. Opening a tool pauses playback. The timeline opens around the selected action, with a sticky turn heading and distinct accessible icons. The log, caption and details share the acting unit and target in that order. Use one grid for all log actions with a fixed icon column between the identifiers. Two silver blades separate melee combatants. Reuse the pair in both caption sizes and in details. Place the move below the pair and the losses beside the callsigns at contact, even when a map badge would cover a unit. Keep the full action and phase in each log button’s accessible name.
9. Action details replace the caption so the player can step through damage with the map and controls still visible. The table uses the board's location abbreviations. For melee, the damage plan that updates the armor also supplies the rows. For shots, record the points the target actually lost in each layer. Combine repeated hits by unit and location at the volley lock. A shot review shows only that shot.

## Risks / Trade-offs

- Scripted actions can illustrate an event the engine has not produced in this run. Label the example as scripted and keep it out of match history. Do not use it as proof of combat rules or live replay accuracy.
- A raised target and a rotated camera can pull an effect away from a miniature. Exercise a lifted tile and multiple camera steps. Check misses independently from hits.
- A busy board or long list can hide the play controls. Exercise all three sizes and a narrow display. Provide text and a non-moving way to follow each action.
- An animation frame can outlive a seek or unmount. Stop pending frames when control changes and leave no global replay or battle work behind.

## Migration Plan

No stored state changes. Removing the route and its navigation restores the earlier entry points.

## Open Questions

None for the scripted example. Any later reuse for live event playback requires separate checks of visibility, exact replay state and event timing.
