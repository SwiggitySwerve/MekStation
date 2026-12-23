# Open work

This is the list of things MekStation does not do yet and that a player or developer would still want. It was made on 22 December 2026 by reading the old roadmap, audits, council notes and archived changes and checking each item against the code at `718d1917c`. Finished and replaced plans are left out.

Take an item off when it is built. Add one when you leave something undone.

**Reading an old source.** The records were deleted after this list was made. Read one with `git show 718d1917c:<path>`. "Roadmap ledger" below means `openspec/planning/2026-09-12-roadmap-completion/units.json`; its narrative is `PROGRESS.md` beside it.

**See also.** [Owner decisions](OWNER-DECISIONS.md) · [Campaign house rules](CAMPAIGN-HOUSE-RULES.md) · [Reusable miniature weapon connections](miniature-weapon-mounts.md)

## Playing together

- **End a co-op campaign session.** Nothing in the app ends one. The server keeps the session live until it restarts, and until then refuses to delete the campaign with "end the live co-op session before deleting this campaign". The host needs an End Session control, and closing the match must also close the campaign's host. _Where:_ `dispose` in `packages/server/src/lib/multiplayer/server/CampaignHostRegistry.ts` has no caller; the DELETE branch of `src/pages/api/campaigns/[id].ts`; `src/pages/api/multiplayer/matches/[id].ts` closes only the battle host. _Source:_ roadmap ledger, `FN-u96-campaign-host-entries-never-disposed`.
- **Players command only their own units.** In a co-op mission every player is on the same side, and the server checks only the side. A player can therefore give orders to a teammate's units. _Where:_ the unit check before `unit-not-owned` in `packages/server/src/lib/multiplayer/server/ServerMatchHostIntent.ts`; `coopMissionCreate.ts` gives every player the side `player`. _Source:_ roadmap ledger, `U38`.
- **Peer-to-peer play and sharing.** Both are switched off. The public connection servers they use are gone, and battles do not stay in sync between two players. Run a connection server and fix the sync, or remove the feature. _Where:_ `packages/play/src/lib/multiplayer/modeAvailability.ts`, the server list in `src/lib/p2p/types.ts`. _Source:_ `docs/releases/v2.2.0-topology.md` (kept).
- **Play from two computers.** Friends at home can only share one computer: the server answers only this machine, and peer-to-peer play is off. It needs an access design first. _Where:_ `packages/server/src/lib/api/sameHostGuard.ts`, `packages/server/src/lib/server/multiplayerHttpServer.js`.
- **The GM sees the whole battle in a co-op mission.** The server treats the campaign's GM as an ordinary player there, because it looks for the GM only on the campaign session and not on the mission match. _Where:_ `deriveMembershipRole` in `packages/play/src/lib/multiplayer/server/authorization/MatchSeatMembershipSource.ts`. _Source:_ roadmap ledger, `ownerRuling20261026MissionMatch`, carry-forward rulings.
- **A co-op day whose answer is lost can skip its daily work.** If the host commits the day but the browser never hears back, a retry times out. After a reload the next advance starts the following day, and the lost day's pay, healing and repairs never run. _Where:_ "Residuals" in `src/stores/campaign/coopDayAdvance.ts`. _Source:_ roadmap ledger, `FN-u96-resent-advanceday-waits-without-timeout`.
- **Each player brings their own force.** Both seats of a co-op mission still send the campaign's root force, so the second player is refused with `foreign-force`. Two people cannot start a shared battle with separate forces. The game master (GM) should assign distinct forces, or each seat should choose one; which of the two is an owner decision. _Where:_ `rootForceForCampaign` in `src/pages/gameplay/campaigns/[id]/missions/[missionId]/launch.tsx`, `authorizeCampaignParticipation.ts`. _Source:_ `docs/audits/2026-12-16-mekstation-playthrough.md`, item 3.
- **A co-op launch survives a host reload.** The launch attempt is held in memory. If the host reloads before the first checkpoint, the players have to start again. _Where:_ the co-op launch path under `packages/play/src/lib/multiplayer/server/`. _Source:_ `docs/audits/2026-12-15-phase-5-recovery.md`, "Co-op preview limits".
- **A hosted battle's result reaches the campaign without the host's browser.** The host's browser asks the server for a finished mission's result and records it once: when the battle ends on its screen, when it opens the mission's encounter page, or before it launches the next mission. The next scenario does not wait for the result, the screen shows no pending, retrying, blocked or applied state, and there is no stored outbox or receipt; a day advance does not ask, and a mission closed without an ending records nothing. Eleven co-op day retry tests are skipped (`useCampaignStore.coopDayCompute.test.ts`). _Where:_ `src/stores/campaign/coopMissionOutcomes.ts`.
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
- **The GM can remove a player who left.** A member who never returns keeps their place, and there is no control to clear it. _Source:_ roadmap ledger, `LSC-GM-REMOVE-1`.
- **Player profiles survive a restart.** Local seats are saved but profiles live only in memory. _Where:_ `packages/play/src/lib/multiplayer/server/InMemoryPlayerStore.ts`. _Source:_ roadmap `PROGRESS.md`, `CF-SMOKEA1`.
- **Guests see the hiring market.** The host now decides the hire and its price, but guests cannot see the offers and the host cannot decline one.
- **Several windows showing the same campaign.** The owner asked for this and said it blocks nothing; see [Owner decisions](OWNER-DECISIONS.md#desktop-app-and-windows). Today only the window holding the session token can save.
- **The HOST badge can appear on a campaign the profile does not host.** _Source:_ roadmap ledger, `ownerRuling20261025ReleaseBlockingSet`, item 2.
- **Manage seats in the lobby.** The host cannot move a player to another seat, or give a dropped player's seat to the computer. When the host drops during a battle, nobody is told who took over. The server does all three. _Where:_ `packages/server/src/lib/multiplayer/server/ServerMatchHostLobbyIntents.ts`, `src/components/multiplayer/LobbyPanel.tsx`, `src/hooks/useMultiplayerSession.helpers.ts`.
- **Co-op experience and contract pay are not shared.** After a co-op battle guests are sent no pilot experience, and the payout sent is always zero. _Where:_ `src/lib/campaign/coop/reconcileCoopOutcome.ts`.
- **Clear out expired lobbies and old matches.** Nothing removes them. Removing a match removes its replay, so choose how long to keep them first. _Where:_ `pruneExpiredMatches` in `packages/server/src/lib/multiplayer/server/DurableMatchStore.ts` has no caller.
- **Keep a player's match history.** `recordMatchParticipation` in `InMemoryPlayerStore.ts` has no caller.
- **Read a shared campaign offline.** The server part for a guest's copy exists (`src/pages/api/campaigns/[id]/replica-sync.ts`); no screen uses it.

## Campaign

- **Campaign options not on the Options page.** Fifty-three saved options have no control, because what they steer is missing or incomplete. Add each to the page with the system it needs. _Where:_ `packages/engine/src/types/campaign/options/workingOptions.ts`, `packages/engine/src/types/campaign/CampaignOptions.ts`.
  - Injuries, doctors and pilot death: `medicalSystem`, `healingWaitingPeriod`, `tougherHealing`, `maxPatientsPerDoctor`, `doctorsUseAdministration`, `useRandomInjuries`, `pilotDeathChance`, `autoEject`, `allowPilotCapture`, `usePrisonerEvents`.
  - Birth dates, service time and secondary roles: `retirementAge`, `useAgingEffects`, `useLifeEvents`, `trackTimeInService`, `payForSecondaryRole`.
  - Experience awards and edge: `xpPerMission`, `xpPerKill`, `taskXP`, `nTasksXP`, `adminXP`, `adminXPPeriod`, `missionFailXP`, `missionSuccessXP`, `missionOutstandingXP`, `useEdge`.
  - Ranks, commanders and awards: `rankSystemCode`, `turnoverCommanderImmune`, `requireForceCommanders`, `autoAwardConfig`.
  - Contract battles, events and standing: `useAtBScenarios`, `difficultyMultiplier`, `useCombatTeams`, `useContractEvents`, `useRandomEvents`, `simulateGrayMonday`, `trackFactionStanding`, `regardChangeMultiplier`, `contractMarketMethod` (turning it off still makes a first set of offers).
  - Force rules that forbid instead of warn: `maxUnitsPerLance`, `maxLancesPerCompany`, `enforceFormationRules`, `allowMixedFormations`.
  - A parts list to order from, in place of a typed name: `techLevel`, `limitByYear`, `allowClanEquipment`, `useFactionRules`.
  - Campaign rules inside a battle: `useQuirks`, `trackAmmunition`, `useAutoResolve`, `autoResolveCasualtyRate`.
  - Nothing to build: `startingFunds` is spent when the campaign starts, `maxLoanPercent` has no rule in MekHQ, and dates already follow the reader's own format (`dateFormat`).
- **Weekly contract battles.** A contract never produces a battle, because the option is never on. The battles it would make are on no screen and are not saved, enemy strength is a placeholder, and every force counts as front line, never scout or reserve. _Where:_ `scenarioGenerationProcessor.ts`, `scenarioEncounterBridgeProcessor.ts`.
- **Planet ratings.** Finding parts counts the planet where the campaign turns it on, but the star map has no technology, industry or output ratings, so every planet takes MekHQ's rating for one nobody has rated. _Where:_ `packages/play/src/lib/campaign/acquisition/planetaryModifiers.ts`, the starmap seed.
- **Injuries, doctors and surgery.** A battle leaves wounds and a recovery time but never an injury, so the medical rules have nothing to work on. No doctor can be assigned and surgery cannot be ordered. Support staff have no real skills either: every doctor counts as Medicine 7. _Where:_ `surgery.ts` and `standardMedical.ts` in `packages/play/src/lib/campaign/medical/`.
- **Aging and birthdays.** Nobody has a birth date, so pilots never age or come of age, and the experience promised for that is not added. _Where:_ `packages/play/src/lib/campaign/progression/aging.ts`, `packages/play/src/lib/campaign/events/lifeEvents.ts`.
- **Promotions and ranks.** Nobody can be promoted or demoted, rank names are not shown and officers get no profit shares. _Where:_ `packages/engine/src/lib/campaign/ranks/`.
- **Abilities and experience from service.** Pilots never gain an ability from experience or age, and tasks and office work earn nothing. _Where:_ `packages/play/src/lib/campaign/progression/spaAcquisition.ts`, `xpAwards.ts`.
- **Turnover ignores most of its reasons.** Ten of nineteen modifiers count for nothing, and a payout assumes a salary of 1,000 C-bills. _Where:_ `packages/play/src/lib/campaign/turnover/modifiers/stubModifiers.ts`, `turnoverCheck.ts`.
- **Contract events.** The monthly events of a contract are written but never happen. _Where:_ `packages/play/src/lib/campaign/contracts/contractEvents.ts`.
- **Award messages.** Earning an award shows no message, and eleven automatic award categories never award anything. _Where:_ `src/components/award/AwardEarnedToast.tsx`, `packages/play/src/lib/campaign/awards/categoryCheckers.ts`.
- **Timeline details.** The Timeline page shows what happened in the campaign, but the date filter uses real dates instead of campaign dates, and an export holds only the rows on screen. _Where:_ `src/stores/campaign/dayEventActivity.ts`, `src/pages/audit/timeline.tsx`.
- **Look closer at the timeline.** Nothing shows why an event happened, compares two moments or saves a search. _Where:_ `src/components/audit/timeline/`.
- **Warn before the day advances.** The dashboard lists what needs attention, but advancing the day asks nothing. _Where:_ `src/lib/campaign/hooks/useCampaignDashboardSummary.ts`.
- **Second jobs.** A second job is never paid. _Where:_ `packages/engine/src/lib/finances/salaryService.ts`.
- **Mission tree.** Finishing a mission does not unlock or branch to another. _Where:_ `src/stores/campaign/useMissionsStore.ts`.
- **Small campaign controls that are missing.** Filter the Personnel page by status; warn about uneven Battle Value in a force. _Where:_ `packages/server/src/services/forces/ForceService.validation.ts`.
- **Negotiate a contract.** The market works out negotiated clauses and throws them away (`_clauses` in `packages/play/src/lib/campaign/contractMarket.ts`). There is no negotiation screen. Outside solo campaigns, salvage rights are always none, because the rolled share is never copied to the contract.
- **Faction standing matters.** No standing entry is ever created, and its effect on markets, recruits and pay is a stub that returns neutral values, and no screen shows it. _Where:_ `packages/play/src/lib/campaign/markets/marketStandingIntegration.ts`, `packages/play/src/lib/campaign/factionStanding/standingEffects.ts`.
- **Wider unit market.** The market offers forty well known Inner Sphere 'Mechs in every campaign. It has no faction unit tables, vehicles or aircraft, no factory or black market, and co-op campaigns cannot trade. Only 'Mechs can be sold, and 171 of the 4,263 'Mechs have parts nobody has priced, for which a sale pays nothing. _Where:_ `packages/play/src/lib/campaign/markets/unitMarketDesigns.ts`, `packages/engine/src/lib/unit-cost/`.
- **Damage from bad maintenance.** Maintenance moves a unit's quality, but a very bad check does not damage a part as it does in MekHQ, and every technician counts as skill 7. _Where:_ `packages/play/src/lib/campaign/maintenance/`.
- **Prisoners.** Prisoner events exist, but a battle never takes a prisoner, so they never happen.
- **Selling parts.** A used or damaged unit sells at the used and damaged prices, but parts in stores cannot be sold. _Where:_ `packages/play/src/lib/campaign/markets/unitSale.ts`.
- **A fuller star map.** Travel works, but the map has 40 systems; the full Inner Sphere data set has 3,359. There is also no overview, keyboard zoom, contested systems, borders or jump lines, and the travel preview does not name the campaign systems a journey affects. _Where:_ the starmap seed used by `starmap.tsx`.
- **Solo campaign days.** Days between missions on the Solo desk cost pay, upkeep and loan repayment. They do not run markets, events, turnover or maintenance checks: an order shows its result before the player accepts it, so a step that rolls dice needs a way to say so first. _Source:_ `docs/audits/2026-12-19-solo-two-missions.md`.
- **Getting back into your own campaign.** Losing the browser's owner credential locks the owner out, with no recovery route. Any route must not hand the campaign to someone else. _Where:_ `packages/server/src/lib/campaign/authority/soloAuthority.RULES.md`.

## Battles and rules

- **"Force enemy retreat" and "Custom objective" as victory conditions.** No battle can judge them, so new encounters do not offer them; a saved one shows what decides it instead. A retreat needs a unit that is told to withdraw to do so in the simulator and the older auto-resolve, and a rule for player units. A custom objective needs someone to say when it is met. _Where:_ `unjudgedVictoryNote` in `packages/engine/src/types/encounter/EncounterInterfaces.ts`.
- **Quick Game scenario types and battle modifiers.** Every type is won by destroying the enemy force; bases, convoys and exits are not judged. Minefield, Reinforcements, Artillery Support, Ambush, Sensor Ghosts, Intel Advantage and Battered Force are not offered, because no battle applies them. _Source:_ `packages/engine/src/constants/scenario/modifiers/`.
- **Score a battle that reaches its turn limit.** It is always a draw. There are no victory points and no option to decide by damage dealt. _Where:_ `packages/engine/src/utils/gameplay/turnLimitOutcome.ts`.
- **Choose the weather, light, wind and gravity.** No setup screen offers them, and campaign weather changes only the terrain. Compare the fog and rain values with MegaMek when building it. _Where:_ `packages/play/src/lib/campaign/encounter/buildEncounterFromScenario.ts`.
- **Forced withdrawal and morale.** The screen shows a side's morale falling, but it changes nothing, because no setup can turn forced withdrawal on. _Where:_ `packages/engine/src/utils/gameplay/morale/withdrawalProcessing.ts`.
- **Some physical weapons are still not offered.** Chain whips, industrial tools (chainsaws, saws, combines, backhoes, drills, pile drivers, rock cutters, spot welders), an active vibroblade, and a lance piercing a vehicle. _Where:_ `packages/engine/src/utils/gameplay/physicalAttacks/carriedWeapons.ts`.
- **Orders a player cannot give.** Called shots, and picking up or throwing objects. The rules for most exist. _Where:_ `packages/engine/src/engine/InteractiveSession.actions.attackTypes.ts`, `packages/engine/src/utils/gameplay/groundObjectActions.ts`.
- **Gaps left in ECM, shutdown and Dodge orders.** Angel ECM has no "ECM & ECCM" mode; ECCM over an enemy ECM carrier does not silence it elsewhere; a Dodge is ordered after charges and death from above are resolved; a unit cannot shut down while airborne. _Where:_ `packages/engine/src/utils/gameplay/unitOrders.ts`, `packages/engine/src/utils/gameplay/electronicWarfare/countering.ts`.
- **Active probes do nothing.** MegaMek's default options give them nothing to act on here: the relief when shooting through woods is an option, the standard rules give no smoke relief, and there are no hidden units, ghost targets or sensor detection. _Where:_ `packages/engine/src/utils/gameplay/electronicWarfare/fromUnits.ts`, `packages/engine/src/utils/gameplay/toHit/environmentModifiers.ts`.
- **PPC capacitors and Blue Shields outside a player's orders.** The computer player and the simulator never charge a capacitor or switch a Blue Shield on, and only a 'Mech's capacitor can be charged. _Where:_ `packages/engine/src/utils/gameplay/equipmentSwitch.ts`.
- **Aircraft fly like ground units.** Fighters use no fuel, never change altitude or thrust and drop no bombs. There are no dogfights or space battles. An out-of-control aircraft takes +2 to its attacks but loses no altitude, does not drift at random and still moves as its player orders. _Where:_ `packages/engine/src/engine/adapters/CompendiumAdapter.aerospace.ts`, `packages/engine/src/utils/gameplay/aerospace/`.
- **Infantry and battle armor cannot join a battle.** Their combat rules exist, but no battle accepts them. Sixteen pilot abilities wait for them: the prosthetics (`pl_*`), the single-sense and gas implants, Suicide Implants, Foot Cavalry and Urban Guerrilla. _Where:_ `packages/engine/src/types/unit/CombatUnitFamily.ts`; the rules are `packages/engine/src/utils/gameplay/infantry/` and `battlearmor/` beside it.
- **Mines in a player's battle.** Minefields, EMP mines included, work only in the simulator. _Where:_ `packages/engine/src/simulation/runner/phases/movementMines.ts`.
- **Clear out an opponent that Generate Scenario replaced.** Using a second generated scenario on an encounter leaves the first force and its pilots in the player's lists. Nothing marks them as generated or shows that the player has since changed them or used them elsewhere, and those must be kept. _Where:_ `src/pages-modules/gameplay/encounters/applyGeneratedScenario.ts`.
- **A unit crippled by weak or empty weapons.** MegaMek also counts a unit as crippled when its working weapons are out of ammunition, or deal under 5 damage and reach under 6 hexes. The battle state holds no weapon damage or range, so only destroyed or jammed weapons count. _Where:_ `packages/engine/src/utils/gameplay/crippledUnit.ts`.
- **Enemy forces for every faction on the list.** The Quick Game setup offers 13 factions but only five have a unit list: Lyran Commonwealth, Draconis Combine, Federated Suns, Clan Wolf and Pirates. Choose Clan Jade Falcon or ComStar and you fight pirates. The era is also ignored when a faction has only one list. _Where:_ `getRAT` in `packages/engine/src/constants/scenario/rats/ratRegistry.ts`, `QuickGameSetupScenarioConfig.tsx`. _Source:_ found in the code on 22 December; I found no old record of it.
- **Arrow IV and other artillery.** No artillery fire exists. The Long Tom artillery piece is left out of a unit's battle weapons, its shells still aboard; Sniper and Thumper pieces are offered as direct-fire guns with their map-sheet ranges read as hexes. _Where:_ `packages/engine/src/utils/gameplay/indirectFire.ts`, `packages/engine/src/engine/adapters/CompendiumAdapter.weapons.ts`.
- **Check the rules against the published books.** The app follows a pinned MegaMek revision. No one has compared the results with the printed editions and errata. The gyro step and patchwork armor on fixed-wing units are not measured against MegaMek either.
- **Remaining piloting-roll and phase-damage differences from MegaMek.** There is no sprint order, so its three piloting rolls are missing. The simulator never clears spotting or cargo state, and a computer-run battle rebuilt from its log disagrees with the run on weapons fired and damage this phase. MegaMek also resets a unit before turn 1; that was turned down because it changes recorded results. _Where:_ `packages/engine/src/simulation/runner/`, `packages/engine/src/utils/gameplay/perTurnUnitFields.ts`.
- **Pilot abilities that wait for a missing system.** They are no longer offered; a pilot who owns one keeps it and sees why it does nothing. Besides the infantry ones: artillery (Oblique Artilleryman), bombing (Golden Goose), aircraft maneuvers (G-Tolerance and Edge for altitude loss, nuclear criticals and lost cargo), aircraft lucky hits and fuel explosions (two Edge abilities), sensors (Sensor Geek), minefields (Eagle Eyes), lifting (Heavy Lifter), choosing a pilot's target in battle (Blood Stalker), a force commander (Combat Sense, Combat Paralysis) and vehicles kept out of woods, rough and rubble (Cross-Country). Weathered, All Weather, Blind Fighter, Environmental Specialist and Nightwalker have working rules and wait only for a setup screen with weather and light. Remove `missingSystem` from an ability when its system arrives. _Where:_ `packages/engine/src/lib/spa/catalog/`, `SPA_MISSING_SYSTEM_LABELS` in `packages/engine/src/types/spa/SPADefinition.ts`.
- **Pilots in hosted matches have no abilities.** A hosted match stores only gunnery and piloting for each unit, so no ability works there. _Where:_ `IMatchUnitBootstrapEntry` in `packages/play/src/lib/multiplayer/server/IMatchStore.ts`, `matchHostBootstrapSeeds.ts` beside it.
- **Pilot abilities with gaps in battle.** Cluster abilities do not help LB-X, Ultra and Rotary autocannons in a player's battle, which rolls no cluster table for them. The simulator ignores Street Fighter, and the computer never uses Zweihander. Buffered VDNI feedback never fires on weapon hits. The computer ignores Sandblaster and Natural Aptitude when it picks a rate of fire or a physical attack. After pilot creation no screen sells Edge or implants, yet the service still gives Edge away free. _Where:_ `packages/engine/src/utils/gameplay/gameSessionAttackResolution.hit.ts`, `packages/engine/src/utils/gameplay/damage/neuralFeedback.ts`, `packages/server/src/services/pilots/PilotService.spa.ts`.
- **Battle armor swarm and leg attacks.** The damage rules exist, but no command or computer player starts either attack. A squad's stealth or mimetic armor also never makes it harder to hit. _Where:_ `squadFire.ts`, `stealth.ts` and `swarm.ts` in `packages/engine/src/utils/gameplay/battlearmor/`.
- **Physical attacks for other unit types.** ProtoMech attacks, infantry laying explosives, and ramming by aircraft or a converted LandAirMech do not exist. _Where:_ `packages/engine/src/utils/gameplay/physicalAttacks/types.ts`, `packages/engine/src/utils/gameplay/protomech/`.
- **Choose a C3 network.** The battle links C3 units by itself, and only when a side can form one clear network. With several masters, too many units or two kinds of C3, nobody is linked, and no screen lets the player decide. _Where:_ `packages/engine/src/utils/gameplay/c3Network/`.
- **Vehicles slide, crash and hit mines.** Only Mek-type units skid or set off minefields. Hover, VTOL and WiGE sideslips are never rolled, and there are no sea mines. _Where:_ `packages/engine/src/utils/gameplay/movement/skidPsr.ts` and `packages/engine/src/simulation/runner/phases/movementMines.ts`.
- **Shoot at a hex or a building.** A weapon can target only a unit, so nobody can burn woods or bring down a building on purpose.
- **Anti-missile systems fire once a turn.** The battle can let one fire more than once (`amsMultiUse`), but no setting or design switches it on.
- **Pushing a unit into a landed DropShip.** A push looks only at the ship's centre hex, not at the six hexes around it. _Where:_ `packages/engine/src/utils/gameplay/physicalAttacks/displacementValidationCore.ts`.
- **Six GM battle corrections.** Position, damage, heat, initiative, rescue and objective edits stay disabled until each writes an event, because the next event would erase them.
- **RISC laser pulse module.** Its laser has no pulse mode, so only a critical hit on the module matters (it takes the laser with it). It needs a `Pulse` fire mode on the linked laser: 2 easier to hit, 2 more heat, and the module blows up on an attack roll of 2 (`LaserWeapon.java`, `PulseLaserWeaponHandler.java`).
- **Missile and ECM choices.** The player cannot choose which ammunition an MML fires indirectly, iATMs have no indirect fire or special rounds, and Angel ECM does not break missile locks.
- **A 'Mech's Gauss rifle never explodes.** None of the Gauss weapon slots in the 'Mech catalog carries explosion damage in a battle, so a critical hit only destroys the gun. Vehicle Gauss rifles do explode. _Where:_ `packages/engine/src/utils/gameplay/gaussExplosion.ts`.
- **Torpedo launchers are shown as LRMs and SRMs.**
- **TAG and Narc leftovers.** Semi-guided LRMs ignore terrain against a tagged target in MegaMek (`ComputeTerrainMods.java`), not here, and their to-hit preview cannot show the TAG relief that resolution applies; the catalog has no semi-guided ammunition. ECM cancels a TAG mark here, and no ECM check was found in MegaMek. Copperhead, homing Arrow IV and laser-guided bombs do not use TAG. iNarc ECM, haywire, nemesis and explosive pods cannot be fired, and only a 'Mech can brush an iNarc pod off. _Where:_ `packages/engine/src/utils/gameplay/designatorMarkers.ts`, `packages/engine/src/utils/gameplay/indirectFireSemiGuided.ts`.
- **Melee and movement in the simulator resolve one unit at a time.** Only its weapon phase resolves together, as MegaMek does.
- **Rules left out of the December combat fixes.** The melee modifier for large targets and ProtoMech arm criticals are missing.
- **Two tactical settings are missing.** `autoCycleActiveUnit` is saved but never read and has no control. The map also never centres on the unit that becomes active. Build or remove them. _Where:_ `src/stores/useTacticalSettingsStore.ts`.
- **Damage feedback for every unit type.** Floating damage numbers, the critical-hit burst and the pilot-wound flash appear only on BattleMechs. Nothing announces critical hits, explosions or destruction to a screen reader. _Where:_ `src/components/gameplay/UnitToken/`, `src/utils/accessibility.ts`.
- **Find things on the map faster.** Click the "pending" count to jump to the next unit that must act, click a log entry to centre on its unit, and put your own pins on hexes. _Where:_ `src/components/gameplay/TacticalTurnRail/`, `onRowFocus` in `EventLogDisplay.tsx`.
- **A right-click menu on the map.** Right-clicking a hex or a unit offers no orders. _Where:_ `src/components/gameplay/HexMapDisplay/`.
- **Show a map preset's real terrain.** The skirmish preview paints a preset in one terrain, while the battle mixes several. _Where:_ `src/components/gameplay/DeploymentZonePreview.tsx`.
- **Copy an encounter or a force.** The server and the stores can; there is no button. _Where:_ `src/stores/useEncounterStore.apiActions.ts`.
- **Campaign and PvP tabs in the replay library.** Always empty: only Quick Game and encounter battles are saved there, and campaign battles are not filed as such. _Where:_ `packages/server/src/lib/replay-library/persistEncounterGame.ts`.

Smaller known limits are written beside the code in its `*.RULES.md` files: heat, line of sight, terrain cover, cluster weapons, ProtoMechs, vehicles, quirks and pilot status.

## Units, sheets and designs

- **Set quirks on a design.** Quirks show on the unit page and affect every battle, but some still do nothing (barrel fists, combat computer, overhead arms, low arms, variable-range targeting, and exposed or protected actuators), and the customizer has no control to add or remove them, for a unit or for a weapon. _Where:_ nothing under `src/components/customizer` handles quirks; the read-only card is `src/components/units/UnitQuirkSummary.tsx`. _Source:_ `docs/audits/2026-10-18-unit-type-coverage.md`, "Unit and mounted-weapon quirks" and G9.
- **Share a design with a link.** The Share page lists links, but the dialog that makes one is never shown, and no menu leads to Share, Shared Items or Contacts. _Where:_ `ShareDialog.tsx`, `ShareDialogViews.tsx` and `vaultDialogApi.ts` in `src/components/vault/`; `src/pages/share.tsx`, `shared.tsx`, `contacts.tsx`.
- **Capital ship record sheets.** Auxiliary rule sheets and exact PDF appearance are also unchecked. _Where:_ `packages/engine/src/services/printing/recordsheet/RULES.md`.
- **Export or import many units at once.** The file service can; the screens offer one at a time. _Where:_ `src/services/persistence/FileService.ts`.
- **Torso-mounted cockpit with an XL gyro.** The customizer accepts the pair, which the app's old rules text forbade. Confirm it in the rulebook before blocking it. _Where:_ `isGyroCompatibleWithCockpit` in `packages/engine/src/utils/construction/gyroCalculations.ts`.
- **Special 'Mech designs that should be refused.** The customizer checks none of these: a LandAirMech over 55 tons, with an engine, structure or armor it may not have, or without landing gear and avionics; a QuadVee without conversion gear or tracks in all four legs; a tripod with talons or tracks in fewer than three legs; a 'Mech over 100 tons without the superheavy cockpit and gyro. Check each limit in MegaMek first; the old, never used rules are at `c8c01f0dc:packages/engine/src/utils/validation/rules/`. _Where:_ `packages/engine/src/services/validation/rules/battlemech/`, `packages/engine/src/types/construction/lamConfig.ts`.
- **Melee weapons need a hand or lower arm.** The weapon list says which ones do, but nothing reads it, so a hatchet can be mounted on an arm without a hand. Check against MegaMek. _Where:_ `requiresHand` and `requiresLowerArm` in `packages/engine/src/types/equipment/PhysicalWeaponTypes.ts`.
- **Older versions and folders for saved items.** The server keeps both; no screen shows them. _Where:_ `src/pages/api/vault/versions/`, `src/pages/api/vault/folders/`.
- **Show how an infantry platoon's Battle Value is made up.** Other unit types have a breakdown. _Where:_ `src/components/customizer/infantry/InfantryCustomizer.tsx`.
- **Drag equipment by touch.** Dragging needs a mouse; tapping to place works. Low value.
- **Import every published unit correctly.** Most units match MegaMek. Known gaps, last measured on 10 November 2026, so measure each again first:
  - DropShips and other capital ships cannot be imported from a file, only read in the catalog.
  - Quirks are never printed on a record sheet.
  - 607 units with mixed technology are listed as Inner Sphere, and five DropShips lose the Mixed label.
  - Seven torpedo launchers and the Orion ON1-H's primitive AC/10 use the ordinary launcher and gun records. So does the primitive PPC on four units.
  - Some designs cannot be exported to MTF because the exporter does not know their armor (prototype ferro-fibrous, ballistic-reinforced, anti-penetrative ablation). Weapon quirks and some armor locations are lost on export. A ProtoMech's exported file loses its armor type and its electric discharge armor.
  - Fixed and pod equipment on OmniMechs is recorded for each unit, not for each mount, so 281 designs show pods as locked.
  - Weight rules still missing: the support hydrofoil 100-ton limit, support vehicles under 1 ton, five heat rows on fixed-wing support craft, and support armor slots. Vehicle armor rounding and trailer engines are not compared with MegaMekLab.
  - A crew of several people can be printed but not edited or saved.
  - Whether a design may mix technologies is not checked against MegaMek.
  - Comparing all 4,263 'Mechs' critical slots after a save and reload is not done. Eleven tripods had no centre-leg slots.
  - An unknown, non-empty equipment block in a vehicle file is ignored without a message.
  - An install from before 3 November 2026 can lack three record-sheet templates and says nothing. _Where:_ `scripts/mm-data/check-assets.mjs`.

  _Where:_ `packages/engine/src/services/conversion/`, `packages/engine/src/services/units/`, `src/services/printing/`.

- **More custom designs in combat.** Custom two-legged BattleMechs can fight. Other families cannot. No test proves that a custom design reaches a co-op battle, that a battle rewinds to it, or that three people can play one through a campaign. _Where:_ `packages/engine/src/engine/InteractiveSession.recovery.ts`.

## Desktop app and data

- **Import an exported file.** Export Data writes one zip with everything of the player's, but nothing can read it back in yet. _Where:_ `desktop/services/local/dataExport.ts`.
- **Refuse a match database from a newer version.** The main database already does this with a clear message (`SQLiteService.ts`). The match database has no such check (`DurableMatchStore.ts`). _Source:_ roadmap ledger, `DESKTOP-GUARDS-1`.
- **Switch live data to the new format.** The conversion is rehearsed on copies only; no player's data has been switched. One fault is known: an interrupted rehearsal leaves a partly written file, because `fileCutoverIo.ts` writes straight to the final name. _Where:_ [the cutover rules](../packages/server/src/services/persistence/cutover/RULES.md).
- **Finish or remove the "applied view" receipts.** `installApplicationReceipts` in `CampaignHostRegistry.ts` has no production caller. The old roadmap marks this work done, but no player reaches it.

## Miniatures

This work moves to its own repository. Until then its records stay where its scripts read them.

- **Packaged apps have no models.** The release, desktop-pack and Docker builds do not fetch them, and there is no in-app download. Those builds draw the simple built-in pieces.
- **More bodies and mounts.** Panther and Wasp are covered; Catapult is partly done; the rest need work. _Where:_ [connection plan and open tasks](miniature-weapon-mounts.md), [classic list](audits/2026-12-20-classic-miniatures.md), [wish list](audits/2026-12-17-miniature-wishlist.md).
- **Smaller gaps.** The Wasp WSP-3S does not draw its TAG. Quick Game has no switch for fitted mounts. Orbit's frame rate is not measured on a real graphics card. Details: [19 December record](audits/2026-12-19-miniatures-ship.md#what-is-not-done).

## Building MekStation

- **Start the installed app before a release.** Every check stops at "the installer exists and holds the right server files". Nothing automatic opens the packaged app. _Where:_ `.github/workflows/release.yml`, `desktop-packs.yml`. _Source:_ roadmap ledger, `L2-GUI-SMOKE`.
- **Finished code that only a test page or a script runs.** The simulation viewer (`src/pages-modules/simulation-viewer/` and `src/components/simulation-viewer/`) is shown only by `src/pages/e2e/simulation-viewer.tsx`. The MegaMek board parser (`packages/engine/src/services/conversion/megaMekBoard.ts`) is used only by `scripts/mm-data/audit-megamek-board-import.ts`. Give each a screen or remove it with its page or script.
- **Put the v2.2 warnings in the release notes.** The notes are generated from commits, so the "one machine only" and "do not expose the port" text will not appear unless someone adds it. _Where:_ `docs/releases/v2.2.0-topology.md`, "Generate release notes" in `.github/workflows/release.yml`.
- **Use less memory.** `equipmentBVCatalogData.ts` loads 38 files at start, and `CanonicalUnitService` never drops a unit it has loaded.
- **Stricter TypeScript options.** Next is `noImplicitReturns` for the whole app; some of its errors are in miniature screens, so it waits for the miniature work to move out. Then `verbatimModuleSyntax` and `noUncheckedIndexedAccess`, one package at a time, engine first. A package also needs its own `tsconfig.json` without browser types, so that engine code cannot use the browser. _Where:_ [TypeScript setup](development/coding-standards.md#typescript-setup).
- **Large package updates.** Storybook, better-sqlite3 13, three, uuid 14, svg-pathdata 9, esbuild and xmldom 0.9 each change drawing, saved data, native builds or bundling, so each needs its own change and proof.
- **A slow miniature test runs too often.** `stockMounts.test.ts` re-runs when anything in `public/` or `scripts/` changes. Narrow what it reads. _Where:_ `scripts/jest/cached-tests.js`.
- **Re-capture two co-op scenario packs.** `coop-host-review` and `coop-guest-proposal` have no approved generator, so the Nightly re-capture skips them. It stops skipping a pack when this entry no longer names it. _Where:_ `e2e/scenario-packs/quarantine.ts`.
- **Browser proof for thirteen campaign areas.** No browser test plays these through.
  - Needs a prepared campaign: medical bay (an injured pilot), salvage (candidates), repair (tickets), refit (a unit in the mech bay), contract morale.
  - Needs test hooks: the force tree and the turnover part of the day report.
  - Has no screen yet: contract negotiation, faction reputation, random events, aging, and rank and pay.

## Not checked yet

The old records mention these. Nobody has confirmed them in the code.

- Guests may not confirm a full campaign snapshot, which could refuse the next day advance (`U105`).
- A co-op mission may not start again after a failed local start (`FN-p1c-partial-success-rejoin`).
- GM repair, salvage and parts corrections may not reach co-op guests; the live GM command carries money only.
- Whether the co-op unit count should include destroyed units. The owner has not been asked.
- Phone layout faults from the July and September reviews.
- Ideas nobody has decided on: campaigns where players fight each other; and a stronger computer opponent that plans several turns ahead, moves a lance together, and uses ECM and spotters. The scoring for that exists but is off: battles run at the `Regular` tier, and no caller passes the lance to the computer player. _Where:_ `packages/engine/src/simulation/ai/AITierRegistry.ts`. _Source:_ `playtest/ROADMAP_POST_WAVE_6.md` at `718d1917c`.

## Later

The owner agreed to these on 22 December 2026, but not yet.

- **Fight against ProtoMechs in a skirmish.** After the current rule fixes. _Where:_ `packages/engine/src/utils/gameplay/protomech/`. _Source:_ `docs/audits/2026-12-12-mekstation-direction.md`.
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
