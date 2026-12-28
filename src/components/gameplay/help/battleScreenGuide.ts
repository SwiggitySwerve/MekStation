import { COVER_LAYER_GUIDE } from '../HexMapDisplay/coverLayerGuide';

export const BATTLE_SCREEN_GUIDE_TITLE = 'Battle Screen';

/** Explain where scrolling changes the selection or the camera. */
export const BATTLE_SCREEN_POINTER_GUIDE =
  'With a mouse, click wherever this guide says tap. The mouse wheel zooms the map. Scroll over the weapon wheel to browse, hover to preview and click or press Enter to select. Scroll over the target name to change targets.';

export const BATTLE_SCREEN_GUIDE: readonly string[] = [
  'The right side holds Battle menu, Map, Terrain and Targeting. Tap a group again to close it. Layers you turned on stay on.',
  'Use Map to switch views or show the minimap. On the left side you can enter fullscreen when available, zoom and reset the view. The arrows at bottom center turn the board around the center of your view.',
  `Terrain shows movement costs, elevation and cover. ${COVER_LAYER_GUIDE}`,
  'Targeting shows firing arcs, line of sight and available objective or sensor layers.',
  'Tap the Mech name for your roster. Choose an ally to focus the camera. Tap that ally again for the full battlefield. On phones, Record opens the sheet for the named unit.',
  'In portrait, the arrows below the name cycle through allies. You can also swipe the name. Your orders stay with the acting unit.',
  'Plot a route, then choose a speed at bottom right. On phones and tablets, tap the speed button there to open the speeds. Read > walk, >> run, >> pointing up for jump and >>> sprint. The number is the movement you have at that speed.',
  'Postures such as Stand Up, Go Prone, Hull Down and Evade stand with the speeds when the unit can take them. Point at one for its name and price.',
  'Use the pad to steer: up steps forward, down steps backward and the curved arrows turn. Tap the middle to fold the pad. Undo, left of the gold check, takes back the last hex, turn or posture. Nothing moves until you tap the gold check to lock in.',
  'Tap the weapon wheel on the right and choose one weapon or several, or drag up or down and release. A plus marks each weapon that is ready to aim. Choose it again to take it off. Escape closes the wheel.',
  'Tap an enemy on the map or use the numbered list on the left, ranked by hit chance. The same number marks that enemy on the map. Tap the target name to compare, or swipe it to cycle.',
  'With a target selected, tap the weapon to add or remove its shot. Tap + to add the next available weapon. Undo removes the last shot.',
  'Choose left, straight or right on the three hexes to lock the torso. You can change it until you fire. Check the new rolls and the heat beside the flame.',
  'Fire sends the volley. With no shots assigned, tap the pause icon to Hold Fire for this unit. At the end of shooting, tap the shot count to review results.',
  'In Shooting Results, a near miss means the penalty made the difference. Stopped by cover means the roll succeeded and cover intercepted the shot.',
];
