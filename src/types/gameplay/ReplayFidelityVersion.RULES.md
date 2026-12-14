# Replay producer-rules versions

@spec openspec/specs/replay-library/spec.md
@spec openspec/specs/game-session-management/spec.md

`ReplayFidelityVersion.ts` owns producer version metadata, compatibility reads and release-rule validation. Writer and reader maximum are independent. Event/schema/projector/source versions do not select producer rules.

- Published creation factories stamp writer 2. Import and recovery keep the original stamp. Absent metadata stays absent and reads as 1.
- Published 1 and 2 are permanently rule-free. Version 2 makes no exactness guarantee.
- Each semantic release adds named rules at exactly the next writer version. Existing names, thresholds and definitions cannot change or disappear. The frozen releases and fixture tests preserve published facts.
- Consumers call `isReplayFidelityRuleEnabled` with the named rule and the retained log version. It rejects a rule introduced at 1 or 2. The detached C-1c 2b witness is disabled at 2 and enabled at 3 and above; it does not activate that future rule.
- The release validator and consumer guard enforce their own contracts. There is no repository-wide static gate preventing a future caller from bypassing the public helper; review and the required future rule-specific witnesses must cover that misuse.
- Stored-log GETs refuse a log stamped above the requester's `replayFidelityReaderMax` (absent means 1), so an older tab gets the reload reason instead of a history it cannot fold. Callers send `REPLAY_FIDELITY_READER_MAX_QUERY`, never a literal.

## Development producer

The explicit development switch is available only in development and tests. Producer 3 requires a bounded map, turn limit, seed, pinned base, selection revision and every effective house rule. It carries starting campaign condition and fits off-board deployments to the recorded map. [Opening validation](../../utils/gameplay/battleOpening.ts) detaches and freezes the complete record. Public reader negotiation and the published registry stay at 2. Public replay writers refuse private openings and reserved match IDs before touching the replay index.

The [development release test](../../utils/gameplay/__tests__/battleOpening.test.ts) pins both named semantics, `recordedHouseRules` and `campaignDeployment`, and checks them against release 2. Phase 5 may publish 3 with those semantics. A different meaning needs a later version and a reader for existing development records.

## Historical continuation

The historical source at `d5b4184e848829c6f087996691178522d7d90f72` and the later Phase 2 source both stamped 2. The former counted uncovered hull-down as +2. The latter counted zero. A bare 2 cannot identify the calculation.

The explicit development continuation reader requires an externally verified source revision. The supported historical case is a producer 2 BattleMech opening from that exact revision. Its interactive ranged path preserves the original wound and posture modifiers and the original handling of leg hits. A mixed-family opening or an unknown source fails continuation. The review helper returns “Rules not recorded” and preserves the event bytes. The [historical comparison](../../../docs/audits/2026-12-14-phase-3-campaign-encounters.md#historical-continuation) covers the measured shots only.

Legacy production recovery still uses the current calculation for unmarked choices. It cannot guarantee the original next shot for older producer 2 builds. Identifying those recordings and routing ambiguous cases to review remain Phase 5 work.

See [the published writer change](../../../openspec/changes/activate-replay-fidelity-writer/proposal.md) and [the lock proofs](../../../docs/audits/2026-12-11-r11a-fidelity-writer.md).
