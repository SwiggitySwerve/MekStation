# Replay producer-rules versions

[`ReplayFidelityVersion.ts`](ReplayFidelityVersion.ts) owns the writer version, the reader maximum and the immutable rule registry. The newest producer and current reader maximum are both **5**. Campaign revisions, preset versions, event schemas, projectors and source revisions are independent.

- New playable battles opt into producer 4. Callers that keep the six-phase rules, including standalone simulations, still write producer 3. Only a battle with a [battlefield rule](#battles-with-a-battlefield-rule) writes producer 5, in either order of play. Import and recovery retain the original opening. Absent metadata stays absent and reads as 1. Versions 1 and 2 have no named rules.
- A new semantic release adds named rules at exactly the next writer version. Published names, thresholds and definitions are immutable. Consumers call `isReplayFidelityRuleEnabled` with a registered rule and the retained version. The [release tests](../../utils/gameplay/__tests__/battleOpening.test.ts) exercise the named rules. Static checks do not enforce every caller's use of this helper.
- Stored-log GETs use `REPLAY_FIDELITY_READER_MAX_QUERY`. Session joins announce their reader maximum too. A missing capability means 1. An older tab receives a reload reason before delivery of a newer opening.

## Recorded and alternating battles

Producer 4 retains both producer 3 rules and adds `sequencedTurns`. The opening must carry `turnSequence: 'alternating'`. The initiative winner chooses which side acts first. Eligible units alternate declarations. Early melee resolves before simultaneous shooting, and a unit that attacks early cannot attack again in regular melee. The [turn tests](../../utils/gameplay/__tests__/sequencedTurns.test.ts) exercise the order and recovery boundaries. The [reader tests](../../../../play/src/lib/multiplayer/__tests__/RecordedBattleReaders.test.ts) compare the same saved events across replay surfaces.

Producer 3 retains the following two rules. Its opening cannot carry a turn sequence.

- `recordedHouseRules` requires a complete opening with a bounded map, turn limit, seed, pinned base, selection revision and every effective value. [Opening validation](../../utils/gameplay/battleOpening.ts) detaches, checks and freezes the record. New decisions read the recorded choices even if the campaign changes later.
- `campaignDeployment` carries starting condition and moves off-board starting units to free hexes in their deployment half. This can change positions and subsequent results for a newly launched simulation. A stored log retains its original events.

[Hosted creation](../../../../server/src/lib/multiplayer/server/ServerMatchHostBootstrap.ts) binds the session and every new event's `gameId` to the server match ID. Recovery preserves historical event IDs. Hosted dice stay under server control. [Local recordings](../../engine/RULES.md) carry separate evidence for dice and AI decisions.

Public replay admission requires the standalone selection or an ordinary encounter binding verified by the server. It refuses private starting conditions, reserved development and co-op IDs, incomplete settings and mismatched event sequences.

## Battles with a battlefield rule

Producer 5 is for battles whose battlefield needs more than producers 3 and 4 can record: what its ground holds, or what shape it has. It retains the rules of producer 4 and adds `infantryTrenches`: a hex with the `trench` terrain is MegaMek's fortified hex. It adds `infantryTunnels`, MekStation's own rule: the opening lists tunnels between bunkers, and infantry goes through them off the board ([`tunnels.ts`](../../utils/gameplay/tunnels.ts)). Tunnels are recorded only when the optional rule `mekstation_tunnels` is on and the map has some. It adds `builtRamparts`: a hex that the map generator raised as a bank has the `rampart` terrain, at level 1, in place of clear ground. That is a name for the screens and changes no rule; the [battle](../../engine/__tests__/rampartBattles.test.ts) and [hex tests](../../utils/gameplay/__tests__/rampartHexes.test.ts) hold this. It also adds `rectangularBoards`: a configuration with `mapHalfWidth` is fought on a long or wide map. Both writers of an opening take the producer and the order of play from `openingStamp` in [`battleOpening.ts`](../../utils/gameplay/battleOpening.ts). It sees the recorded configuration, the ground and the order, and answers 5 when a battlefield rule applies and otherwise what the battle always recorded. Every other battle therefore stays byte for byte what producers 3 and 4 wrote. An opening of producer 1 to 4 that has a trench or a rampart is refused. Battles on ramparts from before this rule recorded 3 or 4 and the height only; they keep opening, without the mark. A half width is refused for producers 1 and 2 only: sandbox battles on a long map recorded 3 or 4 before this rule had its name, and they keep opening. The [board tests](../../engine/__tests__/rectangleRecord.test.ts) hold this.

The rule says how a board is recorded, not who can show it. Skirmishes, encounters, campaigns, hosted matches and the replay page refuse a long or wide map in [`rectangleDoors.ts`](../../utils/gameplay/rectangleDoors.ts) until each of them builds one. Opening such a door needs no new writer.

Because producer 5 covers both orders of play, its opening must name one: `turnSequence` is `'alternating'` or `'six-phase'`, and an opening without it is refused. `sequencedTurns` follows that name. Producer 4 still accepts only `'alternating'`, and producer 3 still cannot carry the field. The [trench tests](../../utils/gameplay/__tests__/fieldWorks.test.ts) and the [tunnel tests](../../utils/gameplay/__tests__/tunnelOpening.test.ts) hold all of this.

**Adding a further rule before producer 5 is released.** Producer 5 is published once; until then its list is open. A new rule takes these steps; a new writer number only after a release has shipped 5.

1. Name it in `BATTLEFIELD_RELEASE.rules` in `ReplayFidelityVersion.ts`, with `introducedIn: 5` and its definition.
2. Let `openingStamp` answer 5 for it. A terrain: add the type to `FIELD_WORKS` in `TerrainTypeDefinitions.ts`, which also makes older producers refuse it. Anything else: add its question to `openingStamp`, and refuse it for producers 1 and 2 beside the field works in `readBattleOpening` (`RecordedBattleOpening.ts`).
3. A new field of the opening goes into `battlefieldGameCreatedSchema` only, in `CombatLifecycleBaselineSchemaPack.ts`. The schemas of producers 3 and 4 stay as they are and refuse it.
4. Extend the list of rule names in `fieldWorks.test.ts`.

## Historical continuation

The source at `d5b4184e848829c6f087996691178522d7d90f72` and a later source both stamped 2. The former counted uncovered hull-down as +2. The latter counted zero. A bare 2 cannot identify the calculation.

An explicit continuation with [externally verified provenance](../../utils/gameplay/battleOpening.ts) supports a producer 2 BattleMech opening from that exact revision. A mixed-family opening or an unknown source fails this check. The review helper reports “Rules not recorded” and preserves the event bytes.

Legacy compatibility paths still exist. Successful playback alone cannot guarantee a historical next shot. The [offline rehearsal](../../../../server/src/services/persistence/cutover/rehearsal/README.md) allows review of a completed log with missing provenance and blocks an active battle whose continuation it cannot prove.

A stamp never rewrites a stored history: import, storage, recovery and the live mirror keep an absent or explicit stamp as it is. A stored log above the requester's reader maximum is refused, whatever other stamps surround it. People who play or watch together therefore need the same version of the app, and release notes for a new writer version must say so.
