import { COVER_LAYER_GUIDE } from '../HexMapDisplay/coverLayerGuide';

export const BATTLE_SCREEN_GUIDE_TITLE = 'Battle Screen';

/** Explain where scrolling changes the selection or the camera. */
export const BATTLE_SCREEN_POINTER_GUIDE =
  'With a mouse, click wherever this guide says tap. The mouse wheel zooms the map. In Orbit, drag to turn the board and drag with the right button to slide it. Scroll over a list to browse it. Hover over a weapon to preview the shot.';

export const BATTLE_SCREEN_GUIDE: readonly string[] = [
  'The right side holds Battle menu, Map, Terrain and Targeting. Tap a group again to close it. Layers you turned on stay on.',
  'Use Map to switch views or show the minimap. On the left side you can enter fullscreen when available, zoom and reset the view. At bottom center, the arrows beneath the tilted boards turn the board around the point you are looking at.',
  `Terrain shows movement costs, elevation and cover. ${COVER_LAYER_GUIDE}`,
  'Orbit has no Terrain group. Everything else works as on the Tabletop.',
  'Targeting shows firing arcs, line of sight and available objective or sensor layers.',
  'Tap the Mech name for your roster. Choose an ally to focus the camera. Tap that ally again for the full battlefield. On phones, Record opens the sheet for the named unit.',
  'Swipe the unit name to cycle through allies. Your orders stay with the acting unit.',
  'Tap the checked hex to Hold Position. To move, plot a route and choose a speed at bottom right. On phones and tablets, open the speed button there for both choices. Read > walk, >> run, >> pointing up for jump and >>> sprint. The number is the movement you have at that speed.',
  'Postures such as Stand Up, Go Prone, Hull Down and Evade stand with the speeds when the unit can take them. Point at one for its name and price.',
  'Use the pad to steer: up steps forward, down steps backward and the curved arrows turn. Tap the middle to fold the pad. Undo, left of the gold check, takes back the last hex, turn or posture. Nothing moves until you tap the gold check to lock in.',
  'Confirm the torso facing before aiming. You can change it until you fire. Check the new rolls and heat beside the flame.',
  'The arrows beside the target name browse enemies. A solid ring marks the one shown. Tap the name to compare targets, then choose one from the list or tap an enemy on the map.',
  'Choosing a target turns the wheel over to its weapons. Tap minus or plus to change how many of a type will fire. Tap the target to go back. Undo removes the last shot.',
  'Fire sends the volley. With no shots assigned, tap the crossed-out gun to Hold Fire for this unit. At the end of shooting, tap the shot count to review results.',
  'In Shooting Results, a near miss means the penalty made the difference. Stopped by cover means the roll succeeded and cover intercepted the shot.',
];
