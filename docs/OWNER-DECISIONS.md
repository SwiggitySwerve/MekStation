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

## Playing together, 25 December 2026

Answers from an interview on the evening of 25 December 2026. They replace the older entries that say so below. Writing an answer here builds nothing; what each one still needs is in [Open work](OPEN-WORK.md#playing-together).

### Leading and going back

- **With nobody free to lead, the app referees.** It reveals by the rules, everybody plays and nobody sees secrets. Fixing a mistake then needs every player's yes. A spare person leads as game master and sees everything.
- **Going back without a game master.** With that yes the battle goes back to the start of any phase. The old moves stay in the history, marked as taken back. With hidden information a warning says that nobody can forget what they saw.
- **An absent opponent's unit.** Without a game master it goes to the computer only if that player's teammates decide so. With no teammates, all other players must agree. Everybody sees it.
- **A game master who only leads is away:** the battle waits.
- **A finished battle.** Everybody together may take back the last phase until a campaign has taken over the result; in a hidden battle a warning says that everything was shown.
- **Going back waits for an absent player's yes.** The request stays open until they answer or the battle moves on.

### Hidden and revealed

- **Marked places** are the first secret on the map besides units: a place with a note. Hidden objectives and triggered enemies come later on the same marker.
- **When a marker shows itself** is chosen for each marker: by hand only, when a unit sees the hex, or when a unit comes within a number of hexes. The default is when a unit sees it.
- **A reveal goes to the whole side.** For a reveal by hand the game master may choose the side.
- **Secrets with the app as referee** are stored on the playing host's computer. That is good enough among friends, with one clear note in the lobby. That computer's screens, history, logs and downloads hide them until the end.
- **Only phones besides the host:** a hidden battle may start, with one sentence of warning that it exists only on the host's computer.
- **By hand needs a game master.** Without one a marked place shows itself only by sight or distance.

### Joining and returning

- **A device is visible on a home network only after one switch,** remembered for each network.
- **A newcomer is let in by pressing Allow once;** the device is then remembered. The code stays for phone browsers and for devices that cannot be found.
- **A player falls asleep or steps away:** the battle waits and nobody loses. The game master or host may let the computer or a teammate play the unit meanwhile; the player takes it back at the next phase after returning.
- **A friend on a new device, or without their sign-in:** the host presses Allow, the new device takes over the seat and the old one loses it. Everybody sees a note, and it goes into the history.
- **Somebody new during a battle:** the host presses Allow. They watch, seeing only what both sides know, or take over a unit that the computer or an absent player holds. No new units in the middle of a battle.
- **Units in a hosted battle.** The host sets how many each player may bring, one by default. Sides may be uneven, such as 1 against 2; the Battle Value warning stays. Each player commands only their own units.
- **Every battle is saved all the time.** "Resume Battle" on the host brings it back, tonight or next week. Everybody who played gets their seat without a new code, phones included. Newcomers still need Allow or the code.
- **Friends at home bring their own designs and pilots** from their own MekStation. The rules check each design; before the start the host sees name, Battle Value and rule problems.

### Shared history and repair

- **Records differ:** proof comes first (provable, signed actions are kept), then the leader, game master or host, chooses. Everybody sees what was chosen and what was set aside.
- **The leading device breaks during a hidden battle.** The other devices hold sealed (encrypted) copies that they cannot read. When all remaining players agree, one device opens its copy and leads from there.
- **A damaged campaign opens read-only and offers a repair:** the last good save, or the matching copy from a friend's device. The damaged one is kept until the player deletes the campaign.
- **Database changes for the shared history are approved** if they only add columns and tables; nothing stored is rewritten or removed. Back up before the update, test on copies of old saves, merge, then tell the owner.
- **Two people and a broken host computer:** a rescue code, shown to the host at the start to photograph or write down, opens the sealed copy together with the friend's device. With three or more people the others' devices open it together.

### Order of work

- **The order:** first a smooth evening (join without a password or a second code, come back after a dropout, resume), then hidden battles with the app as referee and clear reveals, then history comparison and repair, then marked places and finding devices automatically.

## Campaign and shared play

- **Destroyed units stay in the roster.** A unit destroyed in a co-op battle is recorded with the status Destroyed, not removed, so it can still be salvaged or repaired. 25 September 2026, "Keep as Destroyed (Recommended)". _Source:_ `roadmap.json`, `OD-u35g-coop-outcome-rewrites-record`.
- **Teammates see each other's sealed declarations live.** Proposed by an agent; on 26 October 2026 the owner approved the list it was in with "then yes, lets go and fix the 2 bugs and other recommendations as we're going through". _Source:_ `units.json`, `ownerRuling20261026MissionMatch`.
- **How fog of war should work in shared battles.** 18 October 2026: "Fog reveals should be incremental allowances of information revealed from GM state to player state(s) as effects that just happen upon movements or things being revealed". _Source:_ `docs/audits/2026-10-18-council3-decision.md`.
- **Before anyone else is hosted, add identity and ownership.** Campaign records without a sign-in are acceptable only while the server answers on this machine for one person. _Chosen by an agent under a general instruction, 22 September 2026._ _Source:_ `roadmap.json`, `OB-2`.

- **Shared games run between equal devices, led by a game master.** 23 December 2026: "we would have a way to spin up a game on any device and have people able to join that game", "we have each of the independent devices keep track of their own stuff. Everybody synchronizes and agrees and has a consensus about what happened", "You should probably get your information source from the original where the game is happening, but it shouldn't be only dependent on that". And: "we do need somebody to lead the game in general, and it can't be one of the players because they won't have the ability to see all of the information". Players' devices may hold hidden information, but "it should be unavailable to them until it's shown". Encryption was named as one possible way. The need for a game master who is not a player was replaced on 25 December 2026: see [Leading and going back](#leading-and-going-back). The proposal is in [Shared games between devices](SHARED-GAMES-DESIGN.md).
- **An employer that pays for a lost unit takes the wreck** (24 December 2026). The player chooses between the money and the wreck, so a unit is never paid for twice.
- **A new campaign starts on a date the player chooses, 1 January 3025 by default** (24 December 2026). Common start years are one click away; campaigns that exist keep their date.
- **JumpShips recharge as in MekHQ** (24 December 2026): by the star's class and recharge stations, and only for the stops between start and end.
- **More campaign answers of 24 December 2026.** Ordered parts cost their catalog price; a part without one stays at 10,000 C-bills. A 'Mech with a broken cockpit or a lost head stays home until it is repaired. In a co-op mission only the host may give up for everyone, and the host may take over a missing player's 'Mechs at once. The co-op unit count shows destroyed units separately.
- **Hidden information in shared battles** (24 December 2026). Players on one side share what their units see. A first contact is revealed step by step. The last place a unit was seen stays, marked as old, until it is proven wrong. When a unit nobody has seen is destroyed, the other side learns nothing. Watchers see only what both sides know; the game master sees everything and may reveal something by hand, which is recorded.
- **Secrets after a battle** (24 December 2026). Everything is shown. The rest of that answer, what happens when the game master's device disappears, was replaced on 25 December 2026: see [a game master who is away](#leading-and-going-back) and [a leading device that breaks](#shared-history-and-repair).
- **Old matches** (24 December 2026). Finished battles and their replays stay until the player deletes them. Lobbies that never started are removed after a week.
- **The warning about uneven sides stays at 20% Battle Value** (24 December 2026).
- **A friend at home may join a battle** (24 December 2026), with the known limits: the host turns it on and the connection is not encrypted. The code that was needed is replaced for computers by [Allow](#joining-and-returning).
- **The match server may answer "sign-in refused"** (25 December 2026), so the page stops trying and asks to sign in again. Nobody gets more or fewer rights. Built.
- **An imported export file takes control of its solo campaigns** (24 December 2026), in the desktop app only. The old computer keeps its own copy.
- **Lost troopers are replaced by unnamed replacements** (24 December 2026), bought between battles. A trooper has no name or record.
- **Units per hex follow MegaMek** (24 December 2026): two per side and four in all, with its exceptions. Two 'Mechs never share a hex unless grappled. When a hex gets too full, the unit that came last leaves, where MegaMek rolls a die (chosen by an agent).
- **One record for each piece of equipment** (24 December 2026). Of a doubled pair one record goes and its id stays as another name.
- **A company may be hired against its own faction for now** (24 December 2026), until there is data on wars and alliances.
- **A battle the campaign has already counted is corrected from the save before it** (24 December 2026). The corrected result is applied to that save, and the screen says first that everything played since is lost. Built, for campaigns played alone and co-op campaigns, but not in Solo operations; the last ten battles can be corrected (25 December 2026).
- **A successful contract leads to a follow-up offer** (24 December 2026) from the same employer, with a 50% chance and at 10% more pay. MekHQ has only story arcs written by hand. The 10% is on the pay for each month, because the length differs with the work (chosen by an agent).
- **Bombs of a company's aircraft come out of its stores** (24 December 2026), at 5,000 C-bills for each high-explosive bomb and 8,000 for each cluster bomb, MegaMek's prices.
- **The campaign wizard asks a House Command campaign which House it serves** (24 December 2026). Built; a campaign made without an answer names its House on the Options page.
- **Maintenance Time starts at 1** (24 December 2026), where MekHQ starts at 4. Kept as built.
- **An empty seat in a 'Mech uses the pilot's skills** (25 December 2026, chosen by an agent). A campaign can name a person for each seat of a Tripod, QuadVee, dual cockpit or command console. MekHQ leaves a seat nobody holds empty, at +2 to hit without a gunner; that would make every such 'Mech of an existing campaign worse. Here it goes on acting with the pilot's skills, as before. The same holds for a small craft (25 December 2026, chosen by an agent), whose pilots, gunners and crew can be named: MekHQ starts one that is short of people with crew hits, and shoots at 8 without a gunner. Here one person still flies it as before.
- **More about hidden information** (24 December 2026). In a match with hidden information each player picks their own 'Mechs (built). Because sides take turns, both can count the units they cannot see; that is accepted. There is no fourth level of knowledge, "nothing".
- **What co-op guests learn of a private game master act** (24 December 2026): a short notice without its content. Which units a force holds and who commands it are public. Built; no screen makes a private act yet.
- **The host's screen shows a picture code (QR) for joining a home game** (24 December 2026). One small package may be added for it. Built.
- **Signed orders wait** until a game can move between devices (24 December 2026).
- **"Find a friend's club or group" and "Share chosen items with a peer" wait** (24 December 2026). Both are under [Later](OPEN-WORK.md#later).
- **A new campaign saves a recovery file** (24 December 2026). Opening the file signs the owner in again on another device or after the browser's data is lost. Built for solo campaigns, the only ones with an owner's sign-in. On another computer the file works only if that computer has the same campaign data.
- **A new Solo company's first unit offers are there on its start date** (24 December 2026). Kept as built.
- **A battle does not start before its pilots are loaded** (24 December 2026). The screen says why and offers to try again.
- **A finished battle is copied in full to a friend's device** (25 December 2026), also when it hid something, such as mines that never went off. The rule that nothing hidden leaves the leading device before the end was replaced on 25 December 2026 by [sealed copies](#shared-history-and-repair). The copy in full is built; both devices need this version.
- **Only a player with a seat may file a co-op proposal** (25 December 2026). Knowing the match is not enough. Built.
- **The enemy brings vehicles** (25 December 2026). In a new campaign, for every three lances of 'Mechs only there are two mixed ones and one of vehicles only, before the enemy's faction shifts it. Against a strong company there are fewer vehicles, because they could not match it. MekHQ starts at one, two and three. The three numbers are campaign options. A campaign that already runs keeps meeting 'Mechs only until the player switches vehicles on. Built.
- **One repair job per spot** (25 December 2026), done as far as the parts in stock allow, as in MekHQ.
- **The promotion bonus against leaving is a campaign option** (25 December 2026), off for new campaigns. Campaigns that exist keep the bonus.
- **The host alone may settle a co-op battle without playing it** (25 December 2026). Guests see the result.
- **An old campaign without a shared log gets one when it is next opened** (25 December 2026), after a backup of the save. Built.
- **While nobody hosts a shared campaign, another profile on the host's own computer may still change it** (25 December 2026). To be looked at again before play with strangers.
- **A home battle can be opened again while it runs** (25 December 2026). On the host's own computer the present or the first host may open it to the home network again. The first host may take the lead back after 60 seconds, only while the present host is away. Built, with a new code and only for its players. The later answers on [joining and returning](#joining-and-returning) replace the parts that kept out a friend whose browser lost its sign-in and every newcomer, and that made players type a new code.
- **Six more aircraft loads are sold to campaigns** (25 December 2026), with MegaMek's values: the small and the large fuel-air bomb, the rocket launcher pod, the TAG pod, the air-to-air Arrow and the Light Air-to-Air Missile.
- **"(AI)" marks the player's side's units that the computer plays on the battle map's name plates** (25 December 2026).
- **A game master who only watches may go back in every battle** (25 December 2026). Everybody is told. With hidden information they are warned first, and each side sees only what it had seen at that moment. The host of a co-op mission who plays in it does not get this: the button stays switched off there. That is about going back alone; with no game master, [everybody's yes](#leading-and-going-back) takes the battle back.
- **The enemy in campaign battles comes closer to its set strength** (25 December 2026). Its force is drawn until it has 95% of that strength, not 85%, and it may bring up to twice as many units as the player, not one and a half times. A single unit therefore meets at most two (chosen by an agent).
- **Enemy fighters come in about one of ten contract battles** (25 December 2026) in a new campaign. A campaign that already runs stays at none until the player raises the option.
- **Real Journey Costs becomes a campaign option** (25 December 2026), off by default.
- **Units may ride in vehicles in campaign battles and co-op missions** (25 December 2026), once both have been played as a test. Enemy infantry that rides in its vehicles is the step after it.
- **Two of our own loan rules stay** (25 December 2026), though MekHQ has neither: the player can default only when the company has no money for the payment, and refusing the collateral counts like a broken contract.

## Gun emplacements are for look-up only

24 December 2026: "yes, look-up only for gun emplacements". This replaces the exclusion of 1 November 2026. The unit list finds them and each has a page. They cannot join a force, battle or campaign, and cannot be edited, compared or imported. The rule is `LOOK_UP_ONLY_FAMILIES` in `packages/engine/src/types/unit/UnitIndex.ts`.

Later the same day the owner also approved the 106 buildings and 32 handheld weapons as units to look up only, under the same rule.

## How screens read

- **Labels use Title Case:** buttons, tabs, headings, field labels and chips. Sentences stay in sentence case.
- **The ring of armor dots around a unit on the battle map shows only real damage** (25 December 2026). It is drawn in replays and in hosted matches without hidden information. It goes from local live battles, where it looked undamaged whatever had happened.

## Desktop app and windows

- **No backups in the desktop app.** 25 October 2026: "I would guess that we don't need to be making backups and just have things saved properly the first time inside the app ecosystem". On 22 December 2026 the owner chose "Remove, add export": remove the feature, add a plain "Export Data", and leave existing backup files alone. _Source:_ `PROGRESS.md` and `units.json`, `DESKTOP-DATA-OWN-2`, `DESKTOP-DATA-EXPORT-1`.
- **Several windows, one state.** 25 October 2026: "We should be able to open multiple windows and have the same state registered and available at all times to interact with different sections if needed. Not blocking". _An agent added:_ until it is built, a save from a window without the session token is refused with a clear reason and unsaved changes are kept. _Source:_ `units.json`, `ownerRuling20261025ReleaseBlockingSet`, decision 6.
- **An unsaved draft goes when its customizer tab is closed** (25 December 2026), after the app has asked about the unsaved changes. Built.
- **The browser's draft of a unit without unsaved changes may be deleted when the unit is closed** (25 December 2026). Only that unit's draft, and not while another window has it open.

## Customizer

- **An underweight 'Mech gets a warning, never an error** (25 December 2026). MegaMek has the same check and leaves it switched off. Built.

## Miniatures

- **How weapons sit on a body.** The owner's orientation rules are in the [connection plan](miniature-weapon-mounts.md#orientation-rules-the-owner-set), with their exact words in the [19 December record](audits/2026-12-19-miniatures-ship.md#the-owners-decisions).
- **No simple fallback pieces.** 19 December 2026: "Kill all the old fallbacks, they will never be used." _Source:_ `openspec/changes/artist-model-hotswap-no-procedural-fallback`.
- **Desktop downloads models in the background.** 28 December 2026: "We want the app to be small and then download the models to something like appdata in the background so it doesn't effect the usage of the app itself". "Lets also make sure everything is broken up such that we can easily start back up where we left off losing next to no downloaded assets and also checksum everything easily".
- **Model files leave this repository.** 19 December 2026: "Yeah we need to package the models elsewhere and then get a manifest and pull all the resources down to keep the install light enough to go fast". _Source:_ `docs/audits/2026-12-19-miniatures-ship.md`.
- **In a hosted match each player commands only their own 'Mech.** 24 December 2026, about two people on one side: "each player controls only their own, host can take over". The server refuses an order for a teammate's unit. Who plays the units of a player who drops out was answered again on 25 December 2026: see [a player who steps away](#joining-and-returning) and [an absent opponent's unit](#leading-and-going-back). The rule is in [`unitCommand.ts`](../packages/play/src/lib/multiplayer/unitCommand.ts). _Chosen by an agent:_ the host cannot take over a unit of the other side, because they would then see both hands; the owner commands again from the next phase; and one player cannot concede while a teammate still fights.

- **Which artist prints to use.** Four choices of 20 December and those of 21 December are in the [classic miniatures record](audits/2026-12-20-classic-miniatures.md).

## Splitting the repository

Answers of 22 December 2026. The result is described in [Packages](../packages/README.md).

- **One repository, four packages.** Only the 3D models have a repository of their own.
- **Unit and equipment data stays in this repository.** Decided again on 25 December 2026, now that the packages exist.
- **When a package may get its own repository.** All of these, measured over 60 days: at least 80% of the pull requests that touch it touch no other package; fewer than two breaking interface changes a month; its tests pass from a clean clone with nothing else present; something outside this app wants to use it. _From the plan the owner agreed to._

## Old records

- 22 December 2026: "go ahead and remove the old files of stuff, I'm sure there's a few things we haven't implemented yet tha we still need to consider, keep those and cleanup the reswt".
- The same day: "keep the core game logic as the documentation, whatever important rules you need to keep from openspec do so".

## Battle rules follow MegaMek

- 22 December 2026: "fix whatever you have to, we don't need to keep existing recordings, just recreate them afterwards". Ultra and rotary autocannons make one attack roll, initiative ties are rolled again and moving spotters follow MegaMek. Finished replays must still show what happened.
- **Skidding follows MegaMek.** 24 December 2026: a turn in the last hex rolls only if the unit then leaves the hex (`Entity.java:9512`). This replaces the instruction of 18 December 2026 to roll there too.
- **Impossible start hexes.** 24 December 2026: a unit whose start hex on a loaded board is impossible, such as deep water or the inside of a building, starts in the nearest allowed hex. For new battles only: the opening of a battle records the start hex (`startHex`), and a battle without it starts as before. Built.
- **Ghost Targets.** 24 December 2026: build MegaMek's advanced ECM option (`GhostTargetHelper.java`, `GhostTargetAction.java`, `ComputeTargetToHitMods.java:170-203`) as a battle option, off by default. Built.
- **No Sensor Ghosts or Intel Advantage.** 24 December 2026: remove these two unused battle modifiers. The 'Mech quirk `sensor_ghosts` stays.
- **Kept as built, though MegaMek differs.** 24 December 2026: a vehicle that fails to back over a level stays in its hex; indirect artillery is ordered in the weapon phase; Artillery Support is one Thumper with six shells, one a turn.
- **The computer keeps playing simply.** 24 December 2026: it gives no charges, implants, clubs or strikes on buildings. Players can.
- **Beast-mounted infantry has no Mount or Dismount.** 24 December 2026.
- **Piloting checks are rolled after every phase, as in MegaMek.** 25 December 2026. Finished replays stay as they were.
- **Laying charges and detonating stay hidden from the other side until they happen.** 24 December 2026.
- **A carried-off squad is captured.** 27 December 2026, "Captured, as MegaMek". A squad swarming a unit that flees leaves the map with it, captured (`TWGameManager.java:6411-6432`). In a campaign the owner of a captured squad has it back only by holding the field, and the side that captured it gets what captured units already give (MekHQ `ResolveScenarioTracker.java:610-680`). A squad on a unit that a skid or sideslip pushes off the map leaves with it too, but is not captured (`:4765-4775`): its owner always has it back, field or no field. Built.
- **A dropped player's units go to the host.** In co-op the host takes over the units of a player who leaves; the side does not concede. 22 December 2026, answered "also yes". The later answer on [a player who steps away](#joining-and-returning) also applies.
- **Replays and online matches draw mechs at their real size.** 22 December 2026, "yes".

## Rule sets, catalog values and quirks

Answers of 23 December 2026.

- **Total Warfare or MegaMek's Core rules: decided line by line.** "it will depend. Most of Megamech core rules are built such that it is easier to interpret by the rules engine, and we can probably make some customizations and edits such that it will fit into Total. Warfare's frame, but I want to preserve what we have today and go through line by line to figure out what disagreements there are and what we should do about it." Until a line is answered, its rule stays as it is. The lines are in [Rule sets](RULE-SETS.md).
  - Ammunition exploding in a 'Mech (lines 29 and 30), 24 December 2026: Total Warfare stays the standard; the milder Core rule is offered as a house rule.
  - Hip and leg damage (lines 57 and 58), 24 December 2026: Total Warfare stays the standard; the milder Core rule is offered as a house rule.
  - Narc (line 12), the pilot's seatbelt roll (line 48), water (lines 52 and 61) and charges at an immobile target (line 75), 24 December 2026: "A for all", so Total Warfare stays the standard and each Core rule is offered as a house rule. The same answer was given for lines where MekStation already follows Total Warfare only.
  - ATM damage groups (line 15), 24 December 2026: change to Total Warfare's groups of 5 points; the Core groups of 6 used until then are offered as a house rule.
  - Shooting while prone (line 4), 24 December 2026: change to Total Warfare, so a 'Mech on two legs needs both arms; Core's one-armed shooting is offered as a house rule.
  - ECM between two units (line 91), 24 December 2026: Total Warfare for everything, so every hex on the line counts; Core's "only the two ends" is offered as a house rule.
  - Artillery to-hit (line 9), 24 December 2026: Total Warfare stays the standard, +4 direct and +7 past 17 hexes; Core's +4 for every shot is offered as a house rule.
  - The last lines without an answer (5, 6, 17, 18, 22, 27, 45, 46, 49, 59, 76, 81, 85, 89 and 94), 25 December 2026: Total Warfare stays the standard, and each Core rule is offered as a house rule that is off by default. Line 76 needs no switch, because a charge is ordered after all moves.
  - A leg breached under water (line 105), 25 December 2026: Total Warfare stays the standard; Core's rule, that the leg counts as destroyed, is offered as a house rule that is off by default.
- **Wrong equipment catalog values are corrected to match MegaMek as they are found.** First a named list, then: "Yeah fix the catalog errors as you find them". Every old and new value is reported.
- **Three unit entries corrected, 27 December 2026,** approved for these three only. The Hatamoto-Kaeru HTM-35X and the Spindrift SDT-1A go from 4 jump MP to 0, as MegaMek counts their jets and they have none. The Uni ATAE-70 ArtilleryMech goes from two Thumpers to one, which is what its 15 critical slots hold; MegaMek 0.51.01.17 still loads two from the source file and gives BV 865, so MekStation's BV (822) differs from it.
- **Quirks always apply, and can be turned off.** "Usually quirks are just a thing that will always happen all the time. [...] go ahead and build in the ability for them to be disabled if somebody really wants to".
- **A shared game needs a game master.** "game master should probably be required, handing off combat to some kind of AI is not the best option right now but probably explore the possibilities". Replaced on 25 December 2026: with [nobody free to lead](#leading-and-going-back), the app referees. The design is in [Shared games](SHARED-GAMES-DESIGN.md).
- **Node 26.** "switch to 26", for the project and, next to Node 24, on the development machine.

Answers of 27 December 2026.

- **Seventeen unofficial field guns are added to the catalog,** with the ammunition they lacked and MegaMek's values: "Add all 17". No other records.
- **Precision rounds for AC/5, AC/10 and AC/20 are added:** "Add all three".
- **A 'Mech with a Partial Wing shows its jets and its total jump:** "Show jets and total". The printed sheet follows MegaMekLab; atmosphere and damage stay out of the editor.
- **Armor-piercing autocannon rounds come as many to the ton as in MegaMek:** 36 for the AC/2 and 16 for the AC/5, not 22 and 10. Their Battle Value is MegaMek's too, 5 and 9 a ton.

## Building MekStation

Answers of 24 December 2026.

- **The Nightly runs once a night again,** at a quiet hour.
- **GitHub stays on the Free plan.**
- **The largest code files are split after the landing** (#4007), in one go, when no other work is open.
- **Junk found by the code audit is removed in small steps by type,** unused code first. Miniature files stay untouched.

Answers of 25 December 2026.

- **Faster campaign saves keep the check for damaged data** (#3972), even if they gain less speed.
- **The match server is loaded only when somebody plays online.** Built.
- **A sign-in token issued later than it expires is refused.** Built.
- **Joining a lobby keeps the sign-in while the page changes:** the token, never the password, in this tab's storage only, from just before the change, and no longer than the token is valid. Known limit: if the server is gone at that moment, the token stays in the tab until the lobby is opened again or the tab is closed. Built.
- **Copied sign-in and permission code is joined** without a change in behavior, in a pull request of its own with a separate review. Built.
- **Unused sign-in, permission and migration helpers are removed, and so are the unused vault versions and public routes.** Their table and data stay. Built.
- **Finished migrations may be tidied** if every old database still ends the same. Built once, for the database clean-up (#4035); the yes covered that change only.
- **The clean-up job may delete GitHub's build caches of finished branches.** Built.
- **Saved games live in the project's own `data` folder,** so a new build no longer deletes them. Built.
- **Three steps may be made faster:** creating a campaign, launching a contract battle and accepting a generated opponent.
- **Small faults come first, then the work the owner has answered.** No new searches for faults or ideas for now.
- **The 58 old branches that were never merged stay for now.**
- **Type-only imports in all of `src/`** (`verbatimModuleSyntax`, about 700 files) may be written by a tool at the very end, after the large files are split, when no other work is open.
