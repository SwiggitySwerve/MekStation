# Cutover reconcile

Phase 5 offline checks over a verified browser snapshot. Every check is
read-only and server-side: nothing here is imported by client code.

## `verifyBrowserContinuations(snapshot, options?)`

Proves that each browser match log in a trusted snapshot copy is either an
active local match the browser can resume or a completed record that can be
reviewed.

```ts
verifyBrowserContinuations(
  snapshot: IBrowserStoreSnapshot,
  options?: { campaign?: Database.Database },
): Promise<{
  clean: boolean;
  checks: readonly { matchId: string; verified: boolean; reason?: string }[];
  proofHash: string;
}>
```

`options.campaign` is the campaign SQLite copy that matches the snapshot.
The caller opens it, read-only. Assigned built-ins are read from this handle
only, through `readAssignedDesign(campaignId, unit, campaign)`. The verifier
never reads the global SQLite service, the network or the custom-unit
library.

### Rules, in order (reason = `code: detail`)

1. Exactly one verified match record owns the log (`missing-metadata`,
   `ambiguous-log-ownership`, `browser-item-not-verified`), and the log has
   events (`missing-events`).
2. The shared gated reader admits the log (`match-log-refused`).
3. `completed` needs a finished log and is reviewed only. `active` needs a
   suspended log (`inconsistent-terminal-status`), no peer ids
   (`unsupported-hosted-mirror`) and a recorded seed
   (`unresolved-provenance`). Any other status is `unsupported-status`.
4. Cold recovery from the copy's events must reach the gated state digest
   (`recovery-refused`).
5. Assigned built-ins (`assignedCatalogUnits` in the match record):
   - Without `options.campaign`, the log is refused as
     `unresolved-provenance` (the construction is held only in the campaign
     store).
   - With it: the browser's own rules in `adaptAssignedCatalogUnits`
     (`InteractiveSession.recovery.ts`). The session needs a campaign id and
     a non-empty list. Each slot must exist once, carry the listed catalog
     ref and no custom snapshot, and read back as a bound canonical copy
     with the recorded digest. Any failure is
     `assigned-construction-refused: <browser message>`. A missing, partial
     (assignment without copy), edited (bytes fail their digest) or
     mismatched assignment is refused. Today's catalog is never used in its
     place.
6. The other units come from recorded snapshots or the installed catalog
   through `deriveServerAdaptedUnits`. A unit that cannot be rehydrated
   gives `missing-units`.
7. After validating the environmental conditions, the verifier calls
   [`InteractiveSession.fromLocalSessionWithUnits`](../../../../../../engine/src/engine/InteractiveSession.ts)
   with the resolved units and an empty terminal publication reader.
   [Local random evidence](../../../../../../engine/src/engine/RULES.md) must prove complete
   batches, consistent dice and the position of the AI decision stream.
   Missing or inconsistent evidence gives `unresolved-provenance`.
8. The recovered event count and last sequence must match the copied head.
   Other recovery failures give `recovery-refused`.

### Proof hash

`sha256Hex(canonicalJson({format, snapshotProof, clean, checks}))`. The
evidence for each check holds the status, outcome state, counts, producer,
seed, digests, proof kind and recovered unit ids. A verified log with
assignments also holds `assignedConstructions` (session slot to recorded
digest). Logs without assignments keep their earlier evidence shape, so
their hashes are unchanged.

### Limitations

- Local dice can be checked against the recorded seed. The AI draw counts can
  be checked for integrity and order, without reconstructing every choice.
- Unassigned canonical units are rehydrated from the installed catalog.
- Only canonical assignments are supported, matching the browser rule.
- The browser loads its canonical units over HTTP. Inspection uses the
  installed catalog and the copy's assigned records before calling the
  same local continuation owner.
- The copy verifier does not issue another command. Separate [continuation
  tests](../../../../../../engine/src/engine/__tests__/InteractiveSession.localRandomResume.test.ts)
  compare the next actions with uninterrupted play.
