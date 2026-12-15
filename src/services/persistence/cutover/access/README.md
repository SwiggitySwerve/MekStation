# Copied shared-campaign access

`verifyCopiedAccess({ campaign, matches?, asOf? })` checks, for the Phase 5 cutover coordinator, that shared-campaign access on isolated copies still means what it meant before the copy ([Phase 5](../../../../../openspec/planning/CAMPAIGN-HOUSE-RULES.md#phase-5--compatibility-and-cutover), [records to reconcile](../../../../../docs/audits/2026-12-12-mekstation-direction.md#records-to-reconcile-before-cutover): grants, host IDs, seat and device links, delivery cursors). The [copy owner](../sqlite/README.md) proves bytes and tables, and the [link inventory](../links/README.md) proves record links. This folder proves the access records.

## Use

- Pass open, idle `better-sqlite3` handles on isolated copies with current migrations. Read-only handles work. `campaign` is the `SQLiteService` database. `matches` is the `DurableMatchStore` database and is optional. `asOf` is an ISO time used only to count expired grants, because the verifier reads no clock.
- The function reads the copied stores synchronously through the link reader's read-only guard. It derives the expected triggers and unique indexes by applying the access migrations in a private in-memory database. The test checks that neither copy changes and that no global SQLite service is called.
- It throws only for unusable handles or an unparseable `asOf`. Problems in the data become issues.
- A missing access table is listed in `absentTables` and is not an issue. A missing match handle sets `counts.sessions` to `null`.

## Report

`{ format, clean, issues, counts, absentTables, proofHash }`. `clean` means no issues. Each issue is `{ code, store, table, ref }`. `ref` is the sha256 of the row's key tuple, or of the guard or session name, so it identifies a row without carrying it. No campaign, participant, grant or host ID, public key, ciphertext, timestamp or credential is returned. `proofHash` is the sha256 of the canonical JSON of the report, `asOf` and the digests of every table read. Those digests equal the copy inventory's `contentHash`, so the hash changes whenever a copied access table changes.

## Checks and their owners

| Code                                                   | Refused when                                                                                                                                                      | Owner or rule source                                                  |
| ------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------- |
| `access-guard-missing`                                 | A present table has lost a write guard: the three `campaign_grant` triggers, `idx_campaign_session_single_gm` or the seat-operation unique index                  | Migrations 14, 17 and 33                                              |
| `access-guard-changed`                                 | The stored definition differs from the owner's trigger or unique index under the same name.                                                                       | Migrations 14, 17 and 33                                              |
| `host-instance-missing`                                | Campaigns exist but `campaign_host_instance` has no row, so the restored host would mint a new identity and break replicas pinned to the old one                  | `readHostInstanceId`                                                  |
| `campaign-authority-unreadable`                        | The stored envelope or its authority fails hydration                                                                                                              | `hydrateCampaignRecord` with the copy's host ID                       |
| `source-instance-mismatch`                             | A source campaign is stored under another host's identity                                                                                                         | `prepareCampaignWrite` stamps the host on every source write          |
| `replica-self-sourced`                                 | A replica names this host as its source                                                                                                                           | `redeemCampaignGrant` refuses this                                    |
| `grant-unreadable`                                     | The grant store rejects the row                                                                                                                                   | `SQLiteCampaignGrantStore.getGrant`                                   |
| `grant-campaign-missing` / `grant-campaign-not-source` | The grant's campaign is absent, or is not a readable source                                                                                                       | `evaluateSourceMutationGate`, the share service's issue gate          |
| `cursor-grant-missing` / `cursor-grant-mismatch`       | A delivery cursor names no grant, or its campaign or participant differs from the grant                                                                           | `handleCampaignGrantJoin` resumes cursors by grant                    |
| `participant-campaign-missing`                         | A seat names an absent campaign                                                                                                                                   |                                                                       |
| `participant-times-invalid`                            | `bound_at` is unparseable, or `revoked_at` is unparseable or earlier                                                                                              |                                                                       |
| `session-gm-duplicate` / `session-seats-over-limit`    | More than one active GM, or more than `TACTICAL_SEAT_LIMIT` active players, in one session                                                                        | `CampaignSessionParticipantStore`                                     |
| `session-campaign-mismatch`                            | A seated session's match row is hosted for another campaign                                                                                                       | `CampaignHostRegistry` restores the campaign from `meta.coopCampaign` |
| `host-gm-mismatch`                                     | The match row's `hostPlayerId` is not the session's single active GM, so the restored host would be refused `gm-seat-taken`                                       | `bindCampaignSyncConnection` claims the GM seat for the host          |
| `seat-generation-unrecorded`                           | A device seat's current generation has no operation, or the operation kind does not match the seat's state (for example a revocation undone without an operation) | `LocalSeatCredentialRepository` writes one operation per generation   |
| `seat-generation-regressed`                            | An operation records a later generation than the seat holds, or its seat row is gone                                                                              | Same                                                                  |
| `seat-key-shared`                                      | Two seats hold one public key and would derive one player ID                                                                                                      | `derivePlayerId`                                                      |

Revoked grants, expired grants, revoked players, former GMs and their delivery cursors are history. They are counted and never refused. The access check counts a seated session whose match row is absent in `sessions.withoutMatch`. The [link inventory](../links/README.md) separately requires evidence of the session from a revision row or a matching registration before activation.

## What the test proves with the production owners

The fixture writes every access record through its owner, then `createSqliteCopyRun` and `restoreSqliteCopyRun` back up and restore both files. Keys and passwords are generated per run. On a restored copy:

- `verifyCampaignGrantToken` accepts the active grant and refuses revoked, expired, later-revoked and other-device (`bad-signature`) tokens.
- `handleCampaignGrantJoin` refuses the grant for another campaign and for another participant.
- `isActiveCampaignGm`, `issueShareGrant` and `bindCampaignSessionParticipant` keep editing and sharing with the active GM. They refuse players, the former GM, a replica and a GM intruder.
- `LocalSeatCredentialService.mint` mints only for the active seat with the right password. It refuses a wrong password and a revoked seat.

Each negative verifier case changes one copied row or schema object. The mutant receipts are in `.review/phase5/access-*`.

## Limits

- Guards are checked by name. Their SQL text is covered by the copy inventory's schema hash, not compared here.
- Signatures are not re-proved, because tokens are not stored. The trust anchor is the pinned `issuer_public_key`, which is copied byte for byte. The test proves verification against it after restore.
- Links from seats to `campaign_session` and from matches to campaigns belong to the link inventory and are not repeated here.
- Grants held by replicas live on their source host and cannot be checked from a replica's copy. Grant issuer keys are client identities and are not matched to `vault_identities`.
- Seat lockout counters, `delivery_epoch_id` existence, browser stores, vault exports and the Electron archive are not checked.
- When the host row is missing, pre-D2 campaign rows without `instanceId` also report `campaign-authority-unreadable`.
- `CampaignSessionParticipantStore`, `readCampaign` and the share service's GM gate read `getSQLiteService()`. The test routes that module to the restored copy with `jest.mock`. An optional handle on those functions would remove the mock.
