# Shared battle screen and replay review

18 December 2026

New skirmishes, Solo Operations and hosted player seats share one full-screen interface on desktop and touch. [Playing a Battle](../features/playing-a-battle.md) describes the controls. This review covers work after `ca682cc86f` on `t3/phase-6-customizer-gap-audit`.

## Player controls

- The round and phase button opens turn order for both forces. The Mech name opens the team roster. Its two arrows change camera focus and preserve the acting unit and draft. Portrait keeps them together below the name. Thunderbolt fits the name button at a viewport width of 320 CSS pixels.
- Orders, map layers, zoom and board turns sit along the edges. The board remains mounted across rotation and resizing. The local GM intervention view and recovered simultaneous-order games keep the controls their command models require.
- The weapon wheel accepts tap, drag, wheel, keyboard and mouse input. A player can aim on the map or use a numbered target, check modifiers, twist left, centre or right, and assign several weapons before pressing Fire. Resolving an attack does not open a forecast dialog. Local melee previews stay inside Orders.
- The server owns hidden information, command validation and rolls. Spectators can inspect the map and review public events without gaining order controls. Reconnecting a seat restores its authoritative turn and movement budget.

## Recording decision

The project owner approved switching new battles to version 4 before release. The new recording stores alternating activations and the simultaneous volley. New interactive and recorded automatic battles use the same rules, including campaign fast-forward. Existing version 1 through 3 recordings retain their original semantics. No stored player history was rewritten.

The [playable example](../../src/engine/demoBattle.ts) starts Atlas AS7-D against Hunchback HBK-4G with seed 987. The replay records an engine-played duel from the same opening. The demo does not write player history. Recovery tests compared loading the events through each position with seeking to that sequence in the full recording. Browser tests stepped and rewound on desktop and phone. Separate checks covered gaps between visible sequence numbers.

Each replay description uses only the events up to the playhead. A resolved shot uses the visible units and a previously revealed weapon name for that attacker and mount. Withheld identities stay unnamed. The first shot of the 128-event example was event 18, sequence 17. The Hunchback's AC/20 rolled 7 against 7+ and hit the Atlas for 20 damage to its right torso. A deliberate change to read ahead failed the weapon name and cover tests. Both passed again when the formatter stopped at the playhead.

## Verification

Through `0d5df526a1`, all 283 Jest files added or changed in this work passed. In total, 487 suites in the committed tree passed on their latest ordinary run. These were targeted runs over successive revisions. The rows below overlap. Numbers in parentheses identify the local runs.

| Area                             | Passing tests | Evidence                                                                          |
| -------------------------------- | ------------: | --------------------------------------------------------------------------------- |
| Engine and movement declarations |     450 (054) | Direct declarations, occupied destinations, transit and return to a shared origin |
| Recovery                         |     386 (064) | Opening validation and deterministic continuation                                 |
| Orders and server ownership      |     893 (071) | Both seats, concealed orders and rejoin between the two physical windows          |
| Recordings                       |     533 (081) | Direct play, automatic battles, fast-forward and older readers                    |
| Physical attacks                 |     832 (089) | Availability, inline preview, risk, staging and submission                        |
| Movement                         |     520 (131) | Cost, route editing, landing and piloting projections                             |
| Map and tabletop                 |     989 (133) | Camera fit, picking, labels, layers and visibility                                |
| Shared player controls           |     877 (138) | Drafts, roster, weapon wheel, torso and phase actions                             |
| Hosted and solo play             |     756 (140) | Authority, resume, orders and results                                             |
| Replay details                   |     117 (286) | Recording source, shot results, hidden identities, malformed events and rewind    |

The [movement tests](../../src/utils/gameplay/movement/__tests__/occupancy.declarationBoundary.test.ts) exercise orders submitted directly. The [return route](../../src/utils/gameplay/movement/__tests__/occupancy.liveReturn.test.ts) checks a shared starting hex. The [host recovery tests](../../src/lib/multiplayer/server/__tests__/ServerMatchHost.sequencedRejoin.test.ts) reconnect each seat after an early charge and ensure the charger cannot attack again during regular melee.

A raised tabletop hex stayed within two CSS pixels of the centre at the same zoom for all six board headings. Paved turns showed a warning before lock-in on desktop and landscape phone. Hosted play showed identical walk and run budgets before and after reconnect. The browser tests used real commands for those actions.

A cancelled touch exposed a 22-pixel shift of the weapon grip on the first frame after the wheel opened and closed. A second touch could land on a map hex. Run 273 caught the shift in both directions. With the grip fixed in place, the browser completed three consecutive drag, cancellation, targeting and split-volley checks in run 275.

## Browser verification

The production build generated all 71 static pages in run 287. Its battle code matches `a856606170`. The subsequent source edit corrected one specification link in a comment. The browser runs covered all 37 changed Playwright files. On this build, 236 Chromium cases passed. Six GM rewind cases reached their expected failure and are listed separately below.

| Local run | Tests passed | What the browser exercised                                                                         |
| --------- | -----------: | -------------------------------------------------------------------------------------------------- |
| 295       |           45 | Local recovery, alternating turns, rosters, movement, firing, melee, camera and touch cancellation |
| 296       |           74 | Playable demo, stock units, replay, keyboard and touch transport, menus and layout                 |
| 297       |           12 | Solo deployment and recovery, live hosted play, narrow and long rosters, GM and guest views        |
| 298       |           53 | 3D controls, WebGL loss, history, navigation and integration with the rest of the application      |
| 303       |           33 | Turn ownership, locks, concealed orders, delivery, encounters and new units                        |
| 304       |            2 | GM draft and correction privacy with the dedicated test journal                                    |
| 305       |           12 | Delivery faults, credential renewal and slow viewer recovery                                       |
| 306       |            4 | Server restarts before and after commit, reconnection and client isolation                         |
| 307       |            1 | Eleven hydrated command screens with a capture manifest                                            |

The [live hosted test](../../e2e/multiplayer-live-vault-auth.spec.ts) measured both budgets around a reconnect. The [local command tests](../../e2e/tactical-command-journey.spec.ts) checked the camera through six turns. The [demo tests](../../e2e/game.spec.ts) compared the board at each step through the first resolved attack on desktop and touch, then exercised backward playback and seeking.

Both TypeScript projects passed on the clean export (293). The architecture check examined 11,631 files in the working tree and found no violations (292). Four change packages and four live specifications passed strict validation (299). OpenSpec accounted for all 40 active changes, and its purpose and terminology checks passed (300 through 302).

## Map permissions after the browser run

The [map roster tests](../../src/components/gameplay/serverBattle/__tests__/ServerBattle.mapRoster.test.tsx) cover both board layouts. A hosted seat retains its own weapon choices for orders and supplies no miniature roster. In a campaign, the starting roster, current state and adapted profile must agree before a unit can use its loadout or the player's appearance preferences. Switching sides revokes the previous seat's access immediately.

No opponent disclosure was observed in normal play. A separate component test injected an opposing weapon row just before the miniature renderer. Before the fix both campaign layouts passed that row to the model loader, and a forced hosted fallback requested two models. After the fix the opposing unit received only a body and hosted boards requested no models. All four cases passed with the pending renderer and a mocked loader.

The follow-up passed 135 tests in 17 suites in the shared worktree. Removing either ownership check or the upstream seat filter independently failed the new tests. A clean transform and a second run with the normal Jest cache confirmed the restored checks. The earlier browser totals exclude this follow-up.

## Boundaries and cleanup

- Six GM combat rewind cases remain strict expected failures. E2E-40, 41, 42, 43, 44 and 76 each received HTTP 404 when requesting the current journal head in runs 204 and 308. The combat journal is disabled in the standard configuration. E2E-19 and 25 passed with their dedicated test journal. Those results do not establish production rewind support.
- The production browser checks used Chromium with desktop and emulated touch viewports. No physical phone, other browser engine or packaged Electron build was exercised. They used the project's E2E settings and isolated databases on port 3647. Image baseline comparisons were disabled. Geometry, pointer reachability, accessible labels and state changes were asserted directly.
- The production build used a clean source export and the existing dependency junction. A local Node preloader corrected how webpack computed paths between the worktree and dependencies on a different Windows drive. The workaround is outside product code. No package install or production configuration change was needed.
- The Windows archive extractor misread 29 accented unit filenames in the temporary export. Each file matched one Git blob. After correcting those paths in the export, the strict catalog loader returned all 29 definitions. A repeat of 15 demo, campaign, hosted and portrait checks passed (310). The total above counts those checks once. No catalog data changed in the repository.
- Local cleanup removed two confirmed test recordings and their index, plus 16 fully merged branches whose upstreams had been deleted. None of the removed branches was checked out. Attached branches, unmerged commits, unrelated work and historical replay readers were retained. No changes were pushed.
