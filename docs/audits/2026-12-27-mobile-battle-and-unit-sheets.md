# Mobile battle and unit sheets, 27 December 2026

A player on a phone needs to find the active unit, see the battlefield and send one order. A player reading a unit needs its remaining armor and weapon locations, then a quick way back to the battle.

The smallest measured clear map area was **70.56%**. The 320 × 568 Atlas sheet now shows **seven complete weapon rows** in place of two. All four shooting prototypes passed the Opus review. Only Stack runs in the local game.

Five of the six final home-game findings have fixes with local coverage. The sixth describes the distinction between moving a seat and forgetting a device. The two-computer playtest has not been repeated. Reloading can still erase an unsubmitted route or shot.

## What changed

- The round and phase share a 24 px visible bar with 44 px touch targets. “8 to act” counts the units still to act in the phase. Tapping the count locates the next known unit. The menu holds the map controls, unit actions and navigation. Icon-only rotation stays below the map.
- The live shooting controls use Stack. Confirming a movable torso or turret gives the right-hand column to the target, roll, chance and weapon. Opening the calculation replaces that column. A change to facing requires confirmation before discarding shots. Cancel keeps the previous facing and volley.
- On a phone the selected mover has a gold nameplate. The camera fits reachable hexes between the controls. Unit names avoid both costs and destination centers, even when the tiles are too small to show numbers. When a solid ring of costs blocks every connector, the active unit keeps its name button and matching gold outline without a line through a cost. An ellipsis marks a shortened chassis name.
- Armor or Status opens first in the record. The tabs keep Weapons and Details available. Quirks start closed. The mount has its own column. Full Names expands the display names without changing the weapon IDs, saved orders or combat rules.
- The four interactive prototypes use captured boards and example weapons. Opus approved Stack, Thumb dock, Stepper and Shot slip after Shot slip was corrected to show the state of the selected mount. The three alternatives remain prototypes. A straight weapon list was tried on the same day and removed again, see [the open weapon list](#the-open-weapon-list-removed-again).

## Measurements

Chromium ran against a local game with isolated test storage. For the active map, `e2e/helpers/mobileBattle.ts` intersects the map with the viewport, then subtracts the union of visible panels, buttons and full touch targets. The denominator is the full viewport. Units, labels, paths and cost markers are part of the map. The temporary weapon picker is excluded. Dedicated record readers and blocking dialogs were checked separately for fit and usability. The percentage does not describe those views.

All 1,388 measurements met the 70% target across 32 simulated viewport sizes in portrait and landscape. The table shows the smallest clear area in each group, including open tools where listed.

| State                     | Minimum clear |
| ------------------------- | ------------: |
| Initiative                |         73.1% |
| Movement, including menus |         70.6% |
| Set facing                |         74.3% |
| Aim, including comparison |         70.9% |
| Queued shot               |         70.9% |
| Shooting tools            |         70.9% |
| Melee                     |         70.6% |
| Flight                    |         70.8% |

The lowest reading was 70.561% with a movement route plotted and Map tools open at 480 × 320. With a target selected, 80.2% remained clear at 720 × 320 and 86.1% at 390 × 844.

### Map rotation and reachable destinations

All six map headings were checked with a shot queued at 18 sizes. Separate rotation checks covered movement costs and the open shot calculation. The latter also changed viewport with the calculation open. On the initial 568 × 320 and 720 × 320 movement views, all 17 destinations showed their prices and accepted taps. On some manual headings the map zooms out too far for readable numbers. Range outlines remain, with movement costs available on closer inspection. Manually panning can put a unit under a tool. Focusing one unit can move others off screen. Recenter restores the default view.

At 480 × 320 a unit turn button used to sit over the Atlas and its movement costs. The gold turn chevrons now dock alongside Lock In on short landscape screens and above the unit selector on near-square screens. The curved white arrows still rotate the map. The route button gives the chosen move’s cost. Tests covered 22 sizes and another 12 changes from portrait to landscape.

### Melee and flight on small screens

Between common phone sizes, an additional sweep of 98 widths and heights found 18 measurements below the target. At 624 × 320 the melee drawer left 67.711% clear. A 232 px minimum drawer width and a 44 px close icon kept all 196 measurements at or above 70% on the rerun. The lowest were 70.620% for melee and 70.777% for flight. The sweep overlaps the main table and is counted separately. A final pass over their combined 115 distinct sizes reproduced all 230 drawer results, including the 64 entries in the main table and the 196 additional readings.

The open flight controls could still cover an aircraft at 320 × 480 and 480 × 390. The camera now measures the drawer for flight, as it does for melee. The rerun checked the two direction markers, both units and the active nameplate against the open drawers, plus the complete first punch and the velocity and altitude controls. At low zoom an unselected opponent can show just the direction marker above its model.

A tap on a melee preview originally exposed none of its heading on the smallest screen. The phone now puts focus on the preview, scrolls to its heading and keeps Close and Declare in one row. Escape restores the attack button. On a resize from 390 × 844 to 320 × 480, only 44% of Fly was visible. Snapping to Fly alone left the landing choices partly hidden. The entire group now stays together. All 224 checks of seven melee and aircraft states passed at 32 sizes. They included the full preview heading, both forecast actions and all four final flight choices after resizing.

### Desktop orders

At 1440 × 900 the edge of the Flight drawer began at x = 1096 px and the opposing model extended to x = 1110 px. The default camera now accounts for the melee and flight drawers on wide boards as well. The Stuka, the Awesome and both nameplates cleared the drawer in the rerun.

A mouse user could see only 73% of the Fly button and none of Vertical Landing at 1440 × 900. At least one action was missing or cropped on entry in nine of twelve desktop tests. Long load names now wrap above their own counters, Turn Left and Turn Right fit beside Turn After, and the summary and actions stay in view while the pilot scrolls through settings. All four actions were fully visible on entry and while reading the last setting at 1024 × 768, 1280 × 720, 1366 × 768, 1440 × 900, 1536 × 864 and 1920 × 1080, with both mouse and touch input. Both ends of the settings list were reachable by pointer hit testing.

The target list has two lines per unit. Melee pairs each arm’s roll with its damage and shows the number of attacks. For 32 simulated phone and short-window sizes, the initial melee panel exposed whole Declare buttons. The desktop controls were checked separately. The list scrolls to reach more attacks. Flight orders also scroll on short screens.

### Opening panels and changing screen size

Originally, 14 of 96 checks found a unit behind a tool when the player turned the map and switched between aiming and shot details. Both views now reserve the same space for the camera. All 96 checks passed on the rerun. Turning the phone with Map open had a different failure. Although the open area passed 70%, the restored shot panel covered a model. The camera now measures space for the firing column even when Map hides the controls. All ten rotation checks passed. Hiding that space again in a test browser reproduced the obstruction in all ten.

A roster resize exposed a separate timing issue. The delayed breakpoint change hid the last morale entry after scrolling in 4 of 28 checks. Applying the new breakpoint on resize kept that entry reachable on the first scroll in all 28 reruns.

### Weapon names and locations

The weapon checks included 35 unit-sheet layouts, 40 shooting layouts, and 28 additional checks of model clearance. The unit cases included normal and expanded labels, long names in both modes, and a narrow drawer at seven sizes. A separate 28-layout pass checked long raw strings, locations and counts. Additional checks covered low ammunition and duplicate mounts. “SubmachinegunWithAnExtendedBarrel” and the long prototype Mk.IV laser were synthetic stress inputs. The compact labels read “SMG With An Extended Barrel” and “Imp. Heavy M Laser (Proto.) Mk.IV”. Full Names restores the exact input. No display string substitutes for a mount ID.

### Keyboard focus and history

- Changing from a tablet to a phone could leave keyboard focus on a hidden button. Another test found that a player who opened Terrain on desktop, focused Cover, resized to phone width and pressed Escape landed on the round indicator. If a resize replaces the original opener, the game now remembers the visible map trigger on that board. Cover retained focus during resize and Escape returned to the Battle menu. Enter reopened it and the staged route stayed the same in both browser runs.
- A fall or injury can add an event to a short match. The log keeps the first seven entries visible at 320 × 568 and scrolls for longer results. Rounding each row’s height separately stopped the list short of the oldest entry. A regression case reproduced three missing pixels in eight rows. Measuring fractional heights restored them. Three consecutive two-player matches reached the exact scroll limit at 320 × 360, showed the Deployment heading and its event, and returned to Latest with keyboard focus on the list.

### The open weapon list, removed again

**This list is not in the game.** The owner asked for the weapon wheel back, and the wheel is what the game shows. The text, measurements and scores below describe the removed list and are kept as a record. A new weapon flow that starts from the enemy is being designed. It is not in the game either.

The picker used to fan five weapons along an arc. Names, locations and chances had no common edge, a longer loadout hid behind a wrapping carousel, and “2/5” gave a position that read like a count of queued shots. The arc reached outside the column the camera keeps clear.

The trial was one straight list in record-sheet order. A checkbox marked each queued weapon and the locations and chances lined up. A heading named the target, or asked for one after a pick. A gun that could not fire said “Too Far”, “Out of Arc”, “Destroyed”, “Jammed”, “No Ammo” or “Fired”. The full reason stayed in the accessible name. Longer lists scrolled, with a light edge on the side that had more. Dragging the grip, the mouse wheel and the arrow keys worked as before.

The list was measured at 12 sizes with a five-weapon Marauder, a seven-weapon Atlas and a fifteen-weapon Piranha, before and after a pick (48 measurements). No text was cut and no other control was covered. All five Marauder weapons were visible at every size. Rows were 44 px on tall touch screens, 40 px on medium ones and 36 px on short ones. While the list was open it covered the Warhammer’s name at 320 × 480 and touched the Awesome in one 844 × 390 view.

The check found a separate fault. When a wide screen with a chosen target became a phone, the first pick in the list reopened Torso Facing and lost the pick. A regression test failed before the repair and passes now.

Three independent readers scored the first version and then a corrected one. The scroll cue and the stronger dimming came after the second round and were not scored. The medians were below the required nine, so the list did not pass.

| Aspect                   | First | Corrected |
| ------------------------ | ----: | --------: |
| Purpose and next step    |     7 |         8 |
| Grouping and order       |     6 |         7 |
| Buttons and states       |     5 |         7 |
| Words                    |     6 |         8 |
| Type and alignment       |     7 |         8 |
| Colour                   |     6 |         8 |
| Consistency with the app |     8 |         9 |
| Phone and access         |     5 |         6 |

All three asked to keep the chances after a pick. A pick lets go of the target on purpose, so that the next tap can aim at any enemy. Changing that changes how split fire is ordered and is an open decision.

## UI score

The demo route was measured at 1440 and 390 px with `npm run qc:ui-score`. The interaction checks used the same `scorePage` function after opening the unit and firing states. The demo, the expired-room page and all nine shooting captures had zero automated flags. The ten additional melee and flight views at the two widths went from 30 flags to zero. They used the shared mouse and touch sizes, clearer labels, a consistent radius for the full Pass button, two-line ammunition controls and dividers in the attack preview. A separate browser check caught the partially visible flight actions that the score missed. Across the ten unit captures, the four grouping flags on the pilot and expanded Quirks views came from the six individual pilot wound boxes inside their group and the reader. Each box records a separate wound, so the nesting is intentional.

Three independent readers reviewed screenshots as a new player, a designer and an experienced phone player. Each cell shows the previous and final median, out of ten. The minimum required median is nine on each aspect.

| Aspect                   | Shooting | Movement |  Melee | Unit sheet | Expired room |
| ------------------------ | -------: | -------: | -----: | ---------: | -----------: |
| Purpose and next step    |  10 → 10 |   9 → 10 | 9 → 10 |    10 → 10 |       6 → 10 |
| Grouping and order       |  10 → 10 |   9 → 10 | 9 → 10 |    10 → 10 |       7 → 10 |
| Buttons and states       |    9 → 9 |   8 → 10 |  7 → 9 |    10 → 10 |       6 → 10 |
| Words                    |   9 → 10 |   9 → 10 | 8 → 10 |    10 → 10 |       7 → 10 |
| Type and alignment       |    9 → 9 |    9 → 9 | 9 → 10 |    10 → 10 |       9 → 10 |
| Colour                   |    9 → 9 |  10 → 10 | 8 → 10 |    10 → 10 |       8 → 10 |
| Consistency with the app |  10 → 10 |   9 → 10 |  8 → 9 |    10 → 10 |       8 → 10 |
| Phone and access         |   9 → 10 |    8 → 9 |  7 → 9 |    10 → 10 |       7 → 10 |

The readers credited the visible movement prices, ellipses on shortened names, separate aim and calculation views, arm-specific punch details and clearer return action. Remaining deductions concerned the small Lock In label, destinations too small for individual prices, equally prominent immediate attacks, scrolling for additional strikes, the desktop equipment stack and terse combat symbols. The range heading spells out short, medium and long in its title and accessible name.

The independent readers scored screenshots before the final joined-name abbreviation, camera and drawer refinements, focus return and event log changes. The later changes have separate automated checks. Opus reviewed screenshots, code and recorded results for the four prototypes and did not run the game tests.

## Checks and limits

- Chromium passed all 148 cases in 14 browser suites in 13.5 minutes. The run used one worker. Every listed case ran exactly once.
- Jest passed 2,214 tests in 135 distinct named suites. Of those, 1,957 tests in 122 suites cover the board, the client and their regressions. The other 257 tests in 13 suites cover the home-game findings. All three snapshots matched.
- `npm run typecheck` passed. `npm run qc:agent-invariants` found zero violations. `npm run qc:boundaries` passed with one previously listed exception. The 128 changed TypeScript and CSS files passed oxfmt and lint with seven file-length warnings, all on files that exceeded the limit before these changes. `git diff --check` passed.
- The original 320 px sheet and the phone corners failed the layout checks. A reachable tile also initially fell under the right rotation button. The browser cases now count ordinary prices and hover previews, verify the clearances and check which element receives every reachable center tap. They wait for the phone controls after a tablet resize before checking that menus preserve the camera.
- Deliberately reintroducing the weapon overlap made the test report 38.4 px of overlap with the right-arm code. Other checks rejected a missing ER prefix and a change that discarded a staged shot without confirmation. The restored code passed.
- Across the four prototypes, the lowest recorded clear area was 73.047% in 2,944 measurements outside the temporary picker. The initial prototype review asked for a clearer unqueued weapon on Shot slip. The revised comparison passed 28 offline layout checks and 16 interactive sequences. The independent Opus review covered the prototype pictures, code and recorded results. Separate reviewers judged the live screens.

## Returning to a game

### Reload and lost orders

Two local Chromium clients used a separate test database. Reloading brought the same pending unit back in 2.1 seconds. It cleared both an unsubmitted route and, in a separate check, an unsubmitted shot. Neither reload sent an order. The player plotted the same route again, removed it and submitted Hold Position. They selected the previous target and weapon and fired. Both screens registered one hold for that player and one shot. Preserving unsent drafts is open work.

### Rejoining a live match

After 180.6 seconds away in the same tab, the turn was available again in 0.99 seconds. In another trial the guest closed the tab for 180.6 seconds. Opening the expired link, choosing Find My Battle, signing in and choosing Return recovered the same unit in 2.97 seconds. The expired-room page was checked at 320, 390 and 1440 px. These are individual local timings.

In another two-browser match the guest issued Hold Position, left for 20.7 seconds and missed the host’s movement order. After the host chose a computer stand-in, the guest returned at 390 px. The guest board was ready in 0.71 seconds. Both clients then showed the same two movement event IDs in the same order. A second reload added no duplicate. The guest took back the BattleMaster in shooting, and both clients counted one shot.

### Restart while aiming

The isolated development server was also stopped and started with one BattleMaster shot queued. The listener changed process and reopened on loopback only. Both browsers navigated automatically during recovery. The board disabled orders during the interruption and both seats were live again in 13.7 seconds. The guest kept the turn, lost the target and shot, and sent no order on return. The guest reselected the same mount and target. A single press of Fire led to one shot on each screen. This trial includes development browser navigation and does not isolate how a production session without a page reload handles a draft.

### Original home games

The original seven Windows and Fedora matches recorded 1,770 events. The host and guest agreed on the saved results and all seven replays reached the end. The accompanying checklist preserves all 66 original outcomes and distinguishes 23 follow-ups.

| Last-game finding                             | Follow-up                                                                                                       |
| --------------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| A guest had to open the approved game by hand | Local tests cover automatic opening after a slow approval. The exact cause in the original game is unconfirmed. |
| Confusing invitation or seat instructions     | The page directs players to the appropriate request.                                                            |
| Decline said only “Request Unavailable”       | The page identifies a declined request.                                                                         |
| Forget was missing from the results           | The host can forget a remembered device after a result.                                                         |
| Finished games kept trying to reconnect       | Reconnect attempts stop when the game is complete.                                                              |
| Moving a seat left a device remembered        | Intentional. The previous session ends. Forget separately revokes future access.                                |

The first five fixes were already on this checkout’s base branch in #4165 and have local regression coverage.

The local test checkout lacked the optional `atlas-r3.board.glb` miniature. The development server returned 404 and the game used its tactical token. The captures show the layout with this fallback. This does not establish whether the missing Fedora thumbnails have the same cause.

The two-computer home session has not been repeated. A physical phone, a production host restart in the middle of aiming, a full transfer during a hidden battle, the Fedora thumbnails and the original performance delays still lack equivalent end-to-end evidence.

### Steering and backgrounds

The owner asked for the see-through backgrounds back, pictures without words on the buttons, no Walk Backwards button and a directional pad.

- The pad steps one hex forward or backward and turns. It starts open. Undo was on the pad at first and has moved to the bottom row. A step back never turns the unit, and the next tap on the map walks ahead again.
- The Walk Backwards toggle is gone from the posture tools and from the map menu.
- The phone camera now frames the board round the pad. Before that the pad cost its whole column, and at 320 by 480 and 480 by 320 the movement costs disappeared.
- On a phone the pad makes room for an open panel and for the question whether the player is there. In a window under 360 by 360 the camera arrows step aside while the pad is open.
- The clear map with the pad open is at least 74% at the five phone sizes from 320 by 480 to 844 by 390, and at least 70% in a 320 by 320 window. The empty corners of the pad count as map because a tap there reaches it.
- The three-reviewer design score has not been repeated for this change.

### Fewer movement buttons

The owner found most of the buttons at the bottom right unclear. This replaces the movement controls described earlier on this page.

- The menu behind the ellipsis is gone, with Movement Cost, Posture, Unit Actions, Movement Key and Back to movement.
- On a wide screen the postures stand beside the pad for the whole move. The speeds join them once something is planned. On a phone or tablet one button opens them. It shows the chosen speed in place of the winding route.
- Undo stands left of the lock-in button. It takes back the last hex, turn in place or posture.
- Hold and Lock In are 90 px wide on a wide screen and share one place under the pad.
- The movement key is in the Map tool. The list of costs is no longer on the live board.
- Unit orders stand beside the unit in every phase. Ammunition dumps open from one button.
- Stand Up, Go Prone, Hull Down and Evade have their own icons.
- The clear map area and the three-reviewer design score have not been measured again for this change.
