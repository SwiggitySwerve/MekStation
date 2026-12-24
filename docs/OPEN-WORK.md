# Open work

This is the list of things MekStation does not do yet and that a player or developer would still want. It was made on 22 December 2026 by reading the old roadmap, audits, council notes and archived changes and checking each item against the code at `718d1917c`. Finished and replaced plans are left out.

Take an item off when it is built. Add one when you leave something undone.

**Reading an old source.** The records were deleted after this list was made. Read one with `git show 718d1917c:<path>`. "Roadmap ledger" below means `openspec/planning/2026-09-12-roadmap-completion/units.json`; its narrative is `PROGRESS.md` beside it.

**See also.** [Owner decisions](OWNER-DECISIONS.md) · [Campaign house rules](CAMPAIGN-HOUSE-RULES.md) · [Reusable miniature weapon connections](miniature-weapon-mounts.md)

## Playing together

- **Shared games between devices.** Any device starts a game, every device keeps the record and helps others catch up, and a game master leads. Step 1, the signed record of a battle, is built. Next is joining from another computer at home; its list is in [Shared games between devices](SHARED-GAMES-DESIGN.md#what-step-2-needs). Today peer-to-peer play is switched off: the public connection servers it used are gone and battles do not stay in sync. The server answers only its own computer. _Where:_ `packages/play/src/lib/multiplayer/modeAvailability.ts`, `src/lib/p2p/types.ts`, `packages/server/src/lib/api/sameHostGuard.ts`, `packages/server/src/lib/server/multiplayerHttpServer.js`.
- **More than two players in one co-op battle.** Every player can bring a force, but a battle has two deploying seats; the others stay in Command HQ. _Where:_ `TACTICAL_PLAYER_SLOTS`, used by `coopLaunchReadiness` in `packages/play/src/lib/campaign/coop/coopMissionLaunchAttempt.ts`.
- **A co-op launch survives a host reload.** The launch attempt is held in memory. If the host reloads before the first checkpoint, the players have to start again. _Where:_ the co-op launch path under `packages/play/src/lib/multiplayer/server/`. _Source:_ `docs/audits/2026-12-15-phase-5-recovery.md`, "Co-op preview limits".
- **A few hosted battles still need the host's browser.** The server puts a finished co-op battle on the campaign itself, once per match id. It cannot do so for a campaign without a shared log or for a battle with a unit the roster does not hold; the host's page records those. Salvage and repair orders follow with the next campaign day. A mission closed without an ending records nothing, and no screen shows that a result is still pending. _Where:_ `packages/server/src/lib/multiplayer/server/coopBattleSettlement.ts`, `src/stores/campaign/coopMissionOutcomes.ts`.
- **A guest sees a new force only after reopening the page.** The host can add forces and move units on the Forces page; a guest's force list is read when a page opens. _Where:_ `useMissionForces.ts` in `src/pages-modules/gameplay/campaigns/`.
- **The host's count of members who reviewed the rules is not live.** It changes after Refresh Rules or when the page opens again. _Where:_ `useSharedBattleRules` in `src/components/campaign/coop/`.
- **Player names do not survive a server restart.** The names shown for seats and players are kept in the server's memory from sign-in; after a restart they return when each player signs in again. _Where:_ `getDefaultPlayerStore` in `packages/play/src/lib/multiplayer/server/InMemoryPlayerStore.ts`.
- **What fog of war still gives away.** An unseen unit's design, a fighter's heat sinks and the type of a vehicle's critical hits still reach the other player.
- **Hidden information in shared battles.** A match with fog of war is refused (`fog-projection-unavailable`) until every viewer can be sent only what they may see. _Where:_ `packages/server/src/lib/multiplayer/server/fogMatchAdmission.ts` and `projection/`. _Source:_ roadmap ledger, `fogRestorationRegistration20261018`. The owner has said [how fog should reveal information](OWNER-DECISIONS.md#campaign-and-shared-play). Still to be asked, with the recommended answer:
  - Do allies share sight? Yes.
  - When a unit nobody has seen is destroyed, may its name be shown? No.
  - What does a first contact show? The specification's open and rough levels.
  - How long does last-known information stay? Until contradicted, marked as old.
  - What do spectators and the GM see? Public facts only, and everything.
  - May the GM reveal something by hand? Yes, and it is recorded.
  - Fix first: an indirect-fire event from a visible attacker names its spotter even when the spotter is hidden.
- **GM rewind in a live match.** The code exists but the combat journal it depends on is switched off, so a GM's rewind finds no history on a live match. Still to do: record every battle in the journal, rebuild fog, hidden choices and dice for each viewer on a separate branch before switching to it, refuse orders for the old branch, and prove a restart after a rewind. _Where:_ `matchJournalAuthority.ts` and `history/` in `packages/server/src/lib/multiplayer/server/`. Six browser tests marked as expected failures (`E2E-40` to `E2E-44` and `E2E-76`) go red the day it works.
- **Correct a battle that already counted.** The GM cannot replace a battle's result once the campaign has applied it. The campaign would have to replay from that point, withdraw missions and forces that no longer fit, and apply the replacement once only. Players should then see what replaced what. The code is partly written and nothing runs it. _Where:_ `CampaignRetroactiveCorrectionCommit.ts` in `packages/server/src/lib/campaign/rebuild/`, `CoordinatedOutcomeCorrectionRun.ts` in `packages/server/src/lib/multiplayer/server/history/`, `src/components/multiplayer/MatchHistoryLineage.tsx`.
- **Play ten co-op scenarios in a row with drops, restarts and corrections.** The 80 acceptance scenarios are listed, but not all pass, and nobody has played the long run. _Where:_ `scripts/qc/gm-two-player-acceptance-gates.cjs`.
- **Go back to an older version after a history correction.** Nothing proves that an older build keeps, or refuses to touch, a match with corrected history. _Where:_ `packages/server/src/lib/events/journal/`.
- **Player profiles survive a restart.** Local seats are saved but profiles live only in memory. _Where:_ `packages/play/src/lib/multiplayer/server/InMemoryPlayerStore.ts`. _Source:_ roadmap `PROGRESS.md`, `CF-SMOKEA1`.
- **Guests see the hiring market.** The host now decides the hire and its price, but guests cannot see the offers and the host cannot decline one.
- **Several windows showing the same campaign.** The owner asked for this and said it blocks nothing; see [Owner decisions](OWNER-DECISIONS.md#desktop-app-and-windows). Today only the window holding the session token can save.
- **Host controls still follow the saved campaign.** A profile that does not host a co-op campaign no longer reads "Host", but it still gets the GM Ledger link, End Session and the host review surface from the record's `coopSession.mode`. _Where:_ `canUseCampaignGmControls`, `CoopSessionControls.tsx`, `CampaignCoopRouteSurface.tsx`; `useHostsCoopSession` already answers who hosts.
- **Clear out expired lobbies and old matches.** Nothing removes them. Removing a match removes its replay, so choose how long to keep them first. _Where:_ `pruneExpiredMatches` in `packages/server/src/lib/multiplayer/server/DurableMatchStore.ts` has no caller.
- **Keep a player's match history.** `recordMatchParticipation` in `InMemoryPlayerStore.ts` has no caller.
- **Reconnect a campaign by itself.** After a dropped connection or a server restart each player has to reload. The recovery for a closed socket runs only with the "applied view" receipts, which no server turns on. _Where:_ `socket.onclose` in `packages/play/src/lib/campaign/coop/campaignSyncTransport.ts`, `installApplicationReceipts` in `CampaignHostRegistry.ts`.
- **Share chosen items with a peer.** No screen chooses which units, pilots or forces to share, or imports them from a peer. Peer-to-peer play is switched off; the connection code stays. _Where:_ `src/lib/p2p/`, `src/components/settings/P2PSyncSettings.tsx`.
- **Read a shared campaign offline.** The server part for a guest's copy exists (`src/pages/api/campaigns/[id]/replica-sync.ts`); no screen uses it.

## Campaign

- **Campaign options not on the Options page.** Thirty saved options have no control, because what they steer is missing or incomplete. Add each to the page with the system it needs. _Where:_ `packages/engine/src/types/campaign/options/workingOptions.ts`, `packages/engine/src/types/campaign/CampaignOptions.ts`.
  - Injuries, doctors and pilot death: `medicalSystem`, `healingWaitingPeriod`, `useRandomInjuries`, `pilotDeathChance`, `autoEject`, `allowPilotCapture`.
  - Birth dates, service time and secondary roles: `retirementAge`, `trackTimeInService`.
  - Experience awards and edge: `xpPerMission`, `xpPerKill`, `useEdge`.
  - Commanders (nobody can be named one yet) and awards: `turnoverCommanderImmune`, `requireForceCommanders`, `autoAwardConfig`.
  - Contract battles: `useCombatTeams`.
  - Force rules that forbid instead of warn: `maxUnitsPerLance`, `maxLancesPerCompany`, `enforceFormationRules`, `allowMixedFormations`.
  - A parts list to order from, in place of a typed name: `techLevel`, `limitByYear`, `allowClanEquipment`, `useFactionRules`.
  - Campaign rules inside a battle: `trackAmmunition`, `useAutoResolve`, `autoResolveCasualtyRate`.
  - Nothing to build: `startingFunds` is spent when the campaign starts, `maxLoanPercent` has no rule in MekHQ, and dates already follow the reader's own format (`dateFormat`).
- **Planet ratings.** Finding parts counts the planet where the campaign turns it on, but the star map has no technology, industry or output ratings, so every planet takes MekHQ's rating for one nobody has rated. _Where:_ `packages/play/src/lib/campaign/acquisition/planetaryModifiers.ts`, the starmap seed.
- **The other medical systems.** Only the standard medical rules can be used. The advanced and alternate ones are unfinished (every doctor counts as Medicine 70, nobody has a Body score), so the Options page does not offer them. _Where:_ `advancedMedical.ts` and `alternateMedical.ts` in `packages/play/src/lib/campaign/medical/`.
- **Turnover without five of MekHQ's reasons.** Fatigue, management skill, unit rating, origin and family do not count, because no such systems exist here. _Where:_ `packages/play/src/lib/campaign/turnover/modifierRegistry.ts`.
- **Gravity of a contract battle.** The star map has no gravity for a planet, so every contract battle rolls one between 0.2 and 1.5 G; MekHQ takes the planet's. Its temperature and atmosphere do nothing in a battle yet. _Where:_ `generateRandomConditions` in `packages/play/src/lib/campaign/scenario/scenarioConditions.ts`.
- **Look closer at the timeline.** Nothing shows why an event happened, compares two moments or saves a search. _Where:_ `src/components/audit/timeline/`.
- **A GM's time jump does less than playing the days.** It runs only repair progress, contract payments, pay and costs, and the markets: no healing, contract battles, contract events or morale. A chosen destination moves the company there at once, with no travel time. It should show every effect of the clock change, travel and deadlines included. _Where:_ `timeCascadeProcessors` and `applyTravelDestination` in `packages/play/src/lib/interventions/GmTimeCascadePreview.ts`.
- **Contract terms, the rest.** Compensation for units lost in battle (steps 9 and up of the support term) is not paid, no employer units join a battle under House command, and no term is marked non-negotiable. A co-op host signs an offer as it stands: the campaign server has no command to change one. _Where:_ `packages/play/src/lib/campaign/contracts/contractTerms.ts`.
- **Faction standing, the rest.** The barracks, resupply, support point, command circuit, outlaw, batchall, unit market and recruit effects are tables only: a campaign has no faction of its own. Regard with another faction is not capped at Friendly as in MekHQ. An employer that outlawed the company refuses a co-op guest but not the host (`CONTRACT_MIN_STANDING`). _Where:_ `packages/play/src/lib/campaign/factionStanding/`.
- **Prisoners.** Missing: MekHQ's over-capacity warning (free or execute) and capacity from security forces (it is a fixed 100), events that only show a notice or ask for a choice, prison-break scenarios, Clan bondsmen, Kurita seppuku and Clan defection odds. Co-op cannot recruit a prisoner and nobody's own pilots are captured there, and a co-op guest does not see the prisoners. _Where:_ `packages/play/src/lib/campaign/prisoners/`.
- **Mission tree.** Finishing a mission does not unlock or branch to another. _Where:_ `src/stores/campaign/useMissionsStore.ts`.
- **Small campaign controls that are missing.** Warn about uneven Battle Value in a force. _Where:_ `packages/server/src/services/forces/ForceService.validation.ts`.
- **Wider unit market.** The market offers 90 well known Inner Sphere 'Mechs, or 43 Clan ones to a Clan company, each from the year it was built. It has no faction unit tables, vehicles or aircraft, no factory or black market, and co-op campaigns cannot trade. Only 'Mechs can be sold, and 8 of the 4,263 'Mechs have a part without a price, for which a sale pays nothing: four mix internal structures, and MegaMek has no price for the RISC laser pulse module (three) and the chain drape (one). Seven kinds of ammunition are priced in the cost code because the catalog has no record of them. _Where:_ `packages/play/src/lib/campaign/markets/unitMarketDesigns.ts`, `packages/engine/src/lib/unit-cost/`.
- **Parts broken by bad maintenance.** A very bad check costs a unit armor or structure in one place. MekHQ checks every part on its own and can also break a weapon or take away a whole location. _Where:_ `packages/play/src/lib/campaign/maintenance/`.
- **A fuller star map.** Travel works, but the map has 40 systems; the full Inner Sphere data set has 3,359. There is also no overview, keyboard zoom, contested systems, borders or jump lines, and the travel preview does not name the campaign systems a journey affects. _Where:_ the starmap seed used by `starmap.tsx`.
- **Solo campaign days.** Days between missions on the Solo desk cost pay, upkeep and loan repayment. They do not run markets, events, turnover or maintenance checks: an order shows its result before the player accepts it, so a step that rolls dice needs a way to say so first. _Source:_ `docs/audits/2026-12-19-solo-two-missions.md`.
- **Getting back into your own campaign.** Losing the browser's owner credential locks the owner out, with no recovery route. Any route must not hand the campaign to someone else. _Where:_ `packages/server/src/lib/campaign/authority/soloAuthority.RULES.md`.

## Battles and rules

- **"Custom objective" as a victory condition.** No battle can judge it, so new encounters do not offer it; a saved one shows what decides it instead. It needs someone to say when it is met. _Where:_ `unjudgedVictoryNote` in `packages/engine/src/types/encounter/EncounterInterfaces.ts`.
- **Quick Game scenario types and battle modifiers.** Every type is won by destroying the enemy force; bases, convoys and exits are not judged. Reinforcements, Artillery Support, Ambush, Sensor Ghosts, Intel Advantage and Battered Force are not offered, because no battle applies them. _Source:_ `packages/engine/src/constants/scenario/modifiers/`.
- **Victory points at the turn limit.** A battle can be decided by damage dealt; there are no victory points. _Where:_ `packages/engine/src/utils/gameplay/turnLimitOutcome.ts`.
- **Battle conditions still missing.** Air pressure and temperature are not offered in setup, and extreme gravity asks for no piloting roll when a unit moves faster than its normal MP (MegaMek `TWGameManager.java:29907-29945`). _Where:_ `src/components/gameplay/BattleConditionsControls.tsx`.
- **Withdrawing units a player controls.** The screen says a unit is withdrawing, but the player moves it; nothing makes it head for its edge. _Where:_ `packages/engine/src/utils/gameplay/morale/withdrawalProcessing.ts`.
- **Gaps left in physical weapons.** A chain whip cannot grapple an arm (`TWGameManager.java:14642`), tools do no extra damage to buildings (`TWGameManager.java:29626`), a lance does not pierce an aircraft, a club hit does not take a VTOL's rotor off and the simulator lets a quad punch. _Where:_ `packages/engine/src/utils/gameplay/physicalAttacks/`.
- **Orders a player cannot give.** Called shots, and picking up or throwing objects. The rules for most exist. _Where:_ `packages/engine/src/engine/InteractiveSession.actions.attackTypes.ts`, `packages/engine/src/utils/gameplay/groundObjectActions.ts`.
- **Gaps left in ECM, shutdown and Dodge orders.** A unit cannot shut down while airborne. _Where:_ `packages/engine/src/utils/gameplay/unitOrders.ts`.
- **Active probes do nothing.** MegaMek's default options give them nothing to act on here: the relief when shooting through woods is an option, the standard rules give no smoke relief, and there are no hidden units, ghost targets or sensor detection. _Where:_ `packages/engine/src/utils/gameplay/electronicWarfare/fromUnits.ts`, `packages/engine/src/utils/gameplay/toHit/environmentModifiers.ts`.
- **Switched gear in the simulator.** The simulator never charges a capacitor, switches a Blue Shield, stealth armor, ECM or a vibroblade, or dodges, so it has none of their heat, damage or risks. The computer in a player's, hosted or campaign battle does. _Where:_ `packages/engine/src/engine/aiGearOrders.ts`, `packages/engine/src/simulation/runner/`, `packages/engine/src/utils/gameplay/equipmentSwitch.ts`.
- **Aircraft fly like ground units.** Fighters use no fuel, never change altitude or thrust and drop no bombs. There are no dogfights or space battles. An out-of-control aircraft takes +2 to its attacks but loses no altitude, does not drift at random and still moves as its player orders. _Where:_ `packages/engine/src/engine/adapters/CompendiumAdapter.aerospace.ts`, `packages/engine/src/utils/gameplay/aerospace/`.
- **Infantry and battle armor cannot join a battle.** Their combat rules exist, but no battle accepts them. Sixteen pilot abilities wait for them: the prosthetics (`pl_*`), the single-sense and gas implants, Suicide Implants, Foot Cavalry and Urban Guerrilla. _Where:_ `packages/engine/src/types/unit/CombatUnitFamily.ts`; the rules are `packages/engine/src/utils/gameplay/infantry/` and `battlearmor/` beside it.
- **Laying and showing mines.** Only Quick Game's Minefield modifier lays mines: encounters, campaign battles and hosted matches cannot. Mines that have gone off are not drawn on the map, and a hosted player's app would receive hidden fields. A unit keeps moving after a blast, falling in a mined hex sets nothing off, and inferno, EMP and vibrabomb mines do nothing to vehicles. In the simulator a blast rolls no critical hits. _Where:_ `packages/engine/src/utils/gameplay/minefields/`, `packages/engine/src/simulation/runner/phases/movementMines.ts`.
- **Autocannon rate-of-fire leftovers.** The computer ignores Sandblaster when it picks a rate, and Edge cannot reroll the roll that jams the gun. A Rotary's crew stands still to clear it, where MegaMek lets the unit walk. The Enfield END-6J-EC's prototype Ultra fires as an ordinary Ultra AC/10. Rapid fire with a plain autocannon is an unofficial option and not offered. _Where:_ `autocannonModes.ts` and `autocannonJam.ts` in `packages/engine/src/utils/gameplay/`, `packages/engine/src/simulation/ai/`.
- **Aimed shot leftovers.** Only 'Mechs can be aimed at, not vehicles or VTOLs (`Tank.java:1367`, `VTOL.java:223`). All of a unit's shots at one target share one aim. The computer aims at the center torso of an immobile 'Mech and never uses a targeting computer to aim. A campaign battle saved before turns were taken one by one offers neither aim nor rates of fire. _Where:_ `packages/engine/src/utils/gameplay/aimedShots.ts`, `packages/engine/src/simulation/ai/BotPlayer.ts`.
- **More ways to walk backwards.** A backward move goes backwards from start to end: a unit cannot mix steps forward and backward in one move. The option that lets a unit back up or down a level, and the Power Reverse quirk of some vehicles, which may back away at a run, do not exist. _Where:_ `packages/engine/src/utils/gameplay/movement/backwardMove.ts`.
- **Special rules for some equipment.** Anti-armor rounds have no ammunition record, so nobody can load them. An armor-piercing round gives aircraft its +1 to hit but no critical, hardened and Ferro-Lamellor armor still reduce its damage, and the computer player does not weigh the +1. The melee preview leaves out the 4 points spikes take off a blow. Only 'Mechs may switch radical heat sinks on or dump ammunition, and a unit that is dumping can still call a walk a run. Ammunition is dumped from a moving or fighting unit's orders, but not while it chooses its shots, and dumping under water has no effect of its own. A damaged radical heat sink system can add its heat one turn early. Each rule has a line in [Rule sets](RULE-SETS.md). _Where:_ `gameState/ammoDump.ts`, `radicalHeatSinks.ts`, `equipmentSwitch.ts` and `toHit/` in `packages/engine/src/utils/gameplay/`, `isAmmoDumpCommand` in `src/components/gameplay/TacticalActionDock/commands/facingCommands.ts`.
- **Gaps left in shields.** The computer player and the simulator never raise a shield, so theirs hang out of the way: they stop hits on their own arm only. No screen shows how much a shield can still take. _Where:_ `packages/engine/src/utils/gameplay/shields.ts`, `packages/engine/src/engine/aiGearOrders.ts`.
- **Impact and reflective armor.** Halved damage is built for 'Mechs' and vehicles' hits. Not built: the +1 when a location is breached, damage from area attacks, aircraft and ProtoMechs. The check whether plasma heat gets through uses the damage before it is halved. _Where:_ `packages/engine/src/utils/gameplay/damage/specialArmor.ts`.
- **Blade, kick and punch gaps.** The bonus critical hit of a retractable blade is missing. Kicks and punches are offered against a target behind the unit, the melee preview offers a quad punches, and a quad kicks with its rear legs where MegaMek uses the front ones. _Where:_ `packages/engine/src/utils/gameplay/physicalAttacks/`.
- **Falling onto another unit while walking.** Only a unit that is shoved off a ledge can hit the unit below. One that loses its footing between two hexes falls in its own hex. _Where:_ `packages/engine/src/utils/gameplay/fallOnUnit.ts`, `gameSessionMovementTerrain.ts` beside it.
- **What one arm or no arm means for a prone 'Mech.** It fires every weapon, even the ones on the arm that props it up. _Where:_ `packages/engine/src/utils/gameplay/attackLegality.ts`.
- **Clear out an opponent that Generate Scenario replaced.** Using a second generated scenario on an encounter leaves the first force and its pilots in the player's lists. Nothing marks them as generated or shows that the player has since changed them or used them elsewhere, and those must be kept. _Where:_ `src/pages-modules/gameplay/encounters/applyGeneratedScenario.ts`.
- **Weak or empty weapons in the simulator.** A battle there records no weapon damage or range, so only destroyed or jammed weapons can cripple a unit. _Where:_ `packages/engine/src/utils/gameplay/crippledUnit.ts`.
- **Enemy forces for more factions.** Only Lyran Commonwealth, Draconis Combine (Late Succession Wars), Federated Suns, Clan Wolf (Clan Invasion) and Pirates have a unit list, so the other eight factions are not offered. The repository holds no data on which faction fields which unit. _Where:_ `packages/engine/src/constants/scenario/rats/`.
- **Arrow IV and other artillery.** No artillery fire exists. The Long Tom artillery piece is left out of a unit's battle weapons, its shells still aboard; Sniper and Thumper pieces are offered as direct-fire guns with their map-sheet ranges read as hexes. _Where:_ `packages/engine/src/utils/gameplay/indirectFire.ts`, `packages/engine/src/engine/adapters/CompendiumAdapter.weapons.ts`.
- **Check the rules against the published books.** The app follows a pinned MegaMek revision. No one has compared the results with the printed editions and errata. The gyro step and patchwork armor on fixed-wing units are not measured against MegaMek either.
- **Remaining piloting-roll and phase-damage differences from MegaMek.** There is no sprint order, so its three piloting rolls are missing. MegaMek also resets a unit before turn 1; that was turned down because it changes recorded results. The simulator moves and fights hand to hand one unit at a time, all of one side first, without initiative; changing that means initiative and alternation in its turn loop, melee split into declaring and resolving, and new recordings. _Where:_ `packages/engine/src/simulation/runner/`, `packages/engine/src/utils/gameplay/perTurnUnitFields.ts`.
- **Pilot abilities that wait for a missing system.** They are no longer offered; a pilot who owns one keeps it and sees why it does nothing. Besides the infantry ones: artillery (Oblique Artilleryman), bombing (Golden Goose), aircraft maneuvers (G-Tolerance and Edge for altitude loss, nuclear criticals and lost cargo), aircraft lucky hits and fuel explosions (two Edge abilities), sensors (Sensor Geek), mines laid in an encounter (Eagle Eyes), lifting (Heavy Lifter), choosing a pilot's target in battle (Blood Stalker), a force commander (Combat Sense, Combat Paralysis) and vehicles kept out of woods, rough and rubble (Cross-Country). Remove `missingSystem` from an ability when its system arrives. _Where:_ `packages/engine/src/lib/spa/catalog/`, `SPA_MISSING_SYSTEM_LABELS` in `packages/engine/src/types/spa/SPADefinition.ts`.
- **Pilot abilities with gaps in battle.** A player cannot choose to swing with both hands (Zweihander) in a hosted or campaign battle; the computer can. The simulator rolls no initiative, so abilities and implants that help initiative do nothing there, and a pilot who is not a Street Fighter still charges after shooting. _Where:_ `packages/play/src/lib/multiplayer/gameIntentMap.ts`, `packages/engine/src/simulation/runner/phases/physicalAttackTurn.ts`.
- **The hosted match screen cannot choose a saved pilot.** A hosted unit can carry pilot abilities, but the create form takes only a typed pilot name and two skills, so abilities arrive from co-op missions and direct API calls only. _Where:_ `src/components/multiplayer/CreateMatchForm.tsx`, `packages/play/src/lib/multiplayer/matchRosterPresets.ts`.
- **Battle armor swarm and leg attacks.** The damage rules exist, but no command or computer player starts either attack. A squad's stealth or mimetic armor also never makes it harder to hit. _Where:_ `squadFire.ts`, `stealth.ts` and `swarm.ts` in `packages/engine/src/utils/gameplay/battlearmor/`.
- **Physical attacks for other unit types.** ProtoMech attacks, infantry laying explosives, and ramming by aircraft or a converted LandAirMech do not exist. _Where:_ `packages/engine/src/utils/gameplay/physicalAttacks/types.ts`, `packages/engine/src/utils/gameplay/protomech/`.
- **Choose a C3 network.** The battle links C3 units by itself, and only when a side can form one clear network. With several masters, too many units or two kinds of C3, nobody is linked, and no screen lets the player decide. _Where:_ `packages/engine/src/utils/gameplay/c3Network/`.
- **Vehicles slide and crash.** Only Mek-type units skid. Hover, VTOL and WiGE sideslips are never rolled, and there are no sea mines. _Where:_ `packages/engine/src/utils/gameplay/movement/skidPsr.ts`.
- **Shoot at a hex or a building.** A weapon can target only a unit, so nobody can burn woods or bring down a building on purpose.
- **Pushing a unit into a landed DropShip.** A push looks only at the ship's centre hex, not at the six hexes around it. _Where:_ `packages/engine/src/utils/gameplay/physicalAttacks/displacementValidationCore.ts`.
- **Six GM battle corrections.** Position, damage, heat, initiative, rescue and objective edits stay disabled until each writes an event, because the next event would erase them.
- **RISC laser pulse module leftovers.** The simulator never chooses Pulse mode, and Edge cannot reroll the 2 that blows the module up. _Where:_ `packages/engine/src/utils/gameplay/riscPulseModule.ts`.
- **Missile choices.** The player cannot choose LRMs or SRMs for an MML's direct shot, and iATMs have no indirect fire or special rounds.
- **Guns that explode only at times.** A gun lost to a critical on a fighter never explodes, nor does an unfired B-Pod or M-Pod. In the simulator a Hyper-Velocity autocannon does not blow up on an attack roll of 2. _Where:_ `packages/engine/src/utils/gameplay/weaponExplosion.ts`, `attackRollExplosion.ts` beside it.
- **TAG and Narc leftovers.** No catalog unit carries semi-guided LRMs, and no screen lets a player load them or pick which iNarc pods to fire. Copperhead, homing Arrow IV and laser-guided bombs do not use TAG. An ordinary indirect shot at a tagged target still pays for a spotter that attacks (`ComputeToHit.java:1694-1699`), and a unit that both tags and spots still takes +1 for spotting (`ComputeAttackerToHitMods.java:216`). In the simulator a Nemesis pod takes the whole shot, with no second roll at the first target, and the computer player's estimates leave out semi-guided relief, haywire pods and explosive pods. _Where:_ `packages/engine/src/utils/gameplay/designatorMarkers.ts`, `packages/engine/src/utils/gameplay/toHit/semiGuidedTagModifiers.ts`.
- **Shared equipment is listed as Inner Sphere.** MegaMek gives about 270 items, for example the machine gun, to both technologies; the catalog and its loader call them Inner Sphere, so a Clan 'Mech's equipment list hides them behind "hide unavailable". _Where:_ `packages/engine/src/services/units/EnumParserRegistry.ts`. Cruise missiles keep damage 0 until artillery is built.
- **Melee and movement in the simulator resolve one unit at a time.** Only its weapon phase resolves together, as MegaMek does.
- **Two tactical settings are missing.** `autoCycleActiveUnit` is saved but never read and has no control. The map also never centres on the unit that becomes active. Build or remove them. _Where:_ `src/stores/useTacticalSettingsStore.ts`.
- **Damage feedback for every unit type.** Floating damage numbers, the critical-hit burst and the pilot-wound flash appear only on BattleMechs. Nothing announces critical hits, explosions or destruction to a screen reader. _Where:_ `src/components/gameplay/UnitToken/`, `src/utils/accessibility.ts`.
- **Find things on the map faster.** Click the "pending" count to jump to the next unit that must act, click a log entry to centre on its unit, and put your own pins on hexes. _Where:_ `src/components/gameplay/TacticalTurnRail/`, `onRowFocus` in `EventLogDisplay.tsx`.
- **A right-click menu on the map.** Right-clicking a hex or a unit offers no orders. _Where:_ `src/components/gameplay/HexMapDisplay/`.
- **Show a map preset's real terrain.** The skirmish preview paints a preset in one terrain, while the battle mixes several. _Where:_ `src/components/gameplay/DeploymentZonePreview.tsx`.
- **Copy an encounter or a force.** The server and the stores can; there is no button. _Where:_ `src/stores/useEncounterStore.apiActions.ts`.
- **Campaign and PvP tabs in the replay library.** Always empty: only Quick Game and encounter battles are saved there, and campaign battles are not filed as such. _Where:_ `packages/server/src/lib/replay-library/persistEncounterGame.ts`.

Smaller known limits are written beside the code in its `*.RULES.md` files: heat, line of sight, terrain cover, cluster weapons, ProtoMechs, vehicles, quirks and pilot status.

## Units, sheets and designs

- **Quirks that still do nothing.** Every other quirk works; these need a rule or an order the battle does not have yet, and the unit page says they have no effect. MegaMek itself gives many others no effect. _Where:_ `WITHOUT_EFFECT` in `packages/engine/src/utils/gameplay/quirkModifiers/catalog.ts`.
  - Improved Sensors (201 units): an active probe does nothing in a battle.
  - Exposed or Protected Actuators (about 410): only leg and swarm attacks ask about them, and no player can order those.
  - Searchlight (153): a battle has no searchlights.
  - Hyper-Extending Actuators (144): arms cannot be flipped to the rear.
  - Difficult Ejection (100): ejecting takes no roll.
  - Ammo Feed Problem and Static Ammo Feed (41 weapons): a player's battle has no weapon jams.
  - Non-Standard Parts and Ubiquitous: a campaign does not price spare parts by unit.
  - Power Reverse (vehicles): a unit cannot move backward at running speed.
  - Directional Torso Mount works, but a hit never jams the mount in place, and the computer never turns one.
  - Overhead Arms work, but the computer does not count the extra height when it looks for a target.
  - Oversized works, but the +1 to its piloting roll when it enters a building is missing.
- **Quirks the customizer cannot add.** Obsolete and the all-round torso mount need a year or a location, so it can only remove those. On a vehicle or aircraft it adds unit quirks but only shows and keeps weapon quirks; removing or moving the weapon does not move its quirk. Battle armor, infantry and ProtoMechs keep their quirks unseen, because saved ones cannot fight. _Where:_ `designQuirks.ts` and `designQuirkRules.ts` in `packages/engine/src/utils/serialization/`.
- **Share a design with a link.** A link cannot reach another computer, because the server answers only its own, so none is offered; the Share page points to the design's file. Build it with shared games between devices.
- **Capital ship record sheets.** Auxiliary rule sheets and exact PDF appearance are also unchecked. _Where:_ `packages/engine/src/services/printing/recordsheet/RULES.md`.
- **Folders inside folders, and folders for pilots and forces.** The server keeps both; the Custom Units page makes one level of folders, for designs only. _Where:_ `src/components/units/folders/`, `src/pages/api/vault/folders/`.
- **Show how an infantry platoon's Battle Value is made up.** Other unit types have a breakdown. _Where:_ `src/components/customizer/infantry/InfantryCustomizer.tsx`.
- **Drag equipment by touch.** Dragging needs a mouse; tapping to place works. Low value.
- **Import every published unit correctly.** Most units match MegaMek. Known gaps, last measured on 10 November 2026, so measure each again first:
  - DropShips and other capital ships cannot be imported from a file, only read in the catalog.
  - Quirks are never printed on a record sheet.
  - 607 units with mixed technology are listed as Inner Sphere, and five DropShips lose the Mixed label.
  - Seven torpedo launchers and the Orion ON1-H's primitive AC/10 use the ordinary launcher and gun records.
  - Some designs cannot be exported to MTF because the exporter does not know their armor (prototype ferro-fibrous, ballistic-reinforced, anti-penetrative ablation). Weapon quirks and some armor locations are lost on export. A ProtoMech's exported file loses its armor type and its electric discharge armor.
  - Fixed and pod equipment on OmniMechs is recorded for each unit, not for each mount, so 281 designs show pods as locked.
  - Weight rules still missing: the support hydrofoil 100-ton limit, support vehicles under 1 ton, five heat rows on fixed-wing support craft, and support armor slots. Vehicle armor rounding and trailer engines are not compared with MegaMekLab.
  - A crew of several people can be printed but not edited or saved.
  - Whether a design may mix technologies is not checked against MegaMek.
  - Comparing all 4,263 'Mechs' critical slots after a save and reload is not done. Eleven tripods had no centre-leg slots.
  - An unknown, non-empty equipment block in a vehicle file is ignored without a message.
  - An install from before 3 November 2026 can lack three record-sheet templates and says nothing. _Where:_ `scripts/mm-data/check-assets.mjs`.

  _Where:_ `packages/engine/src/services/conversion/`, `packages/engine/src/services/units/`, `src/services/printing/`.

- **More custom designs in combat.** Saved two-legged BattleMechs, vehicles and aircraft can fight in Quick Game and in an encounter. Still missing:
  - Vehicles with six armor sides, battle armor, infantry, ProtoMechs and four-legged, three-legged or LAM 'Mechs cannot fight.
  - A campaign takes only saved BattleMechs. Allowing the others starts at the family check in `soloEnrollmentDesignRefusal` (`packages/server/src/lib/campaign/authority/`) and at `SavedDesignPicker` on the roster step.
  - The unit list for a direct skirmish shows catalog units only, so a saved design has to join through a force.
  - No test proves that a custom design reaches a co-op battle, that a battle rewinds to it, or that three people can play one through a campaign. _Where:_ `packages/engine/src/engine/InteractiveSession.recovery.ts`.

## Desktop app and data

- **Solo campaigns on another computer.** Import Data brings back everything an export holds, but exports leave out sign-ins, so a solo campaign cannot be opened on a computer that never had it. _Where:_ `desktop/services/local/dataImport.ts`, `carryOverSecrets` in `dataExport.ts`.
- **Switch live data to the new format.** The conversion is rehearsed on copies only; no player's data has been switched. One fault is known: an interrupted rehearsal leaves a partly written file, because `fileCutoverIo.ts` writes straight to the final name. _Where:_ [the cutover rules](../packages/server/src/services/persistence/cutover/RULES.md).
- **Finish or remove the "applied view" receipts.** `installApplicationReceipts` in `CampaignHostRegistry.ts` has no production caller. The old roadmap marks this work done, but no player reaches it.

## Miniatures

This work moves to its own repository. Until then its records stay where its scripts read them.

- **Packaged apps have no models.** The release, desktop-pack and Docker builds do not fetch them, and there is no in-app download. Those builds draw the simple built-in pieces.
- **More bodies and mounts.** Panther and Wasp are covered; Catapult is partly done; the rest need work. _Where:_ [connection plan and open tasks](miniature-weapon-mounts.md), [classic list](audits/2026-12-20-classic-miniatures.md), [wish list](audits/2026-12-17-miniature-wishlist.md).
- **Smaller gaps.** The Wasp WSP-3S does not draw its TAG. Quick Game has no switch for fitted mounts. Orbit's frame rate is not measured on a real graphics card. Details: [19 December record](audits/2026-12-19-miniatures-ship.md#what-is-not-done).

## Building MekStation

- **Start the installed app before a release.** Every check stops at "the installer exists and holds the right server files". Nothing automatic opens the packaged app. _Where:_ `.github/workflows/release.yml`, `desktop-packs.yml`. _Source:_ roadmap ledger, `L2-GUI-SMOKE`.
- **MegaMek board files cannot be loaded as a map.** A parser existed until commit 553a81ca1 (`packages/engine/src/services/conversion/megaMekBoard.ts`) and can be taken from Git history when a map import screen is wanted.
- **Put the v2.2 warnings in the release notes.** The notes are generated from commits, so the "one machine only" and "do not expose the port" text will not appear unless someone adds it. _Where:_ `docs/releases/v2.2.0-topology.md`, "Generate release notes" in `.github/workflows/release.yml`.
- **Use less memory.** `equipmentBVCatalogData.ts` loads 38 files at start, and `CanonicalUnitService` never drops a unit it has loaded.
- **Stricter TypeScript options.** Next is `noImplicitReturns` for the whole app; some of its errors are in miniature screens, so it waits for the miniature work to move out. Then `verbatimModuleSyntax` and `noUncheckedIndexedAccess`, one package at a time, engine first. A package also needs its own `tsconfig.json` without browser types, so that engine code cannot use the browser. _Where:_ [TypeScript setup](development/coding-standards.md#typescript-setup).
- **Large package updates.** better-sqlite3 13, three, uuid 14, svg-pathdata 9, esbuild and xmldom 0.9 each change drawing, saved data, native builds or bundling, so each needs its own change and proof.
- **A slow miniature test runs too often.** `stockMounts.test.ts` re-runs when anything in `public/` or `scripts/` changes. Narrow what it reads. _Where:_ `scripts/jest/cached-tests.js`.
- **Run the miniature model tests on pull requests again.** They are left to main until the models have their own repository. _Where:_ "Still to do" in [Tests](ci/tests.md#still-to-do).
- **Re-capture two co-op scenario packs.** `coop-host-review` and `coop-guest-proposal` have no approved generator, so the Nightly re-capture skips them. It stops skipping a pack when this entry no longer names it. _Where:_ `e2e/scenario-packs/quarantine.ts`.
- **Packages with a known fault.** On 23 December 2026 `npm audit` reports 28 packages for the app and 16 for the desktop app. Update them package by package; for Jest, jsdom and `electron-builder` it proposes an older version, so wait for theirs. _Reaches a player:_ Electron 43.2.0 itself, `js-yaml` and `semver` through `electron-updater`. _Only while installing, building or testing:_ `cross-spawn`, `glob`, `minimatch`, `browserslist` and `semver` through Jest; `parse5` through `jest-environment-jsdom`; `tinypool` through `oxfmt`; `fflate` through `@types/three`; `semver` through `better-sqlite3`; `@xmldom/xmldom`, `fast-uri`, `http-cache-semantics`, `js-yaml`, `minimatch`, `semver`, `tar` and `cross-spawn` through `electron-builder`; `tar`, `undici` and `cross-spawn` through `@electron/rebuild`; `undici` through `electron`.
- **Test shared battles on the development server.** Pull requests and the Nightly test them on the built server only, so a fault in the live connection under `npm run dev` goes unnoticed. _Where:_ `scripts/next/run-dev.mjs`, `MEKSTATION_E2E_SERVER_COMMAND` in `.github/workflows/`.
- **The offline page is never shown.** `public/offline.html` exists and a browser test reads it, but the service worker does not send it when the connection is gone. Use it or remove it with its test. _Where:_ `public/service-worker.js`, `e2e/pwa.spec.ts`.
- **Browser proof for thirteen campaign areas.** No browser test plays these through.
  - Needs a prepared campaign: medical bay (an injured pilot), salvage (candidates), repair (tickets), refit (a unit in the mech bay), contract morale.
  - Needs test hooks: the force tree and the turnover part of the day report.
  - Has no screen yet: faction reputation and random events.

## Not checked yet

The old records mention these. Nobody has confirmed them in the code.

- Guests may not confirm a full campaign snapshot, which could refuse the next day advance (`U105`).
- A co-op mission may not start again after a failed local start (`FN-p1c-partial-success-rejoin`).
- GM repair, salvage and parts corrections may not reach co-op guests; the live GM command carries money only.
- Whether the co-op unit count should include destroyed units. The owner has not been asked.
- Phone layout faults from the July and September reviews.
- Ideas nobody has decided on: campaigns where players fight each other; and a stronger computer opponent that plans several turns ahead, moves a lance together, and uses spotters. Scoring for that exists but is off, and must not be offered as it is: over equal forces in a player's battle on 2026-12-23, `Elite` won 37.5% (±5.7, 300 battles) against `Regular` and `Veteran` 52% (±6.8, 150 battles). `Elite` wins 59.5% in the simulator, so judge a tier in a player's battle. No caller passes the lance to the computer player. _Where:_ `packages/engine/src/simulation/ai/AITierRegistry.ts`. _Source:_ `playtest/ROADMAP_POST_WAVE_6.md` at `718d1917c`.

## Later

The owner agreed to these on 22 December 2026, but not yet.

- **Fight against ProtoMechs in a skirmish.** After the current rule fixes. It needs their arm criticals (`Compute.java:2529-2547`) too. _Where:_ `packages/engine/src/utils/gameplay/protomech/`. _Source:_ `docs/audits/2026-12-12-mekstation-direction.md`.
- **Choose how much you know about the opponent:** exact details, rough condition, last known position or nothing. Only a test page has this. Build it together with hidden information in shared battles.

### Playing online with people you do not know

MekStation is mainly for local games between people who know each other, so everything here waits; see [Owner decisions](OWNER-DECISIONS.md#who-plays). All of it is needed before anyone hosts the app for strangers.

- **Accounts and ownership.** Campaign records have no owner column, and some routes trust the caller because the server answers only on this machine.
- **Private lobbies.** The lobby list shows co-op campaign lobbies, with room code, to any signed-in player (`joinableLobbies.ts`).
- **Limits on guessing.** Looking up a room code has no limit. The limits on sign-in and creating a match live in memory and reset on restart. _Where:_ `src/pages/api/multiplayer/invites/[roomCode].ts`, `packages/server/src/lib/api/security.ts`.
- **Private battles.** Any signed-in player can list every running match and join it as a spectator. No invitation is checked. _Where:_ `getSpectatableMatches` in `packages/play/src/lib/multiplayer/server/joinableLobbies.ts` and `src/pages/api/multiplayer/matches/[id]/spectate.ts`. _Source:_ roadmap ledger, `S5-02`.
- **Sign-in tokens limited to one session.** The server can check a token against one match or campaign, but the sign-in route never adds that limit, so one token works everywhere. _Where:_ `src/pages/api/multiplayer/auth/token.ts`, `packages/server/src/lib/multiplayer/server/auth.ts`. _Source:_ roadmap ledger, `U101`.
- **Quick chat messages.** Five fixed messages: Good Game, Nice Shot, Thinking, Ready and Rematch. The owner does not want free typing.

_Source for accounts, lobbies and limits:_ roadmap ledger, `OB-2`, `PRIV-1` and `b15Registration20261018`.
