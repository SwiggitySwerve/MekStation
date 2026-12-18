## Context

The original layout placed navigation, status, and order panels around a small map. The local and hosted combat screens now give that space to the board. They keep the current decision and exceptional conditions visible, with additional information available on demand.

## Goals

Give the board the whole battle frame. Use the same controls with touch, mouse and keyboard. A player can rotate the device, resize the window or use fullscreen without losing a draft.

## Scope

PlayableBattle renders interactive, sequenced skirmishes and the shared player view for campaign and network matches. The desktop flag selects spacing, name length and extra room for Pass. A spectator keeps the read-only room. Simultaneous legacy saves, replays and the lobby before launch keep their existing surfaces.

## Decisions

The live battle requests the viewport from the app layout and releases it on exit. The desktop Battle menu can restore site navigation for the current session. This setting changes the available height without replacing the board or the active order. Browser fullscreen remains a separate, optional user gesture.

The round and phase button opens turn order at the top centre. Both forces, remaining activations and morale are available there. Circles mark allies and diamonds mark opponents. The player can scroll longer lists and reach every visible unit from the keyboard.

## Controls and resizing

- Fullscreen where supported, zoom and reset sit on the left. The board rotation buttons sit together at the bottom centre when the projection can rotate.
- Battle menu, Map, Terrain and Targeting use one column on the right. Open icons extend down that edge in portrait and left from the selected group in landscape. Choosing a different group replaces the previous one. The controls leave the map interactive between them.
- The lower-left name pill opens the team roster. It fits Thunderbolt and BattleMaster in portrait. Desktop gives the full name more space and offers direct inspection of a known unit. A pair of arrows and a swipe cycle available allies, preserving the original actor and draft. The arrows sit below the name in portrait and together beside it in landscape.
- The lower right holds movement, melee or the phase action. A wide board keeps Pass available during movement and melee. The weapon wheel offers Hold Fire until a shot is assigned, then Undo. A unit without shooting controls can still pass. Refusals and the checks for a planned action stay reachable from the board.
- One shared panel hosts the open group. Orientation and breakpoint changes retain the group, current order, camera and enabled layers. A long list scrolls within the available height. History and Help own focus while open. Shooting uses direct edge controls.

### Movement order

The route arrow opens a line of mode buttons. They rise up the right edge in portrait. Tap, release a drag or use the arrow keys to pick a mode. Cancelling a drag leaves the selection alone. The adjacent hex follows the board heading and switches between the modes and turn arrows. One right chevron means Walk, two mean Run and two upward chevrons mean Jump. Each number gives the MP allowance. The turn arrows edit the draft at the current waypoint, so a route can include several turns and a final facing. The selected mode's MP, heat, defense when applicable and fire modifier appear next to the mover. Looking at a different ally shows only that ally's recorded movement effects. The warning triangle opens the applicable checks. A risky mode stays marked even if the player selects a safer one. The ellipsis offers the cost ledger, posture, unit actions or the key one at a time. A declined move keeps the route and shows the reason on the board.

The facing hex uses the board projection and camera heading. Opening it reveals left and right turns. The arrow keys turn the draft and Escape returns focus to the hex. A legal choice places the sole Lock In directly on the board while the player inspects details or changes the map.

### Touch and keyboard use

The right edge keeps frequent actions near the thumb and the centre free for route planning, following Apple's [game controls](https://developer.apple.com/design/human-interface-guidelines/game-controls) and [game layout](https://developer.apple.com/design/human-interface-guidelines/designing-for-games) guidance. The circular faces can be smaller than their [44 by 44 CSS pixel touch targets](https://www.w3.org/WAI/WCAG22/Understanding/target-size-enhanced.html). Each [disclosure button](https://www.w3.org/WAI/ARIA/apg/patterns/disclosure/) has an accessible name and exposes its expanded state. Toggles expose their pressed state. The sight reveal follows the player's [reduced motion preference](https://www.w3.org/WAI/WCAG22/Understanding/animation-from-interactions.html).

## Map layers and history

This change supersedes the one-at-a-time lens presets (Movement, Attack, Intel, Terrain, Objective, Survival) and the intensity slider in the base Tactical Map Lenses requirement for every tactical map. A preset forced unrelated layers on or off together, and intensity added a control with no rules meaning.

- `availableLayerToggles` owns the icons for terrain entry cost, elevation, cover, firing arcs and line of sight. It adds Objectives and Sensors only when the board provides the corresponding content.
- Toggles combine freely. Turning one on or off changes only that layer, reports its pressed state and has an accessible name. No toggle changes rules, orders or the turn.
- The layer rail starts stowed. On a wide board the player can pin it from Terrain. The rail accounts for the camera buttons and leaves room for orders. When it cannot fit, the edge groups still hold all available layers.
- The shared controls no longer have presets or a lens intensity setting. The legacy layout preference remains readable for existing users.
- Entry costs show only extra MP over normal terrain. Heights refer to the unit's current hex throughout the draft. A light line with a dark border traces three whole lower hex edges for partial cover or all six for full cover.
- During movement, the eye projects direct sight from the friendly mover's latest accepted waypoint or current hex. Clear tiles light up in yellow and partial sight uses dots. Blocked ground stays untinted. The brief reveal moves outward once and never intercepts taps. The wedge adds a cyan front edge so a change in facing is easy to see. Weapon selection still owns arc, range and hit checks. During shooting, inspecting a hex retains the single line trace.

One history icon opens a separate reading dialog that can fill the width of a narrow phone. The search box takes focus and finds matches across the delivered history, including entries outside the rendered window. Matching words are highlighted in place. The active row has a separate outline. The surrounding rows keep their context. The first Escape clears a query from anywhere in the dialog. A second Escape closes it and returns focus to the Battle menu or the spectator's history icon. Once the newest row is out of view, a header control jumps back to it. Paging announces the rows visible after measurement.

### Fire control

MegaMek in February 2002 selected the first ready weapon. Clicking a target on the board showed range, the roll, odds and the calculation. Fire queued the shot, selected the next ready weapon and refreshed the same target. Exhausting the list sent the attacks. See the initial revision in [`FiringDisplay.java:148–161`](https://github.com/MegaMek/megamek/blob/8ed8a323a311c20a0b33b342f7a7d33bed51147c/megamek/src/megamek/client/ui/AWT/FiringDisplay.java#L148-L161), [`Entity.java:534–552`](https://github.com/MegaMek/megamek/blob/8ed8a323a311c20a0b33b342f7a7d33bed51147c/megamek/src/megamek/common/Entity.java#L534-L552), [`FiringDisplay.java:356–365`](https://github.com/MegaMek/megamek/blob/8ed8a323a311c20a0b33b342f7a7d33bed51147c/megamek/src/megamek/client/ui/AWT/FiringDisplay.java#L356-L365), [`FiringDisplay.java:267–285`](https://github.com/MegaMek/megamek/blob/8ed8a323a311c20a0b33b342f7a7d33bed51147c/megamek/src/megamek/client/ui/AWT/FiringDisplay.java#L267-L285) and [`FiringDisplay.java:204–233`](https://github.com/MegaMek/megamek/blob/8ed8a323a311c20a0b33b342f7a7d33bed51147c/megamek/src/megamek/client/ui/AWT/FiringDisplay.java#L204-L233). A later client ordered valid targets by distance and cycled through them in [`FiringDisplay.java:446–519`](https://github.com/MegaMek/megamek/blob/e30ad1e01ba6d118b0a614a958d6f29fa5875902/megamek/src/megamek/client/ui/AWT/FiringDisplay.java#L446-L519).

At the project pin `48fcb2f64a1b3f2d575707ce5653dad64927b587`, MegaMek filters target cycles, queues a shot, advances through eligible weapons and lets the player remove the latest shot. See [`FiringDisplay.java:851–963`](https://github.com/MegaMek/megamek/blob/48fcb2f64a1b3f2d575707ce5653dad64927b587/megamek/src/megamek/client/ui/panels/phaseDisplay/FiringDisplay.java#L851-L963), [`FiringDisplay.java:1571–1614`](https://github.com/MegaMek/megamek/blob/48fcb2f64a1b3f2d575707ce5653dad64927b587/megamek/src/megamek/client/ui/panels/phaseDisplay/FiringDisplay.java#L1571-L1614), [`WeaponPanel.java:1281–1312`](https://github.com/MegaMek/megamek/blob/48fcb2f64a1b3f2d575707ce5653dad64927b587/megamek/src/megamek/client/ui/dialogs/unitDisplay/WeaponPanel.java#L1281-L1312), [`FiringDisplay.java:1744–1755`](https://github.com/MegaMek/megamek/blob/48fcb2f64a1b3f2d575707ce5653dad64927b587/megamek/src/megamek/client/ui/panels/phaseDisplay/FiringDisplay.java#L1744-L1755) and [`FiringDisplay.java:1924–1964`](https://github.com/MegaMek/megamek/blob/48fcb2f64a1b3f2d575707ce5653dad64927b587/megamek/src/megamek/client/ui/panels/phaseDisplay/FiringDisplay.java#L1924-L1964). A twist clears prior attacks while preserving the selected weapon in [`FiringDisplay.java:2049–2076`](https://github.com/MegaMek/megamek/blob/48fcb2f64a1b3f2d575707ce5653dad64927b587/megamek/src/megamek/client/ui/panels/phaseDisplay/FiringDisplay.java#L2049-L2076).

The shared board remains available throughout shooting.

- The first ready mount with an eligible target supplies the initial comparison without assigning a shot. If none can hit, the first ready mount stays in view. A manual choice takes priority even when blocked. Tap a visible miniature or choose a target on the left. Higher chances come first, then shorter ranges. The same viewer-filtered projection supplies both.
- The current mount and a round control sit halfway down the right edge. Tap the control to fan out up to five single-line choices. A vertical drag rolls through ready mounts, including those beyond the visible arc. Moving onto a choice holds the arc still under the finger. Arrow keys, Home and End also preview a mount. A mouse wheel over the arc browses mounts and hovering previews one. Scrolling over the target pill cycles targets. Release, Enter, Space or tapping a choice arms that weapon for the next enemy. Escape or cancelling a drag restores the previous comparison.
- The left edge and map use the same short enemy numbers and hit probabilities. Visible contacts keep their numbers when weapon range, odds or list order change. The focused name, accessible labels and assignment summary identify the targets. A hidden contact has no entry.
- Tap the current mount before aiming to keep it while picking a second one. With a target focused, tap the current mount to assign or remove it, or tap + repeatedly to add the next eligible mount. A fresh wheel pick leaves earlier shots in place until a legal target is chosen. Undo removes the latest shot. Only Fire sends the volley. Hold Fire ends an empty activation.
- The selected weapon's modifiers replace the target list. Tap the target name to compare again or swipe it to cycle. The pilot, distance arrows, three lower hex edges and crossed eye represent gunnery, range, cover and intervening obstruction. A die marks the roll needed and a distribution curve marks expected damage. S/M/L stays in text. The symbol key in Help shares the drawings for all ranged modifiers, including crew, equipment, terrain, weather and abilities. New scenario terms retain their labels and signed values with a generic modifier icon.
- The map fits units around the opening wheel and target controls once per shooter and viewport. Changing weapons or targets leaves the camera in place. A player-selected heading persists through resizing. Map badges avoid visible figures, names and live controls. A displaced cover badge points back to the cover hex. In a crowd the wider roll gets first choice of a gap. The numbers remain available at the edge.
- The three torso hexes follow the camera. The selected left, straight or right facing stays locked in the draft. Changing it reprices the shots and preserves the player's choices for correction. The existing command owner validates the volley.
- The phase confirmation takes the place of its button and offers Cancel. After resolution a review button opens the result at the lower edge with paired paging buttons. The marker and text follow the same visible shot.

## Campaign and hosted play

ServerBattle passes the accepted session and the viewer's own equipment and movement data into GameplayLayout. A draft store scoped to the battle, seat, phase and activation reuses the local composition rules. It has no interactive engine. Changing a draft sends nothing. A refusal keeps the draft and explains the reason. A new activation starts clean.

Movement can include the plotted path. Fire carries the selected mounts, torso direction, weapon modes and secondary targets as one intent. The authority validates the acting unit, visible targets and mount ownership. It resolves the existing game commands together and requires the acting unit's attack lock before accepting the result.

Campaign details offer Return to campaign, frozen rules, Finish with AI and Concede. Campaign recovery loads accepted events. Hosted Match details show connection state and the seat's authorized actions. A server pause closes the group, Help and history, makes the board inert and moves focus to the pause notice. The draft stays with its owner. Spectators have read-only map and history controls.

The default view frames visible units and reachable movement destinations within the measured controls. Name plates use the same rectangles to avoid covering buttons or the target caption. When controls change size or the player rotates the phone after panning, the labels follow the new bounds without resetting the camera. A new activation may refit a default camera. Manual pan and zoom persist until Reset. Neither orientation changes nor reading history issue an order.

The hosted history derives weapon names only from delivered declarations and looks them up by both attacker and mount. It uses the same fog-safe movement rejection wording as local play. Directional arcs without disclosed weapon data show facing across the board. They make no range or hit prediction. The server retains command validation and combat resolution.

## Board presentation

The board fills the battle frame. Controls respect phone safe-area insets. Controls are small translucent groups at the edges. Unit information, the map key, the cost ledger and exceptional orders such as posture or concede sit behind the battle menu, Orders or inspection. The active order and its commit stay on the board. Refusals stay visible. On phones the triangle opens piloting details separately from confirmation.

## Risks

Hidden controls can still receive window shortcuts. A second advance owner or a selection call during inspection can commit or clear an order. Use the canonical command controls and distinct inspection state. A close button and Escape return to the visible opener. Test the same nodes through rotation and actual taps on exposed hexes. Fullscreen is optional and requires a gesture. On desktop, hiding the trays and minimap by default moves them behind one click, so the menu and panel must stay discoverable.

## Shot feedback

The compact aim line and roll use the composer's projection for the active shooter and a visible target. The current mount supplies the roll. Changing the weapon or the primary target updates both the board and the comparison list. An exact modifier breakdown can show the change from the open roll to the required roll. Target woods and smoke add difficulty separately from cover.

The review reads visible declarations, resolutions and terrain changes. A near miss reports a penalty that made the difference. A passing roll intercepted by cover can show the building's recorded strength change. Withheld events never supply an inferred location or origin. The map marker follows the selected shot and keeps its text legible as the board zooms.

## Camera and control ownership

For a fresh landscape view, compare the default heading and the neighboring hexside headings. Prefer the heading that permits the largest usable view. A manual rotation owns the heading from then on. Turning a panned or zoomed board keeps the same ground point at the centre within the camera bounds. Tabletop uses the nearest lifted hex for the height at that point. A focus request frames the acting unit and the visible reach for the current movement order. When looking at a teammate it uses only that teammate's position. The fit uses measured obstacles, including the edge groups. At close range, labels and movement costs reserve separate space. Name plates and cost chips avoid every legal destination centre, so tapping a reachable hex remains possible.

Showing or hiding site navigation leaves focus on the menu control. A camera request never dispatches a game command. Help takes keyboard focus and returns it to its opener when closed. The team chooser and unit inspection each have a separate purpose. In turn order, a tap focuses the camera on a focusable ally, targets an enemy during weapon attack as before, and otherwise opens inspection.

## Verification

- `src/components/gameplay/__tests__/GameplayLayout.desktopBattle.test.tsx` covers the desktop edge layout, the single map and rail, the Orders and menu disclosures, the minimap toggle, Escape dismissal and the absence of a game action. It also covers desktop inspection and camera focus that leave orders and selection unchanged.
- `GameplayLayout.battleResize.test.tsx` checks the mounted board, keyboard focus and active group, enabled layers, one draft and one commit through repeated breakpoint crossings.
- `HexMapDisplay.desktopControls.test.tsx` covers the common map controls and the separate controls for boards without a player surface.
- `src/components/gameplay/compactBattle/__tests__/TeamList.test.tsx` covers Team list keyboard behaviour and camera-only focus.
- `src/components/gameplay/compactBattle/__tests__/BattleMenu.test.tsx` covers the menu, the fullscreen fallback and the confirmed exit.
- `compactFraming.test.ts`, `unitFocus.test.ts`, `labelLayout.test.ts` and `TabletopLabels.keepouts.test.tsx` cover framing, focus targets and label cut-outs for reachable centres.
- `e2e/compact-battle.spec.ts` covers touch, rotation, Help, reachable hex centres and the full battlefield across phone, tablet and desktop sizes. A Wolverine plots two legs, turns twice and confirms one run. The test checks the changing sight origin, reduced motion, independent firing arc and final facing.
- `src/components/gameplay/HexMapDisplay/__tests__/HexMapDisplay.planningSight.test.tsx` checks blocked and partial sight, undo, fogged tokens and the separate references for terrain labels and planned sight.
- `ShotSymbols.test.tsx`, `CompactShotStats.test.tsx` and `HotkeyHelpOverlay.battleGuide.test.tsx` check every named ranged modifier, shot values, accessible names and the shared symbol key. `forecastBoardAgreement.test.ts` checks the opening weapon and the selected mount's forecasts against the actual board.
- The compact firing journeys in `e2e/compact-battle.spec.ts` check wheel gestures, live odds, cancellation, map aiming, numbered targets, the three torso directions, split fire and shot review. They check that the firing controls, names and roll markers stay clear of one another in portrait and landscape.
- `e2e/movement-consequences.spec.ts` exercises movement, facing, map groups, piloting checks and mouse aiming with the keyboard and pointer controls on a wide board.
- `SharedBattle.test.tsx` checks isolated drafts, pause, server refusals and the shared layout. `composedBattleOrders.test.ts` and `composedOrders.test.ts` cover the authority and campaign recovery paths.
- `e2e/campaign-solo-operations.spec.ts` checks the campaign battle, recovery and completion.
- `e2e/multiplayer-live-vault-auth.spec.ts` exercises the full-window room with two authenticated players, including a reload, measured control bounds, movement previews, shooting and searchable history.
- `NetworkedBattleHistory.test.tsx` checks the boundary between delivered events and other session data. `NetworkedBattleHud.status.test.tsx` checks command refusals, the pause overlay and the status band.
- See the [dated verification notes](../../../docs/audits/2026-12-17-battle-workshop-verification.md) for run scope and limits.
