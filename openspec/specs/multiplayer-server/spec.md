# multiplayer-server Specification

## Purpose

Defines Multiplayer Server requirements for WebSocket Transport, Message Envelopes, Match Store Contract, and Server-Authoritative Session Host, preserving the source-of-truth scope introduced by archived change add-multiplayer-server-infrastructure.
## Requirements
### Requirement: WebSocket Transport

The system SHALL provide a bidirectional WebSocket channel for clients
to exchange messages with the authoritative server during a networked
match.
The dev custom server (`npm run dev` -> root `server.js`) and the
hydrated packaged-start server (`npm run build` -> `.next/standalone`
hydration -> `npm run start`) SHALL dispatch authenticated socket
connections through `MatchHostRegistry` and `ServerMatchHost`. The
match-creation surface SHALL remain capacity-guarded so the exposed
transport cannot be abused.

#### Scenario: Client connects and joins

- **GIVEN** a client wants to join match `sess_abc`
- **WHEN** the client opens a WebSocket to the multiplayer endpoint and
  sends `{kind: 'SessionJoin', matchId: 'sess_abc', playerId,
lastSeq: 0}`
- **THEN** the server SHALL validate the player's membership in the
  match
- **AND** the server SHALL stream the event log from `lastSeq+1` via
  `ReplayStart`, one or more `ReplayChunk`, and `ReplayEnd`
- **AND** after `ReplayEnd` the client SHALL receive live `Event`
  messages as they are appended

#### Scenario: Server rejects unknown match

- **GIVEN** a client sends `SessionJoin` with an unknown `matchId`
- **WHEN** the server handles the message
- **THEN** the server SHALL reply `Error {code: 'UNKNOWN_MATCH'}`
- **AND** the server SHALL close the socket

#### Scenario: Heartbeat keeps connection alive

- **GIVEN** a connected client
- **WHEN** 20 seconds pass with no other traffic
- **THEN** the server SHALL send a `Heartbeat`
- **AND** the client SHALL reply with a `Heartbeat`
- **AND** if either side misses three heartbeats in a row, the
  connection SHALL be torn down

#### Scenario: Terminal binding failures close the handshake cleanly

- **GIVEN** an authenticated client completes the WebSocket handshake
- **WHEN** the server cannot bind the socket to a live host because the
  match is unknown or the runtime binding fails
- **THEN** the server SHALL send a typed `Error`/`Close` envelope
  identifying the terminal failure
- **AND** the server SHALL close the socket cleanly rather than leaving a
  half-open connection
- **AND** the server SHALL NOT silently accept intents it cannot dispatch.

#### Scenario: Match creation is capacity-guarded

- **GIVEN** the match-creation REST surface `POST /api/multiplayer/matches`
- **WHEN** a single host creates matches faster than the configured budget
  or beyond a per-host cap
- **THEN** over-budget creates SHALL be rejected with a typed error
- **AND** expired lobby matches SHALL be reaped by a TTL so match storage
  cannot grow unbounded.

### Requirement: Packaged-Build Multiplayer Reachability Is Smoke-Gated

The system SHALL treat a WebSocket upgrade handler on the server that the
packaged build actually runs as a prerequisite for multiplayer being
reachable in a packaged (Docker/Electron) deployment. The packaged
standalone output SHALL be hydrated with the root multiplayer-aware
`server.js` and the generated Next config required by that standalone
build. The spec SHALL NOT assert that packaged multiplayer is reachable
unless the packaged-start smoke check proves socket upgrade and replay.

#### Scenario: Packaged server owns the socket path

- **GIVEN** the Next standalone build has been generated
- **WHEN** the build is prepared for packaged runtime
- **THEN** `.next/standalone/server.js` SHALL be hydrated with the root
  multiplayer-aware custom server
- **AND** the generated Next config SHALL be preserved for that server
- **AND** no Next API route SHALL shadow `/api/multiplayer/socket`, because
  ordinary HTTP fallback and WebSocket upgrade handling both belong to the
  custom server.

#### Scenario: Packaged-build smoke check gates the claim

- **GIVEN** a packaged build whose server is expected to accept WebSocket
  upgrades
- **WHEN** a smoke check performs a WebSocket upgrade against the
  packaged-build server
- **THEN** the upgrade SHALL succeed before multiplayer is claimed reachable
  in a packaged build
- **AND** a failed upgrade SHALL mean the packaged build is treated as
  multiplayer-unavailable.

### Requirement: Message Envelopes

The system SHALL define a typed, validated set of message envelopes for
all client-server communication.

#### Scenario: Envelope kinds

- **GIVEN** the protocol is inspected
- **WHEN** listing envelope kinds
- **THEN** the enumeration SHALL include `SessionJoin`, `Intent`, `IntentAck`,
  `Event`, `ReplayStart`, `ReplayChunk`, `ReplayEnd`, `DeliveryAck`, `Heartbeat`,
  `Error`, `Close`

#### Scenario: Malformed envelope rejected

- **GIVEN** a client sends a message missing required fields
- **WHEN** the server validates the envelope
- **THEN** the server SHALL respond `Error {code: 'BAD_ENVELOPE'}`
- **AND** the connection SHALL remain open

### Requirement: Match Store Contract

The system SHALL define an `IMatchStore` interface that decouples
session persistence from the in-memory server, allowing plug-in storage
backends (SQLite, Postgres, Redis, cloud stores) without touching the
server core.

#### Scenario: Store interface methods

- **GIVEN** an `IMatchStore` implementation
- **WHEN** the type is inspected
- **THEN** it SHALL expose `createMatch`, `appendEvent`, `getEvents`,
  `getMatchMeta`, `updateMatchMeta`, `closeMatch`
- **AND** every method SHALL return a `Promise`

#### Scenario: Store append is transactional

- **GIVEN** two concurrent `appendEvent` calls for the same match with
  the same `sequence`
- **WHEN** the store handles both
- **THEN** exactly one SHALL succeed
- **AND** the other SHALL reject with a `sequence-collision` error
- **AND** the succeeding event SHALL be durably stored before the
  promise resolves

#### Scenario: Store preserves order on read

- **GIVEN** a match with 50 events stored
- **WHEN** `getEvents(matchId)` is called
- **THEN** the returned array SHALL be ordered by ascending `sequence`
- **AND** there SHALL be no gaps in sequence numbers

### Requirement: Server-Authoritative Session Host

The system SHALL run the canonical `GameSession` on the server for any
networked match; clients send intents, receive events, and never mutate
session state directly.

#### Scenario: Intent translates to event

- **GIVEN** a client sends `Intent {type: 'declareMovement', payload}`
- **WHEN** the server's `ServerMatchHost` processes it
- **THEN** the host SHALL run validation + engine resolution
- **AND** on success, the host SHALL append the resulting event(s) to
  the match store
- **AND** the host SHALL broadcast `Event` messages to all connected
  clients for that match

#### Scenario: Invalid intent does not mutate state

- **GIVEN** a client sends an intent for a unit not owned by their
  player
- **WHEN** the server processes it
- **THEN** the server SHALL respond `Error {code: 'INVALID_INTENT',
reason: 'unauthorized-unit'}`
- **AND** no events SHALL be appended

#### Scenario: Server restart resumes match

- **GIVEN** a match `sess_abc` with 30 events persisted in the store
- **WHEN** the server restarts and a client reconnects with `lastSeq:
0`
- **THEN** the server SHALL instantiate a fresh `ServerMatchHost` for
  `sess_abc`, load the 30 events from the store, and replay them into
  the client

### Requirement: Dev-Mode In-Memory Store

The system SHALL ship an in-memory `IMatchStore` implementation for
development and testing, clearly labeled as non-production. The default store SHALL resolve to exactly one instance per server process regardless of how many module graphs load the store factory, so matches created through REST routes are visible to the WebSocket upgrade handler and every other consumer in the same process.

#### Scenario: Dev store works for session

- **GIVEN** the server is configured with `InMemoryMatchStore`
- **WHEN** a client creates a match and appends events
- **THEN** the events SHALL be retrievable via `getEvents`
- **AND** the match SHALL behave identically to a persistent store for
  the duration of the process

#### Scenario: Dev store warns loudly

- **GIVEN** the server starts with `InMemoryMatchStore`
- **WHEN** the startup log is inspected
- **THEN** a warning SHALL be present stating the store is dev-only
- **AND** the warning SHALL include `"configure a persistent store for
production"`

#### Scenario: One store instance across module graphs

- **GIVEN** a dev server whose REST routes and WebSocket upgrade handler load the store factory through different module graphs
- **WHEN** a match is created through a REST route and a client then opens a socket for that match
- **THEN** the upgrade handler SHALL resolve the match from the same store instance and accept the connection (no `unknown-match` close)
- **AND** the dev-only store warning SHALL appear exactly once per process

### Requirement: Error Surface

The system SHALL surface server-side errors to clients in a structured,
typed shape so clients can react appropriately without string parsing.

#### Scenario: Error envelope shape

- **GIVEN** the server encounters an error condition
- **WHEN** it emits an `Error` envelope
- **THEN** the envelope SHALL contain `kind: 'Error'`, `code: string`,
  `reason: string`, optional `intentId` for correlation

#### Scenario: Intent-level errors keep connection open

- **GIVEN** a client submits an invalid intent
- **WHEN** the server replies with an `Error` envelope
- **THEN** the WebSocket connection SHALL remain open
- **AND** the client SHALL be able to send a corrected intent

#### Scenario: A failed legacy append closes the match

- **GIVEN** the legacy dispatch path has already changed the live engine
- **WHEN** the match store cannot append the command
- **THEN** the server SHALL send the submitting connection `STORE_FAILURE`, disconnect all clients on that match and close the stored match
- **AND** a journal-authoritative host SHALL follow the separate commit and recovery requirements below

### Requirement: Authenticated Multiplayer Endpoints

The multiplayer server SHALL require a valid player token on every REST
and WebSocket endpoint except the health check.

#### Scenario: REST without token

- **GIVEN** a client POSTs `/api/multiplayer/matches` without an
  `Authorization` header
- **WHEN** the server handles the request
- **THEN** the response SHALL be `401 Unauthorized`

#### Scenario: REST with invalid token

- **GIVEN** a client POSTs with `Authorization: Bearer invalid`
- **WHEN** the server verifies the token
- **THEN** verification SHALL fail
- **AND** the response SHALL be `401 Unauthorized`

#### Scenario: WebSocket without token

- **GIVEN** a WebSocket upgrade request missing a token in both
  header and query string
- **WHEN** the server handles the upgrade
- **THEN** the server SHALL respond `401 Unauthorized`
- **AND** SHALL NOT upgrade the connection

### Requirement: Host Authority Gated by Identity

Only the match's `hostPlayerId` SHALL be able to close or modify match
configuration via privileged operations.

#### Scenario: Non-host close rejected

- **GIVEN** a player whose `playerId != hostPlayerId`
- **WHEN** they DELETE `/api/multiplayer/matches/:id`
- **THEN** the server SHALL respond `404 Not Found` with the same body as for a
  match that does not exist, so the response does not reveal that the match exists
- **AND** the match SHALL remain active

#### Scenario: Host close succeeds

- **GIVEN** a player whose `playerId == hostPlayerId`
- **WHEN** they DELETE `/api/multiplayer/matches/:id`
- **THEN** the server SHALL mark the match completed
- **AND** all connected clients SHALL receive a `Close` envelope

### Requirement: Seat Binding Uses Authenticated Player

The server SHALL bind seat occupancy to the `playerId` verified at
WebSocket upgrade time and SHALL reject any `OccupySeat` intent that
references a different `playerId`.

#### Scenario: Seat binds to socket identity

- **GIVEN** an authenticated WebSocket for `pid_abc`
- **WHEN** the client sends `OccupySeat {slotId: 'alpha-1'}`
- **THEN** the server SHALL assign `occupant = {playerId: 'pid_abc'}`
- **AND** SHALL NOT let the client claim a different player id

#### Scenario: Attempting to occupy on behalf of another player

- **GIVEN** an authenticated WebSocket for `pid_abc`
- **WHEN** the client sends `OccupySeat {slotId: 'alpha-1', claimed
Player: 'pid_xyz'}`
- **THEN** the server SHALL ignore `claimedPlayer` and bind the seat
  to `pid_abc`
- **AND** the server MAY respond with a warning envelope

### Requirement: Match Participation Recorded Server-Side

The server SHALL record each participant's match participation in the
`IPlayerStore` when a match transitions from `'lobby'` to `'active'`.

#### Scenario: Each human participant gets recorded

- **GIVEN** a match launching with 4 human players
- **WHEN** the server processes `LaunchMatch`
- **THEN** `recordMatchParticipation(playerId, matchId)` SHALL be
  called exactly once for each human participant
- **AND** AI-occupied seats SHALL NOT produce participation records

### Requirement: Authoritative Randomness

The server SHALL be the sole source of randomness in networked matches.
Client intents SHALL NOT carry dice values, and the server SHALL never
trust a value claimed by a client.

#### Scenario: Server generates initiative roll

- **GIVEN** a networked match in the Initiative phase
- **WHEN** the server resolves initiative
- **THEN** the server SHALL use its own `DiceRoller`
- **AND** the resulting dice values SHALL be embedded in the emitted
  `InitiativeRolled` event's `payload.rolls`

#### Scenario: Intent with rolls rejected

- **GIVEN** a client sends an intent whose payload includes `rolls`
- **WHEN** the server validates the intent
- **THEN** the server SHALL respond `Error {code: 'INVALID_INTENT',
reason: 'client-rolls-forbidden'}`
- **AND** no events SHALL be appended

#### Scenario: Crypto-backed roller

- **GIVEN** the server's default `DiceRoller`
- **WHEN** the source is inspected
- **THEN** it SHALL use `crypto.randomBytes` (or an equivalent
  cryptographically strong RNG)
- **AND** it SHALL NOT use `Math.random`

#### Scenario: Server opponent rolls the host's dice

- **GIVEN** an active co-op mission whose server opponent takes an activation
- **WHEN** the server decides the opponent command
- **THEN** its dice SHALL come from the match host's `DiceRoller`, the same
  source and cursor as player commands, including after a server restart
- **AND** a seed derived from public facts such as the command identity
  SHALL seed at most the AI's choices, never its dice
- **AND** a refused opponent command SHALL return its dice to the host
  cursor, as a refused player command does
- **AND** without a host `DiceRoller` the server SHALL refuse the command
  without generating a roll from a seed

### Requirement: Seeded Debug Mode

The system SHALL allow deterministic play for bug reproduction via an
explicit seed flag, off by default, never permitted in production.

#### Scenario: Seeded mode activates roller

- **GIVEN** the server starts with `MP_DEV_SEED=12345`
- **WHEN** a match is created
- **THEN** the match's `config.seed` SHALL equal `12345`
- **AND** a deterministic roller SHALL be used in place of the crypto
  roller
- **AND** two matches created with the same seed and the same intent
  sequence SHALL produce identical event streams

#### Scenario: Production rejects seed

- **GIVEN** `NODE_ENV=production` and `MP_DEV_SEED` is set
- **WHEN** the server starts
- **THEN** startup SHALL fail with a clear error
- **AND** the process SHALL exit with a non-zero code

### Requirement: Client Cannot Override Rolls

The system SHALL reject any client attempt to submit a `DiceRoller`
override via configuration, intent, or websocket message.

#### Scenario: DiceRoller in config rejected

- **GIVEN** a client creates a match via REST with a body containing
  `config.diceRoller`
- **WHEN** the server validates the request
- **THEN** the field SHALL be stripped or rejected
- **AND** the server's own roller SHALL be used

### Requirement: Team Layouts

The multiplayer server SHALL support configurable match team layouts
for 2–8 players, covering symmetric team play (`1v1`, `2v2`, `3v3`,
`4v4`) and free-for-all (`ffa-2` through `ffa-8`).

#### Scenario: 2v2 produces two sides of two seats

- **GIVEN** a host creates a match with `layout: '2v2'`
- **WHEN** the server initializes the match
- **THEN** the seat roster SHALL contain 4 seats
- **AND** 2 seats SHALL be on side `'Alpha'`, 2 on side `'Bravo'`

#### Scenario: ffa-5 produces five solo sides

- **GIVEN** a host creates a match with `layout: 'ffa-5'`
- **WHEN** the server initializes the match
- **THEN** the seat roster SHALL contain 5 seats
- **AND** each seat SHALL be on its own side (`'Alpha'` through
  `'Echo'`)

#### Scenario: 4v4 supports 8 total seats

- **GIVEN** a host creates a match with `layout: '4v4'`
- **WHEN** the server initializes the match
- **THEN** the seat roster SHALL contain 8 seats
- **AND** seats SHALL be evenly split between two sides

### Requirement: Seat Slot Model

The multiplayer server SHALL model each player slot as an explicit seat
with a stable id, side assignment, occupant, kind (human or AI), and
readiness flag.

#### Scenario: Seat record shape

- **GIVEN** a match with seats
- **WHEN** the seat roster is inspected
- **THEN** each seat SHALL have `slotId, side, seatNumber, occupant,
kind, ready, aiProfile?`
- **AND** `slotId` SHALL be of the form `{side-lowercase}-{seatNumber}`
  (e.g. `alpha-1`, `bravo-2`)

#### Scenario: Seat occupancy binding

- **GIVEN** an unoccupied human seat `alpha-1`
- **WHEN** player `pid_abc` sends `Intent {kind: 'OccupySeat',
slotId: 'alpha-1'}`
- **THEN** the server SHALL assign `occupant = {playerId: 'pid_abc'}`
- **AND** other clients SHALL receive a lobby update reflecting the
  new occupant

#### Scenario: Cannot occupy AI seat

- **GIVEN** a seat with `kind: 'ai'`
- **WHEN** a player sends `OccupySeat` for that slot
- **THEN** the server SHALL respond `Error {code: 'SEAT_IS_AI'}`
- **AND** occupancy SHALL NOT change

### Requirement: Room Code Invites for 2-8 Matches

The multiplayer server SHALL issue a 6-character alphanumeric room code
on match creation, usable as a shareable invite token that resolves to
the internal match id.

#### Scenario: Room code issued on create

- **GIVEN** a host POSTs `/api/multiplayer/matches` with a valid body
- **WHEN** the server creates the match
- **THEN** the response SHALL include `roomCode: string` of 6 chars
- **AND** the code SHALL use the same alphabet as the
  `p2p-sync-system` (excluding I/O/0/1)

#### Scenario: Resolve room code to match id

- **GIVEN** a match with `roomCode: 'RX7KLM'` in `status: 'lobby'`
- **WHEN** a joiner GETs `/api/multiplayer/invites/RX7KLM`
- **THEN** the response SHALL be `{matchId, status: 'lobby'}`
- **AND** the joiner SHALL use `matchId` to connect to the WebSocket

#### Scenario: Code expires at launch

- **GIVEN** a match whose `status` has transitioned to `'active'`
- **WHEN** a newcomer GETs `/api/multiplayer/invites/{roomCode}`
- **THEN** the response SHALL be `410 Gone`
- **AND** the body SHALL indicate the match is no longer accepting
  joiners

### Requirement: AI-Filled Seats

The system SHALL allow a host to mark any unoccupied human seat as AI,
and the server SHALL spawn a `BotPlayer` instance in-process to occupy
that seat at match launch.

#### Scenario: Host toggles empty seat to AI

- **GIVEN** an empty seat `bravo-2` with `kind: 'human'`
- **WHEN** the host sends `Intent {kind: 'SetAiSlot', slotId: 'bravo-2',
aiProfile: 'basic'}`
- **THEN** the seat SHALL become `kind: 'ai', aiProfile: 'basic',
ready: true`

#### Scenario: AI seat auto-ready

- **GIVEN** any seat with `kind: 'ai'`
- **WHEN** readiness is evaluated
- **THEN** the seat SHALL be considered ready without an explicit
  toggle

#### Scenario: Bot drives events at launch

- **GIVEN** a match with one or more AI seats
- **WHEN** the match launches
- **THEN** the server SHALL instantiate a `BotPlayer` per AI seat
- **AND** bot-generated intents SHALL NOT traverse the WebSocket layer
  (in-process only)

### Requirement: Readiness Gate

The system SHALL require every seat to be ready AND every human seat to
be occupied before the host may launch the match.

#### Scenario: Cannot launch with empty seat

- **GIVEN** a `'3v3'` match with 5 of 6 seats occupied and ready
- **WHEN** the host sends `Intent {kind: 'LaunchMatch'}`
- **THEN** the server SHALL respond `Error {code: 'NOT_READY',
reason: 'empty-seat'}`

#### Scenario: Cannot launch with unready human

- **GIVEN** a match where all seats are occupied but one human has
  `ready: false`
- **WHEN** the host sends `LaunchMatch`
- **THEN** the server SHALL respond `Error {code: 'NOT_READY',
reason: 'unready-player'}`

#### Scenario: Launch succeeds when fully ready

- **GIVEN** a match where all seats are occupied, all humans are
  ready, and all AI slots are configured
- **WHEN** the host sends `LaunchMatch`
- **THEN** the server SHALL emit `GameCreated` with the computed side
  assignments
- **AND** `IMatchMeta.status` SHALL become `'active'`

### Requirement: Seat Connection Lifecycle

The system SHALL track connection lifecycle for each match seat with
the states `'connected'`, `'pending'`, `'timed-out'`, and
`'replaced-by-ai'`, and SHALL broadcast changes to all connected
clients.

#### Scenario: Connect transitions

- **GIVEN** a seat `alpha-1` in `'pending'` state
- **WHEN** the owning player's WebSocket re-attaches and
  authentication succeeds
- **THEN** the seat SHALL transition to `'connected'`
- **AND** all clients SHALL receive a `seat_status_changed` event

#### Scenario: Disconnect transitions

- **GIVEN** a seat `alpha-2` in `'connected'` state
- **WHEN** the owning player's WebSocket closes
- **THEN** the seat SHALL transition to `'pending'`
- **AND** a per-seat grace timer SHALL start

#### Scenario: Grace timeout

- **GIVEN** a seat in `'pending'` whose grace timer expires
- **WHEN** the timer fires
- **THEN** the seat SHALL transition to `'timed-out'`
- **AND** the host SHALL be prompted to choose a fallback action

### Requirement: Pause on Pending Human Seat

The system SHALL pause phase advancement and intent processing
whenever any human seat is in `'pending'` state, unless the host has
explicitly enabled `ProceedWithoutPending`.

#### Scenario: Pause broadcasts to all clients

- **GIVEN** a live match with 4 human seats
- **WHEN** one human disconnects
- **THEN** the server SHALL emit `Event {type: 'match_paused',
payload: {pendingSeats: [...], graceRemaining}}`
- **AND** no further phase transitions SHALL occur until either
  reconnection or timeout resolution

#### Scenario: Resume on reconnect

- **GIVEN** a paused match with exactly one seat `'pending'`
- **WHEN** that seat reconnects
- **THEN** the server SHALL emit `Event {type: 'match_resumed'}`
- **AND** intent processing SHALL resume

#### Scenario: Host can proceed without pending

- **GIVEN** a paused match
- **WHEN** the host sends `Intent {kind: 'ProceedWithoutPending'}`
- **THEN** the pause SHALL lift
- **AND** the pending seat(s) SHALL remain in `'pending'` but phase
  advancement SHALL continue (their owned units idle until reconnect)

### Requirement: Reconnect Handshake

The system SHALL define a reconnect handshake that authenticates the
returning player against the disconnected seat and streams the
missing events.

#### Scenario: Reconnect to own seat

- **GIVEN** seat `alpha-1` in `'pending'` whose prior occupant was
  `playerId: pid_abc`
- **WHEN** a WebSocket authenticates as `pid_abc` and sends
  `SessionJoin {matchId, playerId: 'pid_abc', lastSeq}`
- **THEN** the server SHALL bind the socket to seat `alpha-1`
- **AND** the server SHALL stream events from `lastSeq+1` via
  `ReplayStart` + chunks + `ReplayEnd`
- **AND** the seat SHALL transition to `'connected'`

#### Scenario: Rejoin with wrong identity rejected

- **GIVEN** seat `alpha-1` whose prior occupant was `pid_abc`
- **WHEN** a player with `playerId: pid_other` attempts to rejoin
  that seat
- **THEN** the server SHALL respond `Error {code: 'SEAT_OCCUPIED_BY_
OTHER_PLAYER'}`
- **AND** the seat binding SHALL remain unchanged

### Requirement: Grace Timeout Fallback

The system SHALL offer the host three fallback actions when a seat
times out: forfeit that side, replace with AI, or extend the grace
window.

#### Scenario: Forfeit side fallback

- **GIVEN** a timed-out seat
- **WHEN** the host chooses `'forfeit-side'`
- **THEN** the server SHALL append `GameEnded` with `winner = the
opposite side`, `reason = 'forfeit'`
- **AND** the match SHALL become `'completed'`

#### Scenario: Replace with AI fallback

- **GIVEN** a timed-out seat
- **WHEN** the host chooses `'replace-with-ai'`
- **THEN** the seat SHALL transition to `'replaced-by-ai'`
- **AND** a `BotPlayer` SHALL be spawned in-process to occupy the
  seat for the rest of the match

#### Scenario: Extend grace fallback

- **GIVEN** a timed-out seat
- **WHEN** the host chooses `'wait-longer'`
- **THEN** the grace timer SHALL restart at the current
  `reconnectGraceSeconds` value
- **AND** the seat SHALL return to `'pending'`

#### Scenario: Host non-response defaults to AI

- **GIVEN** a timed-out seat and no host response for 60 seconds
- **WHEN** the default timer fires
- **THEN** the server SHALL apply `'replace-with-ai'` automatically

### Requirement: Supersede Stale Socket

The server SHALL close an older open socket for a `playerId` whenever
that same `playerId` authenticates a new socket, so the newest
authenticated connection is always the active one.

#### Scenario: New socket supersedes old

- **GIVEN** a player with an open WebSocket connection
- **WHEN** the same player authenticates from a second device and
  sends `SessionJoin` for the same match
- **THEN** the server SHALL accept the new socket
- **AND** the server SHALL close the old socket with `Close {reason:
'SUPERSEDED_BY_NEW_SESSION'}`

### Requirement: Server Restart Survives Matches

The system SHALL ensure that a server restart does not end active
matches; the authoritative state SHALL be recoverable from the
`IMatchStore`.

#### Scenario: Server restart preserves match

- **GIVEN** an active match `sess_abc` with 30 persisted events
- **WHEN** the server process restarts
- **THEN** on startup the server SHALL enumerate matches with `status:
'active'` and re-instantiate `ServerMatchHost` for each
- **AND** clients reconnecting after restart SHALL receive the full
  replay starting from their `lastSeq`

### Requirement: Per-Client Broadcast With Visibility Filter

The server SHALL broadcast events to connected clients on a per-client
basis when a match has fog-of-war enabled, applying the visibility
filter to each event for each destination player.

#### Scenario: Filter runs per connected client

- **GIVEN** a fog-on match with 4 connected clients belonging to
  different sides
- **WHEN** the server broadcasts an event
- **THEN** the server SHALL run `filterEventForPlayer` once per
  connected client
- **AND** SHALL send the (possibly redacted) result only if the
  filter returned a non-null value

#### Scenario: Filter is bypassed when fog disabled

- **GIVEN** a match with `config.fogOfWar: false`
- **WHEN** the server broadcasts an event
- **THEN** the server SHALL send the identical event to every
  connected client
- **AND** SHALL NOT invoke the visibility filter

#### Scenario: Spec visibility of deterministic events

- **GIVEN** a `PhaseChanged` event in a fog-on match
- **WHEN** the server broadcasts it
- **THEN** every connected client SHALL receive the event in full
- **AND** the filter SHALL not redact any fields

### Requirement: Visibility Tied to Authoritative State

The server SHALL evaluate visibility using its authoritative
`IGameState`, NOT any client-provided state, so fog decisions cannot
be gamed by a malicious client reporting false LOS.

#### Scenario: Authoritative state consulted

- **GIVEN** a fog-on match
- **WHEN** the visibility filter runs
- **THEN** the `state` argument passed to `canPlayerSeeUnit` SHALL be
  the server's `currentState`
- **AND** no client-reported value SHALL factor into visibility

### Requirement: Broadcast Performance Under Fog

The server SHALL meet a broadcast budget of at most 5ms per event on
an 8-player match when fog is enabled, achieved through per-turn LOS
caching and invalidation on movement.

#### Scenario: LOS cache invalidation on movement

- **GIVEN** a unit's position changes via `MovementLocked`
- **WHEN** the visibility filter runs for the next event
- **THEN** any cached LOS result involving the moved unit SHALL be
  invalidated and re-computed

#### Scenario: Repeated LOS queries hit cache

- **GIVEN** two events in the same phase and no unit has moved
- **WHEN** the filter evaluates visibility for the same
  `(playerId, unitId)` pair on both events
- **THEN** the second evaluation SHALL reuse the cached result

### Requirement: Durable Match Store

The system SHALL provide a durable `IMatchStore` implementation that persists match metadata and the full event log across a server process restart. It SHALL implement the existing `IMatchStore` interface without modification, so the server core and call sites depend only on `IMatchStore`. `InMemoryMatchStore` SHALL be retained as the explicitly dev-labeled fallback.

#### Scenario: Durable store survives a process restart

- **GIVEN** a durable match store with an `active` match holding 30 persisted events
- **WHEN** the server process restarts and the store is re-opened
- **THEN** `getMatchMeta` SHALL return the match's metadata
- **AND** `getEvents` SHALL return all 30 events in ascending `sequence` order with no gaps

#### Scenario: Durable append is transactional

- **GIVEN** the durable store handling two `appendEvent` calls for the same match with the same `sequence`
- **WHEN** both are processed
- **THEN** exactly one SHALL succeed
- **AND** the other SHALL reject with `MatchStoreSequenceCollisionError`
- **AND** the succeeding event SHALL be durably committed before the promise resolves

#### Scenario: Default store selection is environment-aware

- **GIVEN** the server selecting its match store via `getDefaultMatchStore()`
- **WHEN** the process runs in production
- **THEN** the durable store SHALL be returned
- **AND** in development or test the in-memory store SHALL be returned

### Requirement: Active Match Recovery on Startup

The server SHALL, on startup, enumerate every match with `status: 'active'` in the durable store and re-instantiate a `ServerMatchHost` for each, rebuilding its `InteractiveSession` by replaying the stored event log.

#### Scenario: Active matches rebuilt after restart

- **GIVEN** a durable store containing two `active` matches
- **WHEN** the server starts up
- **THEN** a `ServerMatchHost` SHALL be instantiated for each of the two matches
- **AND** each host's session SHALL reflect the full replayed event log

#### Scenario: Client reconnects after recovery

- **GIVEN** a recovered `active` match and a client reconnecting with its `lastSeq`
- **WHEN** the client sends `SessionJoin`
- **THEN** the server SHALL stream the events newer than `lastSeq` via `ReplayStart`, `ReplayChunk`, and `ReplayEnd`

### Requirement: Host Migration on Host Disconnect

When the connection of the player holding `hostPlayerId` is lost, the server SHALL promote a surviving connected human seat to `hostPlayerId` so privileged operations remain available, rather than aborting the match. The promotion SHALL be recorded in `IMatchMeta` and broadcast to all connected clients.

#### Scenario: Surviving seat promoted to host

- **GIVEN** an active match whose host's socket has dropped while another human seat remains connected
- **WHEN** the server detects the host-connection loss
- **THEN** the longest-connected surviving human seat SHALL be promoted to `hostPlayerId`
- **AND** the new `hostPlayerId` SHALL be persisted via `updateMatchMeta`
- **AND** all connected clients SHALL be notified of the migration

#### Scenario: Privileged operations work for the migrated host

- **GIVEN** a match whose host privilege has migrated to a surviving player
- **WHEN** that player performs a privileged operation
- **THEN** the server SHALL authorize it against the migrated `hostPlayerId`

#### Scenario: Migration repeats if the promoted holder also disconnects

- **GIVEN** a match whose migrated host then also disconnects while another human seat survives
- **WHEN** the server detects the second host-connection loss
- **THEN** the promotion SHALL repeat to the next surviving human seat

### Requirement: Graceful Degradation on Host-Connection Loss

The server SHALL route a host-connection loss through the existing pending/grace mechanism so the match pauses rather than aborting. The match SHALL resume on host reconnect within the grace window and SHALL complete cleanly through the normal outcome path on grace expiry, never via the legacy abort path. A co-op mission SHALL NOT complete on grace expiry; it follows Co-op Mission Unit Takeover.

#### Scenario: Host blip pauses then resumes

- **GIVEN** an active server-authoritative match
- **WHEN** the host's connection is lost and then re-established within the grace window
- **THEN** the match SHALL broadcast `MatchPaused` on the loss
- **AND** the match SHALL broadcast `MatchResumed` on the host's reconnect

#### Scenario: Grace expiry completes the match cleanly

- **GIVEN** a paused match that is not a co-op mission, whose host has not reconnected
- **WHEN** the grace timer expires
- **THEN** the match SHALL complete through the normal outcome path
- **AND** the match SHALL NOT end with the legacy `reason: 'aborted'` abort

### Requirement: Co-op Mission Unit Takeover

When a player's reconnect grace expires in a co-op mission, the server SHALL hand every on-field unit that player commands to one connected teammate instead of conceding. The stand-in SHALL be the campaign host when they own a unit in the battle, otherwise the longest-connected player who does; a spectator or a GM without units SHALL NOT qualify. With no eligible teammate connected the match SHALL stay paused, and the first one to join SHALL take over at once. The server SHALL NOT end the mission because of a lost connection.

Each handover SHALL be one `UnitControlChanged` event naming the unit, its owner, its new commander and the reason, committed before it takes effect. The unit's owner SHALL NOT change, so campaign results stay with the original units and pilots. Locked declarations SHALL stand, and the stand-in SHALL continue from what the server had recorded.

A returned owner SHALL command their units again from the start of the next phase, or at once when the stand-in is not connected, including when the stand-in drops after the owner has rejoined.

In a co-op mission the server SHALL refuse a unit-scoped intent unless its verified sender commands that unit when the intent is processed. Intent ids starting with `coop-control:` SHALL be refused from clients.

A player who commands no on-field unit SHALL NOT pause the match by dropping. A campaign GM who deployed but commands no on-field unit SHALL NOT hold the battle with `gm-absent`; a GM who did not deploy still does.

#### Scenario: The host takes over a missing guest's units

- **GIVEN** an active co-op mission whose host owns a unit and is connected
- **WHEN** a guest's reconnect grace expires
- **THEN** the server SHALL append `UnitControlChanged` for each of the guest's on-field units, naming the host as commander
- **AND** the match SHALL resume without a `GameEnded` event or a `SeatTimedOut` frame

#### Scenario: The owner and the stand-in order the same unit

- **GIVEN** a guest who has rejoined while the host commands their units
- **WHEN** both send an order for one of those units
- **THEN** the server SHALL accept only the host's order until the next phase starts
- **AND** only the guest's order from then on

#### Scenario: The server restarts during a takeover

- **GIVEN** a host commanding a missing guest's units
- **WHEN** the server recovers the match from its event log
- **THEN** the host SHALL still command those units

#### Scenario: Nobody is left

- **GIVEN** a co-op mission every player has dropped out of
- **WHEN** every reconnect grace has expired
- **THEN** the match SHALL stay paused with no `GameEnded` event
- **AND** the first deploying player to join SHALL command the missing players' units

### Requirement: Intent Rate-Limiting

The authoritative server SHALL apply a per-connection token-bucket rate limit to inbound intents. An intent that exceeds the configured budget SHALL be rejected with a non-fatal `Error {code: 'RATE_LIMITED'}`, the connection SHALL remain open, and no event SHALL be appended. Heartbeat and replay traffic SHALL be exempt.

#### Scenario: Intent flood is throttled

- **GIVEN** a connection sending intents faster than the configured budget
- **WHEN** the budget is exceeded
- **THEN** the server SHALL reply `Error {code: 'RATE_LIMITED'}`
- **AND** no event SHALL be appended for the rejected intent
- **AND** the WebSocket connection SHALL remain open

#### Scenario: Legitimate play is not throttled

- **GIVEN** a connection sending intents at a worst-case human play rate
- **WHEN** the server processes them
- **THEN** no intent SHALL be rejected with `RATE_LIMITED`

### Requirement: Replay-Attack Protection

Clients SHALL assign a unique id to each new `Intent` and preserve it across retries. The server SHALL maintain a bounded accepted-id set per match and reconstruct it on recovery. A previously accepted id SHALL never append a second command. Hosts using legacy combat dispatch SHALL answer an identical retry with `DUPLICATE_INTENT`. Journal-authoritative hosts SHALL follow the verified retry rules below.

#### Scenario: Re-sent intent is rejected

- **GIVEN** an intent envelope already accepted through legacy combat dispatch
- **WHEN** the same envelope is received again
- **THEN** the server SHALL reply `Error {code: 'DUPLICATE_INTENT'}`
- **AND** no event SHALL be appended

#### Scenario: Replay window is closed after recovery

- **GIVEN** a match recovered from the durable store on server restart
- **WHEN** an intent previously accepted before the restart is re-sent
- **THEN** the server SHALL recognize the duplicate without executing it again

### Requirement: Spectator Seat Kind

The system SHALL support a third seat `kind`, `'spectator'`, alongside `'human'` and `'ai'`. A spectator seat SHALL own no game units, SHALL be excluded from side assignment, SHALL be excluded from the readiness gate, and SHALL NOT count toward a layout's player-seat budget. A spectator seat SHALL be occupied by an authenticated player id bound at WebSocket-upgrade time.

#### Scenario: Spectator seat owns no units

- **GIVEN** a match with a `kind: 'spectator'` seat occupied by a player
- **WHEN** side assignment is computed at launch
- **THEN** the spectator seat SHALL receive no game units
- **AND** the spectator SHALL NOT be recorded as a match participant

#### Scenario: Spectator seat does not block launch

- **GIVEN** a match whose human seats are all occupied and ready and which also has a spectator seat
- **WHEN** the host sends `LaunchMatch`
- **THEN** the readiness gate SHALL ignore the spectator seat
- **AND** the match SHALL launch

#### Scenario: Spectator does not consume a player slot

- **GIVEN** a `1v1` match with two human seats and one spectator seat
- **WHEN** the seat roster is inspected
- **THEN** the layout SHALL still have exactly two human-playable seats

### Requirement: Spectator Connection

The system SHALL allow a `spectator`-kind seat to connect to an `active` match over the existing WebSocket. The spectator SHALL receive the replay history followed by live events exactly as a player does, and the server SHALL reject any `Intent` originating from a `spectator`-kind seat.

#### Scenario: Spectator joins and receives the stream

- **GIVEN** an active match and a spectator connecting with `SessionJoin`
- **WHEN** the server handles the join
- **THEN** the server SHALL stream the replay via `ReplayStart`, `ReplayChunk`, and `ReplayEnd`
- **AND** the spectator SHALL then receive live `Event` messages

#### Scenario: Spectator intent rejected

- **GIVEN** a connected spectator
- **WHEN** the spectator sends an `Intent` envelope
- **THEN** the server SHALL reply `Error {code: 'INVALID_INTENT', reason: 'spectator-cannot-act'}`
- **AND** no event SHALL be appended

### Requirement: Spectator Fog-of-War Scope

The server SHALL treat a spectator as a distinct fog audience. In a fog-on match a spectator SHALL receive only the most-redacted view — never more information than the least-informed participant — so spectating cannot reveal a unit hidden from a player. In a fog-off match a spectator SHALL receive the full unredacted event stream, subject to the Teammate sealed match-wire delivery requirement for unrevealed tactical declarations.

#### Scenario: Spectator of a fog-on match sees no hidden units

- **GIVEN** a fog-on match with a unit hidden from one participant
- **WHEN** the server broadcasts events to a connected spectator
- **THEN** the spectator SHALL NOT receive an event revealing a unit that is hidden from a participant

#### Scenario: Spectator of a fog-off match sees unsealed events

- **GIVEN** a match with `config.fogOfWar: false` and a connected spectator
- **WHEN** the server broadcasts an event that is public or authoritatively revealed
- **THEN** the spectator SHALL receive the identical unredacted event

### Requirement: Recovered Session Has Populated Adapted Units

`InteractiveSession.fromSession()` SHALL re-derive `adaptedUnits` from canonical campaign state on session recovery, so a session resumed after server restart has the same per-unit adapted state as a freshly-bootstrapped session. Previously the recovery path left `adaptedUnits` empty, breaking full move/attack play after recovery (playtest gap #2).

**Priority**: High

#### Scenario: Recovered session adapted-units match bootstrap parity

**GIVEN** a session bootstrap-initialized with 4 units (each with deterministic adapted state)
**AND** the same session persisted, then reconstructed via `fromSession`
**WHEN** `recovered.adaptedUnits` is inspected
**THEN** the array SHALL contain 4 entries (one per unit)
**AND** each entry SHALL deeply match the bootstrap-time entry for that unit

#### Scenario: Move + attack succeeds on a recovered session

**GIVEN** a session persisted mid-combat (turn 3, some moves committed)
**AND** the session reconstructed via `fromSession`
**WHEN** the recovered session executes a move action followed by an attack action
**THEN** neither action SHALL throw
**AND** the moves/attacks SHALL behave identically to a non-recovered session at the same turn (deterministic given the same seed)

#### Scenario: Bootstrap path is unaffected

**GIVEN** a session that is bootstrap-initialized (not recovered)
**WHEN** the session runs through combat normally
**THEN** the new `adaptedUnits` derivation path inside `fromSession` SHALL NOT affect the bootstrap behavior (the same derivation function is called from both code paths, but the bootstrap path's call is unchanged)

### Requirement: Co-op Campaign Sync Channel

The multiplayer WebSocket transport SHALL carry co-op campaign-sync frames in addition to combat-match frames, dispatched to a server-resident co-op campaign host registry that holds one `CampaignMatchHost` / `CampaignSyncSession` / `CampaignGmArbiter` per shared campaign match id. The campaign-sync channel SHALL reuse the existing authenticated upgrade path and the `bindMultiplayerSocketConnection` pattern — no new port and no second server process. Frame kinds SHALL cover: `CampaignJoin` (guest join by match id), `CampaignSnapshot` (`CampaignSnapshotPublished` baseline), campaign `CampaignEvent` (committed `ICampaignEvent`), `CampaignProposal` (guest `IGuestProposal`), `CampaignDecision` (GM `approve`/`veto`), and `CampaignParticipation` (a player's `CoopParticipationChoice`). Every campaign-sync frame kind SHALL be added to the message-envelope schema with an exhaustiveness check that fails loudly (a runtime assertion, not silent enum widening) on an unknown kind.

#### Scenario: Guest joins a campaign match and receives the baseline then live events

- **GIVEN** a server-resident campaign host registered for match `camp_abc`
- **WHEN** a guest opens a WebSocket to the multiplayer endpoint and sends `{kind: 'CampaignJoin', matchId: 'camp_abc', playerId, lastSeq: 0}`
- **THEN** the server SHALL validate the player against the match
- **AND** the server SHALL send a `CampaignSnapshot` baseline followed by the campaign event log from `lastSeq+1`
- **AND** after the replay the guest SHALL receive live `CampaignEvent` frames as they are committed

#### Scenario: Guest proposal is arbitrated server-side and the decision is broadcast

- **GIVEN** a guest connected to campaign match `camp_abc`
- **WHEN** the guest sends `{kind: 'CampaignProposal', ...}`
- **THEN** the server SHALL route it to that match's `CampaignGmArbiter`
- **AND** on commit the server SHALL broadcast the resulting `CampaignEvent` to all connected clients
- **AND** on a `host-review` veto the server SHALL deliver `PROPOSAL_VETOED` to the originating guest without committing an event

#### Scenario: Campaign-sync frame for an unknown match is rejected cleanly

- **GIVEN** a client sends a campaign-sync frame with an unknown `matchId`
- **WHEN** the server handles the frame
- **THEN** the server SHALL reply with a typed `Error {code: 'UNKNOWN_MATCH'}`
- **AND** the server SHALL close the socket cleanly rather than leaving a half-open connection

#### Scenario: Unknown campaign-sync frame kind fails loudly

- **GIVEN** the campaign-sync envelope decoder receives a frame with a `kind` outside the defined campaign-sync set
- **WHEN** the frame is decoded
- **THEN** the decoder SHALL reject it with a typed error via the exhaustiveness assertion
- **AND** the frame SHALL NOT be silently accepted or dispatched as a no-op

### Requirement: Active Membership Precedes Every Human Authority Surface
The server SHALL resolve verified identity to active durable campaign/session/match membership before socket attachment, replay, user-initiated raw journal/history lookup, human command handling, branch operation, timeline access, export, or publication. Actor, authority, role, campaign, match, participant, and ownership scope SHALL be server-derived; client claims SHALL NOT grant authority.

#### Scenario: Known match ID without membership
- **WHEN** an authenticated principal presents a valid match ID but has no active membership
- **THEN** the server SHALL attach no authority recipient and disclose no baseline, replay, live, timeline, or export payload
- **AND** it SHALL return or close with a typed authorization rejection

#### Scenario: Client claims GM role
- **WHEN** a player command claims a GM role, authority ID, campaign ID, or owned force not present in durable membership
- **THEN** the server SHALL ignore the claim for authorization
- **AND** it SHALL append no gameplay event, effect, or unauthorized audit detail

#### Scenario: Membership is revoked during a session
- **WHEN** a participant's durable membership revision becomes inactive
- **THEN** subsequent human reads, commands, and publications SHALL fail closed
- **AND** cached viewer context SHALL not outlive the validated membership revision

### Requirement: Non-Human Work Cannot Borrow Human Viewer Authority
`IAuthorizedViewer` construction SHALL remain server-internal and SHALL require verified identity plus active durable membership. Client input and internal non-human work SHALL NOT construct, serialize, borrow, or convert into a human viewer context. A subsystem-specific non-human capability MAY authorize only its explicitly admitted operation and SHALL grant no socket, replay, history, timeline, export, private-audit, branch, or human-command authority.

#### Scenario: Client claims an internal principal kind
- **WHEN** a client submits `viewer`, `system`, or other internal-principal fields without a server-derived active membership context
- **THEN** the server SHALL ignore those claims for authorization
- **AND** it SHALL attach no authority recipient and disclose no protected payload

#### Scenario: Non-human capability reaches a human surface
- **WHEN** an internal job presents a subsystem-specific non-human capability to a socket, replay, history, timeline, export, private-audit, branch, or human-command entrypoint
- **THEN** that surface SHALL reject it with no authority mutation
- **AND** it SHALL disclose no viewer or private record

### Requirement: Combat Commit Precedes Engine Apply and Publication
The authoritative combat server SHALL decide the complete event batch and expected post-state digest for an accepted command, atomically append them at the expected match revision, and only then apply the committed batch to the live engine. It SHALL publish recipient projections only after the applied state digest matches the committed expected digest. A persistence failure SHALL publish no success and SHALL not advance the authoritative live engine.

#### Scenario: Durable append succeeds
- **WHEN** an accepted command batch commits
- **THEN** the server SHALL apply exactly that committed batch to memory
- **AND** it SHALL publish only after the commit receipt exists

#### Scenario: Durable append fails
- **WHEN** the expected revision conflicts or the transaction fails
- **THEN** the server SHALL not advance the authoritative engine or publish a success frame
- **AND** it SHALL return a typed conflict or blocked recovery action
- **AND** a failure before commit SHALL retire the pending request without an automatic retry

#### Scenario: A command commits while journal publication is unavailable
- **GIVEN** the match transaction saved the events, receipt and publication records
- **WHEN** the journal is temporarily unavailable before the host applies the batch
- **THEN** the submitting socket SHALL receive `STORE_FAILURE` with `retry-committed-order` and the original intent id
- **AND** the host SHALL withhold the pending batch from live delivery and replay and SHALL make no further decision against the old projection
- **AND** the client SHALL keep that envelope pending, retry it on the next server heartbeat while caught up or after replay on the same generation, and discard it on history replacement
- **AND** a temporary rate limit, pause or rebuild SHALL preserve that confirmed pending order
- **AND** an explicit journal integrity or revision conflict SHALL block further decisions without inviting automatic retries

#### Scenario: Admission is temporarily unavailable during a retry
- **WHEN** the server cannot check seat membership for a journal-authoritative order
- **THEN** it SHALL return a private `INTERNAL_ERROR` with `retry-pending-admission` without revealing membership or receipt status
- **AND** only a client already awaiting publication of a confirmed commit SHALL keep that order for automatic retry

#### Scenario: Another seat arrives while publication is pending
- **WHEN** a new join or a different command reaches the serial match queue
- **THEN** the host SHALL attempt recovery independently of the original sender
- **AND** it SHALL verify the served branch, committed prefix, batch identity, contiguous range and post-state digest before applying a missing tail
- **AND** it SHALL publish the recovered events through each viewer's normal disclosure rules and evaluate the arriving order against the updated view
- **AND** when a withheld event becomes visible, each connected socket for that player SHALL receive it once using the same viewer delivery index
- **AND** the host SHALL continue any automated activation due after recovery even when the arriving order is stale
- **AND** it SHALL never route the author's private acknowledgement or error to the arriving socket
- **AND** a corrupt receipt SHALL block recovery without a success acknowledgement or an automatic retry instruction

#### Scenario: Committed batch produces an unexpected live state
- **WHEN** the applied state digest differs from the expected digest retained by the commit receipt
- **THEN** the server SHALL publish no success frame and SHALL quarantine the process-local projection
- **AND** it SHALL rebuild from the durable journal without deleting or compensating the committed batch
- **AND** if the rebuild cannot reproduce the committed range and digest, the previous verified head SHALL remain in place
- **AND** the next retry, join or different order SHALL recheck the pending receipt and resume the withheld publication without applying an already rebuilt batch twice

### Requirement: Combat Command Retry Is Idempotent
For a human combat order the server SHALL bind actor, match, served branch, command id, kind and payload to the stored request identity. Delivery position, connection and transmission time SHALL be excluded. This identity SHALL stay in server receipt metadata and follow the receipt into the superseded archive.

#### Scenario: Client retries after uncertain response
- **GIVEN** an authorized player retries a committed order on the same journal-authoritative history
- **WHEN** the server verifies the request identity, original receipt, committed range and any retained state digest
- **THEN** it SHALL recognize the retry before checking the current cursor, phase or active unit
- **AND** it SHALL resume any outstanding publication without repeating the decision or a completed publication
- **AND** it SHALL send only the submitting socket an `IntentAck` containing the match id, timestamp and intent id, even if no events remain to publish
- **AND** the client SHALL retire that pending order without resending it on the next reconnect

#### Scenario: An id cannot establish an exact retry
- **WHEN** the actor or stored request identity differs
- **THEN** the server SHALL refuse the order with `INVALID_INTENT` and SHALL neither append events nor acknowledge success
- **AND** a receipt predating request identity SHALL never serve as proof of a matching payload

#### Scenario: A journal command id is already in use
- **WHEN** a new human command claims a reserved server id or an id held by a different match or journal stream
- **THEN** a journal-authoritative host SHALL refuse the command before writing a second batch
- **AND** the store SHALL check for conflicting ownership inside the match transaction, including committed commands still awaiting the journal

#### Scenario: A server restarts with a replacement journal behind the match store
- **WHEN** the activated branch matches the committed prefix and the entire extension has matching branch receipts and verified state digests
- **THEN** recovery SHALL restore that extension to the same branch before serving the match
- **AND** if it cannot verify or mirror that extension it SHALL preserve the evidence and refuse to serve the incomplete history

#### Scenario: A new combat order produces no events
- **WHEN** the engine returns without changing the event log, including a second withdrawal for an already withdrawing unit
- **THEN** the host SHALL privately refuse the order with `INVALID_INTENT` and its intent id, restore any staged changes and record no receipt

### Requirement: Combat Orders Name the Viewer's Current History
A journal-authoritative or rewound host SHALL supply each authorized viewer an opaque, match- and seat-scoped `streamGeneration` in `ReplayStart`. It SHALL stay stable on restart of the same branch and change on each replacement. A fresh socket order SHALL include its id and `expectedHead` with this generation and the last contiguous delivery index applied by that viewer, or -1 before any delivery. The client SHALL retain the original envelope for retries. An unrewound host using legacy dispatch SHALL continue to support unmarked clients.

#### Scenario: Fresh order is behind or ahead of the current view
- **WHEN** the expected generation is wrong or missing, a fresh cursor differs from the last issued viewer delivery, or the id belongs to a superseded command
- **THEN** the server SHALL refuse with `STALE_BRANCH` and `resync-to-active-head` before dispatch or append
- **AND** the client SHALL retire the refused order and coalesce outstanding resync requests until the next replay
- **AND** the refusal SHALL contain no branch id, authority revision, private event count or receipt
- **AND** a successful resync SHALL release the stale-order block even when its tail is empty

#### Scenario: A disconnected player missed a rewind
- **WHEN** the player rejoins with the previous generation
- **THEN** the server SHALL send a replacement baseline from the active history, including any new committed tail
- **AND** the client SHALL discard the previous mirror, delivery state and unanswered orders before applying that baseline
- **AND** the server SHALL ignore acknowledgements for the wrong generation or a delivery it has never issued

#### Scenario: Same history needs a new delivery baseline
- **WHEN** the returning cursor exceeds the restored delivery map on the same generation
- **THEN** the server SHALL mark the full replay as replacing the applied stream
- **AND** the client SHALL reset the mirror and numbering, retain unanswered orders on that known generation and retry them after replay

### Requirement: Roster membership with observer seats

For a match with no playing seats (absent seats, an empty array, or only spectator seats), the server SHALL continue deriving playing membership from the durable playerIds roster. Spectator occupants SHALL derive their own membership from spectator seats and SHALL own no forces. A playing-seat grid SHALL preserve the existing seat membership and lobby invitee rules. A rostered player SHALL NOT register as a spectator in a roster-mode match; POST spectate SHALL return 409 without changing the match.

The membership epoch SHALL cover roster membership in roster mode and all spectator occupancy changes. A spectator join SHALL change the epoch without revoking roster membership. Repeating the same spectator join SHALL leave it stable. Removing a roster member while spectator seats exist SHALL change the epoch and revoke that member. Unchanged state SHALL yield a stable epoch across a new membership-source instance.

#### Scenario: Stranger watches a co-op mission

- GIVEN an active co-op mission with durable host and guest roster membership and no playing seats
- WHEN a stranger successfully registers a spectator seat
- THEN the host and guest remain admitted, can reconnect, and can issue otherwise valid commands
- AND the spectator can watch public events but receives spectator-cannot-act for commands
- AND an unregistered stranger has no membership

#### Scenario: Rostered self-spectate is refused

- GIVEN a roster-mode mission before or after another spectator joins
- WHEN a rostered player registers as a spectator
- THEN the server returns 409 and leaves membership and seats unchanged

### Requirement: Teammate sealed match-wire delivery

The first side assignment for a player SHALL determine that player's side; entries for other players SHALL NOT shadow it. Before reveal, movement_declared, attack_declared and physical_attack_declared SHALL be delivered to an admitted non-spectating viewer assigned to the actor unit's side, including every teammate on that side. Other-side players and spectator-seat occupants SHALL remain excluded until the existing authoritative phase reveal. A spectator assignment or GM brand SHALL NOT override the spectator-seat exclusion. Existing non-spectating GM delivery and single-player-side behavior SHALL remain unchanged.

#### Scenario: Second teammate declares

- GIVEN two admitted players assigned to the same side and two players on the other side
- WHEN the non-first teammate declares movement, attack or physical attack
- THEN both teammates receive the live declaration
- AND neither opposing player nor a spectator receives it before reveal

This is a match-wire sealed delivery rule. It does not change the separate fog LOS ownership model, grant membership from side assignments, or grant per-unit command authority.

### Requirement: Match status changes follow one transition table

The server SHALL define match status as exactly `lobby`, `active` and `completed`
in one list that the store type and the `LobbyUpdated` wire enum derive from.
A status write SHALL be legal only as `lobby -> active`, `lobby -> completed`,
`active -> completed`, or a same-status write. `completed` SHALL be terminal.
Both match stores SHALL enforce this in the single metadata patch writer used by
`updateMatchMeta` and `closeMatch`, and SHALL reject an illegal edge with a typed
error before any field is merged or persisted. `createMatch` and the prepared
create SHALL accept only `lobby` and `active`, and SHALL store nothing when they
refuse. The SQLite `status` column SHALL always equal `meta_json.status`.

#### Scenario: A completed match is not reopened

- **GIVEN** a match that has completed
- **WHEN** any writer patches its status to `active` or `lobby`
- **THEN** the store SHALL reject the write and the stored metadata SHALL be unchanged

#### Scenario: Rewind cannot reopen a completed match

- **WHEN** an authorized GM previews or commits a combat-only rewind on a completed match
- **THEN** the server SHALL refuse before creating a private record, acquiring a lease or changing the effective history
- **AND** the response SHALL be HTTP 409 with `match-completed` unless a campaign receipt already requires coordinated correction

#### Scenario: A rewind cuts an undelivered ending from an active match

- **GIVEN** the match store recorded the terminal command but the match is still active and no campaign accepted the result
- **WHEN** a combat-only rewind removes the committed `GameEnded`
- **THEN** the match store SHALL archive the original outcome with its publication metadata, cut sequence and time in the same transaction as the removed events and receipts
- **AND** only the replacement outcome SHALL be eligible for publication or recovery
- **AND** a cut retaining the ending SHALL preserve its live outcome
- **AND** a coordinated correction SHALL retain control of its own delivered outcome slot

#### Scenario: A match cannot be created finished

- **WHEN** a caller creates a match with status `completed`
- **THEN** the store SHALL reject it, store no row, and release any create hold

### Requirement: A lobby intent that loses a status race is refused visibly

The host SHALL answer a lobby intent whose metadata write is rejected because the
match status changed after the handler read it with an `INVALID_INTENT` error
frame carrying the originating intentId, and SHALL log the refused edge. It SHALL
NOT broadcast `LobbyUpdated` or change the stored status.

#### Scenario: LaunchMatch races completion

- **GIVEN** the host reads a launchable lobby and the match completes before the write
- **WHEN** the LaunchMatch metadata write runs
- **THEN** the host SHALL return `INVALID_INTENT` for that intent and the match SHALL stay `completed`

### Requirement: Automatic cleanup keeps the live host's own spectator seat

The server SHALL release a spectator seat during automatic cleanup, meaning the
last-socket detach and the boot sweep, only when that seat is not held by the
match's `hostPlayerId` or the match is completed. While the match is live, the seat
a co-op campaign GM host holds SHALL survive a detach in every match status, SHALL
keep that GM a match member, and SHALL leave the host privilege with the GM when
host migration is refused for a campaign GM. A viewer's seat SHALL still be
released. The rule SHALL apply to automatic cleanup only: it SHALL NOT change the
seat removal primitives, explicit close (`DELETE`, `closeMatch`), or the removal of
a completed match.

#### Scenario: The GM's socket drops in an active match

- **GIVEN** an active co-op campaign match whose GM holds a spectator seat
- **WHEN** the GM's last socket detaches
- **THEN** the GM's seat and membership SHALL remain and the GM SHALL be able to bind again
- **AND** `hostPlayerId` SHALL remain the GM

#### Scenario: A viewer leaves beside the GM

- **GIVEN** a registered viewer and the GM both hold spectator seats
- **WHEN** the viewer's last socket detaches
- **THEN** only the viewer's seat SHALL be released

#### Scenario: The match is over

- **GIVEN** a completed match whose GM still holds a spectator seat
- **WHEN** the GM's last socket detaches
- **THEN** the GM's seat SHALL be released like any other spectator seat

#### Scenario: Explicit close

- **GIVEN** a live match with a GM bound
- **WHEN** the match is closed through `DELETE` or `closeMatch`
- **THEN** the match SHALL be completed, the GM's socket SHALL be closed, and a later bind SHALL be refused as an unknown match

### Requirement: Match metadata writes are compare-and-swap on a revision

The server SHALL stamp every metadata write made through `updateMatchMeta`,
`updateMatchMetaIf` and `closeMatch` with the next value of an optional revision
held only in `meta_json`, where a row without one reads as 0, and SHALL leave the
revision alone on an event append. `updateMatchMetaIf` SHALL apply its patch only
when the stored revision equals the expected revision, and SHALL otherwise answer
a conflict carrying the current metadata and write nothing. The durable store
SHALL also refuse to overwrite a row that changed after it was read, even when the
revision is unchanged. An illegal status edge SHALL still be refused.

#### Scenario: A stale writer is told it lost

- **GIVEN** a writer read the metadata at revision 0 and another write has since landed
- **WHEN** the first writer applies its patch at revision 0
- **THEN** the store SHALL answer a conflict with the current metadata and change nothing

#### Scenario: A row from before the revision existed

- **GIVEN** a stored row whose `meta_json` has no revision
- **WHEN** a writer applies a patch at revision 0
- **THEN** the patch SHALL be stored with revision 1 and the seats and status SHALL be unchanged

### Requirement: Seat writers merge concurrent changes instead of overwriting them

The server SHALL write seats, rosters and spectator removal only through one guarded
writer that derives the patch from the metadata it read, stores it at the revision it
read, and on a conflict derives again from the winning metadata, a bounded number of
times, before answering busy. Derivations SHALL be free of side effects. A lobby
intent SHALL be admitted by status against the metadata at write time, and the
`LobbyUpdated` it broadcasts SHALL carry the stored metadata. MarkSeatAi SHALL drop
its pending entry only after its seat write is applied.

#### Scenario: Two registrations overlap

- **GIVEN** two viewers register as spectators while the first is still bootstrapping its profile
- **WHEN** both requests finish
- **THEN** both spectator seats SHALL exist with distinct slot ids

#### Scenario: A seat is taken while another intent is being stored

- **GIVEN** a lobby intent has read the seats and another writer seats a player before it writes
- **WHEN** the intent is stored
- **THEN** the stored seats and the broadcast SHALL contain both changes

#### Scenario: The match completes during a spectator registration

- **GIVEN** a spectator registration is awaiting its profile bootstrap
- **WHEN** the match completes before the seat is written
- **THEN** the registration SHALL be refused with 409 and no spectator seat SHALL be added

#### Scenario: A retry still finds the pending seat

- **GIVEN** a pending disconnected human seat and a concurrent metadata write that forces MarkSeatAi to derive again
- **WHEN** the host submits MarkSeatAi
- **THEN** the seat SHALL become AI and its pending entry SHALL be cleared once

### Requirement: Lobby seat mutations respect match lifecycle

The server SHALL accept OccupySeat, LeaveSeat, ReassignSeat, SetAiSlot,
SetHumanSlot, SetReady and LaunchMatch only in lobby status. MarkSeatAi SHALL
require active status and exactly a pending, occupied human seat. ForfeitMatch
SHALL retain lobby/active availability and SHALL reject completed status.
A client `Concede` SHALL be refused unless its verified sender plays on the
conceded side; in a co-op campaign match every player plays the `player` side.
Rejections SHALL preserve seats, status and engine events and correlate the
originating intentId. SetAiSlot SHALL reject spectator seats. Lobby routing and
engine exclusion SHALL derive from one exhaustive typed intent classification.

#### Scenario: Host attempts to change running seats

- **GIVEN** an active or completed match
- **WHEN** the host submits a lobby seat setup or launch intent
- **THEN** the server SHALL reject it without changing metadata or events

#### Scenario: Host replaces a disconnected human

- **GIVEN** an active match with an occupied human seat on the pending tracker
- **WHEN** the host submits MarkSeatAi for that seat
- **THEN** the server SHALL convert the seat to AI and clear its pending entry
- **AND** connected humans, empty seats, AI seats and spectators SHALL be rejected

### Requirement: Detached spectators release durable capacity

The server SHALL remove a spectator seat after that viewer's final socket
detaches. Removal SHALL run through the serialized host command queue and SHALL
recheck for reattachment before writing metadata. Playing seats and campaign
membership SHALL remain unchanged. Viewer delivery cursors and acknowledgements
SHALL remain keyed to authenticated identity across detachment and restart.
New spectators SHALL receive an unoccupied slot id even after a middle seat leaves.

#### Scenario: Final socket leaves

- **GIVEN** a registered spectator with one socket
- **WHEN** the socket detaches and the queued removal completes
- **THEN** the durable spectator seat SHALL be removed and capacity released
- **AND** restart SHALL preserve the removal and retained delivery receipts

#### Scenario: Viewer reconnects during removal

- **GIVEN** the final socket detached and removal is waiting in the queue or reading metadata
- **WHEN** another socket for that viewer attaches before the metadata write
- **THEN** the spectator seat SHALL survive

#### Scenario: Another spectator fills a vacant middle slot

- **GIVEN** the spectator cap was reached and a middle spectator departed
- **WHEN** another viewer registers through REST
- **THEN** registration SHALL succeed with a unique slot id

### Requirement: Match Pause Reasons

The authoritative server SHALL tell every attached socket why a match is paused. `MatchPaused` SHALL carry a required `reason` of `peer-pending`, `gm-absent` or `opponent-fault`, chosen as the active cause with the highest precedence, from `opponent-fault` down to `peer-pending`. It SHALL list every pending seat in `pendingSlots` and SHALL carry the grace fields only while a seat is pending. In a co-op mission it SHALL also list, without grace fields, each player whose grace is over while no teammate can take over. The server SHALL broadcast a new `MatchPaused` snapshot whenever the set of active causes changes and SHALL broadcast `MatchResumed` only when no cause remains. The server SHALL send the current snapshot to each socket that joins a paused match. A refused engine intent SHALL name the active cause. Pause frames SHALL NOT be persisted or replayed.

#### Scenario: Opponent fault is announced

- **GIVEN** an active co-op mission whose server opponent command fails
- **WHEN** the server stops the opponent
- **THEN** every attached socket SHALL receive `MatchPaused` with `reason: 'opponent-fault'` and no pending seats

#### Scenario: GM absence is announced and cleared

- **GIVEN** an active co-op mission
- **WHEN** the campaign GM disconnects and later reconnects
- **THEN** players SHALL receive `MatchPaused` with `reason: 'gm-absent'` and then `MatchResumed`

#### Scenario: A rejoin does not resume a match still waiting for the GM

- **GIVEN** a match paused for a pending seat while the campaign GM is absent
- **WHEN** the pending player rejoins
- **THEN** the server SHALL broadcast a `gm-absent` snapshot
- **AND** the server SHALL NOT broadcast `MatchResumed`

#### Scenario: A late joiner learns of the pause

- **GIVEN** a paused match
- **WHEN** a player or spectator joins
- **THEN** that socket SHALL receive the current `MatchPaused` snapshot after its replay and lobby frames

### Requirement: Opponent Fault Exit

A faulted server opponent SHALL keep the match paused until an explicit exit. A `SessionJoin` from a seated participant SHALL clear the fault and retry the opponent once; success SHALL resume the match when no other cause remains, and a repeated failure SHALL pause it again with `opponent-fault`. A spectator join SHALL NOT retry. A successful `ForfeitMatch` SHALL end the pause and broadcast `MatchResumed`. In a co-op mission it SHALL concede the host's own side, and SHALL be refused from a host who plays on no side. A refused `ForfeitMatch` SHALL leave every pause cause in place. The server SHALL NOT end a faulted match through the legacy abort path.

#### Scenario: Seated rejoin retries the opponent

- **GIVEN** a match paused by an opponent fault whose cause has cleared
- **WHEN** a seated participant rejoins
- **THEN** the opponent turn SHALL commit exactly once
- **AND** the server SHALL broadcast `MatchResumed`

#### Scenario: Spectator join leaves the fault latched

- **GIVEN** a match paused by an opponent fault
- **WHEN** a spectator joins
- **THEN** the opponent SHALL NOT be retried
- **AND** the spectator SHALL receive the `opponent-fault` snapshot

#### Scenario: Refused forfeit keeps the pause

- **GIVEN** a match paused for a pending seat
- **WHEN** a non-host sends `ForfeitMatch`
- **THEN** the match SHALL remain paused and engine intents SHALL still be refused

### Requirement: Match stores own lobby invitation lifecycle

Match stores SHALL retain a normalized room code only for lobby metadata.
Creating, updating or closing a non-lobby match SHALL clear roomCode from
metadata and the lookup index. A seat leave that keeps lobby status SHALL retain
the code. An explicit null patch SHALL clear the code.

#### Scenario: Match leaves the lobby

- **GIVEN** a lobby with an invitation code
- **WHEN** its status becomes active or completed
- **THEN** metadata SHALL omit the code and lookup SHALL no longer resolve it
- **AND** a later match SHALL be able to reuse the code safely

### Requirement: Lobby invitation codes have one owner

Stores SHALL reject normalized duplicate lobby codes without partial mutation.
The creation service SHALL retry only RoomCodeCollisionError and SHALL attempt
creation at most five times, preserving match identity while regenerating codes.

#### Scenario: Generated invitation collides

- **GIVEN** a generated code already belongs to another lobby
- **WHEN** a match is created
- **THEN** creation SHALL retry with a fresh code
- **AND** unrelated failures SHALL propagate without retry

### Requirement: Existing match files repair invitation ownership before recovery

The durable store SHALL backfill its own SQLite file before exposing boot reads.
It SHALL clear stale non-lobby codes and normalize lobby codes. Duplicate codes
SHALL retain the earliest created_at row, breaking ties by match_id; other rows
SHALL lose only their codes. A partial UNIQUE index SHALL enforce lobby ownership.
Reapplication SHALL preserve rows and report zero additional cleared codes.

#### Scenario: Restart with legacy duplicate invitations

- **GIVEN** a match file containing duplicate lobby codes and stale active codes
- **WHEN** DurableMatchStore opens before match and campaign recovery reads
- **THEN** first reads SHALL show cleared active metadata and one duplicate owner
- **AND** seats, events and other row fields SHALL be preserved

### Requirement: DELETE closes matches without a live host

An authorized DELETE SHALL close the store through the registry even when no
host exists. Repeated deletion SHALL remain idempotent.

#### Scenario: Hostless lobby is deleted

- **GIVEN** a lobby persisted without a live host
- **WHEN** its host deletes it
- **THEN** it SHALL become completed with no metadata code or resolving invite

### Requirement: Boot recovery releases crash-leftover spectator seats

The server SHALL release every viewer's spectator seat of every active match during
the full boot recovery pass, because no socket survives a restart, and SHALL do so
through the guarded seat writer so the release is revision-checked. The seat the
co-op GM host holds SHALL be kept, since it is that GM's match membership. The
release SHALL leave playing seats, the roster, side assignments, match status and
retained viewer delivery cursors unchanged, SHALL write nothing for a match without a spectator
seat, and SHALL NOT stop recovery of other matches when one release fails. A
recovery scoped to a single match id SHALL NOT release spectator seats.

#### Scenario: A crash left spectators behind

- **GIVEN** an active match whose persisted seats include spectator seats and no sockets
- **WHEN** the server boots and runs the full recovery pass
- **THEN** every spectator seat SHALL be gone and the playing seats SHALL be unchanged

#### Scenario: A co-op GM sits in a spectator seat

- **GIVEN** an active co-op campaign match whose GM host holds a spectator seat beside registered viewers
- **WHEN** the server boots and runs the full recovery pass
- **THEN** the viewers' seats SHALL be gone and the GM's seat and match membership SHALL remain

#### Scenario: A co-op host is rebuilt at runtime

- **GIVEN** a spectator has registered for an active match and not yet attached
- **WHEN** recovery runs scoped to that match id
- **THEN** the spectator seat SHALL remain

#### Scenario: Lobby and completed matches

- **GIVEN** lobby and completed matches that carry a spectator seat
- **WHEN** the full recovery pass runs
- **THEN** their metadata SHALL be unchanged

### Requirement: A refused spectator registers again once and resumes

The spectate page SHALL register again, once, when its socket is refused with
`AUTH_REJECTED`, and SHALL then rebind so the viewer resumes without a page reload.
It SHALL allow at most one such registration between two successful binds, SHALL
NOT register for any other close, and SHALL show a registration the server refuses
as an error without retrying.

#### Scenario: The server restarted and released the seat

- **GIVEN** a spectator is watching and the server restarts, releasing their seat
- **WHEN** the reconnect is refused with `AUTH_REJECTED`
- **THEN** the page SHALL register once, rejoin the session and drain the replay

#### Scenario: Registration is refused

- **GIVEN** the match completed while the viewer was disconnected
- **WHEN** the page registers again and the server answers 409
- **THEN** the page SHALL show "Cannot spectate" with the server's reason and open no further socket

#### Scenario: The rebind is refused too

- **GIVEN** a registration was accepted but the rebind is refused again
- **WHEN** no successful bind has happened since
- **THEN** the page SHALL NOT register a third time

### Requirement: The runner wire-intent lists follow the intent table routes

The repository SHALL fail its tests when the runner's engine wire-intent list differs
from the intent table's engine-routed kinds, or its non-combat list differs from the
table's lobby-routed and rewind-routed kinds.

#### Scenario: A kind is dropped from a runner list

- **GIVEN** a wire intent kind present in the intent table
- **WHEN** it is missing from the runner list for its route
- **THEN** the multiplayer intent-table test SHALL fail

### Requirement: Private intent refusals
The server SHALL send an intent refusal only to the connection that submitted that intent. It SHALL NOT publish a refusal frame, intent ID or refusal notification to any other player, spectator or second connection belonging to the sender. Successful event and lobby publication, existing fatal infrastructure shutdown, reconnect recovery and fog admission SHALL retain their existing behavior.

#### Scenario: Refused player command
- **GIVEN** two players and a spectator attached to a hosted match
- **WHEN** one player submits an intent refused by an integrity, authorization, lifecycle or engine gate
- **THEN** only the submitting connection SHALL receive the Error with its intent ID
- **AND** other connections SHALL receive no frame from that refusal
- **AND** the rejection audit SHALL be attempted before the reply where the existing audit applies

#### Scenario: Refused spectator or lobby command
- **GIVEN** attached players and a spectator
- **WHEN** a spectator intent, lobby mutation, branch admission or commit-path (`commitJournalAuthorityCommand`) command is refused
- **THEN** the refusal SHALL be addressed only to the submitting connection
- **AND** successful lobby transitions SHALL still publish LobbyUpdated

### Requirement: Fixed refusal diagnostics
Every hosted intent refusal SHALL use an existing protocol code and fixed wording owned by the server refusal module. Raw engine, authorization and persistence diagnostics SHALL be logged server-side with match ID and intent ID and SHALL NOT appear on any wire frame. Generic INVALID_INTENT and AUTH_REJECTED wording SHALL NOT distinguish hidden-state causes.

#### Scenario: Engine exception
- **GIVEN** an engine throws a diagnostic containing private state
- **WHEN** the host refuses the intent
- **THEN** the sender SHALL receive INVALID_INTENT with fixed wording
- **AND** the raw diagnostic SHALL appear only in the server logger

#### Scenario: Existing client receives no opponent refusal
- **GIVEN** an existing client with only its own pending intents
- **WHEN** another player's intent is refused without broadcasting
- **THEN** its readiness, pending intents and replay cursor SHALL remain unchanged
- **AND** the sender's refusal SHALL still settle that sender's pending intent

#### Scenario: Unit existence probes
- **GIVEN** a socket submits a unit-scoped command for an unknown or foreign unit
- **WHEN** the unit guard refuses that command
- **THEN** both cases SHALL receive the same INVALID_INTENT code and fixed wording
- **AND** the response SHALL NOT identify whether the unit exists

#### Scenario: Submitting connection is replaced before refusal
- **GIVEN** an intent is queued and its submitting connection is released before the server refuses it
- **WHEN** the refusal is durably audited
- **THEN** the old connection key SHALL deliver the refusal to no live connection
- **WHEN** the sender reconnects and finishes replay
- **THEN** the client SHALL resend the unanswered envelope with the same command identity as the already rejected audit row
- **AND** the same refusal SHALL go only to the replacement connection
- **AND** exactly one audit row SHALL remain and the sender's pending intent count SHALL reach zero
- **AND** the sender's error callback SHALL receive INVALID_INTENT with the fixed wording

### Requirement: Hosted recording and continuation

New hosted events SHALL use the host's match ID. The host SHALL own the dice used for resolution, including the co-op opponent. It SHALL retain the accepted seed, flags, settings and deployment across restart and reconnect. Local recording fields SHALL be refused on the host wire.

#### Scenario: A new match starts

- **WHEN** the server opens a match and records its first commands
- **THEN** every original event belongs to that match ID
- **AND** a changed ID or a local random stamp prevents hosted recovery

#### Scenario: An old match crossed a restart

- **WHEN** an older opening and game start share a unique original session UUID and subsequent events switch once to the owning match ID
- **THEN** copy inspection may review the original envelopes unchanged
- **AND** duplicate identities, a different match's ID, a switch back or an early switch are refused
- **AND** a new recording cannot claim this exception
