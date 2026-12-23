# Open work

This is the list of things MekStation does not do yet and that a player or developer would still want. It was made on 22 December 2026 by reading the old roadmap, audits, council notes and archived changes and checking each item against the code at `718d1917c`. Finished and replaced plans are left out.

Take an item off when it is built. Add one when you leave something undone.

**Reading an old source.** The records were deleted after this list was made. Read one with `git show 718d1917c:<path>`. "Roadmap ledger" below means `openspec/planning/2026-09-12-roadmap-completion/units.json`; its narrative is `PROGRESS.md` beside it.

**See also.** [Owner decisions](OWNER-DECISIONS.md) · [Campaign house rules](CAMPAIGN-HOUSE-RULES.md) · [Repository split plan](repository-split/2026-12-22-repository-split.md) · [Reusable miniature weapon connections](../openspec/planning/miniature-weapon-mounts.md)

## Playing together

- **Each player brings their own force.** Both seats of a co-op mission still send the campaign's root force, so the second player is refused with `foreign-force`. Two people cannot start a shared battle with separate forces. The game master (GM) should assign distinct forces, or each seat should choose one; which of the two is an owner decision. _Where:_ `rootForceForCampaign` in `src/pages/gameplay/campaigns/[id]/missions/[missionId]/launch.tsx`, `authorizeCampaignParticipation.ts`. _Source:_ `docs/audits/2026-12-16-mekstation-playthrough.md`, item 3.
- **A co-op launch survives a host reload.** The launch attempt is held in memory. If the host reloads before the first checkpoint, the players have to start again. _Where:_ the co-op launch path under `src/lib/multiplayer/server/`. _Source:_ `docs/audits/2026-12-15-phase-5-recovery.md`, "Co-op preview limits".
- **A hosted battle's result reaches the campaign exactly once.** There is no stored outbox or receipt. When last tested on 15 December, a match that ended by concession, or because a player did not reconnect, finished the mission without writing a result to the campaign. Eleven co-op day retry tests are skipped for this reason (`useCampaignStore.coopDayCompute.test.ts`). _Where:_ the open change `add-cross-stream-effect-receipts`.
- **Hidden information in shared battles.** A match with fog of war is refused (`fog-projection-unavailable`) until every viewer can be sent only what they may see. _Where:_ `src/lib/multiplayer/server/fogMatchAdmission.ts` and `projection/`. _Source:_ roadmap ledger, `fogRestorationRegistration20261018`.
- **GM rewind in a live match.** The code exists but the combat journal it depends on is switched off (`matchJournalAuthority.ts`). _Where:_ the open change `adopt-combat-journal-cutover-and-gm-rewind`.
- **The GM can remove a player who left.** A member who never returns keeps their place, and there is no control to clear it. _Source:_ roadmap ledger, `LSC-GM-REMOVE-1`.
- **Player profiles survive a restart.** Local seats are saved but profiles live only in memory. _Where:_ `src/lib/multiplayer/server/InMemoryPlayerStore.ts`. _Source:_ roadmap `PROGRESS.md`, `CF-SMOKEA1`.
- **Guests see the hiring market.** The host now decides the hire and its price, but guests cannot see the offers and the host cannot decline one. _Where:_ the open change `add-coop-hire-offer-authority`, tasks 14 and 15.
- **Several windows showing the same campaign.** The owner asked for this and said it blocks nothing; see [Owner decisions](OWNER-DECISIONS.md#desktop-app-and-windows). Today only the window holding the session token can save.
- **The HOST badge can appear on a campaign the profile does not host.** _Source:_ roadmap ledger, `ownerRuling20261025ReleaseBlockingSet`, item 2.

### Before anyone hosts this for other people

- **Accounts and ownership.** Campaign records have no owner column, and some routes trust the caller because the server answers only on this machine.
- **Private lobbies.** The lobby list shows co-op campaign lobbies, with room code, to any signed-in player (`joinableLobbies.ts`).
- **Rate limits that last.** Limits on wrong codes live in memory and reset on restart.

_Source for all three:_ roadmap ledger, `OB-2`, `PRIV-1` and `b15Registration20261018`.

## Campaign

- **Contracts end properly.** Morale can reach "routed", but nothing then ends the contract early, pays it out or sends reinforcements. _Where:_ `contractMoraleProcessor.ts`, `scenarioGenerationProcessor.ts` and `src/lib/campaign/contracts/RULES.md`, which carries the design. The first two steps are on main and switched off.
- **Negotiate a contract.** The market works out negotiated clauses and throws them away (`_clauses` in `src/lib/campaign/contractMarket.ts`). There is no negotiation screen, and salvage rights are always none.
- **Faction standing matters.** Standing is tracked daily, but its effect on markets, recruits and pay is a stub that returns neutral values, and no screen shows it. _Where:_ `src/lib/campaign/markets/marketStandingIntegration.ts`.
- **Buy units on the market.** `purchaseUnit` in the unit market has no caller and no screen.
- **Regular maintenance.** `performMaintenanceCheck` is written and tested but no day step calls it, so neglected units never get worse.
- **Prisoners.** Prisoner events exist, but a battle never takes a prisoner, so they never happen.
- **Turnover settings.** `TurnoverSettingsPanel` is built but no page shows it.
- **A fuller star map.** Travel works, but the map has 40 systems; the full Inner Sphere data set has 3,359. _Where:_ the starmap seed used by `starmap.tsx`. _Source:_ `openspec/changes/archive/2026-05-20-wire-starmap-into-campaign/proposal.md`.
- **Solo campaign days.** The Solo desk can repair, rest, heal and train between missions. It does not run the general daily steps such as pay, markets and events. _Source:_ `docs/audits/2026-12-19-solo-two-missions.md`.
- **Getting back into your own campaign.** Losing the browser's owner credential locks the owner out, with no recovery route. Any route must not hand the campaign to someone else. _Where:_ `src/lib/campaign/authority/soloAuthority.RULES.md`.

## Battles and rules

- **Arrow IV and other artillery.** These weapons can be mounted but not fired as artillery. _Where:_ `src/utils/gameplay/indirectFire.ts`.
- **Hidden moves work the same for both sides.** Your board hides the computer's moves until the phase closes, but the computer plans with your true positions. Your board can also offer a hex that the server then refuses with a vague message. **Owner decision:** show the moves to the player, or hide them from the computer. Hiding them changes recorded replays. _Source:_ `openspec/planning/ACTIVE-CHANGES-ROADMAP.md`, open work 5.
- **Check the rules against the published books.** The app follows a pinned MegaMek revision. No one has compared the results with the printed editions and errata. The gyro step and patchwork armor on fixed-wing units are not measured against MegaMek either.
- **Remaining piloting-roll and phase-damage differences from MegaMek.** _Where:_ the open changes `close-combat-psr-parity-gaps` and `align-runner-phase-damage-and-heat-psr`.
- **Six GM battle corrections.** Position, damage, heat, initiative, rescue and objective edits stay disabled until each writes an event, because the next event would erase them.
- **Two tactical settings do nothing.** `autoCycleActiveUnit` is saved but never read and has no control. `autoCenterOnActivation` exists only in a comment. Build or remove them. _Where:_ `src/stores/useTacticalSettingsStore.ts`.

Smaller known limits are written beside the code in its `*.RULES.md` files: heat, line of sight, terrain cover, cluster weapons, ProtoMechs, vehicles, quirks and pilot status.

## Units, sheets and designs

- **Capital ship record sheets.** Auxiliary rule sheets and exact PDF appearance are also unchecked. _Where:_ `src/services/printing/recordsheet/RULES.md`.
- **Import every published unit correctly.** _Where:_ the open changes `establish-all-unit-data-parity` and `critical-slot-recovery-core`.
- **More custom designs in combat.** Custom two-legged BattleMechs can fight. Other families cannot. _Where:_ the open change `enable-saved-custom-unit-combat`.

## Desktop app and data

- **Matches are saved in the wrong folder.** The desktop app sets a user-data path for the main database but not for matches (`MULTIPLAYER_DB_PATH`), so match history goes to `./data` beside the program. An update or a read-only install folder can lose it. _Where:_ `desktop/electron/main.window.ts`. _Source:_ `openspec/council-decisions/2026-12-22-repository-split.md`.
- **Stop making backups.** The owner ruled them out, but the desktop app still makes them (`enableBackups: true` in `desktop/electron/main.config.ts`, `BackupService`).
- **A plain "Export data".** On the owner's backlog. _Source:_ roadmap ledger, `DESKTOP-DATA-EXPORT-1`.
- **Refuse a match database from a newer version.** The main database already does this with a clear message (`SQLiteService.ts`). The match database has no such check (`DurableMatchStore.ts`). _Source:_ roadmap ledger, `DESKTOP-GUARDS-1`.
- **Switch live data to the new format.** The conversion is rehearsed on copies only; no player's data has been switched. One fault is known: an interrupted rehearsal leaves a partly written file, because `fileCutoverIo.ts` writes straight to the final name. _Where:_ [the cutover rules](../src/services/persistence/cutover/RULES.md).
- **Finish or remove the "applied view" receipts.** `installApplicationReceipts` in `CampaignHostRegistry.ts` has no production caller. The old roadmap marks this work done, but no player reaches it.

## Miniatures

This work moves to its own repository. Until then its records stay where its scripts read them.

- **Packaged apps have no models.** The release, desktop-pack and Docker builds do not fetch them, and there is no in-app download. Those builds draw the simple built-in pieces.
- **More bodies and mounts.** Panther and Wasp are covered; Catapult is partly done; the rest need work. _Where:_ [connection plan](../openspec/planning/miniature-weapon-mounts.md), [classic list](audits/2026-12-20-classic-miniatures.md), [wish list](audits/2026-12-17-miniature-wishlist.md), and the open changes `roll-out-prepared-weapon-mounts`, `chassis-hardpoint-hierarchy-and-hotswap` and `artist-model-hotswap-no-procedural-fallback`.
- **Smaller gaps.** The Wasp WSP-3S does not draw its TAG. Quick Game has no switch for fitted mounts. Orbit's frame rate is not measured on a real graphics card. Details: [19 December record](audits/2026-12-19-miniatures-ship.md#what-is-not-done).

## Building MekStation

- **Split the repository.** Only the first step is done. _Where:_ [the plan](repository-split/2026-12-22-repository-split.md) and [the TypeScript page](repository-split/2026-12-22-typescript-organisation.md), which also lists the package updates.
- **Use less memory.** `equipmentBVCatalogData.ts` loads 38 files at start, and `CanonicalUnitService` never drops a unit it has loaded.
- **Two slow miniature tests** (`stockMounts.test.ts`, `bodyDetail.test.ts`) run on every code pull request. They only need to run when their inputs change.
- **Re-capture two co-op scenario packs.** `coop-host-review` and `coop-guest-proposal` have no approved generator, so the Nightly re-capture skips them. It stops skipping a pack when this entry no longer names it. _Where:_ `e2e/scenario-packs/quarantine.ts`.
- **Browser proof for thirteen campaign areas.** `docs/qc/mekstation-subsystem-coverage.json` lists each with what it lacks: a seeded campaign, a test hook or the screen itself. Aging, random events and ranks with pay have no screen at all.

## Maybe still wanted

I could not settle these from the code. Each needs a yes or no from the owner.

| Idea                                                                                                  | Date        | Source                                                                   |
| ----------------------------------------------------------------------------------------------------- | ----------- | ------------------------------------------------------------------------ |
| Step through the automatic phases to the next choice, with the same controls in campaign and skirmish | 16 Dec 2026 | playthrough, item 4                                                      |
| Offer a different opponent without rebuilding the force                                               | 16 Dec 2026 | playthrough, item 5                                                      |
| Show damage taken, armor lost and excess damage separately, and use one rule for who gets a kill      | 16 Dec 2026 | playthrough, item 6                                                      |
| Make light units easier to tell apart, and add a short key for map overlays                           | 16 Dec 2026 | playthrough, item 7                                                      |
| Show catalog matches before Battle Value has loaded                                                   | 16 Dec 2026 | playthrough, item 8                                                      |
| Move a surviving pilot from a destroyed unit into another. Today only reserves can take another seat  | 19 Dec 2026 | `openspec/planning/ACTIVE-CHANGES-ROADMAP.md`, open work 4               |
| Fight against ProtoMechs in a skirmish                                                                | 12 Dec 2026 | `docs/audits/2026-12-12-mekstation-direction.md`                         |
| Share a replay with someone. Today a replay file can be opened but there is no button to save one     | Jan 2026    | `openspec/changes/archive/2026-01-20-add-audit-timeline`                 |
| Chat during a match                                                                                   | Feb 2026    | `openspec/changes/archive/2026-02-13-add-multiplayer-support`            |
| Re-run a simulated battle from its seed (`--reproduce`)                                               | May 2026    | `openspec/changes/archive/2026-05-06-add-encounter-swarm-harness`        |
| Choose how much you know about the opponent. Only a test page has this                                | May 2026    | `openspec/changes/archive/2026-05-21-add-configurable-opponent-intel-ui` |

"Playthrough" is `docs/audits/2026-12-16-mekstation-playthrough.md`.

## Open changes

One line each for the folders in `openspec/changes`, judged from the code.

### Built. Only the folder is still open

| Folder                                                                                                             | What it added                                                             |
| ------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------- |
| `activate-replay-fidelity-writer`                                                                                  | New battles record which rules version produced them                      |
| `prepare-replay-fidelity-readers`                                                                                  | Older readers refuse a newer recording with a clear request               |
| `version-battle-turn-sequence`                                                                                     | Recordings state which turn order they used                               |
| `activate-shared-campaign-battles`                                                                                 | Players review the saved rules before a shared battle                     |
| `run-authoritative-campaign-encounters`                                                                            | One engine runs campaign encounters                                       |
| `play-a-solo-campaign-battle`                                                                                      | A playable Solo campaign loop                                             |
| `recover-between-solo-missions`                                                                                    | Repair, rest, clinic and training between Solo missions                   |
| `add-contract-lifecycle-s1`, `add-contract-lifecycle-s1b`                                                          | The staged contract model and its reader. Off until the later steps exist |
| `add-guided-battle-demo`                                                                                           | A battle to watch without setup                                           |
| `add-playable-tabletop-battlefield`                                                                                | The raised tabletop map                                                   |
| `immersive-mobile-battle`                                                                                          | Battle controls for phones                                                |
| `compact-battle-header`                                                                                            | The larger emblem and wordmark                                            |
| `show-movement-consequences`                                                                                       | What a move costs before you commit                                       |
| `streamline-unit-setup`                                                                                            | Shorter unit setup                                                        |
| `complete-designer-journey`                                                                                        | Compare, check and share a design                                         |
| `fit-equipment-from-catalog`                                                                                       | The equipment catalog keeps your place                                    |
| `unify-editor-build-feedback`                                                                                      | One place for build problems                                              |
| `preserve-design-and-campaign-unit-identity`                                                                       | Designs and campaign units keep their identity                            |
| `harden-unit-and-combat-rules`                                                                                     | Wider checks of construction and combat rules                             |
| `verify-shared-unit-calculations`                                                                                  | The same calculation everywhere                                           |
| `disable-gm-non-event-corrections`                                                                                 | Turned off six corrections that were silently lost                        |
| `add-miniature-workshop`, `preview-equipped-miniatures`, `render-battle-miniatures`, `automate-gallery-hardpoints` | The workshop and the models in battle                                     |
| `install-openspec-cli-from-lockfile`                                                                               | A pinned OpenSpec tool                                                    |

### Partly built

| Folder                                        | What it wants                                         | How far main is                                            |
| --------------------------------------------- | ----------------------------------------------------- | ---------------------------------------------------------- |
| `add-authoritative-history-branches`          | Corrections keep the old history beside the new       | Early steps only                                           |
| `add-coop-hire-offer-authority`               | The host decides hires                                | Works; guests cannot see offers                            |
| `adopt-combat-journal-cutover-and-gm-rewind`  | GM rewind in live matches                             | Code present, switched off                                 |
| `align-runner-phase-damage-and-heat-psr`      | The simulator counts damage per phase as MegaMek does | Most fixes in                                              |
| `close-combat-psr-parity-gaps`                | Piloting rolls match MegaMek                          | All but the last few                                       |
| `complete-encounters-without-page`            | Encounters finish without an open page                | Fast-forward and co-op code present; closing checks open   |
| `critical-slot-recovery-core`                 | One reader for critical slots                         | Most in                                                    |
| `enable-saved-custom-unit-combat`             | Custom units can fight                                | Two-legged BattleMechs only                                |
| `establish-all-unit-data-parity`              | Every published unit imports correctly                | Most families measured                                     |
| `harden-gm-two-player-campaign-sessions`      | Durable GM and two-player campaigns                   | Large; most in. Final acceptance needs people              |
| `preserve-combat-vehicle-turret-source-facts` | Vehicle turrets keep their source facts               | Omni turret allowances in; unknown equipment blocks remain |
| `validate-combat-omni-turret-mechanisms`      | Check Omni vehicle turret weight                      | Fields in, check missing                                   |
| `settle-turn-limit-outcome`                   | A turn limit ends in a clear result                   | The draw rule is in                                        |
| `artist-model-hotswap-no-procedural-fallback` | Artist models only, no simple pieces                  | Most in                                                    |
| `chassis-hardpoint-hierarchy-and-hotswap`     | Swap miniature weapons while playing                  | Most in                                                    |
| `roll-out-prepared-weapon-mounts`             | Fitted weapons on every body                          | Three bodies                                               |

### Not started

| Folder                                     | What it wants                                       |
| ------------------------------------------ | --------------------------------------------------- |
| `add-cross-stream-effect-receipts`         | A battle's result reaches its campaign exactly once |
| `prove-saved-custom-unit-campaign-journey` | Three people play a custom unit through a campaign  |
