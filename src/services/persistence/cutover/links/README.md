# SQLite link inventory

`inventorySqliteLinks({ campaign?, matches? })` reports the links between records that SQLite does not declare, for the Phase 5 staging coordinator ([records to reconcile](../../../../../docs/audits/2026-12-12-mekstation-direction.md#records-to-reconcile-before-cutover)). The [copy owner](../sqlite/README.md) already proves bytes, keys, tables and declared foreign keys.

## Use

- Pass open `better-sqlite3` handles on isolated copies with current migrations. Read-only handles work. Give the campaign database (`SQLiteService`) and the match database (`DurableMatchStore`) separate handles. Either may be omitted. Links into a missing store are `unchecked`.
- The function opens nothing, runs only statements SQLite reports as read-only, and changes no global state. It reads every row of the tables it knows into memory.
- It throws only for unusable handles. Problems in the data become findings.

## Joining with the copy inventory

- Each `ISqliteRecordRef` has `{ store, table, key, rowHash }`. `key` is the same `encodeSqliteTuple` string as a line of `inventory/<label>.keys.json`. `rowHash` is the per-row digest that `inventorySqliteDatabase` sorts into the table's `contentHash`.
- `tables[]` lists each table read with its `rowCount` and `contentHash`. These must equal the copy inventory for the same snapshot. A difference means the handles are not that snapshot.
- Content appears only as SHA-256 digests: `payloadSha256`, `dataSha256`, `damageStateSha256`, `combatStateSha256` and `outcomeSha256`. Compare digests before and after conversion. No payload, save, receipt, credential or key is copied.
- `inventoryHash` covers the whole report and is stable across copies of the same data.

## Findings

Block activation on any finding. Severities are `conflict`, `dangling`, `ambiguous` and `unsupported`. Every dangling or ambiguous link is also a finding. `absent` links are optional targets that are missing, such as a pruned design revision, an NPC pilot without a vault record or a battle that exists only in browser storage. List them for review, but they do not block activation.

A roster unit's frozen construction is optional, because legacy and adopted assignments may never have had one, except for a unit that a solo battle's launch manifest names. Solo launch admits only a bound copy, and the copy is write-once. Solo settlement reads that copy again, so a missing copy is dangling there (`deployedRosterUnits` in `campaignLinks.ts`).

For a hosted match, check each campaign named in the co-op mission and registration. A repeated ID counts once. Different IDs raise `battle-claimed-by-campaigns`, even if both campaigns exist. A missing target also raises `dangling-reference`. The stored ID must already match the [multiplayer identity rule](../../../../types/multiplayer/MultiplayerEntityId.ts). Blank, untrimmed and oversized IDs raise `unparseable-record`. The inventory keeps the mission as the first lookup for delivery checks.

## Co-op sessions and claims

[Session lookup](sessionLinks.ts) first checks the campaign and session pair in `campaign_session`. Registration can precede the first readiness or branch revision. Until that row exists, the registering match can supply the session identity. Both its key and stored match ID must equal the session ID, and its co-op registration must name the same campaign. A mission match alone cannot stand in for registration. An omitted match store leaves the reference unchecked. A supplied store with no matching registration leaves it dangling. Seats, claims, mission matches and hosted encounters all use this lookup.

[Campaign creation](../../../../lib/campaign/authority/campaignCreationCheckpoint.ts) reserves a claim for each tactical slot. A `ForceClaimToCreation` link requires a slot placeholder and evidence of the GM seat in the same session, including a historical binding. Each referenced force must exist. An actual mission with the reserved ID is ambiguous. Every other claim must name an existing mission.

## Phase 5 launch and rule evidence

These tables are created by their owners on first use, so a store that never used a feature lists them in `absentTables`. That is not a finding.

- `encounter_battle_openings` (ordinary launch receipts): each row is judged by the receipt owner's `checkStoredOpening` (`services/encounter/EncounterOpeningReceipt.ts`), the same check the launch owner applies. The stored digest must be the hash of the stored opening, and the opening event must name the row's match, encounter and campaign. `readBattleOpening` must accept the opening and it must record the campaign's rules, or the row is a `rule-record-inconsistent` conflict; an opening the ordinary launch owner would never admit for its campaign is an `identity-mismatch`. The opening is attached to its battle as `encounterOpening`, whose `openingDigest` is the stored canonical SHA-256 only when every check passes, and null otherwise. A restart or a demotion in an older database can leave the opening `superseded`. Force deletion now preserves stored matches. A deleted completed encounter leaves the opening `encounter-absent`. Neither classification blocks the rehearsal.
- `hosted_encounter_links`: the link must name the same campaign, session, mission, contract, scenario and encounter as its hosted match, and the stored digest must recompute with `hostedEncounterLinkDigest` from the match's own request fingerprint. Its session and mission must exist. The encounter must still name the match, and a completed encounter needs a completed match. A pruned match leaves `digestVerified: null` without a finding.
- A match may have only one kind of launch record: an opening beside a solo battle, a hosted match or a hosted link is ambiguous, and so is a second encounter naming a linked match.
- `campaign_battle_rule_migrations` and `solo_rule_receipts` are read through their owners (`campaignRuleNotice`, `readRuleReceipt`) on a handle that still refuses writes. Unreadable rows are `unsupported`; rows the owner refuses are `rule-record-inconsistent` conflicts. The owner's message is not copied.
- `campaign_rule_reviews` rows must name a bound session participant.

## Limits

- Campaign envelopes are parsed, not migrated. Older schemas are reported as `needsMigration`.
- Canonical designs come from the catalog, outside SQLite, and are reported as `catalog-not-checked`.
- An ordinary or co-op roster unit with no copy stays `absent` even when `unitMaxStates[unit].assignedCopy` records one. A browser copy adopted from an earlier database can carry that digest without a copy here. A roster unit has no link to its pinned `unit_versions` row. That revision matters only when the copy is missing.
- Battle saves are checked for their match id and digest field only. They are not replayed.
- An opening is not replayed against its battle history, which SQLite does not hold for ordinary launches. Whether its campaign is still the local ordinary source is the launch owner's live check, not the inventory's.
- Rule receipt fingerprints and review bindings hash request and seat identity that SQLite does not hold, so they are not recomputed. Who was authorized to link or review is not persisted and is not checked.
- The [history checks](../histories/README.md) cover the event journal, branches, open solo operation reviews, settlement receipts and hosted event rows. [Access](../access/README.md) and [delivery](../delivery/README.md) cover their own grants, credentials and pending work. [Browser reconciliation](../reconcile/README.md) joins a supplied snapshot. The [rehearsal](../rehearsal/README.md) lists optional missing targets by link kind, source store, table, row hash and target ID. A standalone link report does not cover every vault share or Electron backup.
