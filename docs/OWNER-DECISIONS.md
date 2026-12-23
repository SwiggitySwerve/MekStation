# Owner decisions

Decisions by the owner that still bind and that the code alone does not explain. Words in quotation marks are the owner's own, or the option they picked. The rest is the wording of whoever recorded the decision. The old roadmap also filed many answers as "owner" decisions that an agent chose under a general instruction; those are kept only where work depends on them, and they are marked.

Decisions about battle rules have their own page: [Campaign house rules](CAMPAIGN-HOUSE-RULES.md). Work that is still to be done is in [Open work](OPEN-WORK.md).

Sources were deleted on 22 December 2026. Read one with `git show 718d1917c:<path>`.

## Who plays

22 December 2026: "This will be primarily for local games where people know each other, lets save all online functionality to connect with random people for later". Playing together, reconnecting and keeping progress still matter. Existing server checks stay. Features for meeting or hosting strangers are listed under [Later](OPEN-WORK.md#later).

## Rules and direction, 12 December 2026

Kept word for word from `openspec/planning/ACTIVE-CHANGES-ROADMAP.md`.

- Follow clear published tabletop rules, including applicable errata. Cite edition and page. Where unclear, use the [pinned MegaMek reference](../config/reference-policy/derivation.json) with revision and file lines. Record intentional differences beside the owning rule with an example. If neither settles a case, mark it unresolved.
- Keep the app. Build the replacement inside this repository behind the existing points where the app loads units and submits actions. Share only facts that mean the same thing across unit families. A design, a campaign unit and its state during battle have different lifetimes.
- Make **one production cutover**. Compare old and new behavior offline during development. Convert required records once. Ship one active format and one engine. A failed conversion leaves the original usable. Never invent missing facts or rewrite historical outcomes to make them fit.
- Support [campaign house rules](CAMPAIGN-HOUSE-RULES.md). Start from versioned defaults. The GM can change supported settings for future battles. Players see the differences before deployment. Each battle keeps the rules it started with.

The fifth item was about how that program ran its waves of work, which have ended.

The boundary for switching live data is kept with the code: [cutover rules](../packages/server/src/services/persistence/cutover/RULES.md).

## Hard changes are allowed

22 September 2026: "… I want the best solution that does not block us towards the goal. This software is in MVP so you can hard cutover and do whatever you like to make sure it works correctly." The later rule above, that a failed conversion leaves the original usable, still applies.

_Source:_ `openspec/planning/2026-09-12-roadmap-completion/roadmap.json`, `OD-mvp-hard-cutover`.

## Campaign and shared play

- **Destroyed units stay in the roster.** A unit destroyed in a co-op battle is recorded with the status Destroyed, not removed, so it can still be salvaged or repaired. 25 September 2026, "Keep as Destroyed (Recommended)". _Source:_ `roadmap.json`, `OD-u35g-coop-outcome-rewrites-record`.
- **Teammates see each other's sealed declarations live.** Proposed by an agent; on 26 October 2026 the owner approved the list it was in with "then yes, lets go and fix the 2 bugs and other recommendations as we're going through". _Source:_ `units.json`, `ownerRuling20261026MissionMatch`.
- **How fog of war should work in shared battles.** 18 October 2026: "Fog reveals should be incremental allowances of information revealed from GM state to player state(s) as effects that just happen upon movements or things being revealed". _Source:_ `docs/audits/2026-10-18-council3-decision.md`.
- **Before anyone else is hosted, add identity and ownership.** Campaign records without a sign-in are acceptable only while the server answers on this machine for one person. _Chosen by an agent under a general instruction, 22 September 2026._ _Source:_ `roadmap.json`, `OB-2`.

## How screens read

- **Labels use Title Case:** buttons, tabs, headings, field labels and chips. Sentences stay in sentence case.

## Desktop app and windows

- **No backups in the desktop app.** 25 October 2026: "I would guess that we don't need to be making backups and just have things saved properly the first time inside the app ecosystem". On 22 December 2026 the owner chose "Remove, add export": remove the feature, add a plain "Export Data", and leave existing backup files alone. _Source:_ `PROGRESS.md` and `units.json`, `DESKTOP-DATA-OWN-2`, `DESKTOP-DATA-EXPORT-1`.
- **Several windows, one state.** 25 October 2026: "We should be able to open multiple windows and have the same state registered and available at all times to interact with different sections if needed. Not blocking". _An agent added:_ until it is built, a save from a window without the session token is refused with a clear reason and unsaved changes are kept. _Source:_ `units.json`, `ownerRuling20261025ReleaseBlockingSet`, decision 6.

## Miniatures

- **How weapons sit on a body.** The owner's orientation rules are in the [connection plan](miniature-weapon-mounts.md#orientation-rules-the-owner-set), with their exact words in the [19 December record](audits/2026-12-19-miniatures-ship.md#the-owners-decisions).
- **No simple fallback pieces.** 19 December 2026: "Kill all the old fallbacks, they will never be used." _Source:_ `openspec/changes/artist-model-hotswap-no-procedural-fallback`.
- **Model files leave this repository.** 19 December 2026: "Yeah we need to package the models elsewhere and then get a manifest and pull all the resources down to keep the install light enough to go fast". _Source:_ `docs/audits/2026-12-19-miniatures-ship.md`.
- **Which artist prints to use.** Four choices of 20 December and those of 21 December are in the [classic miniatures record](audits/2026-12-20-classic-miniatures.md).

## Splitting the repository

Answers of 22 December 2026. The result is described in [Packages](../packages/README.md).

- **One repository, four packages.** Only the 3D models have a repository of their own.
- **Unit and equipment data stays in Git** until the packages exist, and is then decided again. The packages now exist; this has not been asked again.
- **When a package may get its own repository.** All of these, measured over 60 days: at least 80% of the pull requests that touch it touch no other package; fewer than two breaking interface changes a month; its tests pass from a clean clone with nothing else present; something outside this app wants to use it. _From the plan the owner agreed to._

## Old records

- 22 December 2026: "go ahead and remove the old files of stuff, I'm sure there's a few things we haven't implemented yet tha we still need to consider, keep those and cleanup the reswt".
- The same day: "keep the core game logic as the documentation, whatever important rules you need to keep from openspec do so".

## Battle rules follow MegaMek

- 22 December 2026: "fix whatever you have to, we don't need to keep existing recordings, just recreate them afterwards". Ultra and rotary autocannons make one attack roll, initiative ties are rolled again and moving spotters follow MegaMek. Finished replays must still show what happened.
- **A dropped player's units go to the host.** In co-op the host takes over the units of a player who leaves; the side does not concede. 22 December 2026, answered "also yes".
- **Replays and online matches draw mechs at their real size.** 22 December 2026, "yes".
