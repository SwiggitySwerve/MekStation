# Open work

This is the list of things MekStation does not do yet and that a player or developer would still want. It was made on 22 December 2026 by reading the old roadmap, audits, council notes and archived changes and checking each item against the code at `718d1917c`. Finished and replaced plans are left out.

Take an item off when it is built. Add one when you leave something undone.

**Reading an old source.** The records were deleted after this list was made. Read one with `git show 718d1917c:<path>`. "Roadmap ledger" below means `openspec/planning/2026-09-12-roadmap-completion/units.json`; its narrative is `PROGRESS.md` beside it.

**See also.** [Owner decisions](OWNER-DECISIONS.md) · [Campaign house rules](CAMPAIGN-HOUSE-RULES.md) · [Repository split plan](repository-split/2026-12-22-repository-split.md) · [Reusable miniature weapon connections](miniature-weapon-mounts.md)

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
- **A match still in its lobby does not survive a server restart.** The first player to rejoin is told "Match is closed." and the match cannot be opened again. Start-up recovery rebuilds only `active` matches; a lobby match is built from new, and its first events are already stored. `npm run validate:multiplayer:packaged-socket` fails on this. _Where:_ `createHost` in `packages/server/src/lib/multiplayer/server/MatchHostRegistry.ts`, `MatchRecovery.ts`.
- **The HOST badge can appear on a campaign the profile does not host.** _Source:_ roadmap ledger, `ownerRuling20261025ReleaseBlockingSet`, item 2.
- **Manage seats in the lobby.** The host cannot move a player to another seat, or give a dropped player's seat to the computer. When the host drops during a battle, nobody is told who took over. The server does all three. _Where:_ `packages/server/src/lib/multiplayer/server/ServerMatchHostLobbyIntents.ts`, `src/components/multiplayer/LobbyPanel.tsx`, `src/hooks/useMultiplayerSession.helpers.ts`.
- **Co-op experience and contract pay are not shared.** After a co-op battle guests are sent no pilot experience, and the payout sent is always zero. _Where:_ `src/lib/campaign/coop/reconcileCoopOutcome.ts`.
- **Clear out expired lobbies and old matches.** Nothing removes them. Removing a match removes its replay, so choose how long to keep them first. _Where:_ `pruneExpiredMatches` in `packages/server/src/lib/multiplayer/server/DurableMatchStore.ts` has no caller.
- **Keep a player's match history.** `recordMatchParticipation` in `InMemoryPlayerStore.ts` has no caller.
- **Read a shared campaign offline.** The server part for a guest's copy exists (`src/pages/api/campaigns/[id]/replica-sync.ts`); no screen uses it.

## Campaign

- **Contracts end properly.** The monthly morale check never runs in a campaign, so morale cannot reach "routed", and nothing would then end the contract early, pay it out or send reinforcements. _Where:_ `contractMoraleProcessor.ts`, `scenarioGenerationProcessor.ts` `contractCompletion.ts`, `packages/server/src/services/persistence/SQLiteService.lifecycleMarker.ts` and `packages/play/src/lib/campaign/contracts/RULES.md`, which carries the design. The first two steps are on main and switched off.
- **Campaign options screen.** The Custom preset says every option can be set by hand, but nothing edits them. About thirty saved options change nothing, among them healing rate, quirks, pilot death chance, ammunition tracking and lance limits. _Where:_ `packages/engine/src/types/campaign/CampaignOptions.ts`, `CampaignPreset.ts`, and the group names and checks in `CampaignOptionGroup.ts`, `options/` and `optionValidation.ts` beside them.
- **Spend the experience pilots earn.** Battles and training add experience to a campaign pilot, but outside Solo nothing can spend it. The upgrade buttons spend a separate total that battles never add to. _Where:_ `packages/play/src/lib/campaign/processors/postBattleProcessor.helpers.ts`, `src/components/pilots/PilotProgressionPanel.tsx`.
- **Switch on hiring.** Every new campaign starts with the hiring and unit markets off, and nothing turns them on. Before that, fix a recruit's skills: the roster keeps the ones in the offer, but battles read a saved pilot record that hiring never creates. _Where:_ `packages/engine/src/types/campaign/createDefaultCampaignOptions.ts`, `src/stores/campaign/campaignCommandActions.ts`, `packages/play/src/services/encounter/encounterToGameSession.ts`.
- **Weekly contract battles.** A contract never produces a battle, because the option is never on. The battles it would make are on no screen and are not saved, enemy strength is a placeholder, and every force counts as front line, never scout or reserve. _Where:_ `scenarioGenerationProcessor.ts`, `scenarioEncounterBridgeProcessor.ts`.
- **Pay for repairs, refits and ordered parts.** Outside Solo they cost nothing. _Where:_ `packages/play/src/lib/campaign/recovery/soloWorkshop.ts` is the only reader of the options that charge for them.
- **Ordering parts.** The chance of finding a part ignores the planet and every other modifier, and stores never restock themselves. _Where:_ `acquisitionProcessor.ts`, `autoLogistics.ts` and `planetaryModifiers.ts` in `packages/play/src/lib/campaign/acquisition/`.
- **Injuries, doctors and surgery.** A battle leaves wounds and a recovery time but never an injury, so the medical rules have nothing to work on. No doctor can be assigned and surgery cannot be ordered. Support staff have no real skills either: every doctor counts as Medicine 7. _Where:_ `surgery.ts` and `standardMedical.ts` in `packages/play/src/lib/campaign/medical/`.
- **Aging and birthdays.** Nobody has a birth date, so pilots never age or come of age, and the experience promised for that is not added. _Where:_ `packages/play/src/lib/campaign/progression/aging.ts`, `packages/play/src/lib/campaign/events/lifeEvents.ts`.
- **Promotions and ranks.** Nobody can be promoted or demoted, rank names are not shown and officers get no profit shares. _Where:_ `packages/engine/src/lib/campaign/ranks/`.
- **Abilities and experience from service.** Pilots never gain an ability from experience or age, and tasks and office work earn nothing. _Where:_ `packages/play/src/lib/campaign/progression/spaAcquisition.ts`, `xpAwards.ts`.
- **Turnover ignores most of its reasons.** Ten of nineteen modifiers count for nothing, and a payout assumes a salary of 1,000 C-bills. _Where:_ `packages/play/src/lib/campaign/turnover/modifiers/stubModifiers.ts`, `turnoverCheck.ts`.
- **Contract events.** The monthly events of a contract are written but never happen. _Where:_ `packages/play/src/lib/campaign/contracts/contractEvents.ts`.
- **Award messages.** Earning an award shows no message, and eleven automatic award categories never award anything. _Where:_ `src/components/award/AwardEarnedToast.tsx`, `packages/play/src/lib/campaign/awards/categoryCheckers.ts`.
- **The Timeline page is almost empty.** Its list is kept in memory, and the one thing added to it is that a battle result is waiting. _Where:_ `src/pages/audit/timeline.tsx`, `packages/play/src/services/events/EventStoreService.ts`.
- **Look closer at the timeline.** Nothing shows why an event happened, compares two moments or saves a search. _Where:_ `src/components/audit/timeline/`.
- **Warn before the day advances.** The dashboard lists what needs attention, but advancing the day asks nothing. _Where:_ `src/lib/campaign/hooks/useCampaignDashboardSummary.ts`.
- **Finance summary and second jobs.** The Finances page shows no income, costs and net result for a period, and a second job is never paid. _Where:_ `src/components/campaign/command/FinancesPanel.tsx`.
- **Mission tree.** Finishing a mission does not unlock or branch to another. _Where:_ `src/stores/campaign/useMissionsStore.ts`.
- **Small campaign controls that are missing.** Filter the Personnel page by status; copy a force, move a pilot to lead and set a position; warn about lance size, mixed technology or uneven Battle Value; save a preset to a file. _Where:_ `src/stores/useForceStore.apiActions.ts`, `packages/server/src/services/forces/ForceService.validation.ts`, `packages/play/src/lib/campaign/presetService.ts`.
- **Negotiate a contract.** The market works out negotiated clauses and throws them away (`_clauses` in `packages/play/src/lib/campaign/contractMarket.ts`). There is no negotiation screen. Outside solo campaigns, salvage rights are always none, because the rolled share is never copied to the contract.
- **Faction standing matters.** No standing entry is ever created, and its effect on markets, recruits and pay is a stub that returns neutral values, and no screen shows it. _Where:_ `packages/play/src/lib/campaign/markets/marketStandingIntegration.ts`, `packages/play/src/lib/campaign/factionStanding/standingEffects.ts`.
- **Buy units on the market.** `purchaseUnit` in the unit market has no caller and no screen.
- **Regular maintenance.** `performMaintenanceCheck` is written and tested but no day step calls it, so neglected units never get worse. _Where:_ `packages/play/src/lib/campaign/maintenance/maintenanceCheck.ts`, `packages/engine/src/types/campaign/quality/`.
- **Prisoners.** Prisoner events exist, but a battle never takes a prisoner, so they never happen.
- **Turnover settings.** `TurnoverSettingsPanel` is built but no page shows it. _Where:_ `src/components/campaign/TurnoverSettingsPanel.tsx`.
- **Prices for used and damaged equipment.** Used items should cost 0.5 and damaged items 0.33, multiplied with the Clan and mixed technology prices. The two settings exist, but the game never buys or sells a used or damaged item, so there is nothing to charge yet. _Where:_ `usedEquipmentMultiplier` and `damagedEquipmentMultiplier` in `createDefaultCampaignOptions.ts`; the price rule is `packages/engine/src/lib/finances/equipmentPrice.ts`.
- **A fuller star map.** Travel works, but the map has 40 systems; the full Inner Sphere data set has 3,359. There is also no overview, keyboard zoom, contested systems, borders or jump lines, and the travel preview does not name the campaign systems a journey affects. _Where:_ the starmap seed used by `starmap.tsx`.
- **Solo campaign days.** The Solo desk can repair, rest, heal and train between missions. It does not run the general daily steps such as pay, markets and events. _Source:_ `docs/audits/2026-12-19-solo-two-missions.md`.
- **Getting back into your own campaign.** Losing the browser's owner credential locks the owner out, with no recovery route. Any route must not hand the campaign to someone else. _Where:_ `packages/server/src/lib/campaign/authority/soloAuthority.RULES.md`.

## Battles and rules

- **"Force enemy retreat" and "Custom objective" as victory conditions.** No battle can judge them, so new encounters do not offer them; a saved one shows what decides it instead. A retreat needs a unit that is told to withdraw to do so in the simulator and the older auto-resolve, and a rule for player units. A custom objective needs someone to say when it is met. _Where:_ `unjudgedVictoryNote` in `packages/engine/src/types/encounter/EncounterInterfaces.ts`.
- **Quick Game scenario types and battle modifiers.** Every type is won by destroying the enemy force; bases, convoys and exits are not judged. Minefield, Reinforcements, Artillery Support, Ambush, Sensor Ghosts, Intel Advantage and Battered Force are not offered, because no battle applies them. _Source:_ `packages/engine/src/constants/scenario/modifiers/`.
- **Score a battle that reaches its turn limit.** It is always a draw. There are no victory points and no option to decide by damage dealt. _Where:_ `packages/engine/src/utils/gameplay/turnLimitOutcome.ts`.
- **Choose the weather, light, wind and gravity.** No setup screen offers them, and campaign weather changes only the terrain. Compare the fog and rain values with MegaMek when building it. _Where:_ `packages/play/src/lib/campaign/encounter/buildEncounterFromScenario.ts`.
- **Forced withdrawal and morale.** The screen shows a side's morale falling, but it changes nothing, because no setup can turn forced withdrawal on. _Where:_ `packages/engine/src/utils/gameplay/morale/withdrawalProcessing.ts`.
- **Melee weapons cannot be swung.** A 'Mech with a hatchet, sword, mace or lance is never offered that attack. _Where:_ `src/components/gameplay/CombatPlanningPanel.sections.tsx` passes no `meleeWeaponsEquipped`.
- **Orders a player cannot give.** Called shots, Dodge, shutting a unit down on purpose, switching ECM to ECCM, and picking up or throwing objects. The rules for most exist. _Where:_ `packages/engine/src/engine/InteractiveSession.actions.attackTypes.ts`, `packages/engine/src/utils/gameplay/groundObjectActions.ts`, `packages/engine/src/utils/gameplay/electronicWarfare/`.
- **MASC and superchargers in campaign battles.** Skirmishes offer both; a campaign battle accepts neither order. _Where:_ `packages/play/src/lib/campaign/battle/campaignAction.ts`.
- **Vehicles and fighters lose some equipment.** A vehicle fights without its supercharger or stealth armor, and a fighter without its stealth armor. _Where:_ `mekEquipment` in `packages/engine/src/engine/adapters/CompendiumAdapter.ts` runs for 'Mechs only.
- **Active probes and PPC capacitors do nothing.** _Where:_ `packages/engine/src/utils/gameplay/electronicWarfare/fromUnits.ts`, `packages/engine/src/utils/gameplay/weaponAttackBuilder.ts`.
- **A few guns cannot use their own ammunition.** The Orion ON1-H's primitive AC/10 and the Long Tom guns on five artillery vehicles show as empty with full bins aboard. _Where:_ `packages/engine/src/utils/gameplay/ammoTracking/state.ts`.
- **Aircraft fly like ground units.** Fighters use no fuel, never change altitude or thrust and drop no bombs. There are no dogfights or space battles. _Where:_ `packages/engine/src/engine/adapters/CompendiumAdapter.aerospace.ts`, `aiBehavior.ts`, `firingArcs.ts`, `flyOver.ts`, `fuel.ts` and `heat.ts` in `packages/engine/src/utils/gameplay/aerospace/`.
- **Infantry and battle armor cannot join a battle.** Their combat rules exist, but no battle accepts them. _Where:_ `packages/engine/src/types/unit/CombatUnitFamily.ts`; the rules are `packages/engine/src/utils/gameplay/infantry/` and `battlearmor/` beside it.
- **Mines in a player's battle.** Minefields, EMP mines included, work only in the simulator. _Where:_ `packages/engine/src/simulation/runner/phases/movementMines.ts`.
- **Clear out an opponent that Generate Scenario replaced.** Using a second generated scenario on an encounter leaves the first force and its pilots in the player's lists. Nothing marks them as generated or shows that the player has since changed them or used them elsewhere, and those must be kept. _Where:_ `src/pages-modules/gameplay/encounters/applyGeneratedScenario.ts`.
- **A unit crippled by weak or empty weapons.** MegaMek also counts a unit as crippled when its working weapons are out of ammunition, or deal under 5 damage and reach under 6 hexes. The battle state holds no weapon damage or range, so only destroyed or jammed weapons count. _Where:_ `packages/engine/src/utils/gameplay/crippledUnit.ts`.
- **Enemy forces for every faction on the list.** The Quick Game setup offers 13 factions but only five have a unit list: Lyran Commonwealth, Draconis Combine, Federated Suns, Clan Wolf and Pirates. Choose Clan Jade Falcon or ComStar and you fight pirates. The era is also ignored when a faction has only one list. _Where:_ `getRAT` in `packages/engine/src/constants/scenario/rats/ratRegistry.ts`, `QuickGameSetupScenarioConfig.tsx`. _Source:_ found in the code on 22 December; I found no old record of it.
- **Arrow IV and other artillery.** These weapons can be mounted but not fired as artillery. _Where:_ `packages/engine/src/utils/gameplay/indirectFire.ts`.
- **Check the rules against the published books.** The app follows a pinned MegaMek revision. No one has compared the results with the printed editions and errata. The gyro step and patchwork armor on fixed-wing units are not measured against MegaMek either.
- **Remaining piloting-roll and phase-damage differences from MegaMek.** There is no sprint order, so its three piloting rolls are missing. The simulator never clears spotting or cargo state, and a computer-run battle rebuilt from its log disagrees with the run on weapons fired and damage this phase. MegaMek also resets a unit before turn 1; that was turned down because it changes recorded results. _Where:_ `packages/engine/src/simulation/runner/`, `packages/engine/src/utils/gameplay/perTurnUnitFields.ts`.
- **Pilot abilities that do nothing in battle.** A player can give a pilot 43 of the 92 listed abilities that no battle reads. Among them are the Gunnery: Energy, Missile and Ballistic specialists, Cluster Master, Weathered, All Weather, Blind Fighter, Cross-Country, Golden Goose, Oblique Artilleryman, Human TRO, the infantry abilities, most cybernetic implants and the six aerospace Edge abilities. _Where:_ `packages/engine/src/lib/spa/catalog/`; the list is `src/components/spa/SPAPicker/SPAPicker.tsx`.
- **Pilot abilities that are sold but cannot be used.** Edge never rerolls anything, Tactical Genius has no reroll, and Sandblaster adds no missile hits. Nine old abilities that no screen sells are still defined, and the purchase service still accepts them. _Where:_ `packages/engine/src/utils/gameplay/turnSequence.ts`, `packages/engine/src/utils/gameplay/gameSessionAttackResolution.hit.ts`, `packages/engine/src/types/pilot/SpecialAbilities.ts`.
- **Battle armor swarm and leg attacks.** The damage rules exist, but no command or computer player starts either attack. A squad's stealth or mimetic armor also never makes it harder to hit. _Where:_ `squadFire.ts`, `stealth.ts` and `swarm.ts` in `packages/engine/src/utils/gameplay/battlearmor/`.
- **Physical attacks for other unit types.** ProtoMech attacks, infantry laying explosives, and ramming by aircraft or a converted LandAirMech do not exist. _Where:_ `packages/engine/src/utils/gameplay/physicalAttacks/types.ts`, `packages/engine/src/utils/gameplay/protomech/`.
- **Choose a C3 network.** The battle links C3 units by itself, and only when a side can form one clear network. With several masters, too many units or two kinds of C3, nobody is linked, and no screen lets the player decide. _Where:_ `packages/engine/src/utils/gameplay/c3Network/`.
- **Vehicles slide, crash and hit mines.** Only Mek-type units skid, set off minefields, or check a supercharger for failure. Hover, VTOL and WiGE sideslips are never rolled, and there are no sea mines. _Where:_ `packages/engine/src/utils/gameplay/movement/skidPsr.ts`, `movementEnhancementPlan.ts` beside it, and `packages/engine/src/simulation/runner/phases/movementMines.ts`.
- **Shoot at a hex or a building.** A weapon can target only a unit, so nobody can burn woods or bring down a building on purpose.
- **Blue Shield Particle Field Damper.** It can explode when hit, but gives no protection from particle weapons. _Where:_ `packages/engine/src/simulation/runner/UnitHydrationCriticalSlotSupport.ts`.
- **Anti-missile systems never fire.** Neither the player nor the computer can point one at incoming missiles. _Where:_ `packages/engine/src/engine/InteractiveSession.actions.attackAms.ts` waits for `selectedAMSWeaponIds`. The battle also supports letting one fire more than once (`amsMultiUse`), but no setting or design switches it on.
- **Pushing a unit into a landed DropShip.** A push looks only at the ship's centre hex, not at the six hexes around it. _Where:_ `packages/engine/src/utils/gameplay/physicalAttacks/displacementValidationCore.ts`.
- **The Stabilize button does nothing.** It is shown in the movement phase, but nothing handles its `stabilize` action. Remove it or give it a rule. _Where:_ `src/components/gameplay/TacticalActionDock/commands/movementCommands.ts`.
- **Six GM battle corrections.** Position, damage, heat, initiative, rescue and objective edits stay disabled until each writes an event, because the next event would erase them.
- **Turn a vehicle's turret, and show where it points.** `pivotTurret` in `packages/engine/src/engine/InteractiveSession.ts` has no caller, so there is no order for it. The vehicle token can draw a turned turret, but nothing in the running app sets `turretFacing`; only a story and tests do. It also counts eight directions, while the board has six. _Where:_ `src/components/gameplay/UnitToken/VehicleToken.tsx`, `cardinal8ToRotationDeg` in `packages/engine/src/lib/gameplay/facingRules.ts`.
- **RISC laser pulse module.** It can be mounted but changes nothing in a battle.
- **Missile and ECM choices.** The player cannot choose which ammunition an MML fires indirectly, iATMs have no indirect fire or special rounds, and Angel ECM does not break missile locks.
- **Vehicle and aircraft damage without effect.** A vehicle's "weapon jammed" critical does nothing, its Gauss rifles do not explode, and an aircraft never flies out of control. _Where:_ `packages/engine/src/utils/gameplay/vehicleHeatModel.ts` for a vehicle's heat, `criticalHitResolution/` beside it.
- **Torpedo launchers are shown as LRMs and SRMs.**
- **Critical slots matched to the wrong gun.** This happens with iNARC launchers, Clan heavy machine guns and Clan ER PPCs. _Where:_ `packages/engine/src/engine/adapters/CompendiumAdapter.mekMounts.ts`.
- **TAG cannot be fired and Narc does nothing.** TAG is not in the battle's weapon list, so a player never sees it. A Narc or iNarc hit does not mark its target; only the simulator does, and there no weapon uses a TAG mark. _Where:_ `packages/engine/src/engine/adapters/CompendiumAdapter.weapons.ts`, `packages/engine/src/utils/construction/equipmentBVCatalogData.ts`, `packages/engine/src/simulation/runner/phases/weaponAttackDesignatorMarkers.ts`.
- **Melee and movement in the simulator resolve one unit at a time.** Only its weapon phase resolves together, as MegaMek does.
- **Rules left out of the December combat fixes.** The -1 thrust recorded after an aircraft's failed control roll is never applied, and MegaMek has no such rule. Also missing are the melee modifier for large targets and ProtoMech arm criticals.
- **Two tactical settings are missing.** `autoCycleActiveUnit` is saved but never read and has no control. The map also never centres on the unit that becomes active. Build or remove them. _Where:_ `src/stores/useTacticalSettingsStore.ts`.
- **Damage feedback for every unit type.** Floating damage numbers, the critical-hit burst and the pilot-wound flash appear only on BattleMechs. Nothing announces critical hits, explosions or destruction to a screen reader. _Where:_ `src/components/gameplay/UnitToken/`, `src/utils/accessibility.ts`.
- **Find things on the map faster.** Click the "pending" count to jump to the next unit that must act, click a log entry to centre on its unit, and put your own pins on hexes. _Where:_ `src/components/gameplay/TacticalTurnRail/`, `onRowFocus` in `EventLogDisplay.tsx`.
- **A right-click menu on the map.** Right-clicking a hex or a unit offers no orders. _Where:_ `src/components/gameplay/HexMapDisplay/`.
- **Show a map preset's real terrain.** The skirmish preview paints a preset in one terrain, while the battle mixes several. _Where:_ `src/components/gameplay/DeploymentZonePreview.tsx`.
- **Copy an encounter or a force.** The server and the stores can; there is no button. _Where:_ `src/stores/useEncounterStore.apiActions.ts`.
- **Campaign and PvP tabs in the replay library.** Always empty: only Quick Game and encounter battles are saved there, and campaign battles are not filed as such. _Where:_ `packages/server/src/replay-library/persistEncounterGame.ts`.

Smaller known limits are written beside the code in its `*.RULES.md` files: heat, line of sight, terrain cover, cluster weapons, ProtoMechs, vehicles, quirks and pilot status.

## Units, sheets and designs

- **Set quirks on a design.** Quirks show on the unit page and affect every battle, but some still do nothing (barrel fists, combat computer, overhead arms, low arms, variable-range targeting, and exposed or protected actuators), and the customizer has no control to add or remove them, for a unit or for a weapon. _Where:_ nothing under `src/components/customizer` handles quirks; the read-only card is `src/components/units/UnitQuirkSummary.tsx`. _Source:_ `docs/audits/2026-10-18-unit-type-coverage.md`, "Unit and mounted-weapon quirks" and G9.
- **Share a design with a link.** The Share page lists links, but the dialog that makes one is never shown, and no menu leads to Share, Shared Items or Contacts. _Where:_ `ShareDialog.tsx`, `ShareDialogViews.tsx` and `vaultDialogApi.ts` in `src/components/vault/`; `src/pages/share.tsx`, `shared.tsx`, `contacts.tsx`.
- **Capital ship record sheets.** Auxiliary rule sheets and exact PDF appearance are also unchecked. _Where:_ `src/services/printing/recordsheet/RULES.md`.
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
- **Finished code that only a test page or a script runs.** The simulation viewer (`src/components/simulation-viewer/`) is shown only by `src/pages/e2e/simulation-viewer.tsx`. The MegaMek board parser (`packages/engine/src/lib/parsers/megaMekBoard.ts`) is used only by `scripts/audit-megamek-board-import.ts`. Give each a screen or remove it with its page or script.
- **Look for unseeded dice in the engine too.** The check for `Math.random()` covers `src/utils/gameplay` and `src/simulation`, not `packages/engine/src/engine` or the multiplayer server. Neither uses it for dice today, so this only prevents a later mistake. _Where:_ `scripts/qc/audit-combat-determinism.mjs`. _Source:_ `docs/audits/2026-10-16-council-C-architecture.md`, point 5.
- **Put the v2.2 warnings in the release notes.** The notes are generated from commits, so the "one machine only" and "do not expose the port" text will not appear unless someone adds it. _Where:_ `docs/releases/v2.2.0-topology.md`, "Generate release notes" in `.github/workflows/release.yml`.
- **Split the repository.** The engine, play and server code is in `packages/`. Still open: the wrong-way imports listed in `scripts/qc/boundaries/exceptions.json`, test jobs per package, and a server that starts without Next. _Where:_ [the plan](repository-split/2026-12-22-repository-split.md) and [the TypeScript page](repository-split/2026-12-22-typescript-organisation.md), which also lists the package updates.
- **Use less memory.** `equipmentBVCatalogData.ts` loads 38 files at start, and `CanonicalUnitService` never drops a unit it has loaded.
- **A slow miniature test runs too often.** `stockMounts.test.ts` re-runs when anything in `public/` or `scripts/` changes. Narrow what it reads. _Where:_ `scripts/jest/cached-tests.js`.
- **Re-capture two co-op scenario packs.** `coop-host-review` and `coop-guest-proposal` have no approved generator, so the Nightly re-capture skips them. It stops skipping a pack when this entry no longer names it. _Where:_ `e2e/scenario-packs/quarantine.ts`.
- **Browser proof for thirteen campaign areas.** No browser test plays these through.
  - Needs a prepared campaign: medical bay (an injured pilot), salvage (candidates), repair (tickets), refit (a unit in the mech bay), contract morale.
  - Needs test hooks: the force tree and the turnover part of the day report.
  - Has no screen yet: contract negotiation, faction reputation, random events, aging, rank and pay, and maintenance.

## Not checked yet

The old records mention these. Nobody has confirmed them in the code.

- Guests may not confirm a full campaign snapshot, which could refuse the next day advance (`U105`).
- A co-op mission may not start again after a failed local start (`FN-p1c-partial-success-rejoin`).
- GM repair, salvage and parts corrections may not reach co-op guests; the live GM command carries money only.
- Whether the co-op unit count should include destroyed units. The owner has not been asked.
- Hyper-Assault Gauss 20, 30 and 40 show zero damage in the weapon catalog.
- A player may be able to fire an anti-missile system as an ordinary gun.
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
