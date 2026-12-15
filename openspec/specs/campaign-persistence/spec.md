# campaign-persistence Specification

## Purpose

Defines Campaign Persistence requirements for Serialized Campaign Envelope, Campaign Serialization Round-Trip, Schema Version and Migration Ladder, and Server-Side Campaign Persistence Contract, preserving the source-of-truth scope introduced by archived change add-campaign-persistence.
## Requirements
### Requirement: Serialized Campaign Envelope

The system SHALL define a `SerializedCampaign` envelope that wraps a JSON-safe
campaign body with a schema version, campaign id, save timestamp, origin device
id, and a monotonic write version. The envelope MUST be fully JSON-serializable.

#### Scenario: Envelope carries required metadata

- **GIVEN** a live `ICampaign` is prepared for saving
- **WHEN** the persistence layer builds a `SerializedCampaign`
- **THEN** the envelope SHALL include `schemaVersion`, `campaignId`, `savedAt`, `originDeviceId`, `version`, and `body`
- **AND** the entire envelope SHALL pass `JSON.stringify` / `JSON.parse` without loss

#### Scenario: Body is JSON-safe

- **GIVEN** an `ICampaign` carrying `Map` fields and `Date` fields
- **WHEN** it is serialized into a `SerializedCampaignBody`
- **THEN** every `Map` field SHALL be represented as an array of `[key, value]` pairs
- **AND** every `Date` field SHALL be represented as an ISO 8601 string

### Requirement: Campaign Serialization Round-Trip

The system SHALL provide pure, total `serializeCampaign` and
`deserializeCampaignBody` functions that share a single field-map constant so
the two directions cannot drift, and a round-trip MUST reproduce the original
campaign. The battle-aftermath state — `repairQueue`, `salvageAllocations` (and
their reports), `pendingBattleOutcomes`, and `processedBattleIds` — SHALL be
included in the shared field-map so it survives a serialize/deserialize
round-trip on the server path and does not vanish on a server-fetch reload.

#### Scenario: Round-trip preserves the campaign

- **GIVEN** a fully-populated `ICampaign` with non-empty `missions`, `personnel`, and `forces` maps
- **WHEN** it is serialized and then deserialized
- **THEN** the result SHALL deep-equal the original `ICampaign`
- **AND** all `Map` fields SHALL be restored as `Map` instances
- **AND** all `Date` fields SHALL be restored as `Date` instances

#### Scenario: Field-map drift fails the build

- **GIVEN** an `ICampaign` field of type `Map` or `Date`
- **WHEN** that field is not listed in the shared field-map constant
- **THEN** a type-level test SHALL fail the build

#### Scenario: Battle-aftermath fields survive the round-trip

- **GIVEN** an `ICampaign` with a populated `repairQueue`, `salvageAllocations`,
  `pendingBattleOutcomes`, and `processedBattleIds`
- **WHEN** it is serialized and then deserialized
- **THEN** the deserialized campaign SHALL carry the same `repairQueue`,
  `salvageAllocations`, `pendingBattleOutcomes`, and `processedBattleIds`
- **AND** `processedBattleIds` SHALL be restored to its runtime dedup-guard shape from its
  serialized array form.

### Requirement: Schema Version and Migration Ladder

The system SHALL stamp every saved campaign with a schema version and SHALL run
an ordered migration ladder on every read so a snapshot saved under an older
version is upgraded to the current version before deserialization.

#### Scenario: Current-version snapshot passes through

- **GIVEN** a `SerializedCampaign` at the current schema version
- **WHEN** `migrateSerializedCampaign` runs on read
- **THEN** the snapshot SHALL be returned unchanged

#### Scenario: Ladder is idempotent

- **GIVEN** a snapshot already at the current schema version
- **WHEN** the migration ladder runs twice
- **THEN** both runs SHALL produce an identical snapshot

### Requirement: Server-Side Campaign Persistence Contract

The system SHALL persist campaigns server-side via `GET`, `PUT`, and `DELETE`
on `/api/campaigns/[id]`, storing the `SerializedCampaign` keyed by campaign id
through the shared server-store backend under a dedicated `campaigns:` keyspace.
The server-side store SHALL be the authoritative home of every campaign owned by
this server (per campaign-authority): a source campaign SHALL exist in the server
store from creation, `PUT` SHALL operate as the write-through of the source
instance's projection (not an optional export), and a campaign absent from the
server store SHALL NOT be presented as owned by this server even if a browser
cache holds a copy.

#### Scenario: Save a campaign

- **GIVEN** a `SerializedCampaign` for campaign C
- **WHEN** a client `PUT`s it to `/api/campaigns/C`
- **THEN** the server SHALL store the record
- **AND** the response SHALL carry the stored record with its incremented `version`

#### Scenario: Load a saved campaign

- **GIVEN** campaign C has been saved to the server
- **WHEN** a client `GET`s `/api/campaigns/C`
- **THEN** the server SHALL return the stored `SerializedCampaign`

#### Scenario: Load a missing campaign

- **GIVEN** no server record exists for campaign id `X`
- **WHEN** a client `GET`s `/api/campaigns/X`
- **THEN** the server SHALL respond `404`

#### Scenario: Creation lands in the server store immediately

- **GIVEN** a client completes the new-campaign wizard against this server
- **WHEN** creation is acknowledged
- **THEN** the campaign SHALL already exist in the server store
- **AND** a different browser context on the same server SHALL load it by deep link without any client-side handoff

#### Scenario: Delete a server record

- **GIVEN** campaign C has a server record
- **WHEN** a client `DELETE`s `/api/campaigns/C`
- **THEN** the server record SHALL be removed
- **AND** any client cache of C SHALL be treated as stale and SHALL NOT resurrect the campaign as server-owned

### Requirement: Stale-Write Conflict Detection

The system SHALL detect a stale write by comparing the `baseVersion` of an
incoming `PUT` against the stored record's current `version`, and MUST reject a
mismatched write rather than silently overwriting.

#### Scenario: Clean write increments the version

- **GIVEN** a stored campaign record at `version` N
- **WHEN** a `PUT` arrives with `baseVersion` equal to N
- **THEN** the server SHALL store the record at `version` N+1

#### Scenario: Stale write is rejected

- **GIVEN** a stored campaign record at `version` N
- **WHEN** a `PUT` arrives with `baseVersion` less than N
- **THEN** the server SHALL respond `409 Conflict`
- **AND** the response SHALL include the current stored record

### Requirement: Campaign List Summaries

The system SHALL provide `GET /api/campaigns` returning lightweight campaign
summaries without the full campaign body.

#### Scenario: List returns summaries only

- **GIVEN** three campaigns are saved on the server
- **WHEN** a client `GET`s `/api/campaigns`
- **THEN** the response SHALL contain three `ICampaignSummary` entries
- **AND** each entry SHALL carry `id`, `name`, `factionId`, `currentDate`, `balance`, and `updatedAt`
- **AND** no entry SHALL include the full serialized body

### Requirement: Campaign Persistence Store

The system SHALL provide a `useCampaignPersistenceStore` that owns the save and
load lifecycle, dirty tracking, debounced auto-save, and a save-state machine,
while leaving live campaign content in the existing campaign store.

#### Scenario: Auto-save fires after mutations settle

- **GIVEN** a loaded campaign with `dirty` false
- **WHEN** the campaign is mutated and no further mutation occurs for the debounce interval
- **THEN** the store SHALL serialize an immutable campaign snapshot and `PUT` it to the server
- **AND** `saveState` SHALL transition through `saving` to `saved`

#### Scenario: Rapid mutations coalesce into one save

- **GIVEN** a loaded campaign
- **WHEN** several mutations occur within the debounce interval
- **THEN** the store SHALL issue exactly one `PUT` after the last mutation

#### Scenario: Load rehydrates the live campaign

- **GIVEN** campaign C exists on the server
- **WHEN** `loadCampaign("C")` is called
- **THEN** the store SHALL fetch, migrate, and deserialize the record
- **AND** the resulting `ICampaign` SHALL be written into the campaign store

#### Scenario: Conflict surfaces both versions

- **GIVEN** a save that receives a `409 Conflict`
- **WHEN** the store handles the response
- **THEN** `saveState` SHALL become `conflict`
- **AND** both the local and server campaign versions SHALL be exposed for the player to choose between

#### Scenario: Offline save failure is non-fatal

- **GIVEN** the server is unreachable
- **WHEN** an auto-save is attempted
- **THEN** `saveState` SHALL become `error`
- **AND** campaign play SHALL continue uninterrupted using the local IndexedDB copy

### Requirement: Campaign Save Metadata

The system SHALL expose campaign save metadata — last-saved time, schema
version, and origin device — and surface it on the campaign dashboard with a
manual save action.

#### Scenario: Dashboard shows last-saved time

- **GIVEN** a campaign that has been saved at least once
- **WHEN** the campaign dashboard renders
- **THEN** it SHALL display the last-saved timestamp

#### Scenario: Manual save forces an immediate write

- **GIVEN** a loaded campaign with pending changes
- **WHEN** the player triggers the manual "Save now" action
- **THEN** the store SHALL issue an immediate `PUT` without waiting for the debounce
- **AND** the save metadata SHALL update on success

### Requirement: Campaign Creation Server Commit

The production campaign-creation submit path SHALL report success only after the assembled campaign, roster projection, and root force receive an accepted `saved` result from the existing server-backed persistence path.

#### Scenario: Wizard submission awaits accepted server state

- **GIVEN** campaign creation contains a saved custom roster unit
- **WHEN** the player submits the wizard
- **THEN** the production path SHALL commit through the campaign persistence store and issue the existing server `PUT`
- **AND** success feedback and dashboard navigation SHALL wait for an accepted `saved` result
- **AND** browser-local state, a queued request, or a test-only helper SHALL NOT satisfy acceptance

#### Scenario: Accepted record preserves source and roster identity

- **WHEN** the production server accepts the campaign
- **THEN** the accepted record SHALL contain the same campaign id, roster-instance id, saved-design `unitRef`, and `custom` source kind
- **AND** the root force SHALL contain that roster-instance id
- **AND** no stock substitution or serialized construction payload SHALL replace the saved-design identity

#### Scenario: Failed server commit remains recoverable

- **GIVEN** the assembled campaign receives a transport, validation, or server error
- **WHEN** creation handles the result
- **THEN** it SHALL suppress success and navigation and show an actionable save failure
- **AND** it SHALL retain the pending campaign, roster, and root-force identities
- **AND** retry SHALL persist the same campaign id without duplicate campaign, roster, or root-force entries

#### Scenario: Concurrent submit cannot duplicate the commit

- **WHEN** the player activates submit again while the same campaign id is pending
- **THEN** the second activation SHALL be disabled or ignored
- **AND** an accepted result SHALL be applied exactly once

#### Scenario: Creation conflict never auto-overwrites server state

- **GIVEN** campaign creation receives `409 Conflict` for the pending campaign id
- **WHEN** the persistence path handles the conflict
- **THEN** it SHALL keep an explicit unresolved conflict and SHALL NOT adopt the server version and automatically re-submit the full local snapshot
- **AND** it SHALL NOT report success or navigate
- **AND** a player-initiated retry SHALL retain the same pending campaign id
- **AND** an intervening server record SHALL remain unchanged until an explicit resolution policy is invoked

### Requirement: Campaign Snapshots Are Materialized Journal Projections
After campaign cutover, persisted campaign snapshots SHALL be rebuildable materializations of committed journal history rather than an independent write authority. Snapshot writes SHALL record the source branch, revision, projector version, deterministic schema/upcaster-pipeline fingerprint, and digest. A durable migration state and cutover marker SHALL identify the source snapshot revision/digest, imported baseline, compatible schema-pipeline fingerprint, and whether any journal-authority command has committed.

#### Scenario: Snapshot is stale
- **WHEN** a persisted snapshot trails the journal head
- **THEN** recovery SHALL apply the contiguous committed tail or rebuild from an earlier base
- **AND** it SHALL not overwrite newer journal history with the stale snapshot

#### Scenario: Replay pipeline changed without a projector-version change
- **WHEN** a snapshot's schema-pipeline fingerprint differs from the registered deterministic upcaster/target-schema pipeline
- **THEN** recovery SHALL discard the snapshot and rebuild from compatible journal history before fan-out
- **AND** a matching projector version or stored digest SHALL NOT make the stale materialization admissible

#### Scenario: Rollback reader is required
- **WHEN** application rollback occurs after journal rows exist
- **THEN** the rollback SHALL use a schema-compatible reader and stop unsafe new admission
- **AND** it SHALL not delete or rewrite journal history

#### Scenario: Snapshot rollback is requested before first journal command
- **WHEN** the journal head still equals its imported baseline
- **THEN** an audited rollback MAY restore the compatible legacy reader
- **AND** the migration marker and journal rows SHALL remain intact

#### Scenario: Snapshot rollback is requested after journal authority wrote
- **WHEN** any journal-authority command committed after the imported baseline
- **THEN** snapshot-authority fallback SHALL be prohibited
- **AND** the campaign SHALL use a compatible journal reader or enter a truthful blocked state

### Requirement: Campaign Creation Recovery Preserves Population and Pending Work

Campaign creation SHALL reuse a pending campaign only after its selected units,
pilots, assignments and construction maxima preparation have completed. Both
ordinary creation and guest-mirror creation SHALL refuse replacement while the
persistence owner reports unacknowledged edits the client can save, an active
save, a pending flush, or an outstanding reconciliation/load read. Refusal SHALL leave the current
campaign, edit sequence and pending persistence work unchanged. A clean
replacement SHALL reset persistence and bind the new campaign identity with base
version zero. Legacy adoption SHALL retain its existing identity and history.

#### Scenario: Pilot registration fails before roster completion

- **GIVEN** registration of a selected pilot fails before population completes
- **WHEN** the user retries campaign creation
- **THEN** population SHALL run again before the campaign can report success
- **AND** the saved roster SHALL contain all selected units, registered pilots
  and their resolved assignments
- **AND** the failed attempt SHALL NOT report success or navigate

#### Scenario: Completed roster retries its failed save

- **GIVEN** population completed but server persistence failed
- **WHEN** the user retries
- **THEN** the same campaign, roster-instance and root-force identities SHALL
  be retained without repeating pilot registration

#### Scenario: Existing campaign has pending work

- **GIVEN** campaign A has dirty edits the client can save, is saving, awaiting
  flush reconciliation, or has an outstanding reconciliation/load read
- **WHEN** ordinary creation or guest-mirror creation is requested
- **THEN** the request SHALL fail through the caller's existing error channel
- **AND** A, its edit sequence, pending timer and persistence state SHALL remain
  unchanged

#### Scenario: Dirty state has no ordinary save path

- **GIVEN** campaign A is legacy-unadopted or a guest mirror with dirty state
- **AND** A has no active save, timer, unreconciled flush or outstanding read
- **WHEN** ordinary creation or guest-mirror creation is requested
- **THEN** dirty state alone SHALL NOT prevent replacement
- **AND** A's stored campaign copy SHALL remain unchanged
- **AND** B SHALL start with fresh persistence
- **AND** a co-op host's dirty edits SHALL remain guarded until explicitly saved

#### Scenario: Clean campaign is replaced

- **GIVEN** campaign A has no unsettled persistence work
- **WHEN** campaign B is created
- **THEN** persistence SHALL identify B with base version zero and no inherited
  dirty state, metadata, conflict or source replay fence
- **AND** B's first save SHALL name B in both its request URL and envelope

#### Scenario: Guest mirror preserves host identity

- **GIVEN** campaign A has clean persistence
- **WHEN** a guest mirror is created from the host snapshot
- **THEN** the mirror and fresh persistence SHALL retain the host campaign id
- **AND** mirror creation SHALL NOT issue a campaign write

#### Scenario: Legacy adoption keeps its import contract

- **GIVEN** an existing browser campaign is offered for adoption
- **WHEN** the explicit adoption action runs
- **THEN** its identity and import version SHALL be retained
- **AND** ordinary save SHALL remain blocked until adoption succeeds

### Requirement: Campaign save transition ownership

Internal campaign persistence updates SHALL pass named events through one pure
save-state reducer while preserving the existing public store fields, effect
ordering, and persistence formats.

#### Scenario: Save acknowledgment covers only its captured edits

- **GIVEN** a save captured edit sequence N and another edit advances it to N+1
- **WHEN** the save is acknowledged
- **THEN** the accepted version and persisted snapshot SHALL advance
- **AND** dirty SHALL remain true and saveState SHALL become idle
- **AND** the live campaign SHALL retain the later edit

#### Scenario: A newer loaded record outranks an older save answer

- **GIVEN** a load adopted a newer version of the same campaign during a save
- **WHEN** the older save answer arrives
- **THEN** its record payload SHALL NOT replace the loaded version or metadata
- **AND** the save status SHALL settle according to the current dirty value

#### Scenario: Typed co-op refusal retains pending edits

- **GIVEN** a pending campaign edit
- **WHEN** the server refuses its save with typed host authorization evidence
- **THEN** the store SHALL retain the edit and refusal evidence
- **AND** clearError SHALL clear error evidence only while saveState is error

#### Scenario: Conflict adoption preserves the existing recovery boundary

- **GIVEN** a save conflict carries a server record
- **WHEN** take-server succeeds
- **THEN** the record SHALL become the persisted baseline and dirty SHALL clear
- **AND** its save-conflict evidence SHALL clear together

#### Scenario: Launch-only recovery remains deferred

- **GIVEN** only a launch conflict and no conflict server record
- **WHEN** take-server is requested
- **THEN** it SHALL return false without fetching or clearing launch evidence

### Requirement: External campaign persistence transition ownership

Production callers outside the persistence owner SHALL use named actions that
dispatch through the campaign save reducer instead of writing persistence
fields directly. The actions SHALL preserve the existing ordering and guards.

#### Scenario: Creation exposes reset before identity binding

- **GIVEN** settled persistence for an existing campaign
- **WHEN** a solo campaign, co-op host campaign, or guest mirror is created
- **THEN** observers SHALL see the reset snapshot followed by the new campaign id
- **AND** pending-work guards and guest identity SHALL remain unchanged

#### Scenario: Day rollback restores only a newly dirtied state

- **GIVEN** rollback restores campaign content and wiring marks it dirty
- **WHEN** persistence was clean before that restoration
- **THEN** the named action SHALL clear dirty without changing editSeq or diagnostics
- **AND** it SHALL leave the wiring's existing timer behavior unchanged

#### Scenario: Rollback dirty restoration is a no-op

- **GIVEN** persistence was already dirty or is still clean
- **WHEN** dirty restoration is requested
- **THEN** the action SHALL dispatch nothing and notify no subscribers

#### Scenario: Failed co-op creation restores the captured context

- **GIVEN** an unacknowledged co-op creation fails and its campaign still owns the page
- **WHEN** cleanup succeeds
- **THEN** it SHALL retain acknowledged-id deletion and reset coordination first
- **AND** restore the previous campaign before restoring its captured persistence snapshot
- **AND** snapshot restoration SHALL preserve the existing intervening timer behavior

#### Scenario: A later campaign selection owns its own state

- **GIVEN** a later campaign was selected while co-op creation was in flight
- **WHEN** creation cleanup runs
- **THEN** it SHALL NOT reset or restore persistence over that later selection

### Requirement: Local Campaign Reload Is The Store Rehydrate

The campaign store SHALL NOT expose a local `loadCampaign` that reads the `campaign-<id>` record. A restarted app SHALL reload its campaign through the persisted campaign-store blob, and the server-backed `useCampaignPersistenceStore.loadCampaign` SHALL remain the only load action. A day interrupted after any of its storage writes SHALL leave the campaign consistent on reload: a contract settled by that day SHALL be settled and paid exactly once, never settled without its payment and never paid twice.

#### Scenario: The campaign store has no local load

- **GIVEN** a campaign store
- **WHEN** its state is inspected
- **THEN** it SHALL have no `loadCampaign` action

#### Scenario: A crash during a day does not tear the campaign

- **GIVEN** a day in which a won battle settles an ACTIVE contract and pays its closure
- **WHEN** storage stops accepting writes after any one of the day's writes and the app is restarted
- **THEN** the reloaded campaign SHALL show the contract either still ACTIVE and unpaid, or SUCCESS with the closure credited
- **AND** after further days the contract SHALL be SUCCESS with the credit paid exactly once

### Requirement: Unsaved campaign edits are claimed by a pending-write marker

An unacknowledged campaign edit SHALL leave a pending-write marker on the
single-player, adopted copy, naming the campaign, the server row version the
edits were built on, and the local edit counter. The marker SHALL be written in the same task as the edit, persisted with the copy, and
cleared only when a save acknowledges the edits. It SHALL NOT exist for co-op,
guest or unadopted legacy copies.

#### Scenario: The marker is written with the edit

- **GIVEN** an adopted single-player campaign at server version N
- **WHEN** the campaign is edited
- **THEN** the persisted copy SHALL carry a marker with `baseVersion` N and the edit counter
- **AND** the marker SHALL exist before any timer or request completes

#### Scenario: Only an acknowledgement clears the marker

- **GIVEN** a marker for a campaign with a save in flight, or a refused or failed save
- **WHEN** no save has been acknowledged
- **THEN** the marker SHALL remain
- **AND** after an acknowledged save that contains every edit it SHALL be cleared

#### Scenario: A discard-time flush records its evidence

- **GIVEN** a marker and a pending discard-time flush
- **WHEN** the flush is issued
- **THEN** the marker SHALL record the flush's base version, edit counter and envelope digest before the request leaves

### Requirement: A reloaded document never presents newer local edits as saved

A loading document SHALL decide a copy's pending-write marker before any cache
verdict, comparing the server row `version` and instance with the marker and
never timestamps, and SHALL do exactly one of: keep the local copy dirty and push at the marker's token;
adopt the server record when it provably is the copy's own flush with no later
edits; or raise a conflict without pushing or replacing.

#### Scenario: The server is still at the marker's base

- **GIVEN** a marker at base version N and a server row at version N from the same instance
- **WHEN** the campaign loads
- **THEN** the local copy SHALL be kept and marked dirty
- **AND** the ordinary save SHALL carry token N and the local state
- **AND** the save status SHALL read as recovered unsaved changes until a save is acknowledged

#### Scenario: An undelivered battle outcome is adopted without applying it twice

- **GIVEN** the production `enqueueOutcome` action added a campaign-linked battle outcome to an adopted single-player copy at version N
- **AND** its discard-time write never reached the server
- **WHEN** a new document rehydrates that copy and its marker while the server is still at N
- **THEN** the copy SHALL become dirty and save the pending outcome at base N without another edit
- **AND** `processedBattleIds` SHALL remain unchanged because adoption does not apply battle effects
- **AND** the saved queue SHALL contain exactly one outcome for that matchId after adoption and any later save

#### Scenario: Another writer moved on before battle-outcome adoption

- **GIVEN** an enqueued pending battle outcome whose undelivered write left a marker at version N
- **WHEN** a new document reads a newer server row from another writer
- **THEN** the pending outcome SHALL remain local and the copy SHALL become a pending-write conflict
- **AND** no automatic, manual or discard-time write SHALL send the local copy at the newer server version
- **AND** the existing conflict card SHALL offer only "Use Server Version", explaining that the explicit choice discards local unsaved changes

#### Scenario: The server holds the copy's own flush

- **GIVEN** a marker whose flush evidence names base N and a digest
- **WHEN** the server row is at N+1 and its envelope digest equals the flush digest
- **THEN** the copy SHALL be adopted clean if no edit followed the flush
- **AND** otherwise the local copy SHALL be kept dirty at version N+1

#### Scenario: The server moved on

- **GIVEN** a marker at base version N
- **WHEN** the server row has any other version, a different instance, or an N+1 row whose digest does not match
- **THEN** a conflict SHALL be raised and no request SHALL be sent
- **AND** the local copy SHALL NOT be replaced and SHALL stay dirty
- **AND** the marker SHALL remain so a further reload decides the same way

#### Scenario: Nothing is owed

- **GIVEN** no marker, another campaign's marker, a co-op copy, or a missing server record
- **WHEN** the campaign loads
- **THEN** the existing load behaviour SHALL apply and no pending-write event SHALL occur

### Requirement: The save indicator never claims saved with unsaved edits

`saveState === 'saved'` SHALL imply that the campaign has no unsaved edits. An
edit, or a proven flush that leaves an acknowledgement owed, SHALL move `saved`
to `idle`. A failed or refused save SHALL be shown as failed, not as saved.

#### Scenario: Saved never coexists with dirty

- **GIVEN** any sequence of persistence events
- **WHEN** the resulting status is `saved`
- **THEN** dirty SHALL be false

#### Scenario: One badge

- **GIVEN** the save-status card
- **WHEN** it renders any persistence state
- **THEN** it SHALL show exactly one status badge, with unsaved edits outranking saved
- **AND** a recovered copy SHALL read "Recovered unsaved changes" and a failed save "Save failed"

### Requirement: A pending-write conflict preserves local state until the player chooses

A conflict raised because local edits predate the server SHALL keep the local
copy and SHALL NOT push or replace automatically. The card SHALL state the
campaign date and base version the browser holds and the date and version the
server holds, and SHALL offer only "Use Server Version".

#### Scenario: Local state survives until the explicit choice

- **GIVEN** a pending-write conflict
- **WHEN** the player does nothing, reloads, or keeps playing
- **THEN** no request SHALL be sent and the local copy SHALL remain
- **AND** choosing "Use Server Version" SHALL replace the copy with the server record and clear the marker

#### Scenario: No overwrite path

- **GIVEN** a pending-write conflict
- **WHEN** the card renders
- **THEN** it SHALL NOT offer a keep-mine or save action that sends the stale copy at the server's version

### Requirement: Campaign save status is visible on every campaign detail page

The shared campaign navigation SHALL show a compact save indicator for conflict,
unsaved, failed and saving states, derived from the same persistence snapshot
and presentation function as the dashboard card. It SHALL stay quiet when clean
and saved or idle, have an accessible name and polite live status region, and
link to the dashboard save card. The campaign refit customizer shell SHALL
also show this indicator, including its unavailable-unit state.

#### Scenario: Conflict is visible away from the dashboard

- **GIVEN** a pending-write conflict and the missions page, mission launch page or campaign refit customizer
- **WHEN** the campaign navigation renders
- **THEN** the indicator SHALL show conflict and say that changes remain local and unsent
- **AND** its link SHALL target the dashboard save card

#### Scenario: All persistence states share one derivation

- **GIVEN** an unsaved, recovered, saving, failed or conflict snapshot
- **WHEN** the card and navigation indicator render
- **THEN** their status labels SHALL agree
- **AND** a clean saved snapshot SHALL produce no navigation save link

### Requirement: Pending-write conflict edits cannot start a write

While a pending-write conflict is unresolved, further edits SHALL remain dirty
and local with conflict status. Automatic saves SHALL NOT be scheduled, and
manual, queued and discard-time saves SHALL NOT send a PUT. The card SHALL
explain that saving is paused until the player chooses "Use Server Version";
the Save now action SHALL be absent. A programmatic Save now SHALL return the
held conflict without changing state or adopting the server's version.

#### Scenario: Editing and attempting saves during conflict

- **GIVEN** an unresolved pending-write conflict
- **WHEN** the player edits, waits beyond the debounce, requests Save now or closes the page
- **THEN** no PUT SHALL be sent and no autosave timer SHALL be armed
- **AND** the state SHALL remain conflict and dirty, with no server token adopted
- **AND** the indicator and card SHALL say that the changes are local and unsent

#### Scenario: Explicit take-server restores normal saving

- **GIVEN** edits held by a pending-write conflict
- **WHEN** the player chooses "Use Server Version" and then makes a new edit
- **THEN** the held local changes SHALL be discarded and the conflict cleared
- **AND** normal autosaving SHALL resume at the adopted server version

### Requirement: An authoritative load owns the pending battle queue

The authoritative server record SHALL own the pending queue when a stale cache is replaced.
No unclaimed local pending entries are merged into that queue. The existing processed-id union and processed-outcome
filter SHALL remain unchanged. A matching pending-write marker SHALL be decided
before replacement and SHALL preserve unacknowledged outcomes through the existing
adoption or visible conflict path.

#### Scenario: A newer row removed an acknowledged outcome

- **GIVEN** a clean cached v3 copy with a pending outcome and no pending-write marker
- **AND** the v5 server record has removed that outcome without processing it
- **WHEN** the stale copy loads v5
- **THEN** the local pending queue SHALL match the server queue
- **AND** no subsequent save SHALL resurrect the removed outcome

#### Scenario: Processed outcomes from either ledger remain excluded

- **GIVEN** an authoritative server load with pending entries whose matchIds appear in either same-campaign processed ledger
- **WHEN** the record is installed
- **THEN** those outcomes SHALL NOT enter the pending queue
- **AND** processed ids from both ledgers SHALL be retained

#### Scenario: Reload before the first server read completes

- **GIVEN** a rehydrated adopted copy with a proven cache base but no completed server read in this document
- **WHEN** a battle outcome is enqueued and the document reloads before its first read completes
- **THEN** its persisted marker SHALL claim the cached base without granting a write token before validation
- **AND** the next document SHALL adopt the outcome exactly once if the server is still at that base
- **AND** a moved server row SHALL instead produce a visible conflict

### Requirement: Loading a clean record does not write it back

Installing an authoritative record SHALL cancel any armed autosave timer.
The debounce callback and ordinary save runner SHALL decline a write when the
copy is clean. Ordinary edits SHALL continue saving after the debounce.

#### Scenario: No edit after authoritative load

- **GIVEN** a stale cache whose authoritative replacement temporarily arms a timer through the dirty bridge
- **WHEN** loading finishes without a local edit
- **THEN** the timer SHALL be cleared
- **AND** zero PUT requests SHALL occur during the debounce window or after advancing well beyond 2000 milliseconds
- **AND** a manual save of that clean copy SHALL send no PUT

#### Scenario: A later ordinary edit still saves

- **GIVEN** a clean authoritative load
- **WHEN** the player edits the campaign and waits for the debounce
- **THEN** one PUT SHALL carry the edit at the adopted base

### Requirement: A battle result cannot be discarded without an explicit warning

A conflict card with local pending battle outcomes SHALL warn that choosing
"Use Server Version" discards those battle results along with other local
changes. This warning SHALL NOT imply that carry-over is implemented.

#### Scenario: A pending battle result is involved in a conflict

- **GIVEN** a conflict with a local pending battle outcome
- **WHEN** the card renders before the player chooses
- **THEN** it SHALL explicitly name the battle result and its discard consequence
- **AND** it SHALL continue offering only "Use Server Version"

#### Scenario: A held battle-result conflict survives tab close

- **GIVEN** a pending-write conflict with local battle outcomes and a persisted marker
- **WHEN** the player leaves the card open or closes the tab through pagehide and unload without choosing
- **THEN** the local campaign, battle outcomes and marker SHALL remain in localStorage
- **AND** a fresh store SHALL rehydrate them and hold the same conflict without a PUT
- **AND** the card SHALL state "Nothing is changed until you choose."

### Requirement: Failed campaign commits preserve independent battle outcomes

Rollback SHALL restore the snapshot's battle application evidence and preserve pending outcomes added after the attempted state was recorded. The existing battle-state owner SHALL deduplicate by matchId and filter using the restored processed ledger. Live processed ids SHALL NOT be unioned into rollback because they can describe tentative effects of the failed day.

#### Scenario: Failed co-op day with a late outcome and a duplicate delivery

- **GIVEN** battle A was pending before a co-op day snapshot and was tentatively applied by that day
- **AND** battle B is enqueued while the save is in flight, with another delivery of A
- **WHEN** the save fails and rolls back
- **THEN** A and B SHALL each be pending exactly once and the tentative processed id for A SHALL be removed
- **AND** the retained addition SHALL remain dirty and be persisted in both browser campaign records
- **AND** reload and one successful retry SHALL apply each outcome exactly once

#### Scenario: Travel shares preservation of late battle outcomes

- **GIVEN** a co-op travel commit is in flight and a distinct battle outcome arrives
- **WHEN** that commit fails and the shared rollback runs
- **THEN** the pending outcome SHALL survive rollback and rehydration
- **AND** retrying travel SHALL preserve the queue until ordinary battle processing applies it

#### Scenario: Ordinary single-player failures remain synchronous

- **GIVEN** a single-player day or travel action whose synchronous save tail throws
- **WHEN** rollback runs without any independent pending addition
- **THEN** its prior campaign and ledger references SHALL be restored as before
- **AND** rehydration and a single retry SHALL retain exactly-once battle processing

### Requirement: Rehearse conversion on isolated copies

The coordinator SHALL require an explicit set of stopped copies, verify a backup and independently restore it, and confine conversion writes to a separate stage. It SHALL compare inventories, schema changes, identities, links, histories, access, delivery and continuation across the supplied stores. The originals SHALL remain unchanged.

#### Scenario: Conversion stops partway through

- **WHEN** a staged transaction is interrupted
- **THEN** the transaction rolls back and another attempt can start from the verified copies
- **AND** a replaced source, damaged backup or changed stage cannot supply a successful proof

#### Scenario: A selection is missing

- **WHEN** verified observations for the original campaign, source instance, payload and build agree with the supported default for every comparison
- **THEN** conversion can pin the selection once and record the decision
- **AND** a difference or missing proof leaves a GM choice pending after restart
- **AND** repeating conversion preserves the decisions, original histories and explained row changes

#### Scenario: The source set has an unresolved identity

- **WHEN** a campaign exists only in the browser, is unclaimed or has conflicting required links
- **THEN** the report identifies the blocker and prevents activation
- **AND** absent optional links remain available for investigation

#### Scenario: A required campaign is missing

- **WHEN** a retained row, hosted match or campaign journal names a campaign absent from the supplied campaign store
- **THEN** the rehearsal SHALL block activation and report the missing campaign ID and referencing table or journal
- **AND** retained receipts alone SHALL NOT establish an intentional deletion

#### Scenario: Only a secondary record survives

- **WHEN** the last reference is a replica journal, grant, cursor, applied view, migration, replacement receipt, operation review or staged operation
- **THEN** the rehearsal SHALL block activation for each missing campaign and name each distinct source
- **AND** item and committed-rules streams for one grant SHALL identify the same replica source
- **AND** an unpaired rules stream SHALL block even if its owner is present
- **AND** malformed or ambiguous replica keys SHALL block without exposing private grant IDs

#### Scenario: A co-op session precedes its first revision

- **WHEN** a seat, claim, hosted mission or encounter references a session without a revision row
- **THEN** the registration match SHALL identify that session only if the stored match ID and campaign ID agree with the reference
- **AND** an absent match store SHALL leave the reference unchecked and block activation
- **AND** a creation claim SHALL require a reserved player slot, a recorded GM seat and a force in that campaign
- **AND** a collision with a real mission or a claim for an unknown force or mission SHALL block activation

#### Scenario: A solo battle outlives its encounter

- **WHEN** a solo battle is inspected before or after settlement
- **THEN** an existing encounter SHALL name the saved match and agree with the state reconstructed from events
- **AND** only a completed battle MAY lack an encounter row
- **AND** a missing or different match ID on a present row SHALL block activation and continuation

#### Scenario: A pending review survives a successful restoration

- **WHEN** the supplied records reconcile but a GM decision remains
- **THEN** the report distinguishes clean data from readiness and the command exits with status 3
- **AND** status 0 requires no blockers and no outstanding review for the supplied set

### Requirement: Recognize a saved campaign edit with server-owned rules

The browser SHALL compare a pending flush with the stored record using the schema version, campaign id, save timestamp, origin device and every body field except the server-owned house rules. The existing instance and version checks SHALL still apply.

#### Scenario: A reload or return follows a successful flush

- **GIVEN** an edit flushed at version N and retained house rules on the server
- **WHEN** the same campaign instance returns the matching write at N+1
- **THEN** the browser SHALL recognize its write and use N+1 as the base for later edits
- **AND** an edit made after the flush SHALL remain dirty

#### Scenario: An earlier document could not adopt the saved row

- **GIVEN** a flush landed and a second document edited that campaign before it could adopt the server revision
- **WHEN** the next reload sees the original flush marker beside a newer local campaign, roster or pending battle result
- **THEN** the local edit SHALL survive and the browser SHALL save it against the verified revision
- **AND** browser defaults added on reload alone SHALL NOT cause a second write

#### Scenario: A pending edit survives without its roster key

- **WHEN** the verified base or landed flush carries a roster and the browser no longer has this campaign's roster
- **THEN** the next save SHALL retain that verified roster alongside the later campaign edit
- **AND** a roster present for the same campaign SHALL take precedence even when empty

#### Scenario: The verified row has no roster

- **WHEN** a verified load keeps a pending edit or a current cached campaign and the row has no roster
- **THEN** the browser SHALL keep the roster for that campaign if present and otherwise initialize an empty roster for it
- **AND** a clean cache hit SHALL NOT cause a save just to initialize the roster

#### Scenario: Reloading the roster after a saved flush

- **WHEN** the separate roster returns from browser storage with a numeric salary override
- **THEN** the roster SHALL preserve that amount, including zero, through reload and the next save
- **AND** a missing or null salary SHALL keep the role default

#### Scenario: Another write has the same rules

- **WHEN** the record at N+1 differs in a client-written field, save timestamp or origin device
- **THEN** the browser SHALL NOT adopt that record as its own flush

### Requirement: Keep lifecycle-gated campaign records out of offline caches

A campaign record read SHALL require a network response so the server can check the caller's lifecycle reader level.

#### Scenario: Offline readers cannot reuse another reader's campaign

- **WHEN** a campaign record is requested with or without a declared lifecycle reader level
- **THEN** the response SHALL include `Cache-Control: no-store` and vary by `X-MekStation-Lifecycle-Rules`
- **AND** neither the service worker nor the browser HTTP cache may supply a saved response while offline
