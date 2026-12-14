# Replay producer-rules versions

@spec openspec/specs/replay-library/spec.md
@spec openspec/specs/game-session-management/spec.md

[`ReplayFidelityVersion.ts`](ReplayFidelityVersion.ts) owns the writer version, the reader maximum and the immutable rule registry. The current writer and reader maximum are both **3**. Campaign revisions, preset versions, event schemas, projectors and source revisions are independent.

- New creation factories stamp 3. Import and recovery retain the original opening. Absent metadata stays absent and reads as 1. Versions 1 and 2 have no named rules.
- A new semantic release adds named rules at exactly the next writer version. Published names, thresholds and definitions are immutable. Consumers call `isReplayFidelityRuleEnabled` with a registered rule and the retained version. The [release tests](../../utils/gameplay/__tests__/battleOpening.test.ts) exercise the named rules. Static checks do not enforce every caller's use of this helper.
- Stored-log GETs use `REPLAY_FIDELITY_READER_MAX_QUERY`. Session joins announce their reader maximum too. A missing capability means 1. An older tab receives a reload reason before delivery of a newer opening.

## Current producer

Producer 3 retains the two semantics first tested on development records.

- `recordedHouseRules` requires a complete opening with a bounded map, turn limit, seed, pinned base, selection revision and every effective value. [Opening validation](../../utils/gameplay/battleOpening.ts) detaches, checks and freezes the record. New decisions read the recorded choices even if the campaign changes later.
- `campaignDeployment` carries starting condition and moves off-board starting units to free hexes in their deployment half. This can change positions and subsequent results for a newly launched simulation. A stored log retains its original events.

[Hosted creation](../../lib/multiplayer/server/ServerMatchHostBootstrap.ts) binds the session and every new event's `gameId` to the server match ID. Recovery preserves historical event IDs. Hosted dice stay under server control. [Local recordings](../../engine/RULES.md) carry separate evidence for dice and AI decisions.

Public replay admission requires the standalone selection or an ordinary encounter binding verified by the server. It refuses private starting conditions, reserved development and co-op IDs, incomplete settings and mismatched event sequences.

## Historical continuation

The historical source at `d5b4184e848829c6f087996691178522d7d90f72` and the later Phase 2 source both stamped 2. The former counted uncovered hull-down as +2. The latter counted zero. A bare 2 cannot identify the calculation.

An explicit continuation with [externally verified provenance](../../utils/gameplay/battleOpening.ts) supports a producer 2 BattleMech opening from that exact revision. A mixed-family opening or an unknown source fails this check. The review helper reports “Rules not recorded” and preserves the event bytes. The [historical comparison](../../../docs/audits/2026-12-14-phase-3-campaign-encounters.md#historical-continuation) covers the measured shots only.

Legacy compatibility paths still exist. Successful playback alone cannot guarantee a historical next shot. The [offline rehearsal](../../services/persistence/cutover/rehearsal/README.md) allows review of a completed log with missing provenance and blocks an active battle whose continuation it cannot prove.

See [the published writer change](../../../openspec/changes/activate-replay-fidelity-writer/proposal.md) and [the lock proofs](../../../docs/audits/2026-12-11-r11a-fidelity-writer.md).
