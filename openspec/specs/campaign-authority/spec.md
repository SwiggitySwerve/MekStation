# campaign-authority Specification

## Purpose
Keep campaign state on the server: each campaign has one source instance, every mutation is a command validated at the source and appended durably to the hash-chained campaign event stream before it is acknowledged or broadcast, and browser storage is only a cache.

## Requirements
### Requirement: Every campaign has exactly one source instance, owned by a server
A campaign SHALL be owned by exactly one source instance, hosted by the server process on the device that created it (or a device the source has been explicitly migrated to). The source instance SHALL be the only place campaign commands execute and the only authority for campaign state. Browser storage SHALL NOT be an authoritative home for any campaign state.

#### Scenario: Deep link resolves from the server, not browser storage
- **WHEN** any client (including a browser context that has never seen the campaign) navigates to a campaign route on the owning server
- **THEN** the campaign SHALL load from the server-side store, and the "Campaign not found" outcome SHALL occur only when the server genuinely does not own and does not replicate that campaign id

#### Scenario: A replica can never silently become a source
- **WHEN** an instance whose authority metadata says `replica` attempts to execute a campaign command locally
- **THEN** the command SHALL be rejected (or forwarded to the source) and the replica SHALL NOT append to the authoritative stream

### Requirement: All campaign mutations are commands appended to a durable event stream
Every campaign mutation SHALL be expressed as a command that the source validates and converts into one or more events appended to the campaign's event stream in the server-side event journal (stream type `campaign`, stream id = campaign id). The append SHALL be durable (fsynced by the journal) before the command is acknowledged to its submitter and before any broadcast occurs. Campaign state SHALL be a projection of the stream; the stream, not the projection, is the source of truth.

#### Scenario: Durable-before-acknowledge ordering
- **WHEN** a client submits a campaign command (advance day, accept contract, hire pilot, commit travel) and the process crashes immediately after acknowledgement
- **THEN** on restart the acknowledged events SHALL be present in the journal and reflected in the reprojected campaign state

#### Scenario: Command validation happens at the source only
- **WHEN** a command referencing state the submitter cannot see, or violating campaign rules, is submitted
- **THEN** the source SHALL reject it with a typed error and SHALL NOT append any event

### Requirement: The event stream is hash-chained and tamper-evident
Campaign events SHALL be appended through the existing canonical event journal so that each event carries the digest of its predecessor and a digest of its own canonical bytes. Any consumer SHALL be able to verify the chain of the stream (or of its scope-filtered projection, per campaign-access-projection) without trusting the transport.

#### Scenario: Chain verification detects a mutated historical event
- **WHEN** any stored event's payload is altered after append
- **THEN** chain verification SHALL fail at that event and the instance SHALL surface a corruption error rather than serving the altered history

### Requirement: Client storage is a cache, never a source
Clients (browser stores and packaged-app local stores for replicas' UI) MAY cache campaign projections keyed by instance id and stream revision for fast load and offline reading. On load, a cached projection SHALL be validated against the owning instance's stream head; a stale or divergent cache SHALL be replaced by replay/refetch, never merged by field.

#### Scenario: Stale cache is refreshed, not trusted
- **WHEN** a client with a cached projection at revision N connects to an instance whose stream head is revision M > N
- **THEN** the client SHALL apply events N+1..M (or refetch the projection) before rendering authoritative state

#### Scenario: A guest replica never lets an equal-revision cached copy stand over a server refresh
- **WHEN** a client whose co-op session mode is `guest` loads a campaign whose cached projection names the same instance at the same revision as the record the source returns
- **THEN** the cached copy SHALL be replaced whole by the source's record, because a replica is mutated by host broadcast rather than by its own writes and so equal revision does not imply equal content
- **AND** the local co-op session role SHALL be preserved across the replacement

### Requirement: Existing browser-local campaigns are adopted, not stranded
The implementation SHALL provide a one-time adoption path that imports a browser-persisted campaign into the server store as the source instance, preserving its observable state, and thereafter demotes the browser copy to cache.

#### Scenario: Legacy campaign adoption
- **WHEN** a device with a pre-existing browser-persisted campaign loads the campaigns index after this capability ships
- **THEN** the campaign SHALL be offered for adoption into the local server store and, once adopted, SHALL deep-link correctly from any client of that server

### Requirement: Prepared journal append builds the batch inside one immediate transaction
`SQLiteEventJournalWriter` SHALL expose a concrete `appendPreparedWithExtension` method that is not part of generic `IEventJournal`. The method SHALL run one `this.db.transaction(...).immediate()` whose body calls `prepare(db)` first, then parses and canonicalizes `prepared.raw`, then calls `extend(db, context, append)` on the same handle. `prepare(db)` SHALL be contractually read-only: source/head reads only, with no SQL writes, external side effects, or retained statements/handles. P0a SHALL NOT add a runtime read-only database proxy or SQL parser; the contract for trusted internal callbacks plus real tests is sufficient. Both `prepare` and `extend` SHALL complete synchronously entirely during the transaction: they SHALL NOT `await`, return thenables, schedule timers/microtasks/deferred work, initiate external I/O, or retain `db`/`context`/`append` for later use. For the `TResult` contract, the `result` field of a refused `prepare` return and the direct `extend` return SHALL be synchronous; the defensive guard SHALL inspect the direct `prepare` return before its discriminator, `prepared.result` when it is refused, and the direct `extend` return, rejecting any Promise or thenable before commit and rolling back. Scheduling remains prohibited. The thenable guard is defensive only and cannot guarantee rollback of arbitrary scheduled or external side effects; P0a SHALL NOT promise a general runtime sandbox or detection of arbitrary scheduled closures. A source-command layer SHALL define its dedicated rollback error; `extend` SHALL throw that error on post-append source-write failure; the concrete writer SHALL propagate it unchanged through and out of the immediate transaction. Only the source-command caller SHALL catch AFTER rollback and map a typed refusal. A catch that returns a refusal inside the transaction is forbidden. P0a MAY characterize this with a dedicated fixture error plus a caller-side catch outside the writer; the writer SHALL NOT add a campaign producer or campaign error taxonomy. Existing `append` and `appendWithExtension` behavior SHALL remain compatible. This requirement is a preparation API freeze; it SHALL NOT be read as an implemented producer, private-envelope replay, or production cutover. `CAMPAIGN_JOURNAL_AUTHORITY_ENABLED` SHALL remain false.

#### Scenario: Prepare is contractually read-only
- **WHEN** `prepare` runs inside the immediate transaction
- **THEN** it SHALL perform source/head reads only
- **AND** it SHALL NOT execute SQL writes, retain statements or handles, or cause external side effects
- **AND** P0a SHALL NOT introduce a runtime read-only database proxy or SQL parser

#### Scenario: Prepare refuses before any append or write
- **WHEN** `prepare` returns `{ kind: 'refused', result }`
- **THEN** the writer SHALL return that typed result without parsing, canonicalizing, appending, or writing extension rows
- **AND** every relevant table SHALL be unchanged (command receipt, stream head, extension rows, and any other table `prepare` is permitted to touch)

#### Scenario: Prepared baseline is canonicalized inside the transaction
- **WHEN** `prepare` returns `{ kind: 'ready', context, raw }` whose payload includes a prepared baseline
- **THEN** `AppendEventBatchSchema.parse` and `canonicalizeCommandIdentityV1` SHALL run inside the same immediate transaction after prepare
- **AND** those baseline bytes SHALL be included in the command digest and event digest chain

#### Scenario: Duplicate event IDs are rejected as the current writer
- **WHEN** the prepared batch contains two events with the same `eventId`
- **THEN** the writer SHALL throw `Duplicate eventId` as `appendWithExtension` does today
- **AND** receipt, events, head, and extension rows SHALL roll back

#### Scenario: Thrown failure after prepare rolls back receipt, events, head, and extension rows
- **WHEN** parse, canonicalization, journal append, or the extension throws
- **THEN** the immediate transaction SHALL roll back journal receipt, events, and head together with any extension rows written on the borrowed handle

#### Scenario: Source-write failure after append throws a dedicated rollback error
- **WHEN** `append()` inside `extend` has already written journal rows and the subsequent same-handle source write fails
- **THEN** `extend` SHALL throw the source-command layer's dedicated rollback error (returning a failure object after append is forbidden because that return would commit)
- **AND** the concrete writer SHALL propagate that error unchanged through and out of the immediate transaction
- **AND** only the source-command caller SHALL catch AFTER rollback and map a typed refusal; a catch that returns a refusal inside the transaction is forbidden
- **AND** journal receipt, events, head, and source rows SHALL roll back

#### Scenario: Callbacks complete synchronously inside the transaction
- **WHEN** `prepare` or `extend` is invoked
- **THEN** the callback SHALL finish all of its work synchronously during the transaction
- **AND** it SHALL NOT `await`, schedule timers/microtasks/deferred work, initiate external I/O, or retain `db`/`context`/`append` for later use

#### Scenario: Thenable callback results are rejected before commit
- **WHEN** `prepare` directly returns a Promise or thenable, `prepare` returns `{ kind: 'refused', result }` whose `result` is a Promise or thenable, or `extend` directly returns a Promise or thenable
- **THEN** the writer SHALL reject that result before the immediate transaction commits and the transaction SHALL roll back
- **AND** this thenable guard is defensive only and cannot guarantee rollback of arbitrary scheduled or external side effects
- **AND** scheduling remains prohibited; P0a SHALL NOT promise a general runtime sandbox or automatic detection of arbitrary scheduled closures
- **AND** the callbacks SHALL remain synchronous with no nested `saveCampaign`

#### Scenario: Existing append paths stay compatible
- **WHEN** a caller uses `append` or `appendWithExtension` with a prebuilt batch
- **THEN** parse-then-transaction ordering and typed conflict returns SHALL match current `SQLiteEventJournalWriter` behavior
- **AND** `IEventJournal` SHALL still expose only prebuilt `append`

#### Scenario: P0a characterizations cover commit, prepare snapshot, rollback, refusal, and returned thenables
- **WHEN** P0a is implemented
- **THEN** tests SHALL prove actual SQLite commit then reopen, snapshot read of the passed `db` during prepare, rollback after append when a dedicated fixture rollback error is thrown, refused prepare leaving every relevant table unchanged, malformed and duplicate IDs, returned-thenable rejection/rollback, and a caller-side catch outside the writer mapping that fixture error after rollback
- **AND** those tests SHALL NOT be treated as already present, as campaign-producer coverage, as a writer-owned campaign error taxonomy, or as automatic scheduled-work detection

### Requirement: Private source replay and the AcceptContract producer use a journal-private source envelope
Private source replay SHALL require a journal-private envelope carrying the exact persisted source record, source row version, source body digest, and root public revision captured under the prepared transaction, preserving unrelated source body as baseline input. Full accepted contract and remaining market SHALL live only in that private envelope, not on public `campaignEvent` or `ICampaignAuthoritativeState`. Conditional absence SHALL preserve legacy canonical hashes. Borrowed-handle campaign writes SHALL use CAS and a `sourceReplayFence` that rejects later generic whole-envelope overwrites. Source snapshot/cache version, original command receipt revision, and current journal revision SHALL remain distinct. Private/public identity mismatch or unsupported replay schema SHALL block or rebuild with no silent compact fallback. P1 SHALL remain not implementation-ready until P0b: actual `acceptContractOffer` toolbar source command; stable `contractId` and authenticated actor fingerprint excluding `expectedRevision`; duplicate lookup before offer read; server-derived name and employer from the stored offer using exact opaque `employerId` with no invented aliases; current public head after later commands plus original receipt revision. Existing active-seat `/commands` authorization SHALL remain; its response and guest/room-code data SHALL stay compact. Full private HTTP readback SHALL remain blocked until a source-only audience contract that NAMES THE READBACK AUDIENCE, its concrete caller, and its authentication story exists; the envelope-carriage audience contract admitted by D12 (2026-09-15) is NOT that contract and SHALL NOT be read as releasing this gate. Browser-generated offer persistence SHALL NOT be assumed. The actual source command SHALL NOT be replaced by a co-op archival API.

#### Scenario: P0b private baseline is the persisted source row, not compact genesis
- **WHEN** private contract replay is later admitted
- **THEN** the baseline SHALL be the exact `SerializedCampaign` row, version, body digest, and root public revision captured under the transaction
- **AND** compact `CampaignSnapshotPublished` genesis SHALL NOT be used as that full-source baseline

#### Scenario: P1 AcceptContract stays compact on the current active-seat command route
- **WHEN** a seated caller uses `POST /api/campaigns/[id]/commands` after P0b
- **THEN** authorization SHALL remain the existing active-seat gate
- **AND** that HTTP response and guest/room-code data SHALL NOT include private full contract, remaining market, or source materialization metadata
- **AND** full private HTTP readback SHALL still require a separate verified source-only audience contract that names the readback audience, its caller, and its authentication story, which the D12 envelope-carriage contract does not supply

### Requirement: Full contract and remaining market are source-only, narrowed at the stored-envelope boundary
The full accepted `IContract` and the remaining `ICampaignContractMarket` SHALL be source-only facts. Their VALUES SHALL be carried on a journal-private field of the stored campaign journal envelope, a sibling of `campaignEvent`, and SHALL NOT appear on `ICampaignAuthoritativeState`, on any `campaignEvent` payload, on a grant-projected delivery item, on a room-code guest hydration snapshot, on the co-op mirror, or on any HTTP response. No grant scope -- `campaign`, `team:`, `player:`, or the GM all-scopes grant -- SHALL entitle a recipient to those values over the wire; the audience is the source instance's own server process and its persisted `SerializedCampaign` record.

One carve-out is explicit and accepted. The per-event delivery identity (`projectedEventIdentity`, the journal `eventDigest`) commits to the whole stored payload including the journal-private field, because the journal's digest material covers `payload`. Only that one-way commitment SHALL cross the boundary, never the private values, and the source SHALL NOT expose any surface that confirms a candidate private payload against a delivered identity. The private field SHALL remain inside the digest material so it keeps the journal's hash-chain tamper-evidence.

The narrowing from a stored journal row to a wire campaign event SHALL be the single `envelopeOf` projection that returns the stored `campaignEvent` and nothing else, and every wire read path SHALL obtain campaign events through it. This is an ADDED obligation, not a description of current behavior: grant projection narrows inline today and SHALL be routed through `envelopeOf` as part of the implementation that introduces the journal-private field, so that the two narrowing sites collapse to one. A field-redacting projector over campaign-scope payloads SHALL NOT be introduced as the enforcing boundary. A guest-visible contract detail, if a future product requirement demands one, SHALL be introduced as a new event type stamped with its own scope carrying exactly that fact, not by widening a campaign-scope payload.

The journal-private field SHALL be conditionally constructed and absent when no admitted private payload exists. The implementation SHALL NOT write it as an empty object or as an enumerable `undefined` property, because the journal canonicalizer rejects `undefined` and hashes exactly the enumerable own keys, and the campaign state digest hashes the canonical state; either shape would change the digest of unchanged history.

This requirement admits an ENVELOPE-CARRIAGE audience contract only -- where the private values live and which wire types may not name them. It SHALL NOT be read as admitting a producer implementation, a full private HTTP readback, a widened `/commands` response, or a production cutover; `CAMPAIGN_JOURNAL_AUTHORITY_ENABLED` SHALL remain false. In particular it SHALL NOT be read as satisfying the readback gate above merely because it is a source-only audience contract: that gate additionally requires a named readback audience, caller, and authentication story, none of which this requirement supplies. This requirement also constrains READ paths and wire types only; a bulk stored-row copy path (export, backup, replay-to-another-host, support bundle) would carry the private field and SHALL require its own decision.

#### Scenario: Campaign-scope guest or observer never receives full contract or market
- **GIVEN** a campaign whose source has committed an accepted contract carrying full `IContract` detail and a remaining contract market on the journal-private envelope field
- **WHEN** a campaign-scope grant is projected for delivery, or a room-code guest hydration snapshot is composed and republished, or the co-op guest mirror applies the delivered events
- **THEN** the delivered events, the composed hydration snapshot, and the resulting `ICampaignAuthoritativeState` SHALL contain only the existing compact accepted-contract representation
- **AND** they SHALL NOT contain employer, target, payment terms, salvage rights, morale level, AtB contract type, or any market offer
- **AND** the absence SHALL follow from `envelopeOf` narrowing the stored row to `campaignEvent` at every wire read path including grant projection, not from a field-redacting projector applied after the fact
- **AND** deleting the `envelopeOf` narrowing SHALL turn each of these leak assertions red, which requires grant projection to obtain its events through `envelopeOf` rather than inline

#### Scenario: Host and source retain the full private fact
- **GIVEN** the same committed accepted contract on the source instance
- **WHEN** the source replays its own campaign stream from the journal, or reopens its SQLite journal after restart
- **THEN** the source SHALL recover the full `IContract` and the remaining market from the journal-private envelope field together with its persisted source record baseline
- **AND** the recovered private facts SHALL NOT be re-emitted onto any `campaignEvent`, delivery item, hydration snapshot, or HTTP response as a consequence of that replay
- **AND** the GM all-scopes grant SHALL receive no more of the full contract or the remaining market than any other campaign-scope recipient -- namely none -- because grant scope does not govern this boundary; the GM's wider entitlement under D4 (the raw stream, and `CampaignSnapshotPublished` rows a restricted grant does not receive) is unchanged and orthogonal to it

#### Scenario: Legacy envelope without a private payload stays byte-identical
- **GIVEN** a legacy stored campaign journal envelope or authoritative state written before any private payload existed
- **WHEN** it is replayed, canonicalized, or digested
- **THEN** the journal-private field SHALL be absent rather than an empty object or an enumerable `undefined` property
- **AND** the canonical bytes and the resulting state digest SHALL be unchanged from their pre-existing values

### Requirement: Pending client mutations are flushed before the document is discarded
The client persistence layer SHALL make exactly one bounded, best-effort durable write of the pending campaign envelope when the document is discarded or becomes hidden while unsaved mutations are pending, rather than leaving those mutations to a debounce timer the document will not survive. The flush SHALL reuse the existing whole-envelope `PUT` and its `baseVersion` compare-and-swap; it SHALL NOT retry, SHALL NOT schedule follow-up work, and SHALL NOT be treated as an acknowledged write -- its response is not read, so the client SHALL NOT advance its cached base version or clear its dirty state on the strength of having fired it. An acknowledged revision SHALL NOT be lost or overwritten because a flush was issued: the compare-and-swap decides the outcome, and the next load re-validates the cache against the stream head exactly as "Client storage is a cache, never a source" already requires. The flush SHALL NOT fire for a campaign whose writer is the co-op session rather than this PUT path, because a second writer there is the recorded conflict noise, not a rescued mutation.

#### Scenario: A mutation inside the debounce window survives a hard reload
- **GIVEN** a campaign mutation that has marked the client dirty and armed the auto-save debounce, with no save yet performed
- **WHEN** the document is discarded or becomes hidden before the debounce elapses
- **THEN** the client SHALL issue one durable write carrying the CURRENT in-memory campaign envelope and the current compare-and-swap base version
- **AND** the armed debounce timer SHALL be cleared, so the discard path and the timer cannot both write
- **AND** at most one such write SHALL be issued per discard, with no retry and no queued follow-up work

#### Scenario: An unread flush never claims a revision it did not earn
- **GIVEN** a flush was issued while the document was being discarded and its response was never read
- **WHEN** the campaign is loaded again
- **THEN** the server record SHALL be authoritative and the client SHALL NOT have recorded the flush's revision as acknowledged
- **AND** a flush that lost the compare-and-swap SHALL NOT overwrite the acknowledged revision that won it

#### Scenario: Nothing pending, or another writer owns the campaign, means no flush
- **GIVEN** a document discard or hidden transition while the client is not dirty, or while the campaign's writer is the co-op session rather than the whole-envelope PUT path
- **WHEN** the discard or hidden transition occurs
- **THEN** no durable write SHALL be issued

#### Scenario: A hidden transition the document survives still reaches an acknowledged save
- **GIVEN** a flush was issued on a hidden transition and the document was not discarded
- **WHEN** the document becomes visible again
- **THEN** the client SHALL schedule an ordinary acknowledged save carrying the reconciled state, because an unread flush is not an acknowledgement
- **AND** the client SHALL NOT be left holding pending mutations with no write scheduled

#### Scenario: An envelope past the keepalive body cap is skipped with a diagnostic, never fired silently
- **GIVEN** a pending envelope whose serialized request body exceeds the 64 KiB a browser allows a keepalive request to carry
- **WHEN** the document is discarded or becomes hidden
- **THEN** the client SHALL measure the serialized body before issuing the request and SHALL NOT issue a request it knows the browser will reject
- **AND** it SHALL record a typed skip diagnostic, because a flush that never reads its response cannot otherwise distinguish an over-cap rejection from a write that landed
- **AND** that diagnostic SHALL name the reason `envelope-over-keepalive-cap`, so a skipped discard is identifiable by the condition that caused it rather than merely present

### Requirement: An accepted contract is written exactly once, by exactly one writer
The following acceptance rules apply to the ordinary contract market and co-op command route. The development solo workspace instead derives its operation offers from the saved campaign and records the selected contract with its review under the local owner. It SHALL NOT submit that selection through the co-op command route or apply it a second time in the browser.

Accepting a contract SHALL produce exactly one acceptance write. When the source commits an accept-contract command, the source's own campaign record -- its missions and its reduced remaining contract market -- and the compact accepted-contract ledger SHALL both follow from that single committed acceptance, and the client SHALL NOT additionally apply the acceptance to its local campaign. When the source refuses the command, including the refusal a campaign that is not on journal authority receives, no event SHALL be committed and the existing client-side acceptance remains the single write. A state in which both writes occur, or in which the compact ledger records an acceptance the source record does not, SHALL NOT be reachable. This is stated as an obligation rather than as a tolerated transitional divergence because a dual write is silent: nothing detects the two trees disagreeing. Routing an acceptance through the source command pipeline is scoped to co-op-hosted campaigns (PK-6-2b-single-player-seat, option (b)): a co-op host's contract acceptance SHALL be submitted as an accept-contract command through `POST /api/campaigns/[id]/commands` under that route's existing active-seat authorization. An ordinary single-player campaign has no co-op session and therefore no seat that route could authorize, so its acceptance SHALL NOT be submitted to `/commands`; it stays the client-side apply, which is its one acceptance write, persisted through the whole-envelope save under the row-version compare-and-swap that task 6.4 bridges. That single-player path is a recorded non-claim, not a delivered source-authority property: no single-player principal or seat is defined for that route, and defining one is future identity work named by the finding FN-ob2-identity-before-hosted-deployment.

#### Scenario: A committed acceptance produces both projections from one commit
- **GIVEN** a campaign whose source accepts an accept-contract command naming an offer the persisted source record holds
- **WHEN** the command commits
- **THEN** the compact accepted-contract ledger entry and the source record's mission and reduced remaining market SHALL both follow from that one commit
- **AND** the client SHALL NOT also apply the acceptance locally
- **AND** the compact ledger SHALL NOT hold an accepted contract the source record does not

#### Scenario: A refused acceptance leaves exactly one client write
- **GIVEN** a campaign the source refuses to command, including a campaign that is not on journal authority
- **WHEN** a contract acceptance is attempted
- **THEN** no acceptance event SHALL be committed
- **AND** the acceptance SHALL be applied once, client-side, exactly as it is applied today

#### Scenario: An offer the source record does not hold is refused, never trusted from the caller
- **GIVEN** an accept-contract command naming a `contractId` that is absent from the contract market held by the persisted source record body the command reads under its own prepared transaction
- **WHEN** the source processes that command
- **THEN** it SHALL refuse with a typed reason distinct from every rules refusal, so an offer that has not reached the source is distinguishable from an offer the rules reject
- **AND** it SHALL NOT derive the compact name or employer faction from a contract body supplied by the caller

#### Scenario: The first acceptance on a campaign reads its market without a prior private payload
- **GIVEN** a campaign that has never accepted a contract, so its stream carries no journal-private source payload at all
- **WHEN** an accept-contract command names an offer the persisted source record body holds
- **THEN** the source SHALL read that market from the source record body under the command's own prepared transaction and SHALL accept
- **AND** the absence of a prior private payload SHALL NOT be treated as an absent offer, because a replay of private rows has none to replay on a first acceptance

#### Scenario: A co-op host's acceptance is routed through the active-seat command route
- **GIVEN** a co-op-hosted campaign whose host holds an active campaign seat
- **WHEN** the host accepts a contract-market offer
- **THEN** the acceptance SHALL be submitted as an accept-contract command through `POST /api/campaigns/[id]/commands` under that route's existing active-seat authorization
- **AND** the committed and the refused outcomes SHALL each leave exactly one acceptance write, as the other scenarios of this requirement state

#### Scenario: An ordinary single-player acceptance stays a client apply and is recorded as a non-claim
- **GIVEN** an ordinary single-player campaign outside the development workspace, which has no co-op session and therefore no seat the command route could authorize
- **WHEN** the player accepts a contract-market offer
- **THEN** the acceptance SHALL be applied client-side and SHALL NOT be submitted to `/commands`
- **AND** it SHALL reach the server only through the whole-envelope save, whose row-version compare-and-swap and echo of the stored `sourceReplayFence` (task 6.4) refuse a stale write with a conflict carrying the current record instead of overwriting it
- **AND** no journal commit, command identity, or server-derived compact name or employer SHALL be claimed for it; a single-player principal and seat are future work named by FN-ob2-identity-before-hosted-deployment

### Requirement: Durable Contract Accept Retry Recognition

After existing campaign-command admission gates pass, a durable `AcceptContract` whose command id already has a committed receipt SHALL return `{ kind: 'duplicate', commandId }` before reading the source contract offer. This result SHALL append no events, replace no receipt, and leave the source record's payload and version unchanged. Receipt recognition SHALL survive a database reopen. An uncommitted command SHALL still read and validate the source offer; the `offer-not-durable` response and its reasons SHALL remain unchanged.

#### Scenario: Retrying a committed acceptance after its offer was consumed

- **GIVEN** an acceptance committed and removed its offer from the saved market
- **WHEN** the same command id is retried after existing admission gates pass
- **THEN** the command SHALL return `duplicate` with that command id
- **AND** journal events, receipt, source payload and source version SHALL remain unchanged

#### Scenario: Retrying after reopening the database

- **GIVEN** a committed acceptance and a database that was closed and reopened
- **WHEN** the same command id is retried after existing admission gates pass
- **THEN** the durable receipt SHALL identify the retry as `duplicate`
- **AND** no second acceptance or source-record update SHALL occur

#### Scenario: A different command names the consumed offer

- **GIVEN** an acceptance removed its offer from the saved market
- **WHEN** a different uncommitted command id names that offer
- **THEN** the command SHALL return `offer-not-durable` with reason `offer-absent`
- **AND** no receipt or event SHALL be appended for the different command

#### Scenario: Retrying an acceptance whose append rolled back

- **GIVEN** an acceptance failed and rolled back its receipt and source changes
- **WHEN** that command id is retried with a usable durable offer
- **THEN** it SHALL read the offer and commit normally instead of returning `duplicate`

### Requirement: Solo battle rules authority

The development service SHALL bind a solo principal at creation and authenticate it again inside each write guard. Only SetHouseRules SHALL commit a complete validated selection. It SHALL compare the snapshot version or exact journal head, protect the rules revision separately, persist a receipt atomically and refuse unresolved authority. Ordinary snapshot writes SHALL preserve stored choices and exclude caller-supplied initial choices. Journal authority SHALL replay the selection from events.

#### Scenario: Retrying a confirmed operation

- **WHEN** the authenticated owner resubmits the same command after a restart
- **THEN** the original receipt is returned even if another save has advanced the head
- **AND** different inputs under that ID and stale fresh commands write nothing

#### Scenario: A disconnected host does not establish ownership

- **WHEN** a caller lacks the bound credential or the campaign has shared authority
- **THEN** an edit, including a retry, fails without a write or publication

#### Scenario: The selection is unchanged

- **WHEN** the owner submits a new command whose normalized selection is already effective
- **THEN** the source saves its receipt without advancing the rules revision or campaign head

### Requirement: Development solo workspace ownership

The local development service SHALL issue a campaign-scoped HttpOnly credential before wizard enrollment. It SHALL validate pilot assignments and resolve each canonical design or supported saved biped revision on the source. Campaign, roster, construction copies, pilots and workspace binding SHALL commit together. Access to the operations route SHALL require the bound owner and workspace. A headless solo source alone SHALL confer no access to this route.

#### Scenario: Losing the creation response

- **WHEN** the same owner retries an identical enrollment after a lost reply
- **THEN** the original workspace remains available without registering a second roster
- **AND** another credential or different enrollment under that campaign ID cannot replace it

#### Scenario: Unsupported construction

- **WHEN** a submitted design, source, version, tonnage or assignment fails enrollment
- **THEN** no campaign, workspace, construction or pilot created by that attempt persists

#### Scenario: Existing screens attempt a conflicting write

- **WHEN** an ordinary campaign, force, assignment or pilot route would change an enrolled campaign, its protected force links or a named roster pilot
- **THEN** the route refuses the mutation, including removal of a deployed pilot or training an unassigned reserve
- **AND** regular campaigns and headless solo sources retain their independent behavior

#### Scenario: A saved battle predates an unreadable future selection

- **WHEN** a valid local snapshot still authenticates its owner but the campaign's future rule selection is unsupported
- **THEN** the owner can recover and settle the recorded battle or withdraw an unlaunched review
- **AND** the source refuses a new launch without substituting defaults or weakening journal verification

### Requirement: Authority for shared battle rules

The campaign source SHALL check the authenticated actor, active GM seat, live host binding and current durable authority at commit. It SHALL use the campaign rules command for edits. An import, direct save, tactical seat or guest approval SHALL NOT grant edit access.

#### Scenario: Authority changes in the queue

- **WHEN** a GM loses the seat or the host stops accepting commands before a queued save reaches the commit
- **THEN** the save is refused without committing a campaign, journal entry or receipt

#### Scenario: A save was committed before the reply was lost

- **WHEN** the authorized GM retries the same command after an intervening edit
- **THEN** the source recognizes the committed request without reapplying the old settings
- **AND** a revoked actor cannot reuse the receipt as authority
