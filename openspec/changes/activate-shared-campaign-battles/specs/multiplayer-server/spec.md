## MODIFIED Requirements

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

## ADDED Requirements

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
