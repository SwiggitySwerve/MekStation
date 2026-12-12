# Replay producer-rules versions

`ReplayFidelityVersion.ts` owns producer version metadata, compatibility reads and release-rule validation. Writer and reader maximum are independent. Event/schema/projector/source versions do not select producer rules.

- New creation factories stamp writer 2. Import and recovery never stamp or upcast; absent metadata stays absent and reads as 1.
- Published 1 and 2 are permanently rule-free. Version 2 makes no exactness guarantee.
- Each semantic release adds named rules at exactly the next writer version. Existing names, thresholds and definitions cannot change or disappear. The frozen releases and fixture tests preserve published facts.
- Consumers call `isReplayFidelityRuleEnabled` with the named rule and the retained log version. It rejects a rule introduced at 1 or 2. The detached C-1c 2b witness is disabled at 2 and enabled at 3 and above; it does not activate that future rule.
- The release validator and consumer guard enforce their own contracts. There is no repository-wide static gate preventing a future caller from bypassing the public helper; review and the required future rule-specific witnesses must cover that misuse.
- Stored-log GETs refuse a log stamped above the requester's `replayFidelityReaderMax` (absent means 1), so an older tab gets the reload reason instead of a history it cannot fold. Callers send `REPLAY_FIDELITY_READER_MAX_QUERY`, never a literal.

See `openspec/changes/activate-replay-fidelity-writer` and `docs/audits/2026-12-11-r11a-fidelity-writer.md` for the exact lock proofs.
